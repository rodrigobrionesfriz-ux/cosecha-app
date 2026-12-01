'use client';
import { useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { exportarExcel, Guia, kilosExp } from '@/lib/guias/datos';
import { useBaseGuias } from '@/lib/guias/useBase';
import { fechaCL, num } from '@/lib/util';
import FormGuia from '@/components/guias/FormGuia';
import LoteArchivos from '@/components/guias/LoteArchivos';
import type { LecturaArchivo } from '@/lib/guias/archivo';

const inicioMes = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() - 1, 1).toLocaleDateString('sv-SE'); };

export default function Guias() {
  const { perfil } = useAuth();
  const b = useBaseGuias();
  const [desde, setDesde] = useState(inicioMes());
  const [hasta, setHasta] = useState(new Date().toLocaleDateString('sv-SE'));
  const [destino, setDestino] = useState('');
  const [buscar, setBuscar] = useState('');
  const [form, setForm] = useState<{ guia: Partial<Guia> | null; foto: boolean; lectura?: LecturaArchivo } | null>(null);
  const [lote, setLote] = useState<(LecturaArchivo | { error: string; nombre: string })[] | null>(null);
  const [leyendo, setLeyendo] = useState<{ p: number; t: string } | null>(null);
  const inputArch = useRef<HTMLInputElement>(null);

  async function subirArchivos(files: File[]) {
    if (!files.length) return;
    setLeyendo({ p: 0, t: 'Leyendo archivos…' });
    try {
      const { leerArchivosGuia } = await import('@/lib/guias/archivo');
      const r = await leerArchivosGuia(files, { destinos: b.destinos, choferes: b.choferes, variedades: b.variedades, rutEmisor: perfil?.empresa?.rut, destinosPorRut: b.destinosPorRut }, (p, t) => setLeyendo({ p, t }));
      // Una sola guía leída: directo al formulario
      if (r.length === 1 && !('error' in r[0])) setForm({ guia: null, foto: false, lectura: r[0] });
      else setLote(r);
    } finally { setLeyendo(null); }
  }

  // Si hay guías fuera del rango por defecto (p. ej. recién importadas), el filtro parte desde la primera
  const primera = b.guias[0]?.fecha;
  const desdeEf = primera && primera < desde && !b.guias.some((g) => g.fecha >= desde) ? primera : desde;

  const filas = useMemo(() => {
    const t = buscar.trim().toUpperCase();
    return b.guias
      .filter((g) => (t ? [g.folio, g.lote, g.chofer, g.patente, g.variedad, g.guia_hidrocooler].some((x) => String(x ?? '').toUpperCase().includes(t)) : g.fecha >= desdeEf && g.fecha <= hasta))
      .filter((g) => !destino || g.destino === destino)
      .sort((a, b2) => b2.fecha.localeCompare(a.fecha) || b2.folio - a.folio);
  }, [b.guias, buscar, desdeEf, hasta, destino]);

  const tot = filas.reduce((s, g) => ({ bins: s.bins + Number(g.bins), totes: s.totes + Number(g.totes), kilos: s.kilos + Number(g.kilos), exp: s.exp + (kilosExp(g) ?? 0), sinExp: s.sinExp + (g.kg_prom_exp == null ? 1 : 0) }), { bins: 0, totes: 0, kilos: 0, exp: 0, sinExp: 0 });
  const origenPropio = (perfil?.empresa?.nombre_corto || perfil?.empresa?.nombre || 'PROPIO').toUpperCase();

  return (
    <div>
      <div className="encabezado">
        <h1>Guías de despacho</h1>
        <div className="acciones">
          <button className="primario" onClick={() => setForm({ guia: null, foto: true })}>📷 Nueva guía con foto</button>
          <button onClick={() => inputArch.current?.click()} disabled={!!leyendo}>📄 Subir PDF o XML</button>
          <input ref={inputArch} type="file" accept=".pdf,.xml,application/pdf,text/xml,application/xml" multiple style={{ display: 'none' }}
            onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ''; subirArchivos(f); }} />
          <button onClick={() => setForm({ guia: null, foto: false })}>+ Ingreso manual</button>
          <button onClick={() => exportarExcel(`control_guias_${desdeEf}_${hasta}.xlsx`, filas, b.movs.filter((m) => m.fecha >= desdeEf && m.fecha <= hasta), b.extras.filter((f) => f.fecha >= desdeEf && f.fecha <= hasta), origenPropio)} disabled={!filas.length}>⬇ Excel</button>
        </div>
      </div>

      {b.error && <div className="alerta error">{b.error}</div>}
      {leyendo && <div className="tarjeta"><div className="muted">{leyendo.t}</div><progress max={100} value={leyendo.p} style={{ width: '100%' }} /></div>}
      {!b.cargando && !b.destinos.length && (
        <div className="alerta info">Para empezar, registra tus destinos y choferes en <a href="/guias/config/">Choferes y destinos</a>, o carga tu planilla actual en <a href="/guias/importar/">Importar Excel</a>.</div>
      )}

      <div className="fila filtros">
        <div className="campo"><label>Buscar</label><input type="search" placeholder="N° guía, lote, chofer, patente…" value={buscar} onChange={(e) => setBuscar(e.target.value)} /></div>
        <div className="campo"><label>Desde</label><input type="date" value={desdeEf} disabled={!!buscar.trim()} onChange={(e) => setDesde(e.target.value)} /></div>
        <div className="campo"><label>Hasta</label><input type="date" value={hasta} disabled={!!buscar.trim()} onChange={(e) => setHasta(e.target.value)} /></div>
        <div className="campo"><label>Destino</label>
          <select value={destino} onChange={(e) => setDestino(e.target.value)}>
            <option value="">Todos</option>
            {[...new Set([...b.destinos.map((d) => d.nombre), ...b.guias.map((g) => g.destino).filter(Boolean)])].map((d) => <option key={d as string} value={d as string}>{d}</option>)}
          </select>
        </div>
      </div>

      <div className="kpis">
        <div className="kpi"><div className="v">{num(filas.length)}</div><div className="l">Guías</div></div>
        <div className="kpi"><div className="v">{num(tot.bins)}</div><div className="l">Bins</div></div>
        <div className="kpi"><div className="v">{num(tot.totes)}</div><div className="l">Totes</div></div>
        <div className="kpi"><div className="v">{num(tot.kilos)}</div><div className="l">Kilos despachados</div></div>
        <div className="kpi"><div className="v">{num(tot.exp)}</div><div className="l">Kilos exportables{tot.sinExp ? ` (${tot.sinExp} sin informe)` : ''}</div></div>
      </div>

      <section className="tarjeta">
        <div className="tabla-wrap">
          <table>
            <thead>
              <tr><th>Fecha</th><th className="n">N° guía</th><th>Variedad</th><th>Destino</th><th>Lote</th><th className="n">Bins</th><th className="n">Totes</th>
                <th className="n">Kilos</th><th>Chofer</th><th>Patente</th><th className="n">Kg prom. exp.</th><th className="n">Kilos exp.</th><th></th></tr>
            </thead>
            <tbody>
              {b.cargando && <tr><td colSpan={13} className="muted">Cargando…</td></tr>}
              {!b.cargando && !filas.length && <tr><td colSpan={13} className="muted">No hay guías con estos filtros.</td></tr>}
              {filas.map((g) => (
                <tr key={g.id}>
                  <td>{fechaCL(g.fecha)}</td>
                  <td className="n"><b>{g.folio}</b>{g.origen_dato === 'foto' && <span title="Ingresada desde foto"> 📷</span>}{(g.origen_dato === 'pdf' || g.origen_dato === 'xml') && <span title={`Ingresada desde ${g.origen_dato.toUpperCase()}`}> 📄</span>}</td>
                  <td>{g.variedad}</td><td>{g.destino}</td><td>{g.lote}</td>
                  <td className="n">{num(g.bins)}</td><td className="n">{num(g.totes)}</td><td className="n">{num(g.kilos)}</td>
                  <td>{g.chofer}</td><td>{g.patente}</td>
                  <td className="n">{g.kg_prom_exp != null ? num(g.kg_prom_exp, 2) : <span className="badge av">Pendiente</span>}</td>
                  <td className="n">{kilosExp(g) != null ? num(kilosExp(g)!, 1) : '—'}</td>
                  <td><button className="chico" onClick={() => setForm({ guia: g, foto: false })}>Editar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {form && (
        <FormGuia guia={form.guia} conFoto={form.foto} lectura={form.lectura} destinosPorRut={b.destinosPorRut} destinos={b.destinos} choferes={b.choferes} variedades={b.variedades} guias={b.guias}
          onCerrar={() => setForm(null)} onGuardado={() => { setForm(null); b.recargar(); }} />
      )}
      {lote && (
        <LoteArchivos items={lote} destinos={b.destinos} choferes={b.choferes} variedades={b.variedades} guias={b.guias}
          onCerrar={() => setLote(null)} onCambio={() => b.recargar()} />
      )}
    </div>
  );
}
