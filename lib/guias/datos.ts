// QSecha Guías: tipos, cálculos de los reportes y exportación / importación Excel
// (mismo contenido que CONTROL_GUIAS_DESPACHO.xlsx: Base, Despachos, Fletes, Materiales y Kilos exportables).

export type Guia = {
  id: string; fecha: string; folio: number; variedad: string | null; guia_hidrocooler: string | null; lote: string | null;
  bins: number; totes: number; esponjas_grandes: number; esponjas: number; kilos: number;
  destino: string | null; patente: string | null; rut_chofer: string | null; transportista: string | null; chofer: string | null;
  cuartel: string | null; fecha_cosecha: string | null; receptor: string | null; receptor_rut: string | null;
  bins_exp: number | null; kg_prom_exp: number | null; viajes: number; valor_flete: number | null;
  observacion: string | null; origen_dato: string;
};
export type Movimiento = { id: string; fecha: string; origen: string | null; guia: string | null; material: string; tipo: 'ENTRADA' | 'SALIDA'; cantidad: number; um: string; observacion: string | null };
export type Flete = { id: string; fecha: string; transportista: string | null; origen: string | null; destino: string | null; guia: string | null; descripcion: string | null; valor: number };

export const MATERIALES = ['BINS', 'TOTE', 'ESPONJA', 'ESPONJA GRANDE', 'MANTA TERMICA', 'ESCALERA 3 MTS'];

export const kilosExp = (g: Guia) => (g.kg_prom_exp ? Number(g.kg_prom_exp) * Number(g.totes) : null);

// ---------- Reporte 1: despachos a packing por fecha ----------
export type DiaDespacho = { fecha: string; guias: Guia[]; totes: number; bins: number; kilos: number; kgProm: number | null };
export function despachosPorDia(guias: Guia[]): DiaDespacho[] {
  const m = new Map<string, Guia[]>();
  for (const g of [...guias].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.folio - b.folio)) {
    if (!m.has(g.fecha)) m.set(g.fecha, []);
    m.get(g.fecha)!.push(g);
  }
  return [...m.entries()].map(([fecha, l]) => {
    const conProm = l.filter((g) => g.kg_prom_exp != null);
    return {
      fecha, guias: l,
      totes: l.reduce((s, g) => s + Number(g.totes), 0), bins: l.reduce((s, g) => s + Number(g.bins), 0), kilos: l.reduce((s, g) => s + Number(g.kilos), 0),
      // igual que la tabla dinámica del Excel: promedio simple del kg promedio de cada guía
      kgProm: conProm.length ? conProm.reduce((s, g) => s + Number(g.kg_prom_exp), 0) / conProm.length : null,
    };
  });
}

// ---------- Reporte 2: fletes por transportista ----------
export type LineaFlete = { fecha: string; transportista: string; destino: string; guia: string; viajes: number; valor: number; tipo: 'Guía' | 'Adicional'; descripcion: string };
export function fletes(guias: Guia[], extras: Flete[]) {
  const lineas: LineaFlete[] = [
    ...guias.map((g) => ({ fecha: g.fecha, transportista: g.transportista || 'Sin transportista', destino: g.destino || '—', guia: String(g.folio), viajes: Number(g.viajes ?? 1), valor: Number(g.valor_flete || 0), tipo: 'Guía' as const, descripcion: `${g.variedad ?? ''} ${g.totes} totes`.trim() })),
    ...extras.map((f) => ({ fecha: f.fecha, transportista: f.transportista || 'Sin transportista', destino: f.destino || '—', guia: f.guia || 's/g', viajes: 0, valor: Number(f.valor || 0), tipo: 'Adicional' as const, descripcion: [f.origen && `${f.origen} → ${f.destino ?? ''}`, f.descripcion].filter(Boolean).join(' · ') })),
  ].sort((a, b) => a.transportista.localeCompare(b.transportista) || a.fecha.localeCompare(b.fecha) || a.guia.localeCompare(b.guia));
  const porTransp = new Map<string, { transportista: string; viajes: number; valor: number; destinos: Map<string, { viajes: number; valor: number; guias: number }> }>();
  for (const l of lineas) {
    let t = porTransp.get(l.transportista);
    if (!t) { t = { transportista: l.transportista, viajes: 0, valor: 0, destinos: new Map() }; porTransp.set(l.transportista, t); }
    t.viajes += l.viajes; t.valor += l.valor;
    const k = l.tipo === 'Guía' ? l.destino : 'Fletes adicionales';
    const d = t.destinos.get(k) ?? { viajes: 0, valor: 0, guias: 0 };
    d.viajes += l.viajes; d.valor += l.valor; d.guias += l.tipo === 'Guía' ? 1 : 0;
    t.destinos.set(k, d);
  }
  return { lineas, resumen: [...porTransp.values()], total: lineas.reduce((s, l) => s + l.valor, 0) };
}

