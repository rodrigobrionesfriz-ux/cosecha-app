// Lectura de la foto de una guía de despacho en el mismo teléfono (gratis, sin enviar la imagen a terceros).
import { Chofer, Destino, GuiaLeida, interpretarGuia, Interpretacion } from './interpretar';

/** Escala de grises, ~2.000 px de ancho y contraste estirado: con esto el OCR lee bien los números */
async function preparar(file: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const escala = Math.min(2.5, 2000 / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * escala); c.height = Math.round(bmp.height * escala);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const hist = new Array(256).fill(0);
  for (let i = 0; i < d.length; i += 4) {
    const y = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = y; hist[y]++;
  }
  // recorte del 2% en cada extremo
  const total = d.length / 4, corte = total * 0.02;
  let lo = 0, hi = 255, acc = 0;
  while (lo < 255 && (acc += hist[lo]) < corte) lo++;
  acc = 0;
  while (hi > 0 && (acc += hist[hi]) < corte) hi--;
  const rango = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.max(0, Math.min(255, Math.round(((d[i] - lo) * 255) / rango)));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  g.putImageData(img, 0, 0);
  return c;
}

const CLAVES: (keyof GuiaLeida)[] = ['folio', 'kilos', 'bins', 'totes', 'rut_chofer', 'patente'];

export async function leerGuia(
  file: Blob,
  ctx: { destinos: Destino[]; choferes: Chofer[]; variedades: string[]; rutEmisor?: string; destinosPorRut?: Record<string, string> },
  progreso?: (p: number, txt: string) => void,
): Promise<Interpretacion & { texto: string }> {
  progreso?.(5, 'Preparando la imagen…');
  const lienzo = await preparar(file);
  progreso?.(12, 'Cargando el lector de texto (la primera vez tarda un poco)…');
  const { createWorker } = await import('tesseract.js');
  let fase = 0;
  const worker = await createWorker('spa', 1, {
    logger: (m: any) => {
      if (m.status === 'recognizing text') progreso?.(fase === 0 ? 20 + Math.round(m.progress * 50) : 72 + Math.round(m.progress * 25), fase === 0 ? 'Leyendo la guía…' : 'Segunda lectura para completar datos…');
    },
  });
  const textos: string[] = [];
  try {
    await worker.setParameters({ tessedit_pageseg_mode: '6' as any, preserve_interword_spaces: '1' } as any);
    textos.push((await worker.recognize(lienzo)).data.text);
    let r = interpretarGuia(textos, ctx);
    // Si faltan datos clave, una segunda lectura por bloques sueltos suele encontrarlos
    if (CLAVES.some((k) => r.campos[k] === null)) {
      fase = 1;
      await worker.setParameters({ tessedit_pageseg_mode: '11' as any } as any);
      textos.push((await worker.recognize(lienzo)).data.text);
      r = interpretarGuia(textos, ctx);
    }
    progreso?.(100, 'Listo');
    return { ...r, texto: textos.join('\n------\n') };
  } finally {
    await worker.terminate();
  }
}
