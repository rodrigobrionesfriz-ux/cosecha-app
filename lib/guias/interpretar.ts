// Interpreta el texto leído (OCR) de una guía de despacho electrónica y propone los campos del registro.
// Pensado para el formato de guía generado por Laudus, pero usa patrones generales (N°, fecha, RUT, BINS, TOTES…).

export type Destino = { nombre: string; alias: string[] | null; valor_flete?: number | null };
export type Chofer = { rut: string; chofer: string; transportista: string | null; patente: string | null };

export type GuiaLeida = {
  folio: number | null;
  fecha: string | null;           // AAAA-MM-DD
  variedad: string | null;
  kilos: number | null;
  bins: number | null;
  totes: number | null;
  esponjas_grandes: number | null;
  esponjas: number | null;
  cuartel: string | null;
  fecha_cosecha: string | null;
  receptor_rut: string | null;
  destino: string | null;
  rut_chofer: string | null;
  chofer: string | null;
  transportista: string | null;
  patente: string | null;
};

export type Interpretacion = { campos: GuiaLeida; dudosos: (keyof GuiaLeida)[]; avisos: string[] };

const RUT_RE = /\b(\d{1,2})[.,\s]?(\d{3})[.,\s]?(\d{3})\s*[-–]\s*([\dkK])\b/g;

export function limpiarRut(r: string) { return r.toUpperCase().replace(/[^0-9K]/g, ''); }
export function rutValido(r: string): boolean {
  const l = limpiarRut(r);
  if (l.length < 2) return false;
  const cuerpo = l.slice(0, -1), dv = l.slice(-1);
  let s = 0, m = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) { s += Number(cuerpo[i]) * m; m = m === 7 ? 2 : m + 1; }
  const r11 = 11 - (s % 11);
  return dv === (r11 === 11 ? '0' : r11 === 10 ? 'K' : String(r11));
}
export function normalizarRut(r: string) { const l = limpiarRut(r); return l.length < 2 ? l : `${l.slice(0, -1)}-${l.slice(-1)}`; }

const soloLetras = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
const entero = (s: string) => Number(s.replace(/[.\s]/g, ''));
/** "4.320,000" → 4320 ; "4320" → 4320 */
const numeroCL = (s: string) => Number(s.replace(/\./g, '').replace(',', '.'));

