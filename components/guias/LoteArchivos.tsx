'use client';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import type { Guia } from '@/lib/guias/datos';
import type { LecturaArchivo } from '@/lib/guias/archivo';
import { guardarGuia, guiaDesdeLectura } from '@/lib/guias/guardar';
import { fechaCL, num } from '@/lib/util';
import FormGuia from './FormGuia';

type Item = LecturaArchivo | { error: string; nombre: string };
type Props = {
  items: Item[]; destinos: any[]; choferes: any[]; variedades: string[]; guias: Guia[];
  onCerrar: () => void; onCambio: () => void;
};

/** Revisión de las guías leídas desde PDF o XML: se guardan de una vez las que no tienen observaciones y se revisan las demás */
export default function LoteArchivos({ items, destinos, choferes, variedades, guias, onCerrar, onCambio }: Props) {
  const { perfil } = useAuth();
  const [guardadas, setGuardadas] = useState<Record<number, string>>({}); // índice → folio guardado
  const [errores, setErrores] = useState<Record<number, string>>({});
  const [revisando, setRevisando] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [locales, setLocales] = useState<Guia[]>(guias);

  const lecturas = items.map((it, i) => ({ it, i })).filter((x): x is { it: LecturaArchivo; i: number } => !('error' in x.it));
  const yaExiste = (l: LecturaArchivo) => !!l.campos.folio && locales.some((g) => g.folio === l.campos.folio);
  const estado = (l: LecturaArchivo, i: number) => {
    if (guardadas[i]) return { t: 'Guardada', c: 'ok' };
    if (errores[i]) return { t: errores[i], c: 'err' };
    if (yaExiste(l)) return { t: 'Ya registrada', c: '' };
    if (l.dudosos.length || l.avisos.length) return { t: 'Revisar', c: 'av' };
    return { t: 'Lista', c: 'ok' };
  };
  const listas = lecturas.filter(({ it, i }) => !guardadas[i] && !errores[i] && !yaExiste(it) && !it.dudosos.length && !it.avisos.length);

  async function guardarListas() {
    setOcupado(true);
    let actuales = [...locales];
    for (const { it, i } of listas) {
      const g = { ...guiaDesdeLectura(it.campos, { viajes: 1 }, actuales, destinos), receptor: it.receptor ?? null, origen_dato: it.metodo === 'xml' ? 'xml' : it.metodo === 'pdf' ? 'pdf' : 'foto' };
      const err = await guardarGuia(g, perfil!.empresa_id, choferes);
      if (err) setErrores((e) => ({ ...e, [i]: err }));
      else {
        setGuardadas((s) => ({ ...s, [i]: String(g.folio) }));
        actuales = [...actuales, { ...(g as Guia), id: `nueva-${i}` }]; // para numerar el lote siguiente
      }
    }
    setLocales(actuales);
    setOcupado(false);
    onCambio();
  }

  const enRevision = revisando !== null ? (items[revisando] as LecturaArchivo) : null;
  const pendientes = lecturas.filter(({ it, i }) => !guardadas[i] && !yaExiste(it));

  return (
    <>
      <div className="modal-fondo" onClick={onCerrar}>
        <div className="modal modal-ancho" onClick={(e) => e.stopPropagation()}>
          <div className="encabezado" style={{ marginBottom: '.6rem' }}>
            <h2 style={{ margin: 0 }}>Guías leídas desde archivos</h2>
            <button onClick={onCerrar}>Cerrar</button>
          </div>
          <p className="muted" style={{ marginTop: 0 }}>Las marcadas como <b>Lista</b> se leyeron completas y sin observaciones. Las demás ábrelas con <b>Revisar</b> antes de guardar.</p>
          <div className="tabla-wrap">
            <table>
              <thead><tr><th>Archivo</th><th className="n">N° guía</th><th>Fecha</th><th>Destino</th><th>Variedad</th><th className="n">Bins</th><th className="n">Totes</th><th className="n">Kilos</th><th>Chofer</th><th>Estado</th><th></th></tr></thead>
              <tbody>
                {items.map((it, i) => {
                  if ('error' in it) return <tr key={i}><td>{it.nombre}</td><td colSpan={9}><span className="badge err">No se pudo leer</span> {it.error}</td><td></td></tr>;
                  const c = it.campos; const e = estado(it, i);
                  return (
                    <tr key={i}>
                      <td style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={it.nombre}>{it.nombre}<br /><span className="muted" style={{ fontSize: '.78rem' }}>{it.metodo === 'xml' ? 'XML' : it.metodo === 'pdf' ? 'PDF con texto' : 'PDF escaneado'}</span></td>
                      <td className="n"><b>{c.folio ?? '—'}</b></td><td>{c.fecha ? fechaCL(c.fecha) : '—'}</td><td>{c.destino ?? '—'}</td><td>{c.variedad ?? '—'}</td>
                      <td className="n">{c.bins ?? '—'}</td><td className="n">{c.totes ?? '—'}</td><td className="n">{c.kilos != null ? num(c.kilos) : '—'}</td><td>{c.chofer ?? '—'}</td>
                      <td><span className={`badge ${e.c}`}>{e.t}</span></td>
                      <td>{!guardadas[i] && !yaExiste(it) && <button className="chico" onClick={() => setRevisando(i)}>Revisar</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="acciones" style={{ justifyContent: 'flex-end', marginTop: '.6rem' }}>
            <span className="muted">{Object.keys(guardadas).length} guardadas · {pendientes.length} pendientes</span>
            <button className="primario" disabled={ocupado || !listas.length} onClick={guardarListas}>
              {ocupado ? 'Guardando…' : `Guardar las ${listas.length} listas`}
            </button>
          </div>
        </div>
      </div>
      {enRevision && revisando !== null && (
        <FormGuia guia={null} lectura={enRevision} destinos={destinos} choferes={choferes} variedades={variedades} guias={locales}
          pie={<span className="muted">Archivo {revisando + 1} de {items.length}</span>}
          onCerrar={() => setRevisando(null)}
          onGuardado={() => {
            const i = revisando;
            setGuardadas((s) => ({ ...s, [i]: String(enRevision.campos.folio ?? '') }));
            setLocales((l) => [...l, { ...(enRevision.campos as any), id: `nueva-${i}` }]);
            setRevisando(null);
            onCambio();
          }} />
      )}
    </>
  );
}
