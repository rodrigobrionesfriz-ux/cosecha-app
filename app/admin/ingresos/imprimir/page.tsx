'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cargarTabla } from '@/lib/datos';
import { Ficha } from '@/lib/ingresos';
import { HojasIRL, CSS, Tipo } from '@/components/HojasIRL';
import { useAuth } from '@/lib/auth';
import { hoyISO } from '@/lib/util';

const masDias = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };


export default function ImprimirIRL() {
  const { perfil } = useAuth();
  const [f, setF] = useState<Ficha | null>(null);
  const [error, setError] = useState('');
  const [tipo, setTipo] = useState<Tipo>('nuevo');
  const [cargo, setCargo] = useState('Trabajador agrícola – Cosecha');
  const [llenarRiohs, setLlenarRiohs] = useState(true);
  const [fechaFirma, setFechaFirma] = useState('');
  const [escala, setEscala] = useState(1);
  const caja = useRef<HTMLDivElement>(null);
  const [enviando, setEnviando] = useState('');

  /** Arma el PDF de las 2 hojas (para cuando no hay impresora configurada) y lo comparte por correo, WhatsApp, etc. */
  async function compartirPdf() {
    if (!f || !caja.current) return;
    setEnviando('Generando PDF…');
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
      const doc = new jsPDF({ unit: 'mm', format: 'letter' });
      const hojas = Array.from(caja.current.querySelectorAll<HTMLElement>('.irl-hoja'));
      for (let i = 0; i < hojas.length; i++) {
        const lienzo = await html2canvas(hojas[i], {
          scale: 2, backgroundColor: '#ffffff', windowWidth: 900,
          onclone: (d) => { d.querySelectorAll<HTMLElement>('.irl-hojas > div').forEach((x) => { x.style.zoom = '1'; }); d.querySelectorAll<HTMLElement>('.irl-hoja').forEach((x) => { x.style.boxShadow = 'none'; x.style.margin = '0'; }); },
        });
        if (i) doc.addPage();
        doc.addImage(lienzo.toDataURL('image/jpeg', 0.88), 'JPEG', 0, 0, 215.9, 279.4);
      }
      const nombre = `IRL_RIOHS_${f.rut}_${f.nombre_completo}`.replace(/[^\w-]+/g, '_') + '.pdf';
      const archivo = new File([doc.output('blob')], nombre, { type: 'application/pdf' });
      const asunto = `IRL y Reglamento Interno - ${f.nombre_completo} (${f.rut})`;
      const nav: any = navigator;
      if (nav.canShare?.({ files: [archivo] })) {
        setEnviando('Elige correo o la app para enviar…');
        try { await nav.share({ files: [archivo], title: asunto, text: `Adjunto ${asunto} para imprimir y firmar.` }); }
        catch (e: any) { if (e?.name !== 'AbortError') throw e; }
      } else {
        // Computador: se descarga el PDF y se abre un correo nuevo para adjuntarlo
        doc.save(nombre);
        location.href = `mailto:?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(`Adjunto ${asunto} para imprimir y firmar.\n\n(Adjunta el archivo ${nombre} que se acaba de descargar.)`)}`;
      }
    } catch (e: any) { alert('No se pudo generar el PDF: ' + (e?.message || e)); }
    setEnviando('');
  }

  useEffect(() => {
    const id = new URLSearchParams(location.search).get('id');
    if (!id) { setError('Falta el trabajador.'); return; }
    cargarTabla<Ficha>('v_fichas_ingreso', '*', (q) => q.eq('trabajador_id', id))
      .then(([fi]) => { if (fi) { setF(fi); setFechaFirma(fi.fecha_ingreso || hoyISO()); } else setError('Este trabajador no tiene ficha de ingreso.'); })
      .catch((e) => setError(e.message));
  }, []);

  // En pantalla la hoja se achica para caber en el teléfono; al imprimir va a tamaño real
  useLayoutEffect(() => {
    const ajustar = () => { const w = caja.current?.clientWidth ?? 0; setEscala(w ? Math.min(1, w / 816) : 1); };
    ajustar(); window.addEventListener('resize', ajustar);
    return () => window.removeEventListener('resize', ajustar);
  }, [f]);

  if (error) return <div className="alerta error">{error}</div>;
  if (!f) return <p className="muted">Cargando…</p>;

  return (
    <div className="irl-wrap">
      <style>{CSS}</style>
      <div className="no-print irl-controles tarjeta">
        <div className="fila">
          <div className="campo">
            <label>Situación del trabajador</label>
            <select value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>
              <option value="nuevo">Trabajador nuevo</option>
              <option value="transferido">Trabajador transferido</option>
              <option value="ausencia">Ausencia prolongada</option>
            </select>
          </div>
          <div className="campo"><label>Cargo</label><input value={cargo} onChange={(e) => setCargo(e.target.value)} /></div>
        </div>
        <div className="fila" style={{ alignItems: 'flex-end' }}>
          <div className="campo" style={{ flex: '0 1 200px' }}>
            <label>Fecha de firma del acuse</label>
            <input type="date" value={fechaFirma} onChange={(e) => setFechaFirma(e.target.value)} disabled={!llenarRiohs} />
          </div>
          <div className="campo acciones" style={{ flex: '0 0 auto' }}>
            <button type="button" className="chico" disabled={!llenarRiohs} onClick={() => setFechaFirma(hoyISO())}>Hoy</button>
            <button type="button" className="chico" disabled={!llenarRiohs} onClick={() => setFechaFirma(masDias(hoyISO(), 1))}>Mañana</button>
          </div>
        </div>
        <label className="check"><input type="checkbox" checked={llenarRiohs} onChange={(e) => setLlenarRiohs(e.target.checked)} /> Completar nombre, RUT y fecha en el acuse del Reglamento (si no, el trabajador los escribe a mano)</label>
        <div className="acciones" style={{ marginTop: '.6rem' }}>
          <button className="primario" onClick={() => window.print()}>🖨️ Imprimir IRL y Reglamento</button>
          <button onClick={compartirPdf} disabled={!!enviando}>{enviando || '📧 Enviar PDF por correo'}</button>
          <button onClick={() => window.close()}>Cerrar</button>
        </div>
        <p className="muted" style={{ margin: '.5rem 0 0', fontSize: '.85rem' }}>Se imprimen 2 hojas tamaño carta. En la ventana de impresión deja los márgenes en &quot;Predeterminados&quot; o &quot;Ninguno&quot; y desactiva encabezados y pies de página del navegador. Si no hay impresora a mano, «Enviar PDF por correo» genera el PDF para mandarlo por correo o WhatsApp e imprimirlo en otro equipo.</p>
      </div>

      <div className="irl-hojas" ref={caja}>
        <div style={{ zoom: escala } as any}>
          <HojasIRL f={f} tipo={tipo} cargo={cargo} llenarRiohs={llenarRiohs} empresa={perfil?.empresa} fecha={fechaFirma} />
        </div>
      </div>
    </div>
  );
}