function fechaISO(d: string, m: string, a: string): string | null {
  const dd = Number(d), mm = Number(m), aa = Number(a);
  if (!(dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12 && aa >= 2015 && aa <= 2100)) return null;
  return `${aa}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function primero(texto: string, re: RegExp): RegExpMatchArray | null {
  return texto.match(re);
}

/**
 * @param textos uno o más textos OCR de la misma foto (distintos modos de lectura); se combinan
 * @param ctx datos conocidos para validar y completar: destinos, choferes, variedades, RUT de la empresa emisora
 */
export function interpretarGuia(textos: string[], ctx: { destinos: Destino[]; choferes: Chofer[]; variedades: string[]; rutEmisor?: string; destinosPorRut?: Record<string, string> }): Interpretacion {
  const T = textos.join('\n').replace(/[“”"]/g, '').replace(/\r/g, '');
  const U = T.toUpperCase();
  const avisos: string[] = [];
  const dudosos: (keyof GuiaLeida)[] = [];
  const c: GuiaLeida = {
    folio: null, fecha: null, variedad: null, kilos: null, bins: null, totes: null, esponjas_grandes: null, esponjas: null,
    cuartel: null, fecha_cosecha: null, receptor_rut: null, destino: null, rut_chofer: null, chofer: null, transportista: null, patente: null,
  };

  // N° de guía: "N° 23.725" / "N* 23.725" / "Nº 23725"
  const fol = [...U.matchAll(/\bN\s*[°º*O0?]?\s*[:.]?\s*(\d{1,3}(?:[.,]\d{3})+|\d{3,7})\b/g)].map((m) => entero(m[1].replace(',', '.'))).filter((n) => n >= 100);
  if (fol.length) c.folio = fol[0];

  // Fechas: la de emisión es la primera dd/mm/aaaa válida que no sea la resolución del SII (año < 2015 se descarta)
  const fechas = [...T.matchAll(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/g)].map((m) => fechaISO(m[1], m[2], m[3])).filter(Boolean) as string[];
  if (fechas.length) c.fecha = fechas[0];
  const fc = primero(U, /COSECHA\s*:?\s*(\d{1,2})[.\/\-](\d{1,2})[.\/\-](\d{4})/);
  if (fc) c.fecha_cosecha = fechaISO(fc[1], fc[2], fc[3]);
  if (!c.fecha && c.fecha_cosecha) { c.fecha = c.fecha_cosecha; dudosos.push('fecha'); avisos.push('No se leyó la fecha de la guía: se usó la fecha de cosecha.'); }

  // Detalle del producto
  const kil = primero(U, /(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{3,6}(?:,\d+)?)\s*\|?\s*(?:KLS|KGS?|KILOS)\b/);
  if (kil) c.kilos = numeroCL(kil[1]);
  const bins = primero(U, /\b(\d{1,3})\s*BINS?\b/); if (bins) c.bins = Number(bins[1]);
  const totes = primero(U, /\b(\d{1,5})\s*TOTES?\b/); if (totes) c.totes = Number(totes[1]);
  const espG = primero(U, /\b(\d{1,5})\s*ESPONJAS?\s+GRANDES?\b/); if (espG) c.esponjas_grandes = Number(espG[1]);
  const esp = [...U.matchAll(/\b(\d{1,5})\s*ESPONJAS?\b(?!\s+GRANDES?)/g)]; if (esp.length) c.esponjas = Number(esp[0][1]);
  const cua = primero(U, /CUARTEL\s*[:.]?\s*([A-Z0-9][A-Z0-9 \-]{0,12}?)\s*(?:\n|$|CODIGO|CSG)/); if (cua) c.cuartel = cua[1].trim();

  // Variedad: "KILOS CEREZA REGINA" (la palabra que sigue a la especie). Se prefiere una variedad conocida.
  const conocidas = ctx.variedades.map((v) => [soloLetras(v), v] as const).filter(([k]) => k.length >= 3);
  const genericas = new Set(['KILOS', 'KILO', 'CEREZA', 'CEREZAS', 'FRUTA', 'KGS', 'KLS']);
  const candidatas = [...U.matchAll(/KILOS?[^\S\n]+[A-ZÁÉÍÓÚÑ]+[^\S\n]+([A-ZÁÉÍÓÚÑ]{3,})/g)].map((m) => m[1]).filter((w) => !genericas.has(soloLetras(w)));
  const conocida = candidatas.map((w) => conocidas.find(([kv]) => soloLetras(w).startsWith(kv))?.[1]).find(Boolean);
  if (conocida) c.variedad = conocida;
  else if (candidatas.length) c.variedad = candidatas[0];
  else {
    const L0 = soloLetras(U);
    c.variedad = conocidas.find(([kv]) => L0.includes(kv))?.[1] ?? null;
  }
  if (c.variedad) c.variedad = c.variedad.toUpperCase();

  // RUTs: emisor (se descarta), receptor (el primero distinto del emisor), chofer (el que acompaña a CHOFER)
  const emisor = ctx.rutEmisor ? limpiarRut(ctx.rutEmisor) : '';
  const ruts = [...U.matchAll(RUT_RE)].map((m) => ({ rut: `${m[1]}${m[2]}${m[3]}-${m[4]}`, i: m.index ?? 0 })).filter((r) => limpiarRut(r.rut) !== emisor);
  const iChofer = U.search(/CHOFER\s*:/);
  const rutChofer = iChofer >= 0
    ? (ruts.filter((r) => Math.abs(r.i - iChofer) < 120).sort((a, b) => Math.abs(a.i - iChofer) - Math.abs(b.i - iChofer))[0] ?? null)
    : null;
  if (rutChofer) c.rut_chofer = normalizarRut(rutChofer.rut);
  const otros = ruts.filter((r) => r !== rutChofer && !/76\.?930\.?718/.test(r.rut));
  if (otros.length) c.receptor_rut = normalizarRut(otros[0].rut);

  const ch = primero(U, /CHOFER\s*:\s*([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ .]{3,60}?)(?:\s*[—–\-]|\s+FIRMA|\s*\n|$)/);
  if (ch) c.chofer = ch[1].replace(/\s+/g, ' ').trim();
  const pat = primero(U, /PATENTE\s*(?:CAMI[OÓ]N)?\s*[:.]?\s*([A-Z]{2,4})\s*[-.·]?\s*(\d{2,4})\b/);
  if (pat) c.patente = `${pat[1]}${pat[2]}`;

  // Completar y validar con los choferes registrados
  if (c.rut_chofer && !rutValido(c.rut_chofer)) { dudosos.push('rut_chofer'); avisos.push(`El RUT del chofer ${c.rut_chofer} no tiene un dígito verificador válido: revísalo.`); }
  const porRut = c.rut_chofer ? ctx.choferes.find((x) => limpiarRut(x.rut) === limpiarRut(c.rut_chofer!)) : undefined;
  const porNombre = !porRut && c.chofer ? ctx.choferes.find((x) => soloLetras(x.chofer).startsWith(soloLetras(c.chofer!).slice(0, 10))) : undefined;
  const conocido = porRut ?? porNombre;
  if (conocido) {
    c.rut_chofer = normalizarRut(conocido.rut);
    c.chofer = conocido.chofer;
    c.transportista = conocido.transportista;
    if (!c.patente) { c.patente = conocido.patente; if (c.patente) dudosos.push('patente'); }
  } else if (c.rut_chofer || c.chofer) {
    avisos.push('Chofer nuevo: se guardará en la lista de choferes al grabar la guía.');
  }

  // Destino: primero por el RUT del receptor (aprendido de guías anteriores), luego por alias comparando solo letras
  const L = soloLetras(U);
  if (c.receptor_rut && ctx.destinosPorRut?.[limpiarRut(c.receptor_rut)]) c.destino = ctx.destinosPorRut[limpiarRut(c.receptor_rut)];
  else for (const d of ctx.destinos) {
    const claves = [d.nombre, ...(d.alias || [])].map(soloLetras).filter((k) => k.length >= 4);
    if (claves.some((k) => L.includes(k))) { c.destino = d.nombre; break; }
  }

  // Controles de coherencia
  if (c.bins && c.totes && (c.totes / c.bins < 18 || c.totes / c.bins > 30)) { dudosos.push('totes', 'bins'); avisos.push(`Revisa bins y totes: ${c.totes} totes en ${c.bins} bins es poco habitual.`); }
  if (c.kilos && c.totes && (c.kilos / c.totes < 6 || c.kilos / c.totes > 12)) { dudosos.push('kilos'); avisos.push(`Revisa los kilos: ${c.kilos} kg para ${c.totes} totes da ${(c.kilos / c.totes).toFixed(1)} kg por tote.`); }
  if (!c.kilos && c.totes) { dudosos.push('kilos'); avisos.push('No se leyeron los kilos: complétalos desde la guía.'); }

  for (const k of ['folio', 'fecha', 'variedad', 'kilos', 'bins', 'totes', 'destino', 'rut_chofer', 'patente'] as (keyof GuiaLeida)[]) {
    if (c[k] === null || c[k] === '') dudosos.push(k);
  }
  return { campos: c, dudosos: [...new Set(dudosos)], avisos };
}
