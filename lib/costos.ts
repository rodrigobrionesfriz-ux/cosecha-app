import { formatoMiles } from './informeDiario';
import { IVA, nombreMes } from './proforma';
import { fechaCL, formatearRut } from './util';

export const TIPOS_DOC = {
  factura: 'Factura', factura_exenta: 'Factura exenta', boleta: 'Boleta', boleta_honorarios: 'Boleta de honorarios', sin_documento: 'Sin documento',
} as const;
export type TipoDoc = keyof typeof TIPOS_DOC;

export type Costo = {
  id: string; fecha: string; concepto: string; tipo_documento: TipoDoc; numero_documento: string | null;
  proveedor: string | null; proveedor_rut: string | null; neto: number; iva: number; total: number;
  contratista_id: string | null; mes_cosecha: string | null; observacion: string | null; archivo_path: string | null;
};
export type ManoObra = {
  mes: string; contratista_id: string | null; contratista: string | null; trabajadores: number; envases: number; kilos: number;
  pago_trabajadores: number; comision: number; neto: number;
};

/** Sugerencias iniciales; también se sugieren los conceptos ya usados */
export const CONCEPTOS = ['Fletes', 'Baños químicos', 'Arriendo de maquinaria', 'Combustible', 'Totes y envases', 'Escaleras y herramientas',
  'Elementos de protección', 'Alimentación', 'Agua e hidratación', 'Transporte de personal', 'Materiales e insumos', 'Supervisión y apoyo'];

export const ivaDe = (tipo: TipoDoc, neto: number) => (tipo === 'factura' ? Math.round(neto * IVA) : 0);
export const textoDoc = (c: Pick<Costo, 'tipo_documento' | 'numero_documento'>) =>
  TIPOS_DOC[c.tipo_documento] + (c.numero_documento ? ` N° ${c.numero_documento}` : '');

/** Temporada agrícola: julio a junio. anio = año en que parte */
export const temporadaDe = (iso: string) => Number(iso.slice(0, 4)) - (Number(iso.slice(5, 7)) < 7 ? 1 : 0);
export const nombreTemporada = (a: number) => `${a}-${String(a + 1).slice(2)}`;
export const mesesTemporada = (a: number) => Array.from({ length: 12 }, (_, i) => {
  const m = ((6 + i) % 12) + 1; return `${m >= 7 ? a : a + 1}-${String(m).padStart(2, '0')}`;
});

export type FilaManoObra = ManoObra & { contratista_id: string; facturas: Costo[]; facturado: number; diferencia: number };
export type ResumenCostos = {
  manoObra: FilaManoObra[]; otros: Costo[]; porConcepto: { concepto: string; docs: number; costo: number }[];
  totManoObra: number; totOtros: number; total: number; kilos: number; envases: number; facturado: number; propio: number;
};

/** Junta la mano de obra calculada con los costos registrados. Las facturas de contratistas solo se comparan, no suman. */
export function armarCostos(mo: ManoObra[], costos: Costo[]): ResumenCostos {
  const facturas = new Map<string, Costo[]>();
  for (const c of costos) if (c.contratista_id) {
    const k = `${c.mes_cosecha}|${c.contratista_id}`; facturas.set(k, [...(facturas.get(k) || []), c]);
  }
  const manoObra = mo.filter((m) => m.contratista_id).map((m) => {
    const f = facturas.get(`${m.mes}|${m.contratista_id}`) || [];
    facturas.delete(`${m.mes}|${m.contratista_id}`);
    const facturado = f.reduce((a, c) => a + Number(c.neto), 0);
    return { ...m, contratista_id: m.contratista_id!, facturas: f, facturado, diferencia: facturado - Number(m.neto) };
  });
  // Facturas de un mes que quedó sin entregas válidas: se muestran igual, para que no se pierdan de vista
  for (const f of facturas.values()) {
    const facturado = f.reduce((a, c) => a + Number(c.neto), 0);
    manoObra.push({ mes: f[0].mes_cosecha!, contratista_id: f[0].contratista_id!, contratista: f[0].proveedor, trabajadores: 0, envases: 0, kilos: 0,
      pago_trabajadores: 0, comision: 0, neto: 0, facturas: f, facturado, diferencia: facturado });
  }
  manoObra.sort((a, b) => (a.mes + (a.contratista || '')).localeCompare(b.mes + (b.contratista || '')));

  const otros = costos.filter((c) => !c.contratista_id);
  const g = new Map<string, { concepto: string; docs: number; costo: number }>();
  for (const c of otros) {
    const k = c.concepto.trim().toLowerCase(); const x = g.get(k) || { concepto: c.concepto.trim(), docs: 0, costo: 0 };
    x.docs++; x.costo += Number(c.neto); g.set(k, x);
  }
  const suma = (l: any[], k: string) => l.reduce((a, x) => a + Number(x[k] || 0), 0);
  const totManoObra = suma(manoObra, 'neto'), totOtros = suma(otros, 'neto');
  return {
    manoObra, otros, porConcepto: [...g.values()].sort((a, b) => b.costo - a.costo), totManoObra, totOtros, total: totManoObra + totOtros,
    kilos: suma(mo, 'kilos'), envases: suma(mo, 'envases'), facturado: suma(manoObra, 'facturado'),
    propio: suma(mo.filter((m) => !m.contratista_id), 'neto'),
  };
}