// ---------- Reporte 3: movimiento de materiales ----------
export type LineaMaterial = { fecha: string; origen: string; guia: string; material: string; tipo: 'ENTRADA' | 'SALIDA'; cantidad: number; um: string; desdeGuia: boolean };
export function materiales(guias: Guia[], movs: Movimiento[], origenPropio = 'PROPIO') {
  const lineas: LineaMaterial[] = [];
  for (const g of guias) {
    const sal = (material: string, cantidad: number) => { if (Number(cantidad) > 0) lineas.push({ fecha: g.fecha, origen: origenPropio, guia: String(g.folio), material, tipo: 'SALIDA', cantidad: Number(cantidad), um: 'UNID', desdeGuia: true }); };
    sal('BINS', g.bins); sal('TOTE', g.totes); sal('ESPONJA', g.esponjas); sal('ESPONJA GRANDE', g.esponjas_grandes);
  }
  for (const m of movs) lineas.push({ fecha: m.fecha, origen: m.origen || '', guia: m.guia || '', material: m.material.toUpperCase(), tipo: m.tipo, cantidad: Number(m.cantidad), um: m.um, desdeGuia: false });
  lineas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.guia.localeCompare(b.guia));
  const res = new Map<string, { material: string; entrada: number; salida: number }>();
  for (const l of lineas) {
    const r = res.get(l.material) ?? { material: l.material, entrada: 0, salida: 0 };
    if (l.tipo === 'ENTRADA') r.entrada += l.cantidad; else r.salida += l.cantidad;
    res.set(l.material, r);
  }
  const orden = (m: string) => { const i = MATERIALES.indexOf(m); return i < 0 ? 99 : i; };
  const resumen = [...res.values()].map((r) => ({ ...r, saldo: r.entrada - r.salida })).sort((a, b) => orden(a.material) - orden(b.material) || a.material.localeCompare(b.material));
  return { lineas, resumen };
}

// ---------- Reporte 4: kilos exportables ----------
export function kilosExportables(guias: Guia[]) {
  const l = [...guias].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.folio - b.folio).map((g) => {
    const ke = kilosExp(g);
    return { ...g, kilos_exp: ke, pct: ke != null && g.kilos ? ke / Number(g.kilos) : null };
  });
  const con = l.filter((x) => x.kilos_exp != null);
  const tot = {
    guias: l.length, informadas: con.length,
    totes: l.reduce((s, g) => s + Number(g.totes), 0),
    kilos: l.reduce((s, g) => s + Number(g.kilos), 0),
    kilosInformadas: con.reduce((s, g) => s + Number(g.kilos), 0),
    kilosExp: con.reduce((s, g) => s + Number(g.kilos_exp), 0),
    totesInformadas: con.reduce((s, g) => s + Number(g.totes), 0),
  };
  const porVariedad = new Map<string, { variedad: string; totes: number; kilos: number; kilosExp: number; totesExp: number }>();
  for (const g of l) {
    const k = g.variedad || '—';
    const v = porVariedad.get(k) ?? { variedad: k, totes: 0, kilos: 0, kilosExp: 0, totesExp: 0 };
    v.totes += Number(g.totes); v.kilos += Number(g.kilos);
    if (g.kilos_exp != null) { v.kilosExp += g.kilos_exp; v.totesExp += Number(g.totes); }
    porVariedad.set(k, v);
  }
  return { lineas: l, tot, porVariedad: [...porVariedad.values()] };
}

