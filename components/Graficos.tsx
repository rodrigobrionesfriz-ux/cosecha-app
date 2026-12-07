'use client';
import { useState } from 'react';
import { num } from '@/lib/util';

export type Punto = { clave: string; etiqueta: string; valor: number; detalle?: string; color?: string };

/** Paleta categórica QSecha (validada para daltonismo sobre el fondo de tarjeta).
 *  El orden es fijo: cereza, azul, trigo, hoja, violeta, turquesa, naranja, magenta. */
export const PALETA = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];

/** Asigna un color estable a cada entidad (orden alfabético, no por ranking),
 *  así un contratista o variedad conserva su color aunque cambie de posición. */
export function asignarColores(claves: string[], desde = 0): Record<string, string> {
  const unicas = [...new Set(claves)].sort((a, b) => a.localeCompare(b));
  // 'desde' varía el color inicial entre gráficos; si no caben, parte del primero (sin dar la vuelta a la paleta)
  const ini = unicas.length + desde <= PALETA.length ? desde : 0;
  return Object.fromEntries(unicas.map((c, i) => [c, PALETA[(ini + i) % PALETA.length]]));
}

/** Leyenda de colores */
export function Leyenda({ items }: { items: { nombre: string; color: string }[] }) {
  if (items.length < 2) return null;
  return (
    <div className="leyenda">
      {items.map((it) => <span key={it.nombre}><i style={{ background: it.color }} />{it.nombre}</span>)}
    </div>
  );
}

/** Tarjeta de gráfico con título, subtítulo y botón para alternar a tabla */
export function TarjetaGrafico({ titulo, sub, tabla, children, color }: { titulo: string; sub?: string; tabla: React.ReactNode; children: React.ReactNode; color?: string }) {
  const [verTabla, setVerTabla] = useState(false);
  return (
    <section className="tarjeta graf" style={color ? ({ '--acento': color } as React.CSSProperties) : undefined}>
      <div className="graf-cab">
        <div>
          <h3>{titulo}</h3>
          {sub && <div className="muted">{sub}</div>}
        </div>
        <button className="chico no-print" onClick={() => setVerTabla(!verTabla)}>{verTabla ? 'Ver gráfico' : 'Ver tabla'}</button>
      </div>
      {verTabla ? <div className="tabla-wrap">{tabla}</div> : children}
    </section>
  );
}

/** Indicador general en grande + barras por contratista con línea del promedio general */
export function IndicadorPorGrupo({ general, unidad, datos, decimales = 1 }: { general: number; unidad: string; datos: Punto[]; decimales?: number }) {
  return (
    <div>
      <div className="ind-general"><span className="muted">General</span><b>{num(general, decimales)}</b><span className="muted">{unidad}</span></div>
      <BarrasH datos={[...datos].sort((a, b) => b.valor - a.valor)} unidad={unidad} decimales={decimales} referencia={general} />
      {datos.length > 1 && <div className="muted" style={{ fontSize: '.78rem', marginTop: '.3rem' }}>La línea punteada marca el promedio general.</div>}
    </div>
  );
}

function SinDatos() { return <div className="graf-vacio muted">Sin datos</div>; }

/** Barras horizontales (una serie): ranking por categoría */
export function BarrasH({ datos, unidad = '', max: maxFijo, color = 'var(--s4)', colores, decimales = 0, referencia }: { datos: Punto[]; unidad?: string; max?: number; color?: string; colores?: Record<string, string>; decimales?: number; referencia?: number }) {
  if (!datos.length) return <SinDatos />;
  const max = maxFijo ?? Math.max(...datos.map((d) => d.valor), referencia ?? 0, 1);
  return (
    <div className="barras-h">
      {datos.map((d) => (
        <div key={d.clave} className="bh-fila" title={`${d.etiqueta}: ${num(d.valor, decimales)} ${unidad}${d.detalle ? ' · ' + d.detalle : ''}`}>
          <div className="bh-et">{d.etiqueta}</div>
          <div className="bh-pista">
            <div className="bh-barra" style={{ width: `${(d.valor / max) * 100}%`, background: d.color ?? colores?.[d.clave] ?? color }} />
            {referencia != null && <div className="bh-ref" style={{ left: `${(referencia / max) * 100}%` }} />}
          </div>
          <div className="bh-v">{num(d.valor, decimales)}</div>
        </div>
      ))}
    </div>
  );
}

