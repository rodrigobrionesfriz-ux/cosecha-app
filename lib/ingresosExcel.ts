/**
 * Importación masiva de ingresos de personal desde Excel.
 * Plantilla con lista desplegable de contratistas activos (validación de datos de Excel)
 * y lectura/validación de la planilla llena.
 */
import { normalizarRut, rutValido, hoyISO } from '@/lib/util';

export const PROPIO_TXT = 'Propio / interno';

export const COLS = [
  { k: 'rut', t: 'RUT *', w: 14, ej: '12.345.678-5' },
  { k: 'nombres', t: 'Nombres *', w: 20, ej: 'JUAN ANDRÉS' },
  { k: 'apellido_paterno', t: 'Apellido paterno *', w: 18, ej: 'PÉREZ' },
  { k: 'apellido_materno', t: 'Apellido materno', w: 18, ej: 'SOTO' },
  { k: 'contratista', t: 'Contratista *', w: 30, ej: '' },
  { k: 'fecha_ingreso', t: 'Fecha de ingreso (dd-mm-aaaa)', w: 16, ej: '' },
  { k: 'fecha_nacimiento', t: 'Fecha de nacimiento (dd-mm-aaaa)', w: 16, ej: '14-02-1987' },
  { k: 'sexo', t: 'Sexo (M/F)', w: 8, ej: 'M' },
  { k: 'nacionalidad', t: 'Nacionalidad (CHL, BOL…)', w: 12, ej: 'CHL' },
  { k: 'cedula_serie', t: 'N° documento cédula', w: 14, ej: '123.456.789' },
  { k: 'fecha_emision', t: 'Fecha de emisión (dd-mm-aaaa)', w: 16, ej: '' },
  { k: 'cedula_vencimiento', t: 'Vencimiento cédula (dd-mm-aaaa)', w: 16, ej: '' },
  { k: 'lugar_nacimiento', t: 'Nació en', w: 14, ej: '' },
  { k: 'visa', t: 'Visa (extranjeros)', w: 18, ej: '' },
  { k: 'direccion', t: 'Dirección particular', w: 28, ej: 'Los Aromos 123, Villa Sur' },
  { k: 'comuna', t: 'Comuna', w: 14, ej: 'Angol' },
  { k: 'contacto_nombre', t: 'Contacto de emergencia', w: 22, ej: 'María Soto' },
  { k: 'contacto_parentesco', t: 'Parentesco', w: 12, ej: 'Madre' },
  { k: 'celular', t: 'Celular contacto (8 dígitos)', w: 16, ej: '91234567' },
  { k: 'observacion', t: 'Observación', w: 22, ej: '' },
] as const;
type Clave = (typeof COLS)[number]['k'];
const FILAS_PLANTILLA = 300;