// ---------- Excel ----------
// Fecha como número de serie de Excel (evita el corrimiento por zona horaria al escribir objetos Date)
const fechaXL = (iso: string) => { const [a, m, d] = iso.split('-').map(Number); return { t: 'n', v: (Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000, z: 'dd-mm-yyyy' }; };

export async function exportarExcel(nombre: string, guias: Guia[], movs: Movimiento[], extras: Flete[], origenPropio: string) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const hoja = (filas: any[][], anchos: number[], formatos: Record<number, string> = {}) => {
    const ws = XLSX.utils.aoa_to_sheet(filas);
    ws['!cols'] = anchos.map((w) => ({ wch: w }));
    const rango = XLSX.utils.decode_range(ws['!ref'] || 'A1');
    for (let r = rango.s.r; r <= rango.e.r; r++) for (let c = rango.s.c; c <= rango.e.c; c++) {
      const cel = ws[XLSX.utils.encode_cell({ r, c })];
      if (!cel) continue;
      if (cel.z) continue; // fechas ya traen su formato
      if (cel.t === 'n') cel.z = formatos[c] ?? '#,##0';
    }
    return ws;
  };
  const ord = [...guias].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.folio - b.folio);

  // Base
  XLSX.utils.book_append_sheet(wb, hoja([
    ['FECHA', 'VARIEDAD', 'Nº GUIA LC', 'GUIA HIDROCOOLER', 'LOTE', 'BINS', 'TOTES', 'ESPONJAS GRANDES', 'ESPONJAS', 'KILOS DESPACHADOS', 'DESTINO', 'PATENTE', 'RUT', 'TRANSPORTISTA', 'CHOFER', 'BINS EXP.', 'KG PROM EXP.', 'Kilos Exp', 'CUARTEL', 'VIAJES', 'VALOR FLETE'],
    ...ord.map((g) => [fechaXL(g.fecha), g.variedad, g.folio, g.guia_hidrocooler, g.lote, Number(g.bins), Number(g.totes), Number(g.esponjas_grandes) || null, Number(g.esponjas) || null, Number(g.kilos), g.destino, g.patente, g.rut_chofer, g.transportista, g.chofer, g.bins_exp, g.kg_prom_exp, kilosExp(g), g.cuartel, Number(g.viajes), g.valor_flete]),
  ], [11, 10, 10, 10, 8, 6, 7, 9, 9, 10, 18, 9, 12, 16, 26, 8, 9, 10, 8, 7, 11], { 2: '0', 16: '0.00', 17: '#,##0.0' }), 'Base');

  // Despachos
  const dias = despachosPorDia(guias);
  const fd: any[][] = [['RESUMEN DESPACHOS A PACKING'], ['FECHA ACTUALIZACION', ord.length ? fechaXL(ord[ord.length - 1].fecha) : null], [], ['FECHA', 'Nº GUIA LC', 'DESTINO', 'BINS', 'TOTES', 'KILOS', 'KG PROM EXP.']];
  for (const d of dias) {
    d.guias.forEach((g, i) => fd.push([i === 0 ? fechaXL(d.fecha) : null, g.folio, g.destino, Number(g.bins), Number(g.totes), Number(g.kilos), g.kg_prom_exp]));
    fd.push([`Total ${d.fecha.split('-').reverse().join('-')}`, null, null, d.bins, d.totes, d.kilos, d.kgProm]);
  }
  const conProm = guias.filter((g) => g.kg_prom_exp != null);
  fd.push(['Total general', null, null, guias.reduce((s, g) => s + Number(g.bins), 0), guias.reduce((s, g) => s + Number(g.totes), 0), guias.reduce((s, g) => s + Number(g.kilos), 0), conProm.length ? conProm.reduce((s, g) => s + Number(g.kg_prom_exp), 0) / conProm.length : null]);
  XLSX.utils.book_append_sheet(wb, hoja(fd, [16, 10, 18, 7, 8, 10, 12], { 1: '0', 6: '0.00' }), 'Despachos');

  // Fletes
  const f = fletes(guias, extras);
  const ff: any[][] = [['FLETES POR TRANSPORTISTA'], [], ['TRANSPORTISTA', 'DESTINO', 'VIAJES', 'GUÍAS', 'VALOR']];
  for (const t of f.resumen) {
    for (const [dest, d] of t.destinos) ff.push([t.transportista, dest, d.viajes, d.guias, d.valor]);
    ff.push([`Total ${t.transportista}`, null, t.viajes, null, t.valor]);
  }
  ff.push(['Total general', null, f.resumen.reduce((s, t) => s + t.viajes, 0), null, f.total], [], ['DETALLE'], ['FECHA', 'TRANSPORTISTA', 'TIPO', 'Nº GUIA', 'DESTINO', 'DETALLE', 'VIAJES', 'VALOR']);
  for (const l of f.lineas) ff.push([fechaXL(l.fecha), l.transportista, l.tipo, l.guia, l.destino, l.descripcion, l.viajes, l.valor]);
  XLSX.utils.book_append_sheet(wb, hoja(ff, [16, 18, 10, 10, 18, 30, 7, 11], { 2: '0.##', 6: '0.##' }), 'Fletes');

  // Materiales
  const m = materiales(guias, movs, origenPropio);
  const fm: any[][] = [['MOVIMIENTO MATERIALES'], [], ['MATERIAL', 'ENTRADA', 'SALIDA', 'SALDO'], ...m.resumen.map((r) => [r.material, r.entrada, r.salida, r.saldo]), [], ['ORIGEN', 'FECHA', 'Nº GUIA', 'MATERIAL', 'TIPO MOVIMIENTO', 'CANTIDAD', 'UM']];
  for (const l of m.lineas) fm.push([l.origen, fechaXL(l.fecha), /^\d+$/.test(l.guia) ? Number(l.guia) : l.guia, l.material, l.tipo, l.cantidad, l.um]);
  XLSX.utils.book_append_sheet(wb, hoja(fm, [22, 11, 11, 16, 14, 10, 6], { 2: '0' }), 'Materiales');

  // Kilos exportables
  const k = kilosExportables(guias);
  const fk: any[][] = [['KILOS EXPORTABLES POR GUÍA'], [], ['FECHA', 'Nº GUIA LC', 'DESTINO', 'VARIEDAD', 'BINS', 'TOTES', 'KILOS DESPACHADOS', 'BINS EXP.', 'KG PROM EXP.', 'KILOS EXP', '% EXPORTABLE']];
  for (const g of k.lineas) fk.push([fechaXL(g.fecha), g.folio, g.destino, g.variedad, Number(g.bins), Number(g.totes), Number(g.kilos), g.bins_exp, g.kg_prom_exp, g.kilos_exp, g.pct]);
  fk.push(['Total', null, null, null, null, k.tot.totes, k.tot.kilos, null, null, k.tot.kilosExp, k.tot.kilosInformadas ? k.tot.kilosExp / k.tot.kilosInformadas : null]);
  const wsK = hoja(fk, [11, 10, 18, 10, 6, 7, 11, 8, 10, 10, 11], { 1: '0', 8: '0.00', 9: '#,##0.0', 10: '0.0%' });
  XLSX.utils.book_append_sheet(wb, wsK, 'Kilos exportables');

  XLSX.writeFile(wb, nombre);
}

