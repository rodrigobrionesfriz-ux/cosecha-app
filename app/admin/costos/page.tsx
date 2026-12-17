'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import FormCosto, { ManoObraDoc } from '@/components/FormCosto';
import { useAuth } from '@/lib/auth';
import { armarCostos, CONCEPTOS, Costo, excelCostos, ManoObra, mesesTemporada, nombreTemporada, temporadaDe, textoDoc } from '@/lib/costos';
import { cargarTabla, useTabla } from '@/lib/datos';
import { nombreMes, rangoMes } from '@/lib/proforma';
import { supabase } from '@/lib/supabase';
import { fechaCL, formatearRut, hoyISO, num } from '@/lib/util';

const pesos = (n: number) => (n < 0 ? '-$' : '$') + num(Math.abs(n));
const actual = temporadaDe(hoyISO());
const TEMPORADAS = Array.from({ length: 5 }, (_, i) => actual - i);

export default function CostosCosecha() {
  const { perfil } = useAuth();
  const esAdmin = perfil?.rol === 'admin';
  const contratistas = useTabla<any>('contratistas', 'id,nombre,rut', 'nombre');
  const [temporada, setTemporada] = useState(actual);
  const [mes, setMes] = useState(''); // vacío = toda la temporada
  const [costos, setCostos] = useState<Costo[]>([]);
  const [mo, setMo] = useState<ManoObra[]>([]);
  const [usados, setUsados] = useState<Pick<Costo, 'concepto' | 'proveedor' | 'proveedor_rut'>[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState<{ costo?: Costo; manoObra?: ManoObraDoc } | null>(null);
  const turno = useRef(0);

  const meses = useMemo(() => mesesTemporada(temporada), [temporada]);
  const desde = rangoMes(mes || meses[0]).desde, hasta = rangoMes(mes || meses[11]).hasta;

  async function cargar() {
    const t = ++turno.current;
    setCargando(true); setError('');
    try {
      const [otros, facturas, r, u] = await Promise.all([
        cargarTabla<Costo>('costos_cosecha', '*', (q) => q.is('contratista_id', null).gte('fecha', desde).lte('fecha', hasta), 'fecha'),
        // las facturas de contratistas van por el mes de la cosecha, aunque se emitan después
        cargarTabla<Costo>('costos_cosecha', '*', (q) => q.not('contratista_id', 'is', null).gte('mes_cosecha', desde.slice(0, 7)).lte('mes_cosecha', hasta.slice(0, 7)), 'fecha'),
        supabase.rpc('costos_mano_obra', { p_desde: desde, p_hasta: hasta }),
        cargarTabla<any>('costos_cosecha', 'id,concepto,proveedor,proveedor_rut', (q) => q.is('contratista_id', null), 'id'),
      ]);
      if (r.error) throw new Error(r.error.message);
      if (t !== turno.current) return; // ya se eligió otro período
      setCostos([...otros, ...facturas]); setMo((r.data || []) as ManoObra[]); setUsados(u);
    } catch (e: any) { if (t === turno.current) { setError(e.message); setCostos([]); setMo([]); } }
    if (t === turno.current) setCargando(false);
  }
  useEffect(() => { cargar(); }, [desde, hasta]); // eslint-disable-line

  const r = useMemo(() => armarCostos(mo, costos), [mo, costos]);
  const conceptos = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of [...CONCEPTOS, ...usados.map((x) => x.concepto)]) if (!m.has(c.trim().toLowerCase())) m.set(c.trim().toLowerCase(), c.trim());
    return [...m.values()].sort((a, b) => a.localeCompare(b));
  }, [usados]);
  const proveedores = useMemo(() => {
    const m = new Map<string, { nombre: string; rut: string }>();
    for (const x of usados) if (x.proveedor && !m.get(x.proveedor.toLowerCase())?.rut) m.set(x.proveedor.toLowerCase(), { nombre: x.proveedor, rut: x.proveedor_rut || '' });
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [usados]);
  const rutDe = (id: string) => contratistas.filas.find((c) => c.id === id)?.rut || '';
  const periodo = mes ? nombreMes(mes) : `Temporada ${nombreTemporada(temporada)}`;

  async function verArchivo(ruta: string) {
    const v = window.open('', '_blank'); // se abre antes de esperar para que el teléfono no la bloquee
    const { data, error: e } = await supabase.storage.from('costos-documentos').createSignedUrl(ruta, 600);
    if (e || !data) { v?.close(); setError('No se pudo abrir el documento.'); return; }
    if (v) v.location.href = data.signedUrl; else location.href = data.signedUrl;
  }
  async function eliminar(c: Costo) {
    if (!confirm(`¿Eliminar ${c.concepto}, ${textoDoc(c)}, por ${pesos(Number(c.neto))}? No se puede deshacer.`)) return;
    const { data, error: e } = await supabase.from('costos_cosecha').delete().eq('id', c.id).select('id');
    if (e || !data?.length) { setError(e?.message || 'No se pudo eliminar.'); return; }
    if (c.archivo_path) await supabase.storage.from('costos-documentos').remove([c.archivo_path]);
    cargar();
  }
  const acciones = (c: Costo) => (
    <span className="acciones" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
      {c.archivo_path && <button className="chico" onClick={() => verArchivo(c.archivo_path!)} title="Ver documento" aria-label="Ver documento">📎</button>}
      {esAdmin && <button className="chico" onClick={() => setForm({ costo: c })}>Editar</button>}
      {esAdmin && <button className="chico peligro" onClick={() => eliminar(c)} title="Eliminar" aria-label="Eliminar">✕</button>}
    </span>
  );
  const hay = r.manoObra.length > 0 || r.otros.length > 0;

  return (
    <div className="costos">
      <div className="encabezado">
        <h1>Costos de cosecha</h1>
        <div className="acciones">
          <button disabled={!hay || cargando} onClick={() => excelCostos(r, { empresa: perfil?.empresa?.nombre || '', periodo, archivo: `Costos_cosecha_${mes || nombreTemporada(temporada)}` })}>⬇ Excel</button>
          {esAdmin && <button className="primario" onClick={() => setForm({})}>+ Agregar costo</button>}
        </div>
      </div>

      <div className="tarjeta fila">
        <div className="campo"><label htmlFor="f-temp">Temporada</label>
          <select id="f-temp" value={temporada} onChange={(e) => { setTemporada(Number(e.target.value)); setMes(''); }}>{TEMPORADAS.map((t) => <option key={t} value={t}>{nombreTemporada(t)}</option>)}</select></div>
        <div className="campo"><label htmlFor="f-mes">Mes</label>
          <select id="f-mes" value={mes} onChange={(e) => setMes(e.target.value)}><option value="">Toda la temporada</option>{meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</select></div>
      </div>

      {error && <div className="alerta error">{error}</div>}
      {cargando ? <p className="muted">Cargando…</p> : (
        <>
          <div className="kpis kpis-pago">
            <div className="kpi acento-7"><div className="v">{pesos(r.totManoObra)}</div><div className="l">Mano de obra contratistas</div></div>
            <div className="kpi acento-2"><div className="v">{pesos(r.totOtros)}</div><div className="l">Otros costos</div></div>
            <div className="kpi kpi-total"><div className="v">{pesos(r.total)}</div><div className="l">Costo total{r.kilos > 0 && <> · <b>${num(r.total / r.kilos)}</b> por kilo</>}</div></div>
          </div>
          <p className="muted" style={{ marginTop: 0 }}>Facturas a valor neto; boletas a valor total.{r.propio > 0 && <> No incluye {pesos(r.propio)} de cosecheros propios.</>}</p>

          <h2>Mano de obra de contratistas</h2>
          <div className="tabla-wrap">
            <table>
              <thead><tr><th>Mes</th><th>Contratista</th><th className="n">Envases</th><th className="n">Pago trabajadores</th><th className="n">Comisión</th><th className="n">Costo neto</th><th className="n">Diferencia</th><th>Factura</th></tr></thead>
              <tbody>
                {!r.manoObra.length && <tr><td colSpan={8} className="muted">Sin cosecha de contratistas en el período.</td></tr>}
                {r.manoObra.map((m) => (
                  <tr key={m.mes + m.contratista_id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{nombreMes(m.mes)}</td><td>{m.contratista}</td><td className="n">{num(m.envases)}</td>
                    <td className="n">{pesos(Number(m.pago_trabajadores))}</td><td className="n">{pesos(Number(m.comision))}</td><td className="n"><b>{pesos(Number(m.neto))}</b></td>
                    <td className="n">{!m.facturas.length ? '' : m.diferencia === 0 ? <span className="badge ok">Calza</span> : <span className="badge av">{m.diferencia > 0 ? '+' : ''}{pesos(m.diferencia)}</span>}</td>
                    <td>
                      {m.facturas.map((c) => <div key={c.id} style={{ display: 'flex', gap: '.5rem', alignItems: 'center', whiteSpace: 'nowrap', marginBottom: '.25rem' }}><span>{textoDoc(c)} · {pesos(Number(c.neto))}</span>{acciones(c)}</div>)}
                      {esAdmin && m.facturado < Number(m.neto) ? <button className="chico" onClick={() => setForm({ manoObra: { contratistaId: m.contratista_id, contratista: m.contratista || '', rut: rutDe(m.contratista_id), mes: m.mes, pendiente: Number(m.neto) - m.facturado } })}>+ Factura</button>
                        : !m.facturas.length && <span className="muted">Pendiente</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
              {r.manoObra.length > 1 && <tfoot><tr><td colSpan={2}>Total</td><td className="n">{num(r.manoObra.reduce((a, m) => a + Number(m.envases), 0))}</td><td className="n">{pesos(r.manoObra.reduce((a, m) => a + Number(m.pago_trabajadores), 0))}</td><td className="n">{pesos(r.manoObra.reduce((a, m) => a + Number(m.comision), 0))}</td><td className="n">{pesos(r.totManoObra)}</td><td colSpan={2}></td></tr></tfoot>}
            </table>
          </div>

          <h2>Otros costos</h2>
          <div className="tabla-wrap">
            <table>
              <thead><tr><th>Fecha</th><th>Concepto</th><th>Documento</th><th>Proveedor</th><th className="n">Costo</th><th className="n">IVA</th><th className="n">Total doc.</th><th></th></tr></thead>
              <tbody>
                {!r.otros.length && <tr><td colSpan={8} className="muted">Aún no hay otros costos en el período.{esAdmin && ' Usa + Agregar costo.'}</td></tr>}
                {r.otros.map((c) => (
                  <tr key={c.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fechaCL(c.fecha)}</td><td>{c.concepto}{c.observacion && <div className="muted">{c.observacion}</div>}</td><td>{textoDoc(c)}</td>
                    <td>{c.proveedor}{c.proveedor_rut && <div className="muted">{formatearRut(c.proveedor_rut)}</div>}</td>
                    <td className="n"><b>{pesos(Number(c.neto))}</b></td><td className="n">{Number(c.iva) ? pesos(Number(c.iva)) : ''}</td><td className="n">{pesos(Number(c.total))}</td><td>{acciones(c)}</td>
                  </tr>
                ))}
              </tbody>
              {r.otros.length > 1 && <tfoot><tr><td colSpan={4}>Total</td><td className="n">{pesos(r.totOtros)}</td><td className="n">{pesos(r.otros.reduce((a, c) => a + Number(c.iva), 0))}</td><td className="n">{pesos(r.otros.reduce((a, c) => a + Number(c.total), 0))}</td><td></td></tr></tfoot>}
            </table>
          </div>

          {r.porConcepto.length > 0 && (
            <>
              <h2>Resumen por concepto</h2>
              <div className="tabla-wrap">
                <table>
                  <thead><tr><th>Concepto</th><th className="n">Costo</th><th className="n">% del total</th></tr></thead>
                  <tbody>
                    {[{ concepto: 'Mano de obra contratistas', costo: r.totManoObra }, ...r.porConcepto].map((c, i) => (
                      <tr key={i}><td>{c.concepto}</td><td className="n">{pesos(c.costo)}</td><td className="n">{num((c.costo / r.total) * 100, 1)}%</td></tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td>Total</td><td className="n">{pesos(r.total)}</td><td className="n">100%</td></tr></tfoot>
                </table>
              </div>
            </>
          )}
        </>
      )}

      {form && perfil && <FormCosto empresaId={perfil.empresa_id} costo={form.costo} manoObra={form.manoObra} conceptos={conceptos} proveedores={proveedores}
        onCerrar={() => setForm(null)} onGuardado={() => { setForm(null); cargar(); }} />}
    </div>
  );
}