const colLetra = (i: number) => String.fromCharCode(65 + i);
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Descarga la plantilla. La columna Contratista trae lista desplegable con los contratistas activos de hoy. */
export async function descargarPlantilla(contratistas: string[], empresa: string) {
  const XLSX = await import('xlsx');
  const { unzipSync, zipSync, strToU8, strFromU8 } = await import('fflate');
  const lista = [PROPIO_TXT, ...contratistas];
  const ejemplo: any = Object.fromEntries(COLS.map((c) => [c.t, c.ej]));
  ejemplo['Contratista *'] = contratistas[0] ?? PROPIO_TXT;
  ejemplo['Fecha de ingreso (dd-mm-aaaa)'] = hoyISO().split('-').reverse().join('-');
  const hoja = XLSX.utils.json_to_sheet([], { header: COLS.map((c) => c.t) });
  XLSX.utils.sheet_add_json(hoja, [ejemplo], { origin: 'A2', skipHeader: true, header: COLS.map((c) => c.t) });
  hoja['!cols'] = COLS.map((c) => ({ wch: c.w + 4 }));
  // todas las celdas como texto para que el RUT y el celular no se transformen
  for (let r = 1; r <= FILAS_PLANTILLA; r++) for (let c = 0; c < COLS.length; c++) {
    const ref = colLetra(c) + (r + 1);
    if (!hoja[ref]) hoja[ref] = { t: 's', v: '' };
    hoja[ref].z = '@';
  }
  hoja['!ref'] = `A1:${colLetra(COLS.length - 1)}${FILAS_PLANTILLA + 1}`;

  const listas = XLSX.utils.aoa_to_sheet([['Contratistas activos'], ...lista.map((c) => [c])]);
  listas['!cols'] = [{ wch: 40 }];
  const ayuda = XLSX.utils.aoa_to_sheet([
    [`Plantilla de ingreso de personal · ${empresa}`],
    [`Contratistas activos al ${hoyISO().split('-').reverse().join('-')}`],
    [],
    ['Obligatorios en cada fila: RUT (con dígito verificador), Nombres, Apellido paterno y Contratista.'],
    ['El contratista se elige de la lista desplegable. Si falta uno, créalo en la app y descarga la plantilla de nuevo.'],
    ['La fila 2 es un ejemplo: reemplázala o bórrala.'],
    ['Fecha de ingreso: si se deja vacía, se usa la fecha del día en que se importa.'],
    ['Celular de contacto: solo los 8 dígitos después del +569.'],
    ['Datos de la cédula (opcionales): sexo M/F, nacionalidad en código de 3 letras como en la cédula (CHL, BOL, PER, VEN…), número de documento, fechas de emisión y vencimiento, «Nació en» (chilenos) y tipo de visa (extranjeros).'],
    ['Si el RUT ya existe, se actualizan sus datos y los campos vacíos de la planilla no borran lo que ya estaba guardado.'],
  ]);
  ayuda['!cols'] = [{ wch: 110 }];

  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Ingresos');
  XLSX.utils.book_append_sheet(libro, ayuda, 'Instrucciones');
  XLSX.utils.book_append_sheet(libro, listas, 'Listas');
  const datos = XLSX.write(libro, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;

  // SheetJS no escribe validaciones: se agregan al XML de la hoja 1 (lista desplegable) y se oculta la hoja Listas
  const zip = unzipSync(new Uint8Array(datos));
  const letra = (k: string) => colLetra(COLS.findIndex((c) => c.k === k));
  const lista1 = (k: string, formula: string, titulo: string, error: string) =>
    `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="${esc(titulo)}" error="${esc(error)}" promptTitle="${esc(titulo)}" prompt="Elige de la lista" sqref="${letra(k)}2:${letra(k)}${FILAS_PLANTILLA + 1}"><formula1>${esc(formula)}</formula1></dataValidation>`;
  let xml = strFromU8(zip['xl/worksheets/sheet1.xml']);
  const val = '<dataValidations count="3">'
    + lista1('contratista', `Listas!$A$2:$A$${lista.length + 1}`, 'Contratista', 'Elige un contratista de la lista.')
    + lista1('sexo', '"M,F"', 'Sexo', 'Escribe M o F.')
    + lista1('visa', '"TEMPORARIA,PERMANENCIA DEFINITIVA,OTRA"', 'Visa', 'Elige de la lista o deja vacío.')
    + '</dataValidations>';
  // orden exigido por Excel: sheetData, mergeCells, …, dataValidations, …, pageMargins, …, ignoredErrors
  xml = xml.includes('</mergeCells>') ? xml.replace('</mergeCells>', '</mergeCells>' + val) : xml.replace('</sheetData>', '</sheetData>' + val);
  // encabezado fijo
  xml = xml.replace(/<sheetView([^>]*)\/>/, '<sheetView$1><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>');
  zip['xl/worksheets/sheet1.xml'] = strToU8(xml);
  let wb = strFromU8(zip['xl/workbook.xml']);
  wb = wb.replace(/<sheet ([^>]*name="Listas"[^>]*)\/>/, (m, a) => (a.includes('state=') ? m : `<sheet ${a} state="hidden"/>`));
  zip['xl/workbook.xml'] = strToU8(wb);

  const blob = new Blob([zipSync(zip) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Plantilla_ingreso_personal_${hoyISO()}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export type FilaImport = {
  fila: number;
  datos: Record<Clave, string>;
  rut: string;            // normalizado
  contratista_id: string | null;
  fecha_ingreso: string;  // ISO
  fecha_nacimiento: string;
  errores: string[];
  avisos: string[];
};

const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Fecha de Excel (número de serie, Date o texto dd-mm-aaaa / aaaa-mm-dd) a ISO */
function aISO(v: any, XLSX: any): string | null {
  const r = aISO0(v, XLSX);
  if (!r) return r;
  const d = new Date(r + 'T12:00:00Z');
  return isNaN(+d) || d.toISOString().slice(0, 10) !== r || +r.slice(0, 4) < 1900 ? null : r; // descarta 31-02 y similares
}
function aISO0(v: any, XLSX: any): string | null {
  if (v === '' || v == null) return '';
  if (typeof v === 'number') { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null; }
  const t = String(v).trim();
  let m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Lee la planilla llena y valida cada fila */
export async function leerPlanilla(archivo: File, contratistas: { id: string; nombre: string }[]): Promise<FilaImport[]> {
  const XLSX = await import('xlsx');
  const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array' });
  const nombreHoja = libro.SheetNames.find((n) => norm(n) === 'ingresos') ?? libro.SheetNames[0];
  const matriz = XLSX.utils.sheet_to_json<any[]>(libro.Sheets[nombreHoja], { header: 1, raw: true, defval: '' });
  if (!matriz.length) throw new Error('La planilla está vacía.');
  // encabezados: se reconocen aunque cambien un poco (sin asterisco, mayúsculas, etc.)
  const cab = (matriz[0] as any[]).map((h) => norm(String(h)));
  const idx: Partial<Record<Clave, number>> = {};
  for (const c of COLS) {
    const base = norm(c.t.replace(/\(.*\)/, '').replace('*', ''));
    const i = cab.findIndex((h) => h === base || h.startsWith(base));
    if (i >= 0) idx[c.k] = i;
  }
  const faltan = (['rut', 'nombres', 'apellido_paterno', 'contratista'] as Clave[]).filter((k) => idx[k] == null);
  if (faltan.length) throw new Error('No se encontraron las columnas: ' + faltan.map((k) => COLS.find((c) => c.k === k)!.t).join(', ') + '. Usa la plantilla descargada.');

  const porNombre = new Map(contratistas.map((c) => [norm(c.nombre), c.id]));
  const vistos = new Map<string, number>();
  const salida: FilaImport[] = [];
  matriz.slice(1).forEach((r, i) => {
    const fila = i + 2;
    const datos = Object.fromEntries(COLS.map((c) => [c.k, idx[c.k] == null ? '' : r[idx[c.k]!]])) as Record<Clave, any>;
    if (COLS.every((c) => String(datos[c.k] ?? '').trim() === '')) return; // fila vacía
    const txt = Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, typeof v === 'number' && !k.startsWith('fecha') ? String(v) : typeof v === 'string' ? v.trim() : v])) as any;
    // la fila de ejemplo de la plantilla se ignora
    if (norm(String(txt.rut)) === norm('12.345.678-5') && norm(String(txt.nombres)) === norm('JUAN ANDRÉS')) return;
    const errores: string[] = [], avisos: string[] = [];
    const rut = normalizarRut(String(txt.rut || ''));
    if (!txt.rut) errores.push('Falta el RUT');
    else if (!rutValido(String(txt.rut))) errores.push('RUT inválido (revisa el dígito verificador)');
    else if (vistos.has(rut)) errores.push(`RUT repetido (también en la fila ${vistos.get(rut)})`);
    else vistos.set(rut, fila);
    if (!txt.nombres) errores.push('Faltan los nombres');
    if (!txt.apellido_paterno) errores.push('Falta el apellido paterno');
    let contratista_id: string | null = null;
    if (!txt.contratista) errores.push('Falta el contratista');
    else if (norm(String(txt.contratista)) === norm(PROPIO_TXT) || norm(String(txt.contratista)) === 'propio') contratista_id = null;
    else if (porNombre.has(norm(String(txt.contratista)))) contratista_id = porNombre.get(norm(String(txt.contratista)))!;
    else errores.push(`Contratista «${txt.contratista}» no existe o no está activo`);
    const fi = aISO(datos.fecha_ingreso, XLSX), fn = aISO(datos.fecha_nacimiento, XLSX);
    if (fi === null) errores.push('Fecha de ingreso no válida (usa dd-mm-aaaa)');
    if (fn === null) avisos.push('Fecha de nacimiento no válida: se omite');
    const cel = String(txt.celular || '').replace(/\D/g, '').replace(/^569(?=\d{8}$)/, '').replace(/^9(?=\d{8}$)/, '');
    if (txt.celular && !/^\d{8}$/.test(cel)) avisos.push('Celular no válido: se omite');
    txt.celular = /^\d{8}$/.test(cel) ? cel : '';
    if (!fi && fi !== null) avisos.push('Sin fecha de ingreso: se usa la de hoy');
    const fe = aISO(datos.fecha_emision, XLSX), fv = aISO(datos.cedula_vencimiento, XLSX);
    if (fe === null) avisos.push('Fecha de emisión no válida: se omite');
    if (fv === null) avisos.push('Vencimiento de cédula no válido: se omite');
    else if (fv && fv < hoyISO()) avisos.push('Cédula vencida');
    txt.fecha_emision = fe || ''; txt.cedula_vencimiento = fv || '';
    const sx = norm(String(txt.sexo || ''));
    txt.sexo = ['m', 'masculino', 'hombre'].includes(sx) ? 'M' : ['f', 'femenino', 'mujer'].includes(sx) ? 'F' : '';
    if (sx && !txt.sexo) avisos.push('Sexo no válido (M/F): se omite');
    const nac = norm(String(txt.nacionalidad || ''));
    const NAC: Record<string, string> = { chilena: 'CHL', chileno: 'CHL', chile: 'CHL', boliviana: 'BOL', boliviano: 'BOL', bolivia: 'BOL', peruana: 'PER', peruano: 'PER', peru: 'PER', venezolana: 'VEN', venezolano: 'VEN', venezuela: 'VEN', colombiana: 'COL', colombiano: 'COL', colombia: 'COL', haitiana: 'HTI', haitiano: 'HTI', haiti: 'HTI', argentina: 'ARG', argentino: 'ARG', ecuatoriana: 'ECU', ecuatoriano: 'ECU', paraguaya: 'PRY', paraguayo: 'PRY' };
    txt.nacionalidad = NAC[nac] ?? (/^[a-z]{3}$/.test(nac) ? nac.toUpperCase() : String(txt.nacionalidad || '').toUpperCase());
    txt.cedula_serie = String(txt.cedula_serie || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); // como lo guarda la lectura del carnet: sin puntos
    salida.push({ fila, datos: txt, rut, contratista_id, fecha_ingreso: fi || hoyISO(), fecha_nacimiento: fn || '', errores, avisos });
  });
  return salida;
}
