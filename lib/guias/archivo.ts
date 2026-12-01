// Lectura de guías de despacho desde archivos: XML del DTE (exacto), PDF con texto (exacto) o PDF escaneado (OCR).
import { Chofer, Destino, interpretarGuia, Interpretacion, normalizarRut } from './interpretar';

type Ctx = { destinos: Destino[]; choferes: Chofer[]; variedades: string[]; rutEmisor?: string; destinosPorRut?: Record<string, string> };
export type LecturaArchivo = Interpretacion & { texto: string; metodo: 'xml' | 'pdf' | 'ocr'; nombre: string; receptor?: string | null };

// ---------- XML (DTE tipo 52 del SII) ----------
const tag = (n: Element | Document, nombre: string) => {
  const l = (n as any).getElementsByTagNameNS ? (n as any).getElementsByTagNameNS('*', nombre) : (n as any).getElementsByTagName(nombre);
  return (l?.[0] as Element | undefined) ?? null;
};
const val = (n: Element | Document | null, nombre: string) => (n ? tag(n, nombre)?.textContent?.trim() || null : null);

/** Un XML puede traer uno o varios DTE (EnvioDTE): devuelve una lectura por documento */
export function leerXmlGuias(xml: string, nombre: string, ctx: Ctx): LecturaArchivo[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('El XML no es válido.');
  const docs = Array.from((doc as any).getElementsByTagNameNS('*', 'Documento') as HTMLCollectionOf<Element>);
  if (!docs.length) throw new Error('El XML no contiene un documento tributario (DTE).');
  return docs.map((d) => {
    const enc = tag(d, 'Encabezado');
    const tipo = val(enc, 'TipoDTE');
    const folio = val(enc, 'Folio');
    const fch = val(enc, 'FchEmis');                    // AAAA-MM-DD
    const rec = tag(d, 'Receptor');
    const tr = tag(d, 'Transporte');
    const chofer = tr ? tag(tr, 'Chofer') : null;
    const detalles = Array.from((d as any).getElementsByTagNameNS('*', 'Detalle') as HTMLCollectionOf<Element>);
    // Se arma un texto equivalente a la guía impresa y se interpreta con las mismas reglas que la foto y el PDF
    const lineas: string[] = [];
    if (folio) lineas.push(`N° ${folio}`);
    if (fch) lineas.push(`Fecha ${fch.split('-').reverse().join('/')}`);
    if (rec) lineas.push(`Razón social ${val(rec, 'RznSocRecep') ?? ''} RUT ${val(rec, 'RUTRecep') ?? ''}`, `Dirección ${val(rec, 'DirRecep') ?? ''} ${val(rec, 'CmnaRecep') ?? ''}`);
    for (const it of detalles) {
      lineas.push(`${val(it, 'QtyItem') ?? ''} ${val(it, 'UnmdItem') ?? ''} ${val(it, 'NmbItem') ?? ''}`);
      const dsc = val(it, 'DscItem'); if (dsc) lineas.push(...dsc.split(/\r?\n/));
    }
    if (tr) {
      if (val(tr, 'Patente')) lineas.push(`PATENTE CAMION: ${val(tr, 'Patente')}`);
      if (chofer && val(chofer, 'RUTChofer')) lineas.push(`RUT: ${val(chofer, 'RUTChofer')}`);
      if (chofer && val(chofer, 'NombreChofer')) lineas.push(`CHOFER: ${val(chofer, 'NombreChofer')}`);
    }
    const texto = lineas.join('\n');
    const r = interpretarGuia([texto], ctx);
    // Los campos estructurados mandan sobre lo interpretado
    if (folio) r.campos.folio = Number(folio);
    if (fch) r.campos.fecha = fch;
    if (rec && val(rec, 'RUTRecep')) r.campos.receptor_rut = normalizarRut(val(rec, 'RUTRecep')!);
    const kil = detalles.find((it) => /^(KLS?|KGS?|KILOS?)$/i.test(val(it, 'UnmdItem') ?? '') || /KILO/i.test(val(it, 'NmbItem') ?? ''));
    if (kil && val(kil, 'QtyItem')) r.campos.kilos = Number(val(kil, 'QtyItem'));
    if (tr && val(tr, 'Patente')) r.campos.patente = val(tr, 'Patente')!.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    r.dudosos = r.dudosos.filter((k) => !(k === 'folio' && folio) && !(k === 'fecha' && fch) && !(k === 'kilos' && r.campos.kilos));
    r.avisos = r.avisos.filter((a) => !/fecha de cosecha/.test(a));
    if (tipo && tipo !== '52') r.avisos.unshift(`Este documento es tipo ${tipo}, no una guía de despacho (52).`);
    return { ...r, texto, metodo: 'xml' as const, nombre, receptor: val(rec, 'RznSocRecep') };
  });
}