// ---------- Importar el Excel actual (CONTROL_GUIAS_DESPACHO.xlsx) ----------
const txt = (v: any) => (v === null || v === undefined || v === '' ? null : String(v).trim());
const num = (v: any) => { if (v === null || v === undefined || v === '') return null; const n = typeof v === 'number' ? v : Number(String(v).replace(/\./g, '').replace(',', '.')); return isFinite(n) ? n : null; };
const fechaDe = (v: any): string | null => {
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  const s = String(v ?? '').trim(); let mm = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (mm) return `${mm[1]}-${mm[2]}-${mm[3]}`;
  mm = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/); return mm ? `${mm[3]}-${mm[2].padStart(2, '0')}-${mm[1].padStart(2, '0')}` : null;
};

export type ImportExcel = { guias: Partial<Guia>[]; movimientos: Partial<Movimiento>[]; choferes: { rut: string; chofer: string; transportista: string | null; patente: string | null }[]; fletesGuia: Map<number, { valor: number; viajes?: number }>; fletesExtra: Partial<Flete>[]; omitidosMateriales: number };

export async function leerExcelControl(file: File): Promise<ImportExcel> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  // encabezados sin espacios sobrantes y en mayúsculas (" KG PROM EXP. " → "KG PROM EXP.")
  const filas = (hoja: string) => (wb.Sheets[hoja] ? XLSX.utils.sheet_to_json<any>(wb.Sheets[hoja], { defval: null, raw: true }) : [])
    .map((r: any) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim().toUpperCase(), v])));
  if (!wb.Sheets['Base']) throw new Error('El archivo no tiene la hoja "Base".');

  const guias: Partial<Guia>[] = [];
  for (const r of filas('Base')) {
    const folio = num(r['Nº GUIA LC']); const fecha = fechaDe(r['FECHA']);
    if (!folio || !fecha) continue;
    guias.push({
      fecha, folio, variedad: txt(r['VARIEDAD'])?.toUpperCase() ?? null, guia_hidrocooler: txt(r['GUIA HIDROCOOLER']), lote: txt(r['LOTE']),
      bins: num(r['BINS']) ?? 0, totes: num(r['TOTES']) ?? 0, esponjas_grandes: num(r['ESPONJAS GRANDES']) ?? 0, esponjas: num(r['ESPONJAS']) ?? 0,
      kilos: num(r['KILOS DESPACHADOS']) ?? 0, destino: txt(r['DESTINO']), patente: txt(r['PATENTE']), rut_chofer: txt(r['RUT']),
      transportista: txt(r['TRANSPORTISTA']), chofer: txt(r['CHOFER']), bins_exp: num(r['BINS EXP.']), kg_prom_exp: num(r['KG PROM EXP.']),
      origen_dato: 'excel',
    });
  }
  const folios = new Set(guias.map((g) => g.folio));

  // Materiales: las salidas de bins/totes/esponjas de cada guía se calculan desde Base; se importan solo los demás movimientos
  const derivados = new Set(['BINS', 'TOTE', 'ESPONJA', 'ESPONJA GRANDE']);
  const movimientos: Partial<Movimiento>[] = [];
  let omitidosMateriales = 0;
  for (const r of filas('Materiales')) {
    const material = txt(r['MATERIAL'])?.toUpperCase(); const tipo = txt(r['TIPO MOVIMIENTO'])?.toUpperCase(); const fecha = fechaDe(r['FECHA']); const cantidad = num(r['CANTIDAD']);
    if (!material || !fecha || !cantidad || (tipo !== 'ENTRADA' && tipo !== 'SALIDA')) continue;
    const guia = txt(r['Nº GUIA']);
    if (tipo === 'SALIDA' && derivados.has(material) && guia && folios.has(Number(guia))) { omitidosMateriales++; continue; }
    movimientos.push({ fecha, origen: txt(r['ORIGEN']), guia, material, tipo, cantidad, um: txt(r['UM']) || 'UNID' });
  }

  const choferes: ImportExcel['choferes'] = [];
  let ultimaPatente: string | null = null;
  for (const r of filas('Param')) {
    const rut = txt(r['RUT']); const chofer = txt(r['CHOFER']);
    if (txt(r['PATENTE'])) ultimaPatente = txt(r['PATENTE']);
    if (rut && chofer) choferes.push({ rut, chofer, transportista: txt(r['TRANSPORTISTA']), patente: txt(r['PATENTE']) });
  }

  // Fletes: la tabla de valores escrita a mano al lado de la tabla dinámica (columnas fecha, origen, destino, n° de guia, valor)
  const fletesGuia = new Map<number, { valor: number; viajes?: number }>();
  const fletesExtra: Partial<Flete>[] = [];
  for (const nombre of wb.SheetNames) {
    const ws = wb.Sheets[nombre];
    const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: null, raw: true });
    for (let i = 0; i < aoa.length; i++) {
      const fila = aoa[i] || [];
      const cab = fila.map((v: any) => (typeof v === 'string' ? v.trim().toLowerCase() : ''));
      const cV = cab.findIndex((v: string) => /^valor/.test(v));
      if (cV < 0) continue;
      let cIni = -1;
      for (let j = cV - 1; j >= 0; j--) if (cab[j] === 'fecha') { cIni = j; break; }
      if (cIni < 0) continue;
      const col = (re: RegExp) => cab.findIndex((v: string, j: number) => j > cIni && j < cV && re.test(v));
      const cF = cIni, cO = col(/^origen/), cD = col(/^destino/), cG = col(/gu[ií]a/), cM = col(/^material/);
      const transp = /arellano/i.test(nombre) ? 'JOSE ARELLANO' : nombre.toUpperCase();
      for (let j = i + 1; j < aoa.length; j++) {
        const r = aoa[j] || []; const fecha = fechaDe(r[cF]); const valor = num(r[cV]);
        if (!fecha || valor === null) continue;
        const g = txt(r[cG]);
        if (g && /^\d+$/.test(g) && folios.has(Number(g)) && cM < 0) fletesGuia.set(Number(g), { valor });
        else fletesExtra.push({ fecha, transportista: transp, origen: txt(r[cO]), destino: txt(r[cD]), guia: g, descripcion: cM >= 0 ? txt(r[cM]) : 'Flete compartido', valor });
      }
    }
  }
  return { guias, movimientos, choferes, fletesGuia, fletesExtra, omitidosMateriales };
}
