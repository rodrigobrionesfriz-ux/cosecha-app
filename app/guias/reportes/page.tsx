'use client';
import { useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { despachosPorDia, exportarExcel, fletes, kilosExportables, materiales } from '@/lib/guias/datos';
import { useBaseGuias } from '@/lib/guias/useBase';
import { fechaCL, num } from '@/lib/util';

type Tab = 'Despachos a packing' | 'Fletes' | 'Materiales' | 'Kilos exportables';
const TABS: Tab[] = ['Despachos a packing', 'Fletes', 'Materiales', 'Kilos exportables'];
const peso = (n: number) => `$${num(n)}`;

export default function Reportes() {
  const { perfil } = useAuth();
  const b = useBaseGuias();
  const [tab, setTab] = useState<Tab>('Despachos a packing');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [destino, setDestino] = useState('');
  const [transp, setTransp] = useState('');
  const origenPropio = (perfil?.empresa?.nombre_corto || perfil?.empresa?.nombre || 'PROPIO').toUpperCase();

  // Por defecto: todo lo registrado
  const d0 = desde || b.guias[0]?.fecha || '';
  const d1 = hasta || [...b.guias.map((g) => g.fecha), ...b.movs.map((m) => m.fecha)].sort().pop() || '';
  const enRango = (f: string) => (!d0 || f >= d0) && (!d1 || f <= d1);
  const guias = useMemo(() => b.guias.filter((g) => enRango(g.fecha) && (!destino || g.destino === destino)), [b.guias, d0, d1, destino]); // eslint-disable-line
  const movs = useMemo(() => b.movs.filter((m) => enRango(m.fecha)), [b.movs, d0, d1]); // eslint-disable-line
  const extras = useMemo(() => b.extras.filter((f) => enRango(f.fecha)), [b.extras, d0, d1]); // eslint-disable-line

  const dias = useMemo(() => despachosPorDia(guias), [guias]);
  const fl = useMemo(() => fletes(guias, extras), [guias, extras]);
  const flT = transp ? { ...fl, resumen: fl.resumen.filter((t) => t.transportista === transp), lineas: fl.lineas.filter((l) => l.transportista === transp) } : fl;
  const mat = useMemo(() => materiales(guias, movs, origenPropio), [guias, movs, origenPropio]);
  const ke = useMemo(() => kilosExportables(guias), [guias]);
  const destinos = [...new Set(b.guias.map((g) => g.destino).filter(Boolean))] as string[];

  return (
    <div>
      <div className="encabezado">
        <h1>Reportes</h1>
        <div className="acciones no-print">
          <button onClick={() => window.print()}>PDF</button>
          <button className="primario" disabled={!guias.length && !movs.length}
            onClick={() => exportarExcel(`control_guias_${d0}_${d1}.xlsx`, guias, movs, extras, origenPropio)}>⬇ Excel (todos los reportes)</button>
        </div>
      </div>
      <div className="tabs no-print">{TABS.map((t) => <button key={t} className={tab === t ? 'activo' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      <div className="fila filtros no-print">
        <div className="campo"><label>Desde</label><input type="date" value={d0} onChange={(e) => setDesde(e.target.value)} /></div>
        <div className="campo"><label>Hasta</label><input type="date" value={d1} onChange={(e) => setHasta(e.target.value)} /></div>
        <div className="campo"><label>Destino</label>
          <select value={destino} onChange={(e) => setDestino(e.target.value)}><option value="">Todos</option>{destinos.map((d) => <option key={d}>{d}</option>)}</select>
        </div>
        {tab === 'Fletes' && (
          <div className="campo"><label>Transportista</label>
            <select value={transp} onChange={(e) => setTransp(e.target.value)}><option value="">Todos</option>{fl.resumen.map((t) => <option key={t.transportista}>{t.transportista}</option>)}</select>
          </div>
        )}
      </div>
      {b.error && <div className="alerta error">{b.error}</div>}
      {b.cargando && <p className="muted">Cargando…</p>}

      {tab === 'Despachos a packing' && (
        <section className="tarjeta">
          <h3 style={{ marginTop: 0 }}>Resumen despachos a packing</h3>
          <div className="tabla-wrap"><table>
            <thead><tr><th>Fecha</th><th className="n">N° guía</th><th>Destino</th><th>Variedad</th><th className="n">Bins</th><th className="n">Totes</th><th className="n">Kilos</th><th className="n">Kg prom. exp.</th></tr></thead>
            <tbody>
              {dias.map((d) => [
                ...d.guias.map((g, i) => (
                  <tr key={g.id}><td>{i === 0 ? fechaCL(d.fecha) : ''}</td><td className="n">{g.folio}</td><td>{g.destino}</td><td>{g.variedad}</td>
                    <td className="n">{num(g.bins)}</td><td className="n">{num(g.totes)}</td><td className="n">{num(g.kilos)}</td><td className="n">{g.kg_prom_exp != null ? num(g.kg_prom_exp, 2) : '—'}</td></tr>
                )),
                <tr key={d.fecha + 't'} className="fila-total"><td colSpan={4}><b>Total {fechaCL(d.fecha)}</b></td><td className="n"><b>{num(d.bins)}</b></td><td className="n"><b>{num(d.totes)}</b></td>
                  <td className="n"><b>{num(d.kilos)}</b></td><td className="n"><b>{d.kgProm != null ? num(d.kgProm, 2) : '—'}</b></td></tr>,
              ])}
              <tr className="fila-total"><td colSpan={4}><b>Total general</b></td><td className="n"><b>{num(dias.reduce((s, d) => s + d.bins, 0))}</b></td><td className="n"><b>{num(dias.reduce((s, d) => s + d.totes, 0))}</b></td>
                <td className="n"><b>{num(dias.reduce((s, d) => s + d.kilos, 0))}</b></td>
                <td className="n"><b>{(() => { const c = guias.filter((g) => g.kg_prom_exp != null); return c.length ? num(c.reduce((s, g) => s + Number(g.kg_prom_exp), 0) / c.length, 2) : '—'; })()}</b></td></tr>
            </tbody>
          </table></div>
        </section>
      )}

      {tab === 'Fletes' && (
        <>
          <section className="tarjeta">
            <h3 style={{ marginTop: 0 }}>Fletes por transportista</h3>
            <div className="tabla-wrap"><table>
              <thead><tr><th>Transportista</th><th>Destino</th><th className="n">Guías</th><th className="n">Viajes</th><th className="n">Valor</th></tr></thead>
              <tbody>
                {flT.resumen.map((t) => [
                  ...[...t.destinos].map(([dest, d]) => (
                    <tr key={t.transportista + dest}><td>{t.transportista}</td><td>{dest}</td><td className="n">{d.guias || '—'}</td><td className="n">{num(d.viajes, d.viajes % 1 ? 1 : 0)}</td><td className="n">{peso(d.valor)}</td></tr>
                  )),
                  <tr key={t.transportista + 't'} className="fila-total"><td colSpan={3}><b>Total {t.transportista}</b></td><td className="n"><b>{num(t.viajes, t.viajes % 1 ? 1 : 0)}</b></td><td className="n"><b>{peso(t.valor)}</b></td></tr>,
                ])}
                <tr className="fila-total"><td colSpan={4}><b>Total neto</b></td><td className="n"><b>{peso(flT.resumen.reduce((s, t) => s + t.valor, 0))}</b></td></tr>
              </tbody>
            </table></div>
            {guias.some((g) => g.valor_flete == null) && <div className="alerta aviso">{guias.filter((g) => g.valor_flete == null).length} guías no tienen valor de flete: complétalo en cada guía o define el valor por defecto del destino.</div>}
          </section>
          <section className="tarjeta">
            <h3 style={{ marginTop: 0 }}>Detalle</h3>
            <div className="tabla-wrap"><table>
              <thead><tr><th>Fecha</th><th>Transportista</th><th>Tipo</th><th>N° guía</th><th>Destino</th><th>Detalle</th><th className="n">Viajes</th><th className="n">Valor</th></tr></thead>
              <tbody>{flT.lineas.map((l, i) => (
                <tr key={i}><td>{fechaCL(l.fecha)}</td><td>{l.transportista}</td><td>{l.tipo === 'Guía' ? 'Guía' : <span className="badge">Adicional</span>}</td><td>{l.guia}</td><td>{l.destino}</td><td>{l.descripcion}</td>
                  <td className="n">{l.tipo === 'Guía' ? num(l.viajes, l.viajes % 1 ? 1 : 0) : ''}</td><td className="n">{peso(l.valor)}</td></tr>
              ))}</tbody>
            </table></div>
          </section>
        </>
      )}

      {tab === 'Materiales' && (
        <>
          <section className="tarjeta">
            <h3 style={{ marginTop: 0 }}>Movimiento de materiales</h3>
            <div className="tabla-wrap"><table>
              <thead><tr><th>Material</th><th className="n">Entradas</th><th className="n">Salidas</th><th className="n">Saldo</th></tr></thead>
              <tbody>{mat.resumen.map((r) => (
                <tr key={r.material}><td>{r.material}</td><td className="n">{num(r.entrada)}</td><td className="n">{num(r.salida)}</td>
                  <td className="n"><b style={{ color: r.saldo < 0 ? 'var(--cereza)' : undefined }}>{num(r.saldo)}</b></td></tr>
              ))}</tbody>
            </table></div>
            <p className="muted" style={{ marginBottom: 0 }}>Las salidas de bins, totes y esponjas se calculan desde cada guía de despacho. Las entradas y otros movimientos se registran en <a href="/guias/materiales/">Materiales</a>. Un saldo negativo indica que salió más de lo que se registró como recibido.</p>
          </section>
          <section className="tarjeta">
            <h3 style={{ marginTop: 0 }}>Detalle de movimientos</h3>
            <div className="tabla-wrap"><table>
              <thead><tr><th>Fecha</th><th>Origen</th><th>N° guía</th><th>Material</th><th>Movimiento</th><th className="n">Cantidad</th></tr></thead>
              <tbody>{mat.lineas.map((l, i) => (
                <tr key={i}><td>{fechaCL(l.fecha)}</td><td>{l.origen}</td><td>{l.guia}</td><td>{l.material}</td>
                  <td><span className={`badge ${l.tipo === 'ENTRADA' ? 'ok' : 'av'}`}>{l.tipo === 'ENTRADA' ? 'Entrada' : 'Salida'}</span>{l.desdeGuia && <span className="muted"> · guía</span>}</td>
                  <td className="n">{num(l.cantidad)} {l.um !== 'UNID' ? l.um : ''}</td></tr>
              ))}</tbody>
            </table></div>
          </section>
        </>
      )}

      {tab === 'Kilos exportables' && (
        <>
          <div className="kpis">
            <div className="kpi"><div className="v">{num(ke.tot.kilos)}</div><div className="l">Kilos despachados</div></div>
            <div className="kpi"><div className="v">{num(ke.tot.kilosExp)}</div><div className="l">Kilos exportables</div></div>
            <div className="kpi"><div className="v">{ke.tot.kilosInformadas ? `${num((ke.tot.kilosExp / ke.tot.kilosInformadas) * 100, 1)}%` : '—'}</div><div className="l">Exportable sobre lo informado</div></div>
            <div className="kpi"><div className="v">{ke.tot.totesInformadas ? num(ke.tot.kilosExp / ke.tot.totesInformadas, 2) : '—'}</div><div className="l">Kg exp. por tote</div></div>
            <div className="kpi"><div className="v">{ke.tot.guias - ke.tot.informadas}</div><div className="l">Guías sin informe del packing</div></div>
          </div>
          <section className="tarjeta">
            <h3 style={{ marginTop: 0 }}>Por variedad</h3>
            <div className="tabla-wrap"><table>
              <thead><tr><th>Variedad</th><th className="n">Totes</th><th className="n">Kilos despachados</th><th className="n">Kilos exportables</th><th className="n">Kg exp. por tote</th></tr></thead>
              <tbody>{ke.porVariedad.map((v) => (
                <tr key={v.variedad}><td>{v.variedad}</td><td className="n">{num(v.totes)}</td><td className="n">{num(v.kilos)}</td><td className="n">{num(v.kilosExp)}</td><td className="n">{v.totesExp ? num(v.kilosExp / v.totesExp, 2) : '—'}</td></tr>
              ))}</tbody>
            </table></div>
          </section>
          <section className="tarjeta">
            <h3 style={{ marginTop: 0 }}>Por guía</h3>
            <div className="tabla-wrap"><table>
              <thead><tr><th>Fecha</th><th className="n">N° guía</th><th>Destino</th><th>Variedad</th><th className="n">Totes</th><th className="n">Kilos desp.</th><th className="n">Bins exp.</th><th className="n">Kg prom. exp.</th><th className="n">Kilos exp.</th><th className="n">% exp.</th></tr></thead>
              <tbody>{ke.lineas.map((g) => (
                <tr key={g.id}><td>{fechaCL(g.fecha)}</td><td className="n">{g.folio}</td><td>{g.destino}</td><td>{g.variedad}</td><td className="n">{num(g.totes)}</td><td className="n">{num(g.kilos)}</td>
                  <td className="n">{g.bins_exp != null ? num(g.bins_exp, 1) : '—'}</td><td className="n">{g.kg_prom_exp != null ? num(g.kg_prom_exp, 2) : <span className="badge av">Pendiente</span>}</td>
                  <td className="n">{g.kilos_exp != null ? num(g.kilos_exp, 1) : '—'}</td><td className="n">{g.pct != null ? `${num(g.pct * 100, 1)}%` : '—'}</td></tr>
              ))}</tbody>
            </table></div>
          </section>
        </>
      )}
    </div>
  );
}
