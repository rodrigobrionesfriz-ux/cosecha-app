'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { cargarTabla, useTabla } from '@/lib/datos';
import type { Fila } from '@/lib/reportes';
import { descargarCSV, fechaCL, hoyISO, horaCorta, num } from '@/lib/util';
import EditarEntrega from '@/components/EditarEntrega';

type Registro = Fila & {
  equipo: string | null; bin_id: string | null; bin_codigo: string | null; bin_estado: string | null;
  etapa: 'cosechado' | 'acopio' | 'despachado'; lote: string | null;
};

const ETAPAS: Record<string, [string, string]> = {
  cosechado: ['Cosechado', 'ok'],
  acopio: ['En acopio', 'av'],
  despachado: ['Despachado', ''],
};

const BLOQUEO: Record<string, string> = {
  acopio: 'Su bin ya fue recibido en acopio. Para editarlo o eliminarlo, primero deshaz la recepción en acopio.',
  despachado: 'Su bin ya fue despachado. Primero quítalo del camión y deshaz su recepción en acopio.',
};

const COLS = 'id,fecha,leido_en,estado,huerto,cuartel,variedad,envase,calidad,contratista,cuadrilla,jefe,trabajador,rut,codigo_credencial,codigo_caja,cantidad,kilos_estimados,editada,motivo_anulacion,anulada_en,anulada_por_nombre,huerto_id,cuartel_id,envase_id,calidad_id,turno_id,contratista_id,trabajador_id,equipo,bin_id,bin_codigo,bin_estado,etapa,lote';

