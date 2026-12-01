'use client';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { cargarTabla } from '@/lib/datos';
import { ImportExcel, leerExcelControl } from '@/lib/guias/datos';
import { fechaCL, num } from '@/lib/util';

export default function Importar() {
  const { perfil } = useAuth();
  const [lect, setLect] = useState<ImportExcel | null>(null);
  const [archivo, setArchivo] = useState('');
  const [error, setError] = useState('');
  const [estado, setEstado] = useState('');
  const [listo, setListo] = useState<string[] | null>(null);
  const [actualizar, setActualizar] = useState(false);

  async function leer(f: File) {
    setError(''); setLect(null); setListo(null); setArchivo(f.name);
    try { setLect(await leerExcelControl(f)); } catch (e: any) { setError(e.message); }
  }

  async function importar() {
    if (!lect || !perfil) return;
    setError(''); setListo(null);
    const emp = perfil.empresa_id;
    const res: string[] = [];
    try {
      // Destinos: los de la hoja Base, con el valor de flete más usado
      setEstado('Destinos…');
      const destinos = new Map<string, number[]>();
      for (const g of lect.guias) if (g.destino) {
        const v = lect.fletesGuia.get(g.folio!)?.valor;
        destinos.set(g.destino, [...(destinos.get(g.destino) || []), ...(v ? [v] : [])]);
      }
      const modo = (l: number[]) => { const c = new Map<number, number>(); l.forEach((v) => c.set(v, (c.get(v) || 0) + 1)); return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; };
      const r1 = await supabase.from('gd_destinos').upsert([...destinos].map(([nombre, vs]) => ({ empresa_id: emp, nombre, alias: [nombre], valor_flete: modo(vs) })), { onConflict: 'empresa_id,nombre', ignoreDuplicates: true });
      if (r1.error) throw new Error(`Destinos: ${r1.error.message}`);
      res.push(`${destinos.size} destinos`);

      setEstado('Choferes…');
      const r2 = await supabase.from('gd_choferes').upsert(lect.choferes.map((c) => ({ empresa_id: emp, ...c })), { onConflict: 'empresa_id,rut', ignoreDuplicates: true });
      if (r2.error) throw new Error(`Choferes: ${r2.error.message}`);
      res.push(`${lect.choferes.length} choferes`);

      setEstado('Guías…');
      const existentes = new Set((await cargarTabla<any>('gd_guias', 'folio')).map((g) => g.folio));
      const filas = lect.guias.map((g) => ({ empresa_id: emp, ...g, valor_flete: lect.fletesGuia.get(g.folio!)?.valor ?? null }));
      const nuevas = actualizar ? filas : filas.filter((g) => !existentes.has(g.folio));
      for (let i = 0; i < nuevas.length; i += 200) {
        const r = await supabase.from('gd_guias').upsert(nuevas.slice(i, i + 200), { onConflict: 'empresa_id,folio' });
        if (r.error) throw new Error(`Guías: ${r.error.message}`);
      }
      res.push(`${nuevas.length} guías ${actualizar ? 'importadas o actualizadas' : 'nuevas'}${!actualizar && filas.length > nuevas.length ? ` (${filas.length - nuevas.length} ya estaban)` : ''}`);

      // Materiales y fletes adicionales: se omiten los que ya están cargados (misma fecha, guía, material/valor y cantidad)
      setEstado('Materiales…');
      const mExist = new Set((await cargarTabla<any>('gd_materiales', 'fecha,guia,material,tipo,cantidad')).map((m) => `${m.fecha}|${m.guia}|${m.material}|${m.tipo}|${Number(m.cantidad)}`));
      const mNuevos = lect.movimientos.filter((m) => !mExist.has(`${m.fecha}|${m.guia}|${m.material}|${m.tipo}|${Number(m.cantidad)}`)).map((m) => ({ empresa_id: emp, ...m }));
      for (let i = 0; i < mNuevos.length; i += 200) {
        const r = await supabase.from('gd_materiales').insert(mNuevos.slice(i, i + 200));
        if (r.error) throw new Error(`Materiales: ${r.error.message}`);
      }
      res.push(`${mNuevos.length} movimientos de materiales`);

      setEstado('Fletes…');
      const fExist = new Set((await cargarTabla<any>('gd_fletes', 'fecha,guia,valor,origen')).map((f) => `${f.fecha}|${f.guia}|${Number(f.valor)}|${f.origen}`));
      const fNuevos = lect.fletesExtra.filter((f) => !fExist.has(`${f.fecha}|${f.guia}|${Number(f.valor)}|${f.origen}`)).map((f) => ({ empresa_id: emp, ...f }));
      if (fNuevos.length) {
        const r = await supabase.from('gd_fletes').insert(fNuevos);
        if (r.error) throw new Error(`Fletes: ${r.error.message}`);
      }
      res.push(`${fNuevos.length} fletes adicionales`);
      setListo(res);
    } catch (e: any) {
      setError(`${e.message}. Lo ya cargado se mantiene; puedes volver a importar el mismo archivo sin duplicar.`);
    }
    setEstado('');
  }

  const fechas = lect?.guias.map((g) => g.fecha!).sort() ?? [];
  return (
    <div>
      <h1>Importar Excel</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Carga tu planilla <b>CONTROL_GUIAS_DESPACHO.xlsx</b>: se leen las hojas Base (guías), Materiales, Param (choferes) y las tablas de valores de fletes.
        Las salidas de bins, totes y esponjas de cada guía no se copian desde Materiales porque la app las calcula desde la guía.
      </p>
      <section className="tarjeta">
        <div className="campo"><label>Archivo Excel</label><input type="file" accept=".xlsx,.xlsm" onChange={(e) => e.target.files?.[0] && leer(e.target.files[0])} /></div>
      </section>
      {error && <div className="alerta error">{error}</div>}
      {lect && (
        <section className="tarjeta">
          <h3 style={{ marginTop: 0 }}>{archivo}</h3>
          <ul>
            <li><b>{num(lect.guias.length)}</b> guías{fechas.length ? `, del ${fechaCL(fechas[0])} al ${fechaCL(fechas[fechas.length - 1])}` : ''}</li>
            <li><b>{num(lect.fletesGuia.size)}</b> guías con valor de flete, y <b>{lect.fletesExtra.length}</b> fletes adicionales</li>
            <li><b>{num(lect.movimientos.length)}</b> movimientos de materiales ({num(lect.omitidosMateriales)} salidas que la app calcula desde las guías)</li>
            <li><b>{lect.choferes.length}</b> choferes</li>
          </ul>
          <label className="check"><input type="checkbox" checked={actualizar} onChange={(e) => setActualizar(e.target.checked)} /> Actualizar las guías que ya existen con los datos del Excel</label>
          <div className="acciones" style={{ marginTop: '.6rem' }}>
            <button className="primario" disabled={!!estado} onClick={importar}>{estado ? `Importando ${estado}` : 'Importar'}</button>
          </div>
          {listo && <div className="alerta ok">Listo: {listo.join(', ')}. Revisa las <a href="/guias/">guías</a> y los <a href="/guias/reportes/">reportes</a>.</div>}
        </section>
      )}
    </div>
  );
}
