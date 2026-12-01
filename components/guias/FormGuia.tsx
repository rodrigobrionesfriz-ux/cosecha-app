'use client';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { Guia } from '@/lib/guias/datos';
import { Chofer, Destino, GuiaLeida, normalizarRut, rutValido } from '@/lib/guias/interpretar';

type Props = {
  guia: Partial<Guia> | null;        // null = nueva
  conFoto?: boolean;                  // abrir la cámara al empezar
  destinos: (Destino & { id: string })[];
  choferes: (Chofer & { id: string })[];
  variedades: string[];
  guias: Guia[];                      // para sugerir lote y detectar folios repetidos
  onCerrar: () => void;
  onGuardado: () => void;
};

const VACIA: Partial<Guia> = {
  fecha: new Date().toLocaleDateString('sv-SE'), folio: undefined, variedad: '', guia_hidrocooler: '', lote: '',
  bins: 0, totes: 0, esponjas_grandes: 0, esponjas: 0, kilos: 0, destino: '', patente: '', rut_chofer: '', transportista: '', chofer: '',
  cuartel: '', fecha_cosecha: null, receptor: '', receptor_rut: '', bins_exp: null, kg_prom_exp: null, viajes: 1, valor_flete: null, observacion: '',
};

const ETIQ: Partial<Record<keyof GuiaLeida, string>> = { folio: 'N° guía', fecha: 'fecha', variedad: 'variedad', kilos: 'kilos', bins: 'bins', totes: 'totes', destino: 'destino', rut_chofer: 'RUT chofer', patente: 'patente' };