export async function excelCostos(r: ResumenCostos, o: { empresa: string; periodo: string; archivo: string }) {
  const XLSX = await import('xlsx');
  const libro = XLSX.utils.book_new();
  const hoja = (nombre: string, filas: any[][], anchos: number[]) => {
    const h = XLSX.utils.aoa_to_sheet(filas); h['!cols'] = anchos.map((wch) => ({ wch }));
    formatoMiles(XLSX, h); XLSX.utils.book_append_sheet(libro, h, nombre);
  };
  const pct = (n: number) => (r.total ? { t: 'n', v: n / r.total, z: '0.0%' } : '');
  hoja('Resumen', [
    [o.empresa], [`Costos de cosecha · ${o.periodo}`], ['Valores netos en facturas; total en boletas y documentos sin IVA recuperable'], [],
    ['Concepto', 'Documentos', 'Costo', '% del total'],
    ['Mano de obra contratistas', r.manoObra.reduce((a, m) => a + m.facturas.length, 0), r.totManoObra, pct(r.totManoObra)],
    ...r.porConcepto.map((c) => [c.concepto, c.docs, c.costo, pct(c.costo)]),
    ['TOTAL', '', r.total, pct(r.total)], [],
    ['Kilos cosechados', '', r.kilos], ['Costo por kilo', '', r.kilos ? { t: 'n', v: r.total / r.kilos, z: '#,##0.0' } : ''],
    ['Envases cosechados', '', r.envases], ['Costo por envase', '', r.envases ? { t: 'n', v: r.total / r.envases, z: '#,##0.0' } : ''],
  ], [38, 12, 16, 12]);
  hoja('Mano de obra', [
    ['Mes', 'Contratista', 'Trabajadores', 'Envases', 'Kilos', 'Pago trabajadores', 'Comisión contratista', 'Costo neto', 'Facturas', 'Facturado neto', 'Diferencia'],
    ...r.manoObra.map((m) => [nombreMes(m.mes), m.contratista || '', Number(m.trabajadores), Number(m.envases), Number(m.kilos), Number(m.pago_trabajadores), Number(m.comision), Number(m.neto),
      m.facturas.map(textoDoc).join(', '), m.facturas.length ? m.facturado : '', m.facturas.length ? m.diferencia : '']),
    ['TOTAL', '', '', r.manoObra.reduce((a, m) => a + Number(m.envases), 0), r.manoObra.reduce((a, m) => a + Number(m.kilos), 0), r.manoObra.reduce((a, m) => a + Number(m.pago_trabajadores), 0),
      r.manoObra.reduce((a, m) => a + Number(m.comision), 0), r.totManoObra, '', r.facturado],
  ], [16, 30, 12, 10, 12, 18, 20, 14, 24, 15, 13]);
  hoja('Otros costos', [
    ['Fecha', 'Concepto', 'Documento', 'N°', 'Proveedor', 'RUT', 'Costo', 'IVA', 'Total documento', 'Observación'],
    ...r.otros.map((c) => [fechaCL(c.fecha), c.concepto, TIPOS_DOC[c.tipo_documento], c.numero_documento || '', c.proveedor || '', c.proveedor_rut ? formatearRut(c.proveedor_rut) : '',
      Number(c.neto), Number(c.iva), Number(c.total), c.observacion || '']),
    ['TOTAL', '', '', '', '', '', r.totOtros, r.otros.reduce((a, c) => a + Number(c.iva), 0), r.otros.reduce((a, c) => a + Number(c.total), 0)],
  ], [12, 28, 20, 12, 30, 14, 14, 14, 16, 34]);
  XLSX.writeFile(libro, `${o.archivo}.xlsx`);
}
