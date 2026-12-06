'use client';
import { useEffect, useState } from 'react';

export type Tema = 'qsecha' | 'fiori';
const CLAVE = 'qsecha.tema';
const COLOR_BARRA: Record<Tema, string> = { qsecha: '#1f4a27', fiori: '#354a5f' };

export function aplicarTema(t: Tema) {
  if (t === 'fiori') document.documentElement.dataset.tema = 'fiori';
  else delete document.documentElement.dataset.tema;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLOR_BARRA[t]);
}

/** Paleta de colores de la app, guardada en este equipo */
export default function SelectorTema() {
  const [tema, setTema] = useState<Tema>('qsecha');
  useEffect(() => { try { setTema((localStorage.getItem(CLAVE) as Tema) || 'qsecha'); } catch { /* sin almacenamiento */ } }, []);
  function cambiar(t: Tema) {
    setTema(t); aplicarTema(t);
    try { localStorage.setItem(CLAVE, t); } catch { /* sin almacenamiento */ }
  }
  return (
    <div className="selector-tema">
      <label>Paleta de colores</label>
      <select value={tema} onChange={(e) => cambiar(e.target.value as Tema)}>
        <option value="qsecha">QSecha (cereza y hoja)</option>
        <option value="fiori">SAP Fiori (azul)</option>
      </select>
    </div>
  );
}
