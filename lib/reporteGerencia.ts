/**
 * Reporte a gerencia: KPIs y gráficos principales del dashboard, según los filtros aplicados.
 * PDF carta vertical: 2 páginas de KPIs y gráficos, más una página con la tabla de kg/ha por cuartel, con gráficos vectoriales dibujados con jsPDF.
 */
import { num } from '@/lib/util';

export type PuntoG = { etiqueta: string; valor: number; color?: string };
export type Kpi = { v: string; l: string; color?: string; destacado?: boolean };
export type Grafico =
  | { tipo: 'columnas'; titulo: string; sub?: string; unidad: string; datos: PuntoG[]; color: string }
  | { tipo: 'barras'; titulo: string; sub?: string; unidad: string; datos: PuntoG[]; color?: string; max?: number }
  | { tipo: 'indicador'; titulo: string; sub?: string; unidad: string; general: number; decimales?: number; datos: PuntoG[] }
  | { tipo: 'apiladas'; titulo: string; sub?: string; unidad: string; categorias: string[]; series: string[]; colores: Record<string, string>; valores: Record<string, number>[] };

export type DatosGerencia = {
  empresa: string;
  empresaRut?: string;
  periodo: string;
  filtros: string;
  resumen: string[];
  kpis: { titulo: string; items: Kpi[] }[];
  pagina1: Grafico[]; // el primero va a todo el ancho, el resto en pares
  pagina2: Grafico[];
  contratistas: { nombre: string; pct: string; base: number; recargo: number }[];
  acopio?: Kpi[];
  /** Tabla de kg/ha por cuartel (solo cuarteles con cosecha en el período); va en una página propia */
  cuarteles?: { huerto: string; cuartel: string; variedad: string; color?: string; ha: number; kilos: number; envases: number; kgHa: number; vsVariedad: number | null }[];
};

const VARS: Record<string, string> = {
  '--s1': '#c2263d', '--s2': '#2f73c9', '--s3': '#d99a0b', '--s4': '#2e8b47',
  '--s5': '#7552d6', '--s6': '#0e9f97', '--s7': '#e8702a', '--s8': '#d1508f',
};
/** Convierte 'var(--s4)' o '#rrggbb' a RGB */
function rgb(c?: string): [number, number, number] {
  let h = c || '#2e8b47';
  const m = h.match(/var\((--[\w-]+)\)/);
  if (m) h = VARS[m[1]] || '#2e8b47';
  if (!h.startsWith('#')) h = '#2e8b47';
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}
const VERDE: [number, number, number] = [31, 74, 39];
const TINTA: [number, number, number] = [35, 35, 35];
const GRIS: [number, number, number] = [110, 110, 110];
const BORDE: [number, number, number] = [226, 219, 202];