/** Columnas verticales (una serie) con tooltip al pasar el mouse o tocar */
export function Columnas({ datos, unidad = '', alto = 180, color = 'var(--s4)' }: { datos: Punto[]; unidad?: string; alto?: number; color?: string }) {
  const [activo, setActivo] = useState<number | null>(null);
  if (!datos.length) return <SinDatos />;
  const max = Math.max(...datos.map((d) => d.valor), 1);
  const paso = Math.max(1, Math.ceil(datos.length / 12)); // etiquetas del eje sin amontonarse
  const a = activo != null ? datos[activo] : null;
  return (
    <div className="columnas" onMouseLeave={() => setActivo(null)}>
      <div className="col-tip" style={{ visibility: a ? 'visible' : 'hidden' }}>
        {a ? <><b>{a.etiqueta}</b> · {num(a.valor)} {unidad}{a.detalle ? <span className="muted"> · {a.detalle}</span> : null}</> : '·'}
      </div>
      <div className="col-area" style={{ height: alto }}>
        {datos.map((d, i) => (
          <div key={d.clave} className={`col-celda ${activo === i ? 'activa' : ''}`} onMouseEnter={() => setActivo(i)} onClick={() => setActivo(i)}>
            <div className="col-barra" style={{ height: `${(d.valor / max) * 100}%`, background: d.color ?? color }} />
          </div>
        ))}
      </div>
      <div className="col-eje">
        {datos.map((d, i) => <div key={d.clave} className="col-et">{i % paso === 0 ? d.etiqueta : ''}</div>)}
      </div>
    </div>
  );
}