export default function Registros() {
  const { perfil } = useAuth();
  const esAdmin = perfil?.rol === 'admin';
  const huertos = useTabla<any>('huertos', 'id,nombre', 'orden');
  const contratistas = useTabla<any>('contratistas', 'id,nombre', 'nombre');
  const hoy = hoyISO();
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(hoy);
  const [huerto, setHuerto] = useState('');
  const [contratista, setContratista] = useState('');
  const [etapa, setEtapa] = useState('');
  const [conEliminados, setConEliminados] = useState(false);
  const [buscar, setBuscar] = useState('');
  const [filas, setFilas] = useState<Registro[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [accion, setAccion] = useState<{ fila: Registro; modo: 'editar' | 'anular' } | null>(null);
  const [aviso, setAviso] = useState('');
  const pedido = useRef(0);

  const termino = buscar.trim();
  const buscando = termino.length >= 3;

  async function cargar() {
    const n = ++pedido.current;
    setCargando(true); setError('');
    try {
      const l = await cargarTabla<Registro>('v_registros_cosecha', COLS, (q) => {
        let r = q;
        if (buscando) {
          // Búsqueda por bin o lote en todas las fechas
          const t = termino.replace(/[%,()]/g, '');
          r = r.or(`bin_codigo.ilike.%${t}%,codigo_caja.ilike.%${t}%,lote.ilike.%${t}%`);
        } else {
          r = r.gte('fecha', desde).lte('fecha', hasta);
        }
        if (huerto) r = r.eq('huerto_id', huerto);
        if (contratista) r = contratista === '-' ? r.is('contratista_id', null) : r.eq('contratista_id', contratista);
        if (etapa) r = r.eq('etapa', etapa);
        r = conEliminados ? r : r.neq('estado', 'X');
        return r;
      }, 'leido_en');
      if (n !== pedido.current) return;
      setFilas(l.reverse());
    } catch (e: any) {
      if (n === pedido.current) setError(e.message);
    } finally {
      if (n === pedido.current) setCargando(false);
    }
  }

  // Recarga automática al cambiar filtros; el buscador espera a que se deje de escribir
  useEffect(() => {
    if (!esAdmin) return;
    const t = setTimeout(cargar, termino ? 350 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esAdmin, desde, hasta, huerto, contratista, etapa, conEliminados, termino]);

  const vigentes = useMemo(() => (filas || []).filter((f) => f.estado !== 'X'), [filas]);
  const tot = useMemo(() => vigentes.reduce((t, f) => ({ c: t.c + Number(f.cantidad), k: t.k + Number(f.kilos_estimados) }), { c: 0, k: 0 }), [vigentes]);

  function exportar() {
    if (!filas) return;
    descargarCSV(`registros_cosecha_${buscando ? termino : `${desde}_${hasta}`}.csv`, filas.map((f) => ({
      Fecha: fechaCL(f.fecha), Hora: horaCorta(f.leido_en), Equipo: f.equipo ?? '', 'Jefe de cuadrilla': f.jefe ?? '',
      Huerto: f.huerto, Cuartel: f.cuartel, Variedad: f.variedad ?? '', Contratista: f.contratista ?? 'Directo',
      Trabajador: f.trabajador, RUT: f.rut, Envase: f.envase, Cantidad: Number(f.cantidad), Kilos: Number(f.kilos_estimados),
      Bin: f.bin_codigo ?? '', Lote: f.lote ?? f.codigo_caja ?? '', Etapa: ETAPAS[f.etapa]?.[0] ?? f.etapa,
      Estado: f.estado === 'X' ? 'Eliminado' : f.editada ? 'Editado' : 'Original',
    })));
  }

  if (!esAdmin) return <div className="alerta error">Este módulo es solo para administradores.</div>;

  return (
    <div>
      <div className="encabezado">
        <h1>Registros de cosecha</h1>
        <div className="acciones">
          <button onClick={cargar} disabled={cargando}>Actualizar</button>
          <button onClick={exportar} disabled={!filas?.length}>⬇ Excel (CSV)</button>
        </div>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        Todas las entregas registradas en campo. Solo se pueden editar o eliminar las que están en etapa <b>Cosechado</b>;
        cada cambio exige un motivo y queda en <a href="/admin/anulados/">Anulados y cambios</a>.
      </p>

      <div className="tarjeta">
        <div className="campo">
          <label>Buscar bin o lote</label>
          <input type="search" placeholder="Ej: BC-L-0100000112 o los últimos dígitos" value={buscar} onChange={(e) => setBuscar(e.target.value)} autoFocus />
          {termino && !buscando && <div className="muted" style={{ fontSize: '.8rem', marginTop: '.2rem' }}>Escribe al menos 3 caracteres.</div>}
          {buscando && <div className="muted" style={{ fontSize: '.8rem', marginTop: '.2rem' }}>Buscando en todas las fechas.</div>}
        </div>
        <div className="fila">
          <div className="campo"><label>Desde</label><input type="date" value={desde} disabled={buscando} onChange={(e) => setDesde(e.target.value)} /></div>
          <div className="campo"><label>Hasta</label><input type="date" value={hasta} disabled={buscando} onChange={(e) => setHasta(e.target.value)} /></div>
          <div className="campo">
            <label>Huerto</label>
            <select value={huerto} onChange={(e) => setHuerto(e.target.value)}>
              <option value="">Todos</option>
              {huertos.filas.map((h) => <option key={h.id} value={h.id}>{h.nombre}</option>)}
            </select>
          </div>
          <div className="campo">
            <label>Contratista</label>
            <select value={contratista} onChange={(e) => setContratista(e.target.value)}>
              <option value="">Todos</option>
              <option value="-">Directo (propios)</option>
              {contratistas.filas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          <div className="campo">
            <label>Etapa</label>
            <select value={etapa} onChange={(e) => setEtapa(e.target.value)}>
              <option value="">Todas</option>
              <option value="cosechado">Cosechado</option>
              <option value="acopio">En acopio</option>
              <option value="despachado">Despachado</option>
            </select>
          </div>
        </div>
        <label style={{ display: 'flex', gap: '.4rem', alignItems: 'center' }}>
          <input type="checkbox" checked={conEliminados} onChange={(e) => setConEliminados(e.target.checked)} /> Mostrar eliminados
        </label>
      </div>

      {aviso && <div className="alerta ok">{aviso}</div>}
      {error && <div className="alerta error">{error}</div>}
      {cargando && !filas && <p className="muted">Cargando…</p>}

      {filas && (
        <section className="tarjeta">
          <div className="encabezado" style={{ marginBottom: '.5rem' }}>
            <span className="muted">
              {cargando ? 'Actualizando… · ' : ''}<b>{num(vigentes.length)}</b> registros · <b>{num(tot.c, tot.c % 1 ? 1 : 0)}</b> envases · <b>{num(tot.k, 1)}</b> kg
              {conEliminados && filas.length > vigentes.length ? ` · ${filas.length - vigentes.length} eliminados` : ''}
            </span>
          </div>
          <div className="tabla-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th><th>Equipo</th><th>Jefe de cuadrilla</th><th>Huerto</th><th>Cuartel</th><th>Variedad</th>
                  <th>Contratista</th><th>Trabajador</th><th className="n">Cantidad</th><th className="n">Kilos</th><th>Bin / lote</th><th></th>
                </tr>
              </thead>
              <tbody>
                {!filas.length && <tr><td colSpan={12} className="muted">{buscando ? 'No hay registros con ese bin o lote.' : 'No hay registros con estos filtros.'}</td></tr>}
                {filas.map((f) => {
                  const eliminado = f.estado === 'X';
                  const bloqueado = f.etapa !== 'cosechado';
                  const [et, cls] = ETAPAS[f.etapa] ?? [f.etapa, ''];
                  return (
                    <tr key={f.id} className={eliminado ? 'fila-anulada' : ''}>
                      <td style={{ whiteSpace: 'nowrap' }}>{fechaCL(f.fecha)}<br /><span className="muted">{horaCorta(f.leido_en)}</span></td>
                      <td>{f.equipo || '—'}</td>
                      <td>{f.jefe || '—'}</td>
                      <td>{f.huerto}</td>
                      <td>{f.cuartel}</td>
                      <td>{f.variedad || '—'}</td>
                      <td>{f.contratista || 'Directo'}</td>
                      <td>{f.trabajador}</td>
                      <td className="n">{num(f.cantidad, Number(f.cantidad) % 1 ? 1 : 0)}<br /><span className="muted">{f.envase}</span></td>
                      <td className="n">{num(f.kilos_estimados, 1)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span className="mono">{f.bin_codigo || '—'}</span>
                        {(f.lote || f.codigo_caja) && <><br /><span className="muted mono">Lote {f.lote || f.codigo_caja}</span></>}
                        <br />
                        {eliminado ? <span className="badge err">Eliminado</span> : <span className={`badge ${cls}`}>{et}</span>}
                        {f.editada && !eliminado && <span className="badge" style={{ marginLeft: '.25rem' }}>Editado</span>}
                      </td>
                      <td>
                        {eliminado ? (
                          <span className="muted" style={{ fontSize: '.8rem' }}>{f.motivo_anulacion}</span>
                        ) : bloqueado ? (
                          <span className="muted" style={{ fontSize: '.8rem', display: 'block', maxWidth: '13rem' }}>🔒 {BLOQUEO[f.etapa]}</span>
                        ) : (
                          <span className="acciones" style={{ flexWrap: 'nowrap' }}>
                            <button className="chico" onClick={() => { setAviso(''); setAccion({ fila: f, modo: 'editar' }); }}>Editar</button>
                            <button className="chico peligro" onClick={() => { setAviso(''); setAccion({ fila: f, modo: 'anular' }); }}>Eliminar</button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {accion && (
        <EditarEntrega
          fila={accion.fila}
          modo={accion.modo}
          titulo={accion.modo === 'anular' ? 'Eliminar registro' : undefined}
          onCerrar={() => setAccion(null)}
          onListo={() => {
            setAviso(accion.modo === 'editar' ? 'Registro editado. El cambio quedó registrado con su motivo.' : 'Registro eliminado. Queda guardado en Anulados y cambios, desde donde se puede restaurar.');
            setAccion(null);
            cargar();
          }}
        />
      )}
    </div>
  );
}