// ---------- PDF ----------
async function pdfjs() {
  const lib = await import('pdfjs-dist');
  if (!lib.GlobalWorkerOptions.workerSrc) {
    lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  }
  return lib;
}

/** Texto de una página, reconstruido por líneas (los fragmentos se agrupan por altura y se ordenan de izquierda a derecha) */
export function textoPorLineas(items: { str: string; transform: number[] }[]): string {
  const frag = items.filter((i) => i.str.trim()).map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5] }));
  frag.sort((a, b) => b.y - a.y || a.x - b.x);
  const lineas: { y: number; f: typeof frag }[] = [];
  for (const f of frag) {
    const l = lineas.find((x) => Math.abs(x.y - f.y) < 3);
    if (l) l.f.push(f); else lineas.push({ y: f.y, f: [f] });
  }
  return lineas.sort((a, b) => b.y - a.y).map((l) => l.f.sort((a, b) => a.x - b.x).map((f) => f.s).join(' ').replace(/\s+/g, ' ').trim()).join('\n');
}

/** Un PDF puede traer una guía con sus copias (cedible, acuse de recibo) o varias guías: una lectura por folio distinto */
export async function leerPdfGuias(file: File, ctx: Ctx, progreso?: (p: number, t: string) => void): Promise<LecturaArchivo[]> {
  progreso?.(10, 'Abriendo el PDF…');
  const lib = await pdfjs();
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const grupos: { folio: number | null; texto: string }[] = [];
  let conTexto = false;
  for (let i = 1; i <= pdf.numPages; i++) {
    const texto = textoPorLineas((await (await pdf.getPage(i)).getTextContent()).items as any);
    if (texto.replace(/\s/g, '').length <= 150) continue;
    conTexto = true;
    const folio = interpretarGuia([texto], ctx).campos.folio;
    const previo = grupos[grupos.length - 1];
    if (previo && (folio === null || folio === previo.folio)) {
      if (folio === null) previo.texto += '\n' + texto;   // continuación de la misma guía
      continue;                                         // copia de la misma guía
    }
    grupos.push({ folio, texto });
  }
  if (conTexto) {
    progreso?.(100, 'Listo');
    return grupos.map((g) => ({ ...interpretarGuia([g.texto], ctx), texto: g.texto, metodo: 'pdf' as const, nombre: file.name }));
  }
  // PDF escaneado: se dibuja la primera página y se lee como foto
  progreso?.(15, 'El PDF es una imagen escaneada: leyendo como foto…');
  const pag = await pdf.getPage(1);
  const vp = pag.getViewport({ scale: 2.5 });
  const lienzo = document.createElement('canvas');
  lienzo.width = vp.width; lienzo.height = vp.height;
  await pag.render({ canvasContext: lienzo.getContext('2d')!, viewport: vp }).promise;
  const blob: Blob = await new Promise((ok) => lienzo.toBlob((b) => ok(b!), 'image/png'));
  const { leerGuia } = await import('./ocr');
  const r = await leerGuia(blob, ctx, progreso);
  return [{ ...r, metodo: 'ocr', nombre: file.name }];
}

/** Lee uno o varios archivos (PDF o XML) y devuelve una lectura por guía encontrada */
export async function leerArchivosGuia(files: File[], ctx: Ctx, progreso?: (p: number, t: string) => void): Promise<(LecturaArchivo | { error: string; nombre: string })[]> {
  const out: (LecturaArchivo | { error: string; nombre: string })[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const pre = files.length > 1 ? `Archivo ${i + 1} de ${files.length} · ` : '';
    const prog = (p: number, t: string) => progreso?.(Math.round(((i + p / 100) / files.length) * 100), pre + t);
    try {
      if (/\.xml$/i.test(f.name) || f.type.includes('xml')) out.push(...leerXmlGuias(await f.text(), f.name, ctx));
      else if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') out.push(...(await leerPdfGuias(f, ctx, prog)));
      else out.push({ error: 'Formato no soportado: usa PDF o XML.', nombre: f.name });
    } catch (e: any) {
      out.push({ error: e.message || String(e), nombre: f.name });
    }
  }
  progreso?.(100, 'Listo');
  return out;
}
