// Lectura y normalización del export "Producción Agrícola" (HubCrop) para importar cosecha histórica.
import { limpiarRut, normalizarRut, rutValido } from './util';

export type FilaHist = {
  lote: string; huerto: string; cuartel: string; variedad: string; cuadrilla: string;
  rut: string; apellidos: string; nombres: string; fecha: string; hora: string;
  kilos: number; cantidad: number; calidad: string; envase: string; lat: number | null; lng: number | null;
  ref: string; temporada: string;
};

export type Lectura = {
  filas: FilaHist[];
  omitidas: number;          // filas con estado distinto de Activo o sin datos mínimos
  rutsInvalidos: string[];
  identicas: number;         // filas repetidas exactas (se importan igual: HubCrop las contaba)
};

const REQUERIDAS = ['RUT', 'Apellido', 'Nombre', 'Fecha', 'Hora', 'Huerto', 'Cuartel', 'Variedad', 'Cuadrilla', 'Calidad', 'F', 'C', 'P'];

const pad = (n: number) => String(n).padStart(2, '0');

function aFecha(v: any): string {
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return '';
}

function aHora(v: any): string {
  if (v instanceof Date) return `${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}`;
  if (typeof v === 'number') {
    const s = Math.round((v % 1) * 86400);
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }
  const m = String(v ?? '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return m ? `${pad(+m[1])}:${m[2]}:${m[3] ?? '00'}` : '';
}

const numero = (v: any) => {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return isFinite(n) ? n : 0;
};

/** Temporada agrícola: de julio a junio */
export function temporadaDe(fecha: string): string {
  const y = +fecha.slice(0, 4), m = +fecha.slice(5, 7);
  return m >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

export async function leerExportHubcrop(archivo: File): Promise<Lectura> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await archivo.arrayBuffer(), { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const datos: Record<string, any>[] = XLSX.utils.sheet_to_json(ws, { defval: '', raw: true });
  if (!datos.length) throw new Error('El archivo no tiene filas.');
  const faltan = REQUERIDAS.filter((c) => !(c in datos[0]));
  if (faltan.length) throw new Error(`Faltan columnas: ${faltan.join(', ')}. Usa el export "Producción Agrícola" de HubCrop.`);

  const filas: FilaHist[] = [];
  const invalidos = new Set<string>();
  const vistos = new Map<string, number>();
  let omitidas = 0, identicas = 0;
  for (const d of datos) {
    const estado = String(d['Estado'] ?? 'Activo').trim();
    const fecha = aFecha(d['Fecha']);
    const rutLimpio = limpiarRut(String(d['RUT'] ?? ''));
    if ((estado && estado.toLowerCase() !== 'activo') || !fecha || rutLimpio.length < 2) { omitidas++; continue; }
    const rut = normalizarRut(rutLimpio);
    if (!rutValido(rut)) invalidos.add(String(d['RUT']));
    const hora = aHora(d['Hora']);
    let lote = String(d['Lote / Pallet'] ?? '').trim();
    if (/^P0?$/i.test(lote)) lote = '';               // HubCrop usa "P0" cuando no hubo lote
    const cantidad = numero(d['C']) || 1;
    const clave = `${lote}|${rut}|${fecha}|${hora}`;
    const k = vistos.get(clave) ?? 0;
    vistos.set(clave, k + 1);
    if (k > 0) identicas++;
    filas.push({
      lote, rut, fecha, hora, cantidad,
      huerto: String(d['Huerto']).trim(), cuartel: String(d['Cuartel']).trim(), variedad: String(d['Variedad']).trim(),
      cuadrilla: String(d['Cuadrilla']).trim(), apellidos: String(d['Apellido']).trim(), nombres: String(d['Nombre']).trim(),
      kilos: numero(d['P']) * cantidad, calidad: String(d['Calidad']).trim(), envase: String(d['F']).trim(),
      lat: numero(d['Latitud']) || null, lng: numero(d['Longitud']) || null,
      ref: `HC|${clave}|${k}`, temporada: temporadaDe(fecha),
    });
  }
  return { filas, omitidas, rutsInvalidos: [...invalidos], identicas };
}

/** Separa "PEREZ SOTO" en paterno / materno */
export function separarApellidos(a: string): [string, string] {
  const p = a.split(/\s+/).filter(Boolean);
  return [p[0] ?? '', p.slice(1).join(' ')];
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const igual = (a: string, b: string) => norm(a) === norm(b);
export const empiezaCon = (a: string, b: string) => norm(a).startsWith(norm(b));

/** Export "Producción por trabajador" de HubCrop: trae el contratista de cada trabajador por día */
export type LecturaContratistas = {
  porRutFecha: Map<string, string>;   // `${rut}|${fecha}` → nombre del contratista en el archivo
  porRut: Map<string, string>;        // último contratista visto para el RUT
  cajas: Map<string, number>;         // `${rut}|${fecha}` → cajas según este archivo (para cuadrar)
  nombres: string[];
  filas: number;
};

export async function leerContratistasHubcrop(archivo: File): Promise<LecturaContratistas> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await archivo.arrayBuffer(), { type: 'array', cellDates: true });
  for (const nombreHoja of wb.SheetNames) {
    const filas: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[nombreHoja], { header: 1, defval: '', raw: true });
    const iEnc = filas.findIndex((f) => f.some((c) => String(c).trim() === 'Contratista') && f.some((c) => String(c).trim() === 'RUT'));
    if (iEnc < 0) continue;
    const enc = filas[iEnc].map((c) => String(c).trim());
    const col = (n: string) => enc.indexOf(n);
    const [cC, cR, cF, cK] = [col('Contratista'), col('RUT'), col('Fecha'), col('Cajas')];
    const out: LecturaContratistas = { porRutFecha: new Map(), porRut: new Map(), cajas: new Map(), nombres: [], filas: 0 };
    const nombres = new Set<string>();
    for (const f of filas.slice(iEnc + 1)) {
      const contr = String(f[cC] ?? '').trim();
      const rutLimpio = limpiarRut(String(f[cR] ?? ''));
      if (!contr || rutLimpio.length < 2) continue;
      const rut = normalizarRut(rutLimpio);
      const fecha = cF >= 0 ? aFecha(f[cF]) : '';
      out.porRut.set(rut, contr);
      if (fecha) {
        out.porRutFecha.set(`${rut}|${fecha}`, contr);
        if (cK >= 0) out.cajas.set(`${rut}|${fecha}`, (out.cajas.get(`${rut}|${fecha}`) ?? 0) + numero(f[cK]));
      }
      nombres.add(contr); out.filas++;
    }
    if (!out.filas) throw new Error('El archivo no tiene trabajadores con contratista.');
    out.nombres = [...nombres].sort();
    return out;
  }
  throw new Error('No encontré columnas «Contratista» y «RUT». Usa el export "Producción por trabajador" de HubCrop.');
}
