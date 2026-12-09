'use client';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { cargarTabla, errorAmigable, useTabla } from '@/lib/datos';
import { num } from '@/lib/util';

type Grupo = { clave: string; variedad_id: string; envase_id: string; variedad: string; envase: string; envases: number; original: number; actual: number };
type Ajuste = { variedad_id: string; envase_id: string; kg_por_envase: number; kilos_packing: number | null };
type Edicion = { kilos: string; kg: string; desde: 'kilos' | 'kg' };

const aNum = (t: string) => Number(String(t).replace(/\./g, '').replace(',', '.').trim());
const kg1 = (n: number) => num(n, 1);

/**
 * Kilos reales por envase (packing), por día y variedad. Al guardar se reemplazan los kilos de todas las entregas
 * de ese día, variedad y envase (también las importadas desde HubCrop) y el informe, el dashboard y los reportes cuadran
 * con lo recibido en packing. Los kilos originales quedan guardados para poder deshacer.
 */
export default function KilosPorEnvase({ fecha, puedeEditar, onGuardado, onNota }: {
  fecha: string; puedeEditar: boolean; onGuardado: () => void; onNota: (nota: string) => void;
}) {
  const variedades = useTabla<any>('variedades', 'id,nombre', 'nombre');
  const envases = useTabla<any>('envases', 'id,nombre', 'nombre');
  const [filas, setFilas] = useState<any[]>([]);
  const [ajustes, setAjustes] = useState<Ajuste[]>([]);
  const [ed, setEd] = useState<Record<string, Edicion>>({});
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ t: 'ok' | 'error'; m: string } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [f, a] = await Promise.all([
          cargarTabla<any>('entregas', 'id,variedad_id,envase_id,cantidad,kilos_estimados,kilos_previos', (q) => q.eq('fecha', fecha).eq('estado', 'A')),
          cargarTabla<Ajuste>('kilos_envase_dia', 'variedad_id,envase_id,kg_por_envase,kilos_packing', (q) => q.eq('fecha', fecha)),
        ]);
        if (!vivo) return;
        setFilas(f); setAjustes(a); setEd({});
      } catch (e: any) { if (vivo) setMsg({ t: 'error', m: e.message }); }
    })();
    return () => { vivo = false; };
  }, [fecha, version]);

  const nomV = useMemo(() => Object.fromEntries(variedades.filas.map((v) => [v.id, v.nombre])), [variedades.filas]);
  const nomE = useMemo(() => Object.fromEntries(envases.filas.map((v) => [v.id, v.nombre])), [envases.filas]);
  const grupos = useMemo(() => {
    const m = new Map<string, Grupo>();
    for (const f of filas) {
      if (!f.variedad_id) continue;
      const k = f.variedad_id + '|' + f.envase_id;
      const g = m.get(k) || { clave: k, variedad_id: f.variedad_id, envase_id: f.envase_id, variedad: nomV[f.variedad_id] ?? '—', envase: nomE[f.envase_id] ?? '—', envases: 0, original: 0, actual: 0 };
      g.envases += Number(f.cantidad); g.actual += Number(f.kilos_estimados);
      g.original += Number(f.kilos_previos ?? f.kilos_estimados);
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => a.variedad.localeCompare(b.variedad) || a.envase.localeCompare(b.envase));
  }, [filas, nomV, nomE]);
  const ajusteDe = (g: Grupo) => ajustes.find((a) => a.variedad_id === g.variedad_id && a.envase_id === g.envase_id);

  // Nota para el encabezado de los informes
  useEffect(() => {
    const con = grupos.filter(ajusteDe);
    onNota(con.length
      ? 'Kilos ajustados a packing: ' + grupos.map((g) => {
        const a = ajusteDe(g);
        return a ? `${g.variedad} ${num(Number(a.kg_por_envase), 2)} kg/${g.envase.toLowerCase()}` : `${g.variedad} estimado`;
      }).join(' · ')
      : '');
  }, [grupos, ajustes]); // eslint-disable-line

  function editar(g: Grupo, campo: 'kilos' | 'kg', valor: string) {
    const v = aNum(valor);
    const otro = isNaN(v) || valor.trim() === '' || !g.envases ? '' : campo === 'kilos' ? (v / g.envases).toFixed(4).replace('.', ',') : num(v * g.envases, 1);
    setEd({ ...ed, [g.clave]: campo === 'kilos' ? { kilos: valor, kg: otro, desde: 'kilos' } : { kg: valor, kilos: otro, desde: 'kg' } });
  }
  const cambiados = grupos.filter((g) => ed[g.clave]);

  async function guardar() {
    setOcupado(true); setMsg(null);
    try {
      let n = 0;
      for (const g of cambiados) {
        const e = ed[g.clave];
        const vacio = e.kilos.trim() === '' && e.kg.trim() === '';
        let kgEnv: number | null = null, kilosPack: number | null = null;
        if (!vacio) {
          if (e.desde === 'kilos') { kilosPack = aNum(e.kilos); kgEnv = g.envases ? kilosPack / g.envases : NaN; }
          else kgEnv = aNum(e.kg);
          if (kgEnv == null || isNaN(kgEnv) || kgEnv <= 0 || kgEnv >= 1000) throw new Error(`Kilos no válidos para ${g.variedad} (${g.envase}).`);
        }
        if (vacio && !ajusteDe(g)) continue;
        const { data, error } = await supabase.rpc('guardar_kilos_envase', {
          p_fecha: fecha, p_variedad: g.variedad_id, p_envase: g.envase_id,
          p_kg: kgEnv == null ? null : Math.round(kgEnv * 1e6) / 1e6, p_kilos_packing: kilosPack,
        });
        if (error) throw new Error(errorAmigable(error.message));
        n += Number(data) || 0;
      }
      setMsg({ t: 'ok', m: `Kilos actualizados en ${num(n)} entrega(s). El informe, el dashboard y los reportes ya usan estos kilos.` });
      setVersion((v) => v + 1); onGuardado();
    } catch (e: any) { setMsg({ t: 'error', m: e.message }); }
    setOcupado(false);
  }
  async function quitar(g: Grupo) {
    if (!confirm(`¿Quitar el ajuste de ${g.variedad} (${g.envase}) y volver a los kilos originales?`)) return;
    setOcupado(true); setMsg(null);
    const { error } = await supabase.rpc('guardar_kilos_envase', { p_fecha: fecha, p_variedad: g.variedad_id, p_envase: g.envase_id, p_kg: null, p_kilos_packing: null });
    if (error) setMsg({ t: 'error', m: errorAmigable(error.message) });
    else { setMsg({ t: 'ok', m: `Se volvió a los kilos originales de ${g.variedad}.` }); setVersion((v) => v + 1); onGuardado(); }
    setOcupado(false);
  }

  if (!grupos.length) return null;
  return (
    <section className="tarjeta">
      <h3 style={{ marginTop: 0 }}>Kilos reales por envase (packing)</h3>
      <p className="muted" style={{ marginTop: 0, fontSize: '.88rem' }}>
        Ingresa los kilos que recibió el packing para cada variedad del día, o directamente los kilos por envase. Se reemplazan los kilos de
        todas las entregas de ese día y variedad (de todos los huertos, incluidas las importadas desde HubCrop) y las que se importen después
        los toman solos. El pago no cambia, porque se paga por envase. Los kilos originales quedan guardados: con «Quitar» se vuelve a ellos.
      </p>
      <div className="tabla-wrap">
        <table>
          <thead><tr>
            <th>Variedad</th><th>Envase</th><th className="n">Envases</th><th className="n">Kilos originales</th><th className="n">Kg/envase orig.</th>
            <th className="n">Kilos packing</th><th className="n">Kg por envase</th><th className="n">Kilos en informes</th><th></th>
          </tr></thead>
          <tbody>
            {grupos.map((g) => {
              const a = ajusteDe(g), e = ed[g.clave];
              const kilosTxt = e ? e.kilos : a?.kilos_packing != null ? num(Number(a.kilos_packing), 1) : '';
              const kgTxt = e ? e.kg : a ? String(Number(a.kg_por_envase)).replace('.', ',') : '';
              const nuevo = e ? (e.desde === 'kilos' ? aNum(e.kilos) : aNum(e.kg) * g.envases) : g.actual;
              return (
                <tr key={g.clave}>
                  <td>{g.variedad}{a && <> <span className="badge ok">ajustado</span></>}</td>
                  <td>{g.envase}</td>
                  <td className="n">{num(g.envases)}</td>
                  <td className="n">{kg1(g.original)}</td>
                  <td className="n">{g.envases ? num(g.original / g.envases, 2) : '—'}</td>
                  <td className="n">{puedeEditar ? <input className="input-packing" inputMode="decimal" placeholder="—" value={kilosTxt} onChange={(ev) => editar(g, 'kilos', ev.target.value)} /> : (kilosTxt || '—')}</td>
                  <td className="n">{puedeEditar ? <input className="input-packing" inputMode="decimal" placeholder="—" value={kgTxt} onChange={(ev) => editar(g, 'kg', ev.target.value)} /> : (kgTxt || '—')}</td>
                  <td className="n"><b>{isNaN(nuevo) ? '—' : kg1(nuevo)}</b></td>
                  <td className="n">{puedeEditar && a && <button className="chico" onClick={() => quitar(g)} disabled={ocupado}>Quitar</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {msg && <div className={`alerta ${msg.t}`} style={{ marginTop: '.6rem' }}>{msg.m}</div>}
      {puedeEditar && (
        <div className="acciones" style={{ marginTop: '.7rem' }}>
          <button className="primario" onClick={guardar} disabled={ocupado || !cambiados.length}>{ocupado ? 'Guardando…' : 'Guardar kilos reales'}</button>
          {cambiados.length > 0 && <span className="muted" style={{ fontSize: '.85rem' }}>Hay cambios sin guardar</span>}
        </div>
      )}
    </section>
  );
}
