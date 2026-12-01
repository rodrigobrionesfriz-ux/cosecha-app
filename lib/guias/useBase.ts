'use client';
import { useCallback, useEffect, useState } from 'react';
import { cargarTabla } from '@/lib/datos';
import type { Flete, Guia, Movimiento } from './datos';

const VARIEDADES_BASE = ['REGINA', 'KORDIA', 'SKEENA', 'LAPINS', 'SANTINA', 'SWEETHEART', 'BING', 'ROYAL DAWN', 'SYMPHONY', 'STACCATO', 'RAINIER', 'SWEET ARYANA', 'NIMBA'];

/** Datos de la app de guías: guías, destinos, choferes, movimientos de materiales y fletes adicionales */
export function useBaseGuias() {
  const [guias, setGuias] = useState<Guia[]>([]);
  const [destinos, setDestinos] = useState<any[]>([]);
  const [choferes, setChoferes] = useState<any[]>([]);
  const [movs, setMovs] = useState<Movimiento[]>([]);
  const [extras, setExtras] = useState<Flete[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const recargar = useCallback(async () => {
    setCargando(true);
    try {
      const [g, d, c, m, f] = await Promise.all([
        cargarTabla<Guia>('gd_guias', '*', undefined, 'fecha'),
        cargarTabla<any>('gd_destinos', '*', undefined, 'nombre'),
        cargarTabla<any>('gd_choferes', '*', undefined, 'chofer'),
        cargarTabla<Movimiento>('gd_materiales', '*', undefined, 'fecha'),
        cargarTabla<Flete>('gd_fletes', '*', undefined, 'fecha'),
      ]);
      setGuias(g); setDestinos(d); setChoferes(c); setMovs(m); setExtras(f); setError('');
    } catch (e: any) { setError(e.message); }
    setCargando(false);
  }, []);
  useEffect(() => { recargar(); }, [recargar]);
  const variedades = [...new Set([...VARIEDADES_BASE, ...guias.map((g) => (g.variedad || '').toUpperCase()).filter(Boolean)])].sort();
  // RUT del receptor → destino, según las guías ya registradas (la más reciente manda)
  const destinosPorRut: Record<string, string> = {};
  for (const g of guias) if (g.receptor_rut && g.destino) destinosPorRut[g.receptor_rut.toUpperCase().replace(/[^0-9K]/g, '')] = g.destino;
  return { guias, destinos, choferes, movs, extras, variedades, destinosPorRut, cargando, error, recargar };
}