/** Columnas apiladas: una columna por día, un segmento por serie (p. ej. contratista) */
export function ColumnasApiladas({ datos, series, colores, unidad = '', alto = 180 }: {
  datos: { clave: string; etiqueta: string; total: number; por: Record<string, number> }[];
  series: string[]; colores: Record<string, string>; unidad?: string; alto?: number;
}) {
  const [activo, setActivo] = useState<number | null>(null);
  if (!datos.length) return <SinDatos />;
  const max = Math.max(...datos.map((d) => d.total), 1);
  const paso = Math.max(1, Math.ceil(datos.length / 12));
  const a = activo != null ? datos[activo] : null;
  return (
    <div className="columnas" onMouseLeave={() => setActivo(null)}>
      <div className="col-tip" style={{ visibility: a ? 'visible' : 'hidden' }}>
        {a ? <><b>{a.etiqueta}</b> · {num(a.total)} {unidad}<span className="muted"> · {series.filter((s) => a.por[s]).map((s) => `${s} ${a.por[s]}`).join(' · ')}</span></> : '·'}
      </div>
      <div className="col-area" style={{ height: alto }}>
        {datos.map((d, i) => (
          <div key={d.clave} className={`col-celda ${activo === i ? 'activa' : ''}`} onMouseEnter={() => setActivo(i)} onClick={() => setActivo(i)}>
            <div className="col-pila" style={{ height: `${(d.total / max) * 100}%` }}>
              {series.filter((s) => d.por[s]).map((s) => (
                <div key={s} className="col-seg" style={{ flexGrow: d.por[s], background: colores[s] }} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="col-eje">
        {datos.map((d, i) => <div key={d.clave} className="col-et">{i % paso === 0 ? d.etiqueta : ''}</div>)}
      </div>
      <Leyenda items={series.map((s) => ({ nombre: s, color: colores[s] }))} />
    </div>
  );
}

/** Tabla simple de puntos */
export function TablaPuntos({ datos, cab, unidad }: { datos: Punto[]; cab: string; unidad: string }) {
  return (
    <table>
      <thead><tr><th>{cab}</th><th className="n">{unidad}</th><th>Detalle</th></tr></thead>
      <tbody>
        {!datos.length && <tr><td colSpan={3} className="muted">Sin datos.</td></tr>}
        {datos.map((d) => <tr key={d.clave}><td>{d.etiqueta}</td><td className="n">{num(d.valor)}</td><td className="muted">{d.detalle || ''}</td></tr>)}
      </tbody>
    </table>
  );
}

/** Líneas con varias series sobre categorías comunes (p. ej. cuarteles en el eje X, una línea por variedad).
 *  Un valor null deja la serie sin punto en esa categoría (la combinación no existe). */
export function Lineas({ categorias, series, unidad = '', alto = 200, decimales = 0 }: {
  categorias: { clave: string; etiqueta: string }[];
  series: { nombre: string; color: string; valores: (number | null)[] }[];
  unidad?: string; alto?: number; decimales?: number;
}) {
  const [activo, setActivo] = useState<number | null>(null);
  const todos = series.flatMap((s) => s.valores).filter((v): v is number => v != null);
  if (!categorias.length || !todos.length) return <SinDatos />;
  // máximo "redondo" para que las líneas guía caigan en números legibles
  const bruto = Math.max(...todos, 1);
  const mag = Math.pow(10, Math.floor(Math.log10(bruto)));
  const max = Math.ceil(bruto / mag / (bruto / mag > 5 ? 2 : 1)) * mag * (bruto / mag > 5 ? 2 : 1);
  const W = 600, H = alto, pl = 46, pr = 12, pt = 10, pb = 26;
  const n = categorias.length;
  const x = (i: number) => pl + (n === 1 ? (W - pl - pr) / 2 : (i * (W - pl - pr)) / (n - 1));
  const y = (v: number) => pt + (1 - v / max) * (H - pt - pb);
  const guias = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const corto = (v: number) => (v >= 1000 ? `${num(v / 1000, v % 1000 ? 1 : 0)} mil` : num(v));
  const a = activo != null ? categorias[activo] : null;
  return (
    <div className="lineas" onMouseLeave={() => setActivo(null)}>
      <div className="col-tip" style={{ visibility: a ? 'visible' : 'hidden' }}>
        {a ? <><b>{a.etiqueta}</b>{series.map((s) => s.valores[activo!] != null && (
          <span key={s.nombre} className="muted"> · <i className="punto-ley" style={{ background: s.color }} />{s.nombre} {num(s.valores[activo!]!, decimales)} {unidad}</span>
        ))}</> : '·'}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Gráfico de líneas: ${series.map((s) => s.nombre).join(', ')}`} style={{ display: 'block', overflow: 'visible' }}>
        {guias.map((g) => (
          <g key={g}>
            <line x1={pl} x2={W - pr} y1={y(g)} y2={y(g)} stroke="var(--borde)" strokeWidth={1} />
            <text x={pl - 6} y={y(g) + 4} textAnchor="end" fontSize={11} fill="var(--gris)">{corto(g)}</text>
          </g>
        ))}
        {activo != null && <line x1={x(activo)} x2={x(activo)} y1={pt} y2={H - pb} stroke="var(--gris)" strokeDasharray="3 3" />}
        {series.map((s) => {
          // tramos continuos entre valores no nulos
          const tramos: string[] = []; let t: string[] = [];
          s.valores.forEach((v, i) => { if (v == null) { if (t.length) tramos.push(t.join(' ')); t = []; } else t.push(`${x(i)},${y(v)}`); });
          if (t.length) tramos.push(t.join(' '));
          return (
            <g key={s.nombre}>
              {tramos.map((p, i) => <polyline key={i} points={p} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />)}
              {s.valores.map((v, i) => v != null && <circle key={i} cx={x(i)} cy={y(v)} r={activo === i ? 5.5 : 4} fill={s.color} stroke="var(--blanco)" strokeWidth={2} />)}
            </g>
          );
        })}
        {categorias.map((c, i) => <text key={c.clave} x={x(i)} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--gris)">{c.etiqueta}</text>)}
        {/* zonas para el puntero: una franja por categoría */}
        {categorias.map((c, i) => {
          const w = n === 1 ? W - pl - pr : (W - pl - pr) / (n - 1);
          return <rect key={c.clave} x={x(i) - w / 2} y={pt} width={w} height={H - pt - pb} fill="transparent" onMouseEnter={() => setActivo(i)} onClick={() => setActivo(i)} />;
        })}
      </svg>
      <Leyenda items={series.map((s) => ({ nombre: s.nombre, color: s.color }))} />
    </div>
  );
}
