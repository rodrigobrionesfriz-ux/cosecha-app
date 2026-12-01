'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

/** Carga una tabla completa (paginando) con filtros opcionales */
export async function cargarTabla<T = any>(tabla: string, select = '*', filtro?: (q: any) => any, orden?: string): Promise<T[]> {
  const paso = 1000;
  // Desempate por id: con varias filas en el mismo instante (p. ej. cosecha importada), ordenar solo
  // por la columna pedida hace que la paginación repita o salte filas.
  const conId = select === '*' || /(^|,)\s*id\s*(,|$)/.test(select);
  const pagina = (d: number, contar = false) => {
    let q: any = supabase.from(tabla).select(select, contar ? { count: 'exact' } : undefined).range(d, d + paso - 1);
    if (filtro) q = filtro(q);
    if (orden) { q = q.order(orden); if (conId && orden !== 'id') q = q.order('id'); }
    return q;
  };
  const { data, error, count } = await pagina(0, true);
  if (error) throw new Error(error.message);
  const out: T[] = [...((data || []) as T[])];
  const total = count ?? out.length;
  if (out.length < paso || total <= paso) return out;
  // Resto de las páginas en paralelo (4 a la vez), manteniendo el orden
  const inicios: number[] = [];
  for (let d = paso; d < total; d += paso) inicios.push(d);
  const partes: T[][] = new Array(inicios.length);
  let sig = 0;
  async function trabajador() {
    while (sig < inicios.length) {
      const i = sig++;
      const r = await pagina(inicios[i]);
      if (r.error) throw new Error(r.error.message);
      partes[i] = (r.data || []) as T[];
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, inicios.length) }, trabajador));
  for (const p of partes) out.push(...p);
  return out;
}

export function useTabla<T = any>(tabla: string, select = '*', orden?: string, filtro?: (q: any) => any) {
  const [filas, setFilas] = useState<T[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const recargar = useCallback(async () => {
    setCargando(true);
    try { setFilas(await cargarTabla<T>(tabla, select, filtro, orden)); setError(''); }
    catch (e: any) { setError(e.message); }
    setCargando(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabla, select, orden]);
  useEffect(() => { recargar(); }, [recargar]);
  return { filas, cargando, error, recargar, setFilas };
}

export function errorAmigable(msg: string): string {
  if (/duplicate key|unique/i.test(msg)) return 'Ya existe un registro con ese nombre o código.';
  if (/foreign key/i.test(msg)) return 'No se puede eliminar: está siendo usado en otros registros. Desactívalo en su lugar.';
  if (/row-level security/i.test(msg)) return 'No tienes permiso para esta acción.';
  return msg;
}
