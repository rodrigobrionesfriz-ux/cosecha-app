'use client';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { cargarTabla, errorAmigable } from '@/lib/datos';
import { fechaCL, hoyISO, num } from '@/lib/util';

type Dia = { fecha: string; entregas: number; envases: number; contratistas: Set<string> };

/**
 * Al cambiar el contratista de un trabajador pregunta si el cambio rige desde hoy
 * o si también corrige días anteriores (marcando cuáles).
 */
export default function CambioContratista({ trabajador, nombre, anterior, nuevo, contratistas, onCerrar, onListo }: {
  trabajador: string; nombre: string;
  anterior: string | null; nuevo: string | null;
  contratistas: { id: string; nombre: string }[];
  onCerrar: () => void; onListo: (n: number) => void;
}) {
  const hoy = hoyISO();
  const nomC = (id: string | null) => (id ? contratistas.find((c) => c.id === id)?.nombre ?? 'Contratista' : 'Propio / interno');
  const [dias, setDias] = useState<Dia[] | null>(null);
  const [proformas, setProformas] = useState<any[]>([]);
  const [modo, setModo] = useState<'hoy' | 'anteriores'>('hoy');
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const filas = await cargarTabla<any>('entregas', 'fecha,cantidad,contratista_id',
          (q) => q.eq('trabajador_id', trabajador).neq('estado', 'B'), 'fecha');
        const m = new Map<string, Dia>();
        for (const f of filas) {
          const d = m.get(f.fecha) ?? { fecha: f.fecha, entregas: 0, envases: 0, contratistas: new Set<string>() };
          d.entregas++; d.envases += Number(f.cantidad) || 0; d.contratistas.add(f.contratista_id ?? '');
          m.set(f.fecha, d);
        }
        setDias([...m.values()].sort((a, b) => b.fecha.localeCompare(a.fecha)));
        const pf = await cargarTabla<any>('proformas', 'numero,mes,contratista_id,contratista', (q) => q.eq('estado', 'emitida'), 'numero');
        setProformas(pf);
      } catch (e: any) { setError(errorAmigable(e.message)); setDias([]); }
    })();
  }, [trabajador]);

  // Solo interesan los días cuyo contratista sea distinto al nuevo
  const porCambiar = useMemo(() => (dias ?? []).filter((d) => [...d.contratistas].some((c) => (c || null) !== nuevo)), [dias, nuevo]);
  const diaHoy = porCambiar.find((d) => d.fecha === hoy);
  const anteriores = porCambiar.filter((d) => d.fecha < hoy);
  const futuros = porCambiar.filter((d) => d.fecha > hoy); // no debería haber, pero por si acaso

  const fechasElegidas = useMemo(() => {
    const s = new Set<string>();
    if (diaHoy) s.add(hoy);
    futuros.forEach((d) => s.add(d.fecha));
    if (modo === 'anteriores') marcados.forEach((f) => s.add(f));
    return [...s];
  }, [modo, marcados, diaHoy, futuros, hoy]);

  const elegidos = porCambiar.filter((d) => fechasElegidas.includes(d.fecha));
  const totEntregas = elegidos.reduce((a, d) => a + d.entregas, 0);
  const totEnvases = elegidos.reduce((a, d) => a + d.envases, 0);

  // Proformas ya emitidas que quedarían desactualizadas (mes de un día marcado, contratista anterior o nuevo)
  const afectadas = useMemo(() => {
    const meses = new Set(elegidos.map((d) => d.fecha.slice(0, 7)));
    const ids = new Set<string>(); elegidos.forEach((d) => d.contratistas.forEach((c) => c && ids.add(c)));
    if (nuevo) ids.add(nuevo);
    return proformas.filter((p) => meses.has(p.mes) && p.contratista_id && ids.has(p.contratista_id));
  }, [elegidos, proformas, nuevo]);

  const toggle = (f: string) => { const s = new Set(marcados); s.has(f) ? s.delete(f) : s.add(f); setMarcados(s); };
  const todos = anteriores.length > 0 && anteriores.every((d) => marcados.has(d.fecha));

  async function confirmar() {
    if (modo === 'anteriores' && !marcados.size) { setError('Marca al menos un día anterior, o elige "Desde hoy".'); return; }
    setGuardando(true); setError('');
    const { data, error } = await supabase.rpc('cambiar_contratista_trabajador', {
      p_trabajador: trabajador, p_contratista: nuevo, p_fechas: fechasElegidas,
      p_motivo: `Cambio de contratista del trabajador: ${nomC(anterior)} → ${nomC(nuevo)}`,
    });
    setGuardando(false);
    if (error) { setError(errorAmigable(error.message)); return; }
    onListo(Number(data) || 0);
  }

  return (
    <div className="modal-fondo" onClick={onCerrar}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="encabezado" style={{ marginBottom: '.6rem' }}>
          <h2 style={{ margin: 0 }}>Cambio de contratista</h2>
          <button type="button" className="chico" onClick={onCerrar}>✕</button>
        </div>
        <p style={{ marginTop: 0 }}>
          <b>{nombre}</b> pasa de <b>{nomC(anterior)}</b> a <b>{nomC(nuevo)}</b>.
        </p>

        {dias === null ? <p className="muted">Revisando cosechas del trabajador…</p> : (
          <>
            {!porCambiar.length && (
              <div className="alerta info">No tiene cosechas registradas con otro contratista. El cambio rige para lo que se registre desde ahora.</div>
            )}

            {porCambiar.length > 0 && (
              <>
                <p className="muted" style={{ marginTop: 0 }}>¿Desde cuándo aplica el cambio?</p>
                <label className="check" style={{ display: 'flex', gap: '.5rem', marginBottom: '.5rem' }}>
                  <input type="radio" checked={modo === 'hoy'} onChange={() => setModo('hoy')} />
                  <span><b>Desde hoy ({fechaCL(hoy)})</b><br />
                    <span className="muted">
                      {diaHoy ? `Se cambian las ${diaHoy.entregas} entregas de hoy. ` : ''}Los días anteriores quedan con su contratista.
                    </span>
                  </span>
                </label>
                <label className="check" style={{ display: 'flex', gap: '.5rem', marginBottom: '.5rem', opacity: anteriores.length ? 1 : .5 }}>
                  <input type="radio" checked={modo === 'anteriores'} disabled={!anteriores.length} onChange={() => setModo('anteriores')} />
                  <span><b>Cambiar también días anteriores</b><br />
                    <span className="muted">{anteriores.length ? 'Marca los días que se deben corregir.' : 'No hay días anteriores con otro contratista.'}</span>
                  </span>
                </label>

                {modo === 'anteriores' && anteriores.length > 0 && (
                  <div className="tabla-wrap" style={{ maxHeight: '40vh', overflowY: 'auto', marginBottom: '.6rem' }}>
                    <table>
                      <thead>
                        <tr>
                          <th style={{ width: 30 }}><input type="checkbox" checked={todos} onChange={() => setMarcados(todos ? new Set() : new Set(anteriores.map((d) => d.fecha)))} /></th>
                          <th>Día</th><th>Contratista registrado</th><th style={{ textAlign: 'right' }}>Envases</th>
                        </tr>
                      </thead>
                      <tbody>
                        {anteriores.map((d) => (
                          <tr key={d.fecha} onClick={() => toggle(d.fecha)} style={{ cursor: 'pointer' }}>
                            <td><input type="checkbox" checked={marcados.has(d.fecha)} onChange={() => toggle(d.fecha)} onClick={(e) => e.stopPropagation()} /></td>
                            <td>{fechaCL(d.fecha)}</td>
                            <td>{[...d.contratistas].map((c) => nomC(c || null)).join(', ')}</td>
                            <td style={{ textAlign: 'right' }}>{num(d.envases, d.envases % 1 ? 1 : 0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {totEntregas > 0 && (
                  <div className="alerta info">
                    Se cambiarán <b>{totEntregas}</b> entregas ({num(totEnvases, totEnvases % 1 ? 1 : 0)} envases) de {elegidos.length} día{elegidos.length === 1 ? '' : 's'} a <b>{nomC(nuevo)}</b>. Cada cambio queda en Anulados y cambios.
                  </div>
                )}
                {afectadas.length > 0 && (
                  <div className="alerta aviso">
                    Ojo: hay proformas emitidas de esos meses que no se actualizan solas ({afectadas.map((p) => `N° ${String(p.numero).padStart(6, '0')} ${p.contratista} ${p.mes}`).join('; ')}). Anúlalas y vuelve a generarlas.
                  </div>
                )}
              </>
            )}
          </>
        )}

        {error && <div className="alerta error">{error}</div>}
        <div className="acciones">
          <button type="button" className="primario" onClick={confirmar} disabled={guardando || dias === null}>{guardando ? 'Guardando…' : 'Confirmar cambio'}</button>
          <button type="button" onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}