export default function FormGuia({ guia, conFoto, destinos, choferes, variedades, guias, onCerrar, onGuardado }: Props) {
  const { perfil } = useAuth();
  const [g, setG] = useState<Partial<Guia>>({ ...VACIA, ...(guia || {}) });
  const [foto, setFoto] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState<{ p: number; t: string } | null>(null);
  const [dudosos, setDudosos] = useState<string[]>([]);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const inputFoto = useRef<HTMLInputElement>(null);
  const nueva = !guia?.id;

  useEffect(() => { if (conFoto) setTimeout(() => inputFoto.current?.click(), 50); }, [conFoto]);

  const set = (k: keyof Guia, v: any) => { setG((x) => ({ ...x, [k]: v })); setDudosos((d) => d.filter((x) => x !== k)); };
  const num = (v: string) => (v === '' ? null : Number(v.replace(',', '.')));

  // Lote sugerido: siguiente número para ese destino
  function loteSugerido(destino: string) {
    const ls = guias.filter((x) => x.destino === destino && /^\d+$/.test(x.lote || '')).map((x) => Number(x.lote));
    return ls.length ? String(Math.max(...ls) + 1) : '';
  }
  function elegirDestino(d: string) {
    const dest = destinos.find((x) => x.nombre === d);
    setG((x) => ({ ...x, destino: d, lote: x.lote || loteSugerido(d), valor_flete: x.valor_flete ?? dest?.valor_flete ?? null }));
    setDudosos((z) => z.filter((k) => k !== 'destino'));
  }
  function elegirRut(r: string) {
    const ch = choferes.find((c) => c.rut.replace(/[^0-9K]/gi, '').toUpperCase() === r.replace(/[^0-9K]/gi, '').toUpperCase());
    setG((x) => ({ ...x, rut_chofer: r, ...(ch ? { chofer: ch.chofer, transportista: ch.transportista ?? x.transportista, patente: x.patente || ch.patente || '' } : {}) }));
    setDudosos((z) => z.filter((k) => k !== 'rut_chofer'));
  }

  async function leerFoto(file: File) {
    setFoto(URL.createObjectURL(file)); setError(''); setAvisos([]); setDudosos([]);
    setLeyendo({ p: 0, t: 'Preparando…' });
    try {
      const { leerGuia } = await import('@/lib/guias/ocr');
      const r = await leerGuia(file, { destinos, choferes, variedades, rutEmisor: perfil?.empresa?.rut }, (p, t) => setLeyendo({ p, t }));
      const c = r.campos;
      const dest = destinos.find((d) => d.nombre === c.destino);
      setG((x) => ({
        ...x,
        folio: c.folio ?? x.folio, fecha: c.fecha ?? x.fecha, variedad: c.variedad ?? x.variedad, kilos: c.kilos ?? x.kilos,
        bins: c.bins ?? x.bins, totes: c.totes ?? x.totes, esponjas_grandes: c.esponjas_grandes ?? x.esponjas_grandes, esponjas: c.esponjas ?? x.esponjas,
        cuartel: c.cuartel ?? x.cuartel, fecha_cosecha: c.fecha_cosecha ?? x.fecha_cosecha, receptor_rut: c.receptor_rut ?? x.receptor_rut,
        destino: c.destino ?? x.destino, rut_chofer: c.rut_chofer ?? x.rut_chofer, chofer: c.chofer ?? x.chofer,
        transportista: c.transportista ?? x.transportista, patente: c.patente ?? x.patente,
        lote: x.lote || (c.destino ? loteSugerido(c.destino) : ''), valor_flete: x.valor_flete ?? dest?.valor_flete ?? null,
        origen_dato: 'foto',
      }));
      setDudosos(r.dudosos as string[]);
      const av = [...r.avisos];
      if (c.folio && guias.some((x) => x.folio === c.folio && x.id !== guia?.id)) av.unshift(`La guía N° ${c.folio} ya está registrada.`);
      setAvisos(av);
      setTexto(r.texto);
    } catch (e: any) {
      setError(`No se pudo leer la foto: ${e.message}. Puedes completar los datos a mano.`);
    } finally { setLeyendo(null); }
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (!g.folio || !g.fecha) { setError('Faltan el N° de guía y la fecha.'); return; }
    if (guias.some((x) => x.folio === Number(g.folio) && x.id !== g.id)) { setError(`La guía N° ${g.folio} ya está registrada.`); return; }
    if (g.rut_chofer && !rutValido(g.rut_chofer)) { setError(`El RUT del chofer ${g.rut_chofer} no es válido.`); return; }
    setGuardando(true);
    const t = (v: any) => (typeof v === 'string' ? v.trim() || null : v ?? null);
    const datos: any = {
      empresa_id: perfil!.empresa_id, fecha: g.fecha, folio: Number(g.folio), variedad: t(g.variedad)?.toUpperCase() ?? null,
      guia_hidrocooler: t(g.guia_hidrocooler), lote: t(g.lote), bins: Number(g.bins) || 0, totes: Number(g.totes) || 0,
      esponjas_grandes: Number(g.esponjas_grandes) || 0, esponjas: Number(g.esponjas) || 0, kilos: Number(g.kilos) || 0,
      destino: t(g.destino), patente: t(g.patente)?.toUpperCase().replace(/[^A-Z0-9]/g, '') ?? null,
      rut_chofer: g.rut_chofer ? normalizarRut(g.rut_chofer) : null, transportista: t(g.transportista)?.toUpperCase() ?? null, chofer: t(g.chofer)?.toUpperCase() ?? null,
      cuartel: t(g.cuartel), fecha_cosecha: g.fecha_cosecha || null, receptor: t(g.receptor), receptor_rut: t(g.receptor_rut),
      bins_exp: g.bins_exp ?? null, kg_prom_exp: g.kg_prom_exp ?? null, viajes: g.viajes ?? 1, valor_flete: g.valor_flete ?? null,
      observacion: t(g.observacion), origen_dato: g.origen_dato || 'manual',
    };
    const r = nueva ? await supabase.from('gd_guias').insert(datos) : await supabase.from('gd_guias').update(datos).eq('id', g.id!);
    if (r.error) { setGuardando(false); setError(/duplicate|unique/i.test(r.error.message) ? `La guía N° ${g.folio} ya está registrada.` : r.error.message); return; }
    // Chofer nuevo: queda en la lista para la próxima vez
    if (datos.rut_chofer && datos.chofer && !choferes.some((c) => c.rut.replace(/[^0-9K]/gi, '') === datos.rut_chofer.replace(/[^0-9K]/gi, ''))) {
      await supabase.from('gd_choferes').insert({ empresa_id: perfil!.empresa_id, rut: datos.rut_chofer, chofer: datos.chofer, transportista: datos.transportista, patente: datos.patente });
    }
    setGuardando(false);
    onGuardado();
  }

  async function eliminar() {
    if (!g.id || !confirm(`¿Eliminar la guía N° ${g.folio}? Sus salidas de materiales y su flete también dejan de contarse.`)) return;
    const { error } = await supabase.from('gd_guias').delete().eq('id', g.id);
    if (error) setError(error.message); else onGuardado();
  }

  const cls = (k: string) => (dudosos.includes(k) ? 'dudoso' : undefined);
  const kgTote = g.totes && g.kilos ? Number(g.kilos) / Number(g.totes) : null;
  const totesBin = g.bins && g.totes ? Number(g.totes) / Number(g.bins) : null;
  const patentes = [...new Set(choferes.map((c) => c.patente).filter(Boolean))] as string[];

  return (
    <div className="modal-fondo" onClick={onCerrar}>
      <form className="modal modal-ancho" onClick={(e) => e.stopPropagation()} onSubmit={guardar}>
        <div className="encabezado" style={{ marginBottom: '.6rem' }}>
          <h2 style={{ margin: 0 }}>{nueva ? 'Nueva guía de despacho' : `Guía N° ${g.folio}`}</h2>
          <div className="acciones">
            <input ref={inputFoto} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) leerFoto(f); e.target.value = ''; }} />
            <button type="button" onClick={() => inputFoto.current?.click()} disabled={!!leyendo}>📷 {foto ? 'Otra foto' : 'Leer desde foto'}</button>
            <button type="button" onClick={onCerrar}>Cerrar</button>
          </div>
        </div>

        {leyendo && (
          <div className="tarjeta">
            <div className="muted">{leyendo.t}</div>
            <progress max={100} value={leyendo.p} style={{ width: '100%' }} />
          </div>
        )}
        {error && <div className="alerta error">{error}</div>}
        {avisos.map((a) => <div key={a} className="alerta aviso">{a}</div>)}
        {dudosos.length > 0 && !leyendo && (
          <div className="alerta info">Revisa contra la guía los campos marcados en amarillo{dudosos.some((k) => ETIQ[k as keyof GuiaLeida]) ? `: ${dudosos.map((k) => ETIQ[k as keyof GuiaLeida]).filter(Boolean).join(', ')}` : ''}.</div>
        )}

        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {foto && (
            <div style={{ flex: '1 1 300px', maxWidth: 420 }}>
              <a href={foto} target="_blank" rel="noreferrer"><img src={foto} alt="Foto de la guía" style={{ width: '100%', borderRadius: 8, border: '1px solid var(--borde)' }} /></a>
              {texto && <details style={{ marginTop: '.4rem' }}><summary className="muted">Texto leído</summary><pre style={{ whiteSpace: 'pre-wrap', fontSize: '.72rem', maxHeight: 260, overflow: 'auto' }}>{texto}</pre></details>}
            </div>
          )}
          <div style={{ flex: '2 1 420px', minWidth: 0 }}>
            <div className="fila">
              <div className="campo"><label>N° guía</label><input className={cls('folio')} type="number" required value={g.folio ?? ''} onChange={(e) => set('folio', e.target.value)} /></div>
              <div className="campo"><label>Fecha</label><input className={cls('fecha')} type="date" required value={g.fecha ?? ''} onChange={(e) => set('fecha', e.target.value)} /></div>
              <div className="campo"><label>Variedad</label>
                <input className={cls('variedad')} list="gd-variedades" value={g.variedad ?? ''} onChange={(e) => set('variedad', e.target.value.toUpperCase())} />
                <datalist id="gd-variedades">{variedades.map((v) => <option key={v} value={v.toUpperCase()} />)}</datalist>
              </div>
              <div className="campo"><label>Cuartel</label><input value={g.cuartel ?? ''} onChange={(e) => set('cuartel', e.target.value)} /></div>
            </div>
            <div className="fila">
              <div className="campo"><label>Bins</label><input className={cls('bins')} type="number" min="0" value={g.bins ?? ''} onChange={(e) => set('bins', e.target.value)} /></div>
              <div className="campo"><label>Totes</label><input className={cls('totes')} type="number" min="0" value={g.totes ?? ''} onChange={(e) => set('totes', e.target.value)} />
                {totesBin && <small className="muted">{totesBin.toFixed(1)} por bin</small>}</div>
              <div className="campo"><label>Esponjas grandes</label><input type="number" min="0" value={g.esponjas_grandes ?? ''} onChange={(e) => set('esponjas_grandes', e.target.value)} /></div>
              <div className="campo"><label>Esponjas</label><input type="number" min="0" value={g.esponjas ?? ''} onChange={(e) => set('esponjas', e.target.value)} /></div>
              <div className="campo"><label>Kilos despachados</label><input className={cls('kilos')} type="number" min="0" step="0.01" value={g.kilos ?? ''} onChange={(e) => set('kilos', e.target.value)} />
                {kgTote && <small className="muted">{kgTote.toFixed(2)} kg por tote</small>}</div>
            </div>
            <div className="fila">
              <div className="campo"><label>Destino</label>
                <select className={cls('destino')} value={g.destino ?? ''} onChange={(e) => elegirDestino(e.target.value)}>
                  <option value="">Elegir…</option>
                  {destinos.map((d) => <option key={d.id} value={d.nombre}>{d.nombre}</option>)}
                  {g.destino && !destinos.some((d) => d.nombre === g.destino) && <option value={g.destino}>{g.destino}</option>}
                </select>
              </div>
              <div className="campo"><label>Lote</label><input value={g.lote ?? ''} onChange={(e) => set('lote', e.target.value)} /></div>
              <div className="campo"><label>Guía hidrocooler</label><input value={g.guia_hidrocooler ?? ''} onChange={(e) => set('guia_hidrocooler', e.target.value)} /></div>
            </div>
            <div className="fila">
              <div className="campo"><label>RUT chofer</label>
                <input className={cls('rut_chofer')} list="gd-ruts" value={g.rut_chofer ?? ''} onChange={(e) => elegirRut(e.target.value)} />
                <datalist id="gd-ruts">{choferes.map((c) => <option key={c.id} value={c.rut}>{c.chofer}</option>)}</datalist>
              </div>
              <div className="campo"><label>Chofer</label><input value={g.chofer ?? ''} onChange={(e) => set('chofer', e.target.value.toUpperCase())} /></div>
              <div className="campo"><label>Transportista</label><input value={g.transportista ?? ''} onChange={(e) => set('transportista', e.target.value.toUpperCase())} /></div>
              <div className="campo"><label>Patente</label>
                <input className={cls('patente')} list="gd-patentes" value={g.patente ?? ''} onChange={(e) => set('patente', e.target.value.toUpperCase())} />
                <datalist id="gd-patentes">{patentes.map((p) => <option key={p} value={p} />)}</datalist>
              </div>
            </div>
            <div className="fila">
              <div className="campo"><label>Viajes</label><input type="number" min="0" step="0.5" value={g.viajes ?? 1} onChange={(e) => set('viajes', num(e.target.value) ?? 0)} /></div>
              <div className="campo"><label>Valor flete ($)</label><input type="number" min="0" value={g.valor_flete ?? ''} onChange={(e) => set('valor_flete', num(e.target.value))} /></div>
              <div className="campo"><label>Bins exp. (packing)</label><input type="number" min="0" step="0.01" value={g.bins_exp ?? ''} onChange={(e) => set('bins_exp', num(e.target.value))} /></div>
              <div className="campo"><label>Kg prom. exp. por tote (packing)</label><input type="number" min="0" step="0.0001" value={g.kg_prom_exp ?? ''} onChange={(e) => set('kg_prom_exp', num(e.target.value))} />
                {g.kg_prom_exp && g.totes ? <small className="muted">{(Number(g.kg_prom_exp) * Number(g.totes)).toLocaleString('es-CL', { maximumFractionDigits: 1 })} kg exportables</small> : null}</div>
            </div>
            <div className="campo"><label>Observación</label><input value={g.observacion ?? ''} onChange={(e) => set('observacion', e.target.value)} /></div>
          </div>
        </div>

        <div className="acciones" style={{ justifyContent: 'space-between', marginTop: '.6rem' }}>
          <div>{!nueva && <button type="button" className="peligro" onClick={eliminar}>Eliminar guía</button>}</div>
          <div className="acciones">
            <button type="button" onClick={onCerrar}>Cancelar</button>
            <button className="primario" disabled={guardando || !!leyendo}>{guardando ? 'Guardando…' : 'Guardar guía'}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
