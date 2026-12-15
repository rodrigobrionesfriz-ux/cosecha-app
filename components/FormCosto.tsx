'use client';
import { useState } from 'react';
import { errorAmigable } from '@/lib/datos';
import { Costo, ivaDe, textoDoc, TipoDoc, TIPOS_DOC } from '@/lib/costos';
import { nombreMes } from '@/lib/proforma';
import { supabase } from '@/lib/supabase';
import { fechaCL, formatearRut, hoyISO, normalizarRut, num, rutValido, uuid } from '@/lib/util';

const BUCKET = 'costos-documentos';
const TIPOS_ARCHIVO: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const entero = (s: string) => Number(s.replace(/\D/g, '')) || 0;

/** manoObra: la factura de un contratista por su cosecha del mes; se compara con lo calculado y no suma como costo */
export type ManoObraDoc = { contratistaId: string; contratista: string; rut: string; mes: string; pendiente: number };

export default function FormCosto({ empresaId, costo, manoObra, conceptos, proveedores, onCerrar, onGuardado }: {
  empresaId: string; costo?: Costo; manoObra?: ManoObraDoc; conceptos: string[]; proveedores: { nombre: string; rut: string }[];
  onCerrar: () => void; onGuardado: () => void;
}) {
  const [f, setF] = useState(() => ({
    fecha: costo?.fecha ?? hoyISO(),
    concepto: costo?.concepto ?? (manoObra ? 'Mano de obra contratista' : ''),
    tipo: (costo?.tipo_documento ?? 'factura') as TipoDoc,
    numero: costo?.numero_documento ?? '',
    proveedor: costo?.proveedor ?? manoObra?.contratista ?? '',
    rut: formatearRut(costo?.proveedor_rut ?? manoObra?.rut ?? ''),
    neto: Number(costo?.neto ?? Math.max(0, manoObra?.pendiente ?? 0)),
    iva: Number(costo?.iva ?? ivaDe('factura', Math.max(0, manoObra?.pendiente ?? 0))),
    observacion: costo?.observacion ?? '',
  }));
  const [archivo, setArchivo] = useState<File | null>(null);
  const [quitar, setQuitar] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const poner = (c: Partial<typeof f>) => setF((x) => ({ ...x, ...c }));
  const conIva = f.tipo === 'factura';
  const cambiarProveedor = (v: string) => {
    const p = proveedores.find((x) => x.nombre.toLowerCase() === v.trim().toLowerCase());
    poner({ proveedor: v, ...(p?.rut && !f.rut ? { rut: formatearRut(p.rut) } : {}) });
  };
  const elegirArchivo = (a?: File) => {
    if (!a) return;
    if (!TIPOS_ARCHIVO[a.type]) { setError('El documento debe ser PDF, JPG, PNG o WEBP.'); return; }
    if (a.size > 10 * 1024 * 1024) { setError('El documento debe pesar menos de 10 MB.'); return; }
    setError(''); setArchivo(a); setQuitar(false);
  };

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const numero = f.tipo === 'sin_documento' ? '' : f.numero.trim();
    if (!f.concepto.trim()) return setError('Escribe el concepto.');
    if (f.tipo !== 'sin_documento' && !numero) return setError('Escribe el N° del documento.');
    if (f.rut.trim() && !rutValido(f.rut)) return setError('El RUT del proveedor no es válido.');
    if (f.neto <= 0) return setError('El monto debe ser mayor que cero.');
    setGuardando(true); setError('');
    let subido = '';
    try {
      const rut = f.rut.trim() ? normalizarRut(f.rut) : null;
      if (numero) {
        let q = supabase.from('costos_cosecha').select('id,fecha,concepto,proveedor,tipo_documento,numero_documento').eq('tipo_documento', f.tipo).eq('numero_documento', numero);
        q = rut ? q.eq('proveedor_rut', rut) : q.eq('proveedor', f.proveedor.trim());
        const { data, error: e1 } = await q;
        if (e1) throw new Error(e1.message);
        const otro = (data || []).find((x) => x.id !== costo?.id);
        if (otro && !confirm(`${textoDoc(otro as any)} de ${otro.proveedor || 'este proveedor'} ya está registrada (${fechaCL(otro.fecha)}, ${otro.concepto}).\n\n¿Registrarla de nuevo? Hazlo solo si el documento se reparte en varios conceptos.`)) {
          setGuardando(false); return;
        }
      }
      if (archivo) {
        const ruta = `${empresaId}/${uuid()}.${TIPOS_ARCHIVO[archivo.type]}`;
        const { error: e2 } = await supabase.storage.from(BUCKET).upload(ruta, archivo, { contentType: archivo.type });
        if (e2) throw new Error(`No se pudo subir el documento: ${e2.message}`);
        subido = ruta;
      }
      const datos = {
        fecha: f.fecha, concepto: f.concepto.trim(), tipo_documento: f.tipo, numero_documento: numero || null,
        proveedor: f.proveedor.trim() || null, proveedor_rut: rut, neto: f.neto, iva: conIva ? f.iva : 0,
        contratista_id: costo ? costo.contratista_id : manoObra?.contratistaId ?? null, mes_cosecha: costo ? costo.mes_cosecha : manoObra?.mes ?? null,
        observacion: f.observacion.trim() || null, archivo_path: subido || (quitar ? null : costo?.archivo_path ?? null),
      };
      const { data: ok, error: e3 } = costo
        ? await supabase.from('costos_cosecha').update(datos).eq('id', costo.id).select('id')
        : await supabase.from('costos_cosecha').insert(datos).select('id');
      if (e3) throw new Error(errorAmigable(e3.message));
      if (!ok?.length) throw new Error('No se guardó: el registro ya no existe o no tienes permiso.');
      if (costo?.archivo_path && datos.archivo_path !== costo.archivo_path) await supabase.storage.from(BUCKET).remove([costo.archivo_path]);
      onGuardado();
    } catch (err: any) {
      if (subido) await supabase.storage.from(BUCKET).remove([subido]);
      setError(err.message); setGuardando(false);
    }
  }

  const mes = costo?.mes_cosecha ?? manoObra?.mes;
  return (
    <div className="modal-fondo">
      <form className="modal" onSubmit={guardar}>
        <div className="encabezado" style={{ marginBottom: '.6rem' }}>
          <h3 style={{ margin: 0 }}>{mes ? `Factura de contratista · ${nombreMes(mes)}` : costo ? 'Editar costo' : 'Agregar costo'}</h3>
          <button type="button" className="chico" onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>
        {mes && <p className="muted" style={{ marginTop: 0 }}>Se compara con la mano de obra calculada y no se suma de nuevo al costo.</p>}
        <div className="fila">
          {!mes && (
            <div className="campo" style={{ flexBasis: '100%' }}>
              <label htmlFor="c-concepto">Concepto *</label>
              <input id="c-concepto" list="c-conceptos" value={f.concepto} onChange={(e) => poner({ concepto: e.target.value })} placeholder="Ej: Fletes, baños químicos…" autoComplete="off" required />
              <datalist id="c-conceptos">{conceptos.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
          )}
          <div className="campo">
            <label htmlFor="c-tipo">Documento *</label>
            <select id="c-tipo" value={f.tipo} onChange={(e) => { const t = e.target.value as TipoDoc; poner({ tipo: t, iva: ivaDe(t, f.neto) }); }}>
              {Object.entries(TIPOS_DOC).filter(([k]) => !mes || k !== 'sin_documento').map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
          </div>
          {f.tipo !== 'sin_documento' && <div className="campo"><label htmlFor="c-num">N° documento *</label><input id="c-num" value={f.numero} inputMode="numeric" onChange={(e) => poner({ numero: e.target.value })} required /></div>}
          <div className="campo"><label htmlFor="c-fecha">Fecha *</label><input id="c-fecha" type="date" value={f.fecha} onChange={(e) => poner({ fecha: e.target.value })} required /></div>
        </div>
        <div className="fila">
          <div className="campo" style={{ flexGrow: 2 }}>
            <label htmlFor="c-prov">Proveedor</label>
            <input id="c-prov" list="c-provs" value={f.proveedor} onChange={(e) => cambiarProveedor(e.target.value)} autoComplete="off" />
            <datalist id="c-provs">{proveedores.map((p) => <option key={p.nombre} value={p.nombre} />)}</datalist>
          </div>
          <div className="campo"><label htmlFor="c-rut">RUT proveedor</label><input id="c-rut" value={f.rut} onChange={(e) => poner({ rut: e.target.value })} onBlur={() => f.rut && poner({ rut: formatearRut(f.rut) })} /></div>
        </div>
        <div className="fila">
          <div className="campo"><label htmlFor="c-neto">{conIva ? 'Neto $ *' : f.tipo === 'boleta_honorarios' ? 'Total bruto $ *' : 'Total $ *'}</label><input id="c-neto" inputMode="numeric" value={f.neto ? num(f.neto) : ''} onChange={(e) => { const n = entero(e.target.value); poner({ neto: n, iva: ivaDe(f.tipo, n) }); }} required /></div>
          {conIva && <div className="campo"><label htmlFor="c-iva">IVA $</label><input id="c-iva" inputMode="numeric" value={num(f.iva)} onChange={(e) => poner({ iva: entero(e.target.value) })} /></div>}
          {conIva && <div className="campo"><label>Total factura</label><div style={{ padding: '.55rem 0' }}><b>${num(f.neto + f.iva)}</b></div></div>}
        </div>
        <div className="campo"><label htmlFor="c-obs">Observación</label><input id="c-obs" value={f.observacion} onChange={(e) => poner({ observacion: e.target.value })} /></div>
        <div className="campo acciones">
          <label className="boton-archivo" style={{ margin: 0, color: 'var(--tinta)' }}>
            📎 {archivo || (costo?.archivo_path && !quitar) ? 'Cambiar archivo' : 'Adjuntar foto o PDF'}
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={(e) => { elegirArchivo(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {archivo ? <span className="muted">{archivo.name}</span> : costo?.archivo_path && !quitar ? <><span className="muted">Documento adjunto</span><button type="button" className="chico" onClick={() => setQuitar(true)}>Quitar</button></> : null}
        </div>
        {error && <div className="alerta error">{error}</div>}
        <div className="acciones" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={onCerrar}>Cancelar</button>
          <button className="primario" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </div>
  );
}