/** Valor compacto para etiquetas de eje y barras: 12.345 → 12,3 mil */
function corto(v: number) {
  const a = Math.abs(v);
  if (a >= 1e6) return num(v / 1e6, 1) + ' M';
  if (a >= 1e4) return num(v / 1e3, 0) + ' mil';
  return num(v, v % 1 && a < 100 ? 1 : 0);
}
function techo(max: number) {
  if (max <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  for (const f of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (f * p >= max) return f * p;
  return 10 * p;
}

export async function pdfGerencia(d: DatosGerencia) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 11;
  const AN = W - 2 * M;
  const emitido = new Date().toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
  let y = 0;

  const color = (c: [number, number, number]) => doc.setTextColor(c[0], c[1], c[2]);
  const encabezado = (pag: number) => {
    doc.setFillColor(...VERDE); doc.rect(0, 0, W, 20, 'F');
    doc.setFillColor(179, 25, 47); doc.rect(0, 20, W, 1.2, 'F');
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
    doc.text(d.empresa || 'Reporte de cosecha', M, 9);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    if (d.empresaRut) doc.text(`RUT ${d.empresaRut}`, M, 14.5);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5);
    doc.text('REPORTE DE COSECHA A GERENCIA', W - M, 9, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    doc.text(d.periodo + (pag > 1 ? ' · continuación' : ''), W - M, 14.5, { align: 'right' });
    y = 26;
  };
  const pie = () => {
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); color(GRIS);
      doc.text(`Emitido ${emitido} · QSecha`, M, H - 6);
      doc.text(`Página ${i} de ${n}`, W - M, H - 6, { align: 'right' });
    }
  };
  const seccion = (t: string) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); color(VERDE);
    doc.text(t, M, y + 4); y += 7;
  };

  // ---------- KPIs ----------
  function filaKpis(items: Kpi[], alto = 15) {
    const gap = 2.5, n = Math.max(items.length, 1), w = (AN - gap * (n - 1)) / n;
    items.forEach((k, i) => {
      const x = M + i * (w + gap);
      if (k.destacado) { doc.setFillColor(227, 238, 216); doc.setDrawColor(47, 107, 58); }
      else { doc.setFillColor(255, 253, 247); doc.setDrawColor(...BORDE); }
      doc.setLineWidth(0.25); doc.roundedRect(x, y, w, alto, 1.5, 1.5, 'FD');
      if (!k.destacado) { doc.setFillColor(...rgb(k.color)); doc.rect(x + 0.6, y, w - 1.2, 1.1, 'F'); }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(n > 4 ? 12 : 13.5); color(k.destacado ? [31, 74, 39] : TINTA);
      doc.text(k.v, x + 3, y + 7.6);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); color(GRIS);
      const l = doc.splitTextToSize(k.l, w - 5) as string[];
      doc.text(l.slice(0, 2), x + 3, y + 11.3);
    });
    y += alto + 2.5;
  }

  // ---------- Gráficos ----------
  function marco(x: number, yy: number, w: number, h: number, g: Grafico) {
    doc.setFillColor(255, 253, 247); doc.setDrawColor(...BORDE); doc.setLineWidth(0.25);
    doc.roundedRect(x, yy, w, h, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); color(TINTA);
    doc.text(g.titulo, x + 3, yy + 5.2);
    if (g.sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); color(GRIS); doc.text((doc.splitTextToSize(g.sub, w - 6) as string[])[0], x + 3, yy + 9); }
    return { x: x + 3, y: yy + (g.sub ? 12 : 9), w: w - 6, h: h - (g.sub ? 14 : 11) };
  }
  function sinDatos(a: { x: number; y: number; w: number; h: number }) {
    doc.setFont('helvetica', 'italic'); doc.setFontSize(8); color(GRIS);
    doc.text('Sin datos en el período', a.x + a.w / 2, a.y + a.h / 2, { align: 'center' });
  }
  function ejeY(a: { x: number; y: number; w: number; h: number }, max: number, izq: number, fmt: (v: number) => string = corto) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.3); color(GRIS);
    doc.setDrawColor(232, 228, 216); doc.setLineWidth(0.15);
    for (let i = 0; i <= 4; i++) {
      const yy = a.y + a.h - (a.h * i) / 4;
      doc.line(a.x + izq, yy, a.x + a.w, yy);
      doc.text(fmt((max * i) / 4), a.x + izq - 1.2, yy + 1, { align: 'right' });
    }
  }
  /**
   * Columnas con las mismas proporciones que el dashboard de escritorio: la columna más alta ocupa todo el alto,
   * cada columna llena su espacio (2 px de separación, máximo 64 px ≈ 17 mm de ancho) y la etiqueta muestra el valor
   * completo con separador de miles y sin decimales.
   */
  function columnas(a: { x: number; y: number; w: number; h: number }, g: Extract<Grafico, { tipo: 'columnas' }>) {
    if (!g.datos.length) return sinDatos(a);
    const entero = (v: number) => num(Math.round(v), 0);
    const max = Math.max(...g.datos.map((p) => p.valor), 1);
    const n = g.datos.length;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.3);
    const izq = Math.max(9, doc.getTextWidth(entero(max)) + 2.5), abajo = 5;
    const paso = (a.w - izq) / n, sep = 0.55, bw = Math.max(Math.min(paso - sep, 17), 0.4);
    // etiqueta de valor: horizontal si cabe en el espacio de la columna; si no, vertical sobre la barra
    doc.setFont('helvetica', 'bold');
    let fs = 6.6; doc.setFontSize(fs);
    const ancho = () => doc.getTextWidth(entero(max));
    if (ancho() > paso - 0.3) { fs = 5.4; doc.setFontSize(fs); }
    const vertical = ancho() > paso - 0.3;
    const arriba = vertical ? ancho() + 1.8 : 4.5;
    const area = { x: a.x, y: a.y + arriba, w: a.w, h: a.h - abajo - arriba };
    ejeY(area, max, izq, entero);
    const cada = Math.max(1, Math.ceil(n / 12)); // igual que el escritorio: máximo ~12 etiquetas en el eje
    const [r, gg, b] = rgb(g.color);
    g.datos.forEach((p, i) => {
      const h = Math.max((p.valor / max) * area.h, p.valor > 0 ? 0.5 : 0), x = area.x + izq + i * paso + (paso - bw) / 2;
      doc.setFillColor(r, gg, b);
      if (h > 0) doc.rect(x, area.y + area.h - h, bw, h, 'F');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.2); color(GRIS);
      if (i % cada === 0) doc.text(p.etiqueta, x + bw / 2, area.y + area.h + 3.6, { align: 'center' });
      if (p.valor > 0) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(fs); color(TINTA);
        const t = entero(p.valor), top = area.y + area.h - h - 1;
        if (vertical) doc.text(t, x + bw / 2 + fs * 0.12, top, { angle: 90 });
        else doc.text(t, x + bw / 2, top, { align: 'center' });
      }
    });
  }
  function barras(a: { x: number; y: number; w: number; h: number }, g: Extract<Grafico, { tipo: 'barras' }>) {
    const max0 = g.max ?? 10;
    const lista = [...g.datos].sort((p, q) => q.valor - p.valor);
    const datos = lista.slice(0, max0);
    if (!datos.length) return sinDatos(a);
    const resto = lista.length - datos.length;
    const etq = Math.min(a.w * 0.36, 40), der = 15;
    const alto = Math.min((a.h - (resto ? 4 : 0)) / datos.length, 7.5), bh = alto * 0.68;
    const max = Math.max(...datos.map((p) => p.valor)) || 1;
    datos.forEach((p, i) => {
      const yy = a.y + i * alto;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); color(TINTA);
      doc.text((doc.splitTextToSize(p.etiqueta, etq - 1.5) as string[])[0], a.x, yy + bh / 2 + 1.6);
      const w = ((a.w - etq - der) * p.valor) / max;
      doc.setFillColor(...rgb(p.color || g.color));
      if (w > 0) doc.rect(a.x + etq, yy + (alto - bh) / 2, Math.max(w, 0.6), bh, 'F');
      color(GRIS); doc.setFontSize(6.5);
      doc.text(num(p.valor) + (g.unidad ? ' ' + g.unidad : ''), a.x + etq + w + 1.2, yy + bh / 2 + 1.6);
    });
    if (resto) { doc.setFont('helvetica', 'italic'); doc.setFontSize(6.5); color(GRIS); doc.text(`+ ${resto} más (ver dashboard)`, a.x, a.y + datos.length * alto + 3); }
  }
  function apiladas(a: { x: number; y: number; w: number; h: number }, g: Extract<Grafico, { tipo: 'apiladas' }>) {
    if (!g.categorias.length) return sinDatos(a);
    const ley = g.series.length > 1 ? 5 : 0;
    const izq = 9, abajo = 5, area = { x: a.x, y: a.y + 2, w: a.w, h: a.h - abajo - 2 - ley };
    const tot = g.valores.map((v) => g.series.reduce((s, k) => s + (v[k] || 0), 0));
    const max = techo(Math.max(...tot));
    ejeY(area, max, izq);
    const n = g.categorias.length, paso = (area.w - izq) / n, bw = Math.min(paso * 0.72, 14);
    const cada = Math.ceil(n / Math.floor((area.w - izq) / 9));
    g.categorias.forEach((c, i) => {
      const x = area.x + izq + i * paso + (paso - bw) / 2;
      let base = area.y + area.h;
      for (const s of g.series) {
        const h = ((g.valores[i][s] || 0) / max) * area.h;
        if (h <= 0) continue;
        doc.setFillColor(...rgb(g.colores[s])); doc.rect(x, base - h, bw, h, 'F');
        doc.setDrawColor(255, 253, 247); doc.setLineWidth(0.3); doc.line(x, base - h, x + bw, base - h);
        base -= h;
      }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.2); color(GRIS);
      if (i % cada === 0) doc.text(c, x + bw / 2, area.y + area.h + 3.6, { align: 'center' });
      if (n <= 16 && tot[i]) { color(TINTA); doc.text(String(tot[i]), x + bw / 2, base - 0.9, { align: 'center' }); }
    });
    if (ley) {
      let x = a.x + izq; const yy = a.y + a.h - 1;
      doc.setFontSize(6.5);
      for (const s of g.series) {
        doc.setFillColor(...rgb(g.colores[s])); doc.rect(x, yy - 2.2, 2.6, 2.6, 'F');
        color(TINTA); doc.text(s, x + 3.6, yy); x += 3.6 + doc.getTextWidth(s) + 4;
        if (x > a.x + a.w - 20) break;
      }
    }
  }
  /** Tarjeta: valor general grande y barras por contratista */
  function indicador(a: { x: number; y: number; w: number; h: number }, g: Extract<Grafico, { tipo: 'indicador' }>) {
    const dec = g.decimales ?? 1;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); color(GRIS);
    doc.text('GENERAL', a.x, a.y + 2.5);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(17); color(VERDE);
    const v = num(g.general, dec);
    doc.text(v, a.x, a.y + 9.5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); color(GRIS);
    doc.text(g.unidad + ' al día', a.x + doc.getTextWidth(v) * (17 / 8) + 1.5, a.y + 9.5);
    doc.setDrawColor(...BORDE); doc.setLineWidth(0.2); doc.line(a.x, a.y + 12, a.x + a.w, a.y + 12);
    const lista = [...g.datos].sort((p, q) => q.valor - p.valor);
    if (!lista.length) return sinDatos({ ...a, y: a.y + 12, h: a.h - 12 });
    const zona = { x: a.x, y: a.y + 14, w: a.w, h: a.h - 14 };
    const alto = Math.min(zona.h / lista.length, 7.5), bh = alto * 0.6, etq = Math.min(a.w * 0.48, 48), der = 12;
    const max = Math.max(...lista.map((p) => p.valor), g.general) || 1;
    // referencia (debajo de barras y valores) del promedio general
    const xg = a.x + etq + ((a.w - etq - der) * g.general) / max;
    doc.setDrawColor(...VERDE); doc.setLineWidth(0.3); doc.setLineDashPattern([0.8, 0.8], 0);
    doc.line(xg, zona.y - 0.5, xg, zona.y + lista.length * alto); doc.setLineDashPattern([], 0);
    lista.forEach((p, i) => {
      const yy = zona.y + i * alto;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); color(TINTA);
      doc.text((doc.splitTextToSize(p.etiqueta, etq - 1.5) as string[])[0], a.x, yy + bh / 2 + 1.5);
      const w = ((a.w - etq - der) * p.valor) / max;
      doc.setFillColor(...rgb(p.color)); if (w > 0) doc.rect(a.x + etq, yy + (alto - bh) / 2, Math.max(w, 0.6), bh, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7); color(TINTA);
      const tv = num(p.valor, dec), xv = a.x + etq + w + 1.2;
      doc.setFillColor(255, 253, 247); doc.rect(xv - 0.4, yy + bh / 2 - 1.4, doc.getTextWidth(tv) + 0.8, 3.6, 'F'); // fondo para que no lo cruce la línea del promedio
      doc.text(tv, xv, yy + bh / 2 + 1.5);
    });
  }
  function grafico(x: number, yy: number, w: number, h: number, g: Grafico) {
    const a = marco(x, yy, w, h, g);
    if (g.tipo === 'indicador') indicador(a, g);
    else if (g.tipo === 'columnas') columnas(a, g);
    else if (g.tipo === 'barras') barras(a, g);
    else apiladas(a, g);
  }
  /** El primero a todo el ancho, el resto en pares */
  function bloqueGraficos(gs: Grafico[], altoAncho: number, altoPar: number) {
    if (!gs.length) return;
    const [primero, ...resto] = gs;
    grafico(M, y, AN, altoAncho, primero); y += altoAncho + 3;
    const w = (AN - 3) / 2;
    for (let i = 0; i < resto.length; i += 2) {
      grafico(M, y, resto[i + 1] ? w : AN, altoPar, resto[i]);
      if (resto[i + 1]) grafico(M + w + 3, y, w, altoPar, resto[i + 1]);
      y += altoPar + 3;
    }
  }

  // ================= Página 1 =================
  encabezado(1);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); color(GRIS);
  doc.text(`Filtros: ${d.filtros}`, M, y); y += 4;
  if (d.resumen.length) {
    doc.setFontSize(8.3);
    const lineas = doc.splitTextToSize(d.resumen.join(' '), AN - 8) as string[];
    const h = lineas.length * 3.8 + 4;
    doc.setFillColor(246, 242, 230); doc.roundedRect(M, y, AN, h, 1.5, 1.5, 'F');
    doc.setFillColor(...VERDE); doc.rect(M, y, 1.2, h, 'F');
    doc.setFontSize(8.3); color(TINTA); doc.text(lineas, M + 4, y + 4.6);
    y += h + 3;
  }
  for (const g of d.kpis) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); color(VERDE);
    doc.text(g.titulo.toUpperCase(), M, y + 2.5); y += 4;
    filaKpis(g.items);
  }
  y += 1;
  const libre1 = H - 12 - y;
  const pares1 = Math.ceil((d.pagina1.length - 1) / 2);
  const altoA = Math.min(58, libre1 * 0.4), altoP = pares1 ? Math.min(62, (libre1 - altoA - 3 - pares1 * 3) / pares1) : 0;
  bloqueGraficos(d.pagina1, altoA, altoP);

  // ================= Página 2 =================
  doc.addPage(); encabezado(2);
  const tieneTabla = d.contratistas.length > 0;
  const altoTabla = tieneTabla ? 16 + (d.contratistas.length + 1) * 5.2 : 0;
  const altoAcopio = d.acopio?.length ? 22 : 0;
  const libre2 = H - 12 - y - altoTabla - altoAcopio;
  // Filas: el primero a todo el ancho y luego pares. Las tarjetas de indicador tienen alto propio (según cuántos contratistas
  // muestran); el resto de las filas se reparte el espacio que queda.
  const filas2: Grafico[][] = d.pagina2.length ? [[d.pagina2[0]]] : [];
  for (let i = 1; i < d.pagina2.length; i += 2) filas2.push(d.pagina2.slice(i, i + 2));
  const fijo = (f: Grafico[]) => {
    const n = Math.max(0, ...f.map((g) => (g.tipo === 'indicador' ? g.datos.length : -1)));
    return f.some((g) => g.tipo === 'indicador') ? Math.min(62, Math.max(40, 28 + n * 6.5)) : 0;
  };
  const totalFijo = filas2.reduce((t, f) => t + fijo(f), 0);
  const flexibles = filas2.filter((f) => !fijo(f)).length;
  const altoFlex = flexibles ? Math.min(62, (libre2 - totalFijo - filas2.length * 3) / flexibles) : 0;
  const w2 = (AN - 3) / 2;
  for (const f of filas2) {
    const h = fijo(f) || altoFlex;
    if (f.length === 1) grafico(M, y, AN, h, f[0]);
    else { grafico(M, y, w2, h, f[0]); grafico(M + w2 + 3, y, w2, h, f[1]); }
    y += h + 3;
  }

  if (d.acopio?.length) { seccion('Acopio'); filaKpis(d.acopio, 13); }

  if (tieneTabla) {
    seccion('Pago a contratistas');
    const cols = [{ t: 'Contratista', w: 70 }, { t: '% asignado', w: 22, der: true }, { t: 'Pago a sus trabajadores', w: 38, der: true }, { t: 'A pagar al contratista', w: 38, der: true }, { t: 'Total', w: 32, der: true }];
    const esc = AN / cols.reduce((s, c) => s + c.w, 0);
    const fila = (celdas: string[], tipo: 'cab' | 'par' | 'impar' | 'total') => {
      const h = tipo === 'cab' ? 6 : 5.2;
      if (tipo === 'cab') doc.setFillColor(...VERDE);
      else if (tipo === 'total') doc.setFillColor(227, 238, 216);
      else if (tipo === 'impar') doc.setFillColor(249, 244, 232);
      if (tipo !== 'par') doc.rect(M, y, AN, h, 'F');
      doc.setFont('helvetica', tipo === 'cab' || tipo === 'total' ? 'bold' : 'normal'); doc.setFontSize(7.6);
      if (tipo === 'cab') doc.setTextColor(255); else color(TINTA);
      let x = M;
      cols.forEach((c, i) => { const w = c.w * esc; doc.text(celdas[i], c.der ? x + w - 1.5 : x + 1.5, y + h - 1.7, { align: c.der ? 'right' : 'left' }); x += w; });
      y += h;
    };
    fila(cols.map((c) => c.t), 'cab');
    d.contratistas.forEach((c, i) => fila([c.nombre, c.pct, '$' + num(c.base), '$' + num(c.recargo), '$' + num(c.base + c.recargo)], i % 2 ? 'impar' : 'par'));
    const tb = d.contratistas.reduce((s, c) => s + c.base, 0), tr = d.contratistas.reduce((s, c) => s + c.recargo, 0);
    fila(['TOTAL', '', '$' + num(tb), '$' + num(tr), '$' + num(tb + tr)], 'total');
  }

  // ================= Página 3: kg/ha por cuartel =================
  if (d.cuarteles?.length) {
    doc.addPage(); encabezado(3);
    seccion('Kg por hectárea por cuartel'); y += 0.5;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); color(GRIS);
    const nota = doc.splitTextToSize('Se incluyen solo los cuarteles con cosecha en el período. Kg/ha: kilos cosechados en el cuartel divididos por sus hectáreas. '
      + 'vs variedad: cuánto más (+) o menos (-) rindió el cuartel respecto del promedio de su variedad, calculado como los kilos totales de la variedad divididos por las hectáreas totales de sus cuarteles con cosecha.', AN) as string[];
    doc.text(nota, M, y); y += nota.length * 3.3 + 1.5;
    const cols = [
      { t: 'Huerto', w: 30 }, { t: 'Cuartel', w: 30 }, { t: 'Variedad', w: 26 }, { t: 'Ha', w: 14, der: true },
      { t: 'Kilos', w: 20, der: true }, { t: 'Envases', w: 16, der: true }, { t: 'Kg/ha', w: 18, der: true }, { t: '', w: 30 }, { t: 'vs variedad', w: 18, der: true },
    ];
    const esc = AN / cols.reduce((s, c) => s + c.w, 0);
    const maxKgHa = Math.max(...d.cuarteles.map((c) => c.kgHa), 1);
    const fila = (celdas: string[], tipo: 'cab' | 'par' | 'impar' | 'total', barra?: { v: number; color?: string }) => {
      const h = tipo === 'cab' ? 6 : 5.4;
      if (y + h > H - 14) { doc.addPage(); encabezado(doc.getNumberOfPages()); }
      if (tipo === 'cab') doc.setFillColor(...VERDE);
      else if (tipo === 'total') doc.setFillColor(227, 238, 216);
      else if (tipo === 'impar') doc.setFillColor(249, 244, 232);
      if (tipo !== 'par') doc.rect(M, y, AN, h, 'F');
      doc.setFont('helvetica', tipo === 'cab' || tipo === 'total' ? 'bold' : 'normal'); doc.setFontSize(7.6);
      let x = M;
      cols.forEach((c, i) => {
        const w = c.w * esc;
        if (tipo === 'cab') doc.setTextColor(255); else color(TINTA);
        if (i === 7 && barra && barra.v > 0) { doc.setFillColor(...rgb(barra.color)); doc.rect(x + 1, y + 1.3, Math.max(((w - 2) * barra.v) / maxKgHa, 0.6), h - 2.6, 'F'); }
        const t = celdas[i] ?? '';
        if (t) doc.text((doc.splitTextToSize(t, w - 2.5) as string[])[0], c.der ? x + w - 1.5 : x + 1.5, y + h - 1.75, { align: c.der ? 'right' : 'left' });
        x += w;
      });
      y += h;
    };
    const pct = (v: number | null) => (v == null ? '' : (v >= 0 ? '+' : '') + num(v, 0) + '%');
    fila(cols.map((c) => c.t), 'cab');
    d.cuarteles.forEach((c, i) => fila([c.huerto, c.cuartel, c.variedad, num(c.ha, 2), num(c.kilos), num(c.envases), num(c.kgHa), '', pct(c.vsVariedad)], i % 2 ? 'impar' : 'par', { v: c.kgHa, color: c.color }));
    const ha = d.cuarteles.reduce((s, c) => s + c.ha, 0), kg = d.cuarteles.reduce((s, c) => s + c.kilos, 0), env = d.cuarteles.reduce((s, c) => s + c.envases, 0);
    fila(['TOTAL (ponderado)', `${d.cuarteles.length} cuarteles`, '', num(ha, 2), num(kg), num(env), ha ? num(kg / ha) : '-', '', ''], 'total');
  }

  pie();
  const nombre = 'Reporte_gerencia_' + d.periodo.replace(/[^\w]+/g, '_').replace(/^_|_$/g, '') + '.pdf';
  doc.save(nombre);
}
