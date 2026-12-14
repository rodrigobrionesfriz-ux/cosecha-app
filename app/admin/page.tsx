'use client';
import { useEffect, useMemo, useState } from 'react';
import { cargarEntregas, Fila } from '@/lib/reportes';
import { cargarTabla, useTabla } from '@/lib/datos';
import { supabase } from '@/lib/supabase';
import { fechaCL, formatearRut, hoyISO, horaCorta, num } from '@/lib/util';
import { useAuth } from '@/lib/auth';
import type { DatosGerencia, Grafico } from '@/lib/reporteGerencia';
import { asignarColores, BarrasH, Columnas, IndicadorPorGrupo, ColumnasApiladas, Leyenda, Lineas, PALETA, Punto, TablaPuntos, TarjetaGrafico } from '@/components/Graficos';

type Vista = 'Diario' | 'Temporada';

/** Inicio de temporada por defecto: 1 de julio del año agrícola en curso */
function inicioTemporada(hoy: string) {
  const [a, m] = hoy.split('-').map(Number);
  return `${m >= 7 ? a : a - 1}-07-01`;
}

function horaCL(iso: string) {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'America/Santiago' }).format(new Date(iso)));
}

function restarDias(iso: string, n: number) {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}
const etDia = (f: string) => f.slice(8, 10) + '/' + f.slice(5, 7);

/** Temporadas agrícolas (julio a junio) desde el primer año con cosecha hasta la actual */
function listaTemporadas(primera: string, hoy: string): string[] {
  const a0 = Number(inicioTemporada(primera).slice(0, 4)), a1 = Number(inicioTemporada(hoy).slice(0, 4));
  const l: string[] = [];
  for (let a = a1; a >= a0; a--) l.push(`${a}-${a + 1}`);
  return l;
}
function rangoTemporada(t: string, hoy: string): [string, string] {
  const a = Number(t.slice(0, 4));
  const fin = `${a + 1}-06-30`;
  return [`${a}-07-01`, fin < hoy ? fin : hoy];
}

type Acum = { clave: string; etiqueta: string; envases: number; kilos: number; trab: Set<string>; monto: number };
function acumular(filas: Fila[], clave: (f: Fila) => string, etiqueta: (f: Fila) => string) {
  const m = new Map<string, Acum>();
  for (const f of filas) {
    const k = clave(f);
    let a = m.get(k);
    if (!a) { a = { clave: k, etiqueta: etiqueta(f), envases: 0, kilos: 0, trab: new Set(), monto: 0 }; m.set(k, a); }
    a.envases += Number(f.cantidad);
    a.kilos += Number(f.kilos_estimados);
    a.monto += Number(f.monto || 0); // pago al trabajador (sin recargo de contratista)
    a.trab.add(f.trabajador_id);
  }
  return [...m.values()];
}

const aPuntos = (l: Acum[], detalle: (a: Acum) => string): Punto[] =>
  l.map((a) => ({ clave: a.clave, etiqueta: a.etiqueta, valor: Math.round(a.kilos), detalle: detalle(a) }));

export default function Dashboard() {
  const hoy = hoyISO();
  const { perfil } = useAuth();
  const [generando, setGenerando] = useState(false);
  const [vista, setVista] = useState<Vista>('Diario');
  const [fecha, setFecha] = useState(hoy);
  const [desde, setDesde] = useState(inicioTemporada(hoy));
  const [huertoId, setHuertoId] = useState('');
  const [especieId, setEspecieId] = useState('');
  const [variedadId, setVariedadId] = useState('');
  const [filas, setFilas] = useState<Fila[]>([]);
  const [bins, setBins] = useState<any[]>([]);
  const [porConciliar, setPorConciliar] = useState(0);
  const [primeraFecha, setPrimeraFecha] = useState(hoy);
  useEffect(() => {
    supabase.from('entregas').select('fecha').order('fecha').limit(1).then(({ data }) => { if (data?.[0]?.fecha) setPrimeraFecha(data[0].fecha); });
  }, []);
  const temporadas = listaTemporadas(primeraFecha, hoy);
  const temporadaSel = temporadas.find((t) => { const [d, h] = rangoTemporada(t, hoy); return d === desde && h === fecha; }) ?? '';
  function elegirTemporada(t: string) {
    if (!t) return;
    const [d, h] = rangoTemporada(t, hoy);
    setDesde(d); setFecha(h);
  }
  useEffect(() => {
    supabase.from('conciliaciones_bin').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente').then(({ count }) => setPorConciliar(count || 0));
  }, [filas]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const huertos = useTabla<any>('huertos', 'id,nombre', 'nombre');
  const cuarteles = useTabla<any>('cuarteles', 'id,nombre,huerto_id,variedad_id,superficie_ha', 'nombre');
  const [varHa, setVarHa] = useState(''); // variedad elegida en el gráfico de kg/ha por cuartel ('' = todas en líneas)
  const especies = useTabla<any>('especies', 'id,nombre', 'nombre');
  const variedades = useTabla<any>('variedades', 'id,nombre,especie_id', 'nombre');
  const variedadesF = variedades.filas.filter((v) => !especieId || v.especie_id === especieId);

  async function cargar() {
    setCargando(true);
    try {
      const ini = vista === 'Diario' ? restarDias(fecha, 6) : desde; // en diario: 7 días para tendencias
      const [f, b] = await Promise.all([
        cargarEntregas(ini, fecha, huertoId || undefined),
        cargarTabla<any>('v_bins', 'id,estado,origen,cuadrilla,abierto_por_nombre,huerto_id,especie_id,variedad_id,kilos,minutos_a_acopio', (q) => {
          let r = q.gte('fecha', ini).lte('fecha', fecha).neq('estado', 'anulado');
          if (huertoId) r = r.eq('huerto_id', huertoId);
          return r;
        }).catch(() => []),
      ]);
      setFilas(f);
      setBins(b);
      setError('');
    } catch (e: any) { setError(e.message); }
    setCargando(false);
  }
  useEffect(() => {
    cargar();
    if (vista !== 'Diario' || fecha !== hoy) return;
    const t = setInterval(cargar, 60000); // el día en curso se refresca solo
    return () => clearInterval(t);
  }, [vista, fecha, desde, huertoId]); // eslint-disable-line

  const delRango = filas.filter((f) => (!especieId || f.especie_id === especieId) && (!variedadId || f.variedad_id === variedadId));
  const delFiltro = vista === 'Diario' ? delRango.filter((f) => f.fecha === fecha) : delRango;
  const validasRango = delRango.filter((f) => f.estado === 'A');
  const validas = delFiltro.filter((f) => f.estado === 'A');
  const dupl = delFiltro.filter((f) => f.estado === 'D');

  const r = useMemo(() => {
    const envases = validas.reduce((s, f) => s + Number(f.cantidad), 0);
    const kilos = validas.reduce((s, f) => s + Number(f.kilos_estimados), 0);
    const pago = validas.reduce((s, f) => s + Number(f.monto_total ?? f.monto), 0);
    const pagoTrab = validas.reduce((s, f) => s + Number(f.monto || 0), 0);
    const recargo = validas.reduce((s, f) => s + Number(f.monto_recargo || 0), 0);
    // por contratista: base (pago a sus trabajadores), recargo y porcentajes aplicados
    const mc = new Map<string, { nombre: string; base: number; recargo: number; pcts: Set<number> }>();
    for (const f of validas) {
      if (!f.contratista_id) continue;
      const c = mc.get(f.contratista_id) || { nombre: f.contratista || 'Contratista', base: 0, recargo: 0, pcts: new Set<number>() };
      c.base += Number(f.monto || 0); c.recargo += Number(f.monto_recargo || 0);
      if (Number(f.porcentaje_contratista)) c.pcts.add(Number(f.porcentaje_contratista));
      mc.set(f.contratista_id, c);
    }
    const contratistas = [...mc.values()].sort((a, b) => b.recargo - a.recargo);
    // rendimiento por contratista (incluye propios): kilos y envases por jornada (trabajador-día)
    const mr = new Map<string, { nombre: string; kilos: number; envases: number; jornadas: Set<string> }>();
    for (const f of validas) {
      const k = f.contratista_id || '__propio';
      const c = mr.get(k) || { nombre: f.contratista_id ? f.contratista || 'Contratista' : 'Propio / interno', kilos: 0, envases: 0, jornadas: new Set<string>() };
      c.kilos += Number(f.kilos_estimados); c.envases += Number(f.cantidad); c.jornadas.add(f.trabajador_id + f.fecha);
      mr.set(k, c);
    }
    const rendContr = [...mr.entries()].map(([id, c]) => ({ id, nombre: c.nombre, kilos: c.kilos, envases: c.envases, jornadas: c.jornadas.size }));
    const trabajadores = new Set(validas.map((f) => f.trabajador_id)).size;
    const jornadas = new Set(validas.map((f) => f.trabajador_id + f.fecha)).size; // trabajador-día
    const dias = new Set(validas.map((f) => f.fecha)).size;

    const porCuadrilla = acumular(validas, (f) => f.cuadrilla || f.jefe || 'Sin cuadrilla', (f) => f.cuadrilla || f.jefe || 'Sin cuadrilla')
      .sort((a, b) => b.kilos - a.kilos);
    const porCuartel = acumular(validas, (f) => f.huerto + '|' + f.cuartel + '|' + (f.variedad || ''), (f) => `${f.cuartel}${f.variedad ? ' (' + f.variedad + ')' : ''}`)
      .sort((a, b) => b.kilos - a.kilos);
    const porVariedad = acumular(validas, (f) => f.variedad || 'Sin variedad', (f) => f.variedad || 'Sin variedad').sort((a, b) => b.kilos - a.kilos);
    const porTrab = acumular(validas, (f) => f.trabajador_id, (f) => f.trabajador).sort((a, b) => b.kilos - a.kilos);

    // Por hora (diario): kilos y trabajadores distintos que entregaron en esa hora
    const horas = acumular(validas, (f) => String(horaCL(f.leido_en)).padStart(2, '0'), (f) => `${String(horaCL(f.leido_en)).padStart(2, '0')}h`)
      .sort((a, b) => a.clave.localeCompare(b.clave));
    // Por día (temporada)
    const porDia = acumular(validas, (f) => f.fecha, (f) => f.fecha.slice(8, 10) + '/' + f.fecha.slice(5, 7))
      .sort((a, b) => a.clave.localeCompare(b.clave));

    // Top 10 por trabajador: kilos por hora (primera a última lectura de cada día, mínimo 1 h) y kilos por día trabajado
    const tw = new Map<string, { nombre: string; contratista: string; kilos: number; dias: Map<string, { ini: number; fin: number }> }>();
    for (const f of validas) {
      const t = tw.get(f.trabajador_id) || { nombre: f.trabajador, contratista: f.contratista || 'Propio', kilos: 0, dias: new Map() };
      t.kilos += Number(f.kilos_estimados);
      const ms = new Date(f.leido_en).getTime();
      const d = t.dias.get(f.fecha) || { ini: ms, fin: ms };
      d.ini = Math.min(d.ini, ms); d.fin = Math.max(d.fin, ms);
      t.dias.set(f.fecha, d); tw.set(f.trabajador_id, t);
    }
    const tws = [...tw.entries()].map(([id, t]) => {
      const horas = [...t.dias.values()].reduce((a, d) => a + Math.max(1, (d.fin - d.ini) / 3600000), 0);
      return { id, nombre: t.nombre, contratista: t.contratista, kilos: t.kilos, horas, dias: t.dias.size };
    });
    const topHora = [...tws].sort((a, b) => b.kilos / b.horas - a.kilos / a.horas).slice(0, 10);
    const topDia = [...tws].sort((a, b) => b.kilos / b.dias - a.kilos / a.dias).slice(0, 10);

    return { topHora, topDia, envases, kilos, pago, pagoTrab, recargo, contratistas, rendContr, trabajadores, jornadas, dias, porCuadrilla, porCuartel, porVariedad, porTrab, horas, porDia };
  }, [delFiltro]); // eslint-disable-line

  const rendimiento = r.jornadas ? r.kilos / r.jornadas : 0;
  // % de contratistas: uno solo si todos usan el mismo; si no, el efectivo sobre lo pagado a sus trabajadores
  const pcts = new Set(r.contratistas.flatMap((c) => [...c.pcts]));
  const baseContr = r.contratistas.reduce((a, c) => a + c.base, 0);
  const pctContratistas = !r.recargo ? '' : pcts.size === 1 ? `${num([...pcts][0], 1)}%` : baseContr ? `${num((r.recargo / baseContr) * 100, 1)}% prom.` : '';

  // Acopio: bins cosechados en campo vs recibidos (como "Acopio y llenado por cuadrilla" de HubCrop)
  const binsF = bins.filter((b) => (!especieId || b.especie_id === especieId || !b.especie_id) && (!variedadId || b.variedad_id === variedadId || !b.variedad_id));
  const recibido = (b: any) => !['abierto', 'cerrado'].includes(b.estado);
  const ac = {
    cosechados: binsF.filter((b) => b.origen === 'campo').length,
    armados: binsF.filter((b) => b.origen !== 'campo').length,
    recibidos: binsF.filter(recibido).length,
    pendientes: binsF.filter((b) => !recibido(b)).length,
    camara: binsF.filter((b) => b.estado === 'en_camara').length,
    despachados: binsF.filter((b) => b.estado === 'despachado').length,
    minutos: (() => { const l = binsF.map((b) => b.minutos_a_acopio).filter((x) => x != null).map(Number); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : null; })(),
  };
  const porCuadrillaBins = (() => {
    const mm = new Map<string, { clave: string; etiqueta: string; total: number; recibidos: number; pendientes: number; kilos: number }>();
    for (const b of binsF) {
      const k = b.cuadrilla || b.abierto_por_nombre || (b.origen === 'campo' ? 'Sin cuadrilla' : 'Acopio');
      const a = mm.get(k) || { clave: k, etiqueta: k, total: 0, recibidos: 0, pendientes: 0, kilos: 0 };
      a.total++; if (recibido(b)) a.recibidos++; else a.pendientes++; a.kilos += Number(b.kilos || 0);
      mm.set(k, a);
    }
    return [...mm.values()].sort((a, b) => b.total - a.total);
  })();
  const pBinsCuadrilla: Punto[] = porCuadrillaBins.map((a) => ({ clave: a.clave, etiqueta: a.etiqueta, valor: a.total, detalle: `${a.recibidos} recibidos · ${a.pendientes} sin recepción` }));
  const ultima = validas[validas.length - 1];
  const sinMaestros = !huertos.cargando && !huertos.filas.length;
  const diario = vista === 'Diario';

  const detEnv = (a: Acum) => `${num(a.envases)} envases · ${a.trab.size} trab.`;
  const pCuadrilla = aPuntos(r.porCuadrilla, detEnv);
  const pCuartel = aPuntos(r.porCuartel, (a) => `${num(a.envases)} envases`);
  const pVariedad = aPuntos(r.porVariedad, (a) => `${num(a.envases)} envases`);
  const pHoraKg = aPuntos(r.horas, (a) => `${num(a.envases)} envases`);
  const pHoraTrab: Punto[] = r.horas.map((a) => ({ clave: a.clave, etiqueta: a.etiqueta, valor: a.trab.size, detalle: `${num(a.kilos)} kg` }));
  const pDia = aPuntos(r.porDia, detEnv);

  // Tendencias: en diario, los 7 días hasta la fecha; en temporada, todo el rango
  const porDiaRango = acumular(validasRango, (f) => f.fecha, (f) => etDia(f.fecha)).sort((a, b) => a.clave.localeCompare(b.clave));
  const pRend: Punto[] = porDiaRango.map((a) => ({ clave: a.clave, etiqueta: a.etiqueta, valor: Math.round(a.trab.size ? a.kilos / a.trab.size : 0), detalle: `${num(a.kilos)} kg · ${a.trab.size} trab.` }));

  // Trabajadores cosechando por día, separados por contratista (Propio = sin contratista)
  const contrCols = [...new Set(validasRango.map((f) => f.contratista || 'Propio'))].sort((a, b) => (a === 'Propio' ? -1 : b === 'Propio' ? 1 : a.localeCompare(b)));
  const trabDia = porDiaRango.map((a) => {
    const filasDia = validasRango.filter((f) => f.fecha === a.clave);
    const por: Record<string, number> = {};
    for (const c of contrCols) por[c] = new Set(filasDia.filter((f) => (f.contratista || 'Propio') === c).map((f) => f.trabajador_id)).size;
    return { clave: a.clave, etiqueta: a.etiqueta, total: a.trab.size, por };
  });
  // Colores estables por entidad (orden alfabético, no por ranking)
  const colContr = asignarColores([...contrCols, ...r.topHora.map((t) => t.contratista), ...r.topDia.map((t) => t.contratista)], 5);
  const colVariedad = asignarColores(r.porVariedad.map((a) => a.clave));
  const colCuadrilla = asignarColores([...r.porCuadrilla.map((a) => a.clave), ...porCuadrillaBins.map((a) => a.clave)], 1);
  // El cuartel toma el color de su variedad (la clave es huerto|cuartel|variedad)
  const colCuartel: Record<string, string> = Object.fromEntries(pCuartel.map((p) => [p.clave, colVariedad[p.clave.split('|')[2] || 'Sin variedad'] ?? PALETA[0]]));
  // Kg y totes por trabajador (por jornada), general y por contratista
  const colR = (id: string, nombre: string) => (id === '__propio' ? colContr['Propio'] : colContr[nombre]) ?? 'var(--s6)';
  const rendC = r.rendContr.filter((c) => c.jornadas);
  const pKgTrab: Punto[] = rendC.map((c) => ({ clave: c.id, etiqueta: c.nombre, valor: c.kilos / c.jornadas, detalle: `${num(c.kilos)} kg en ${num(c.jornadas)} jornada(s)`, color: colR(c.id, c.nombre) }));
  const pTotesTrab: Punto[] = rendC.map((c) => ({ clave: c.id, etiqueta: c.nombre, valor: c.envases / c.jornadas, detalle: `${num(c.envases)} envases en ${num(c.jornadas)} jornada(s)`, color: colR(c.id, c.nombre) }));
  const totesTrab = r.jornadas ? r.envases / r.jornadas : 0;
  const pTopHora: Punto[] = r.topHora.map((t) => ({ clave: t.id, etiqueta: t.nombre, valor: Math.round(t.kilos / t.horas), detalle: `${t.contratista} · ${num(t.kilos)} kg en ${num(t.horas, 1)} h`, color: colContr[t.contratista] }));
  const pTopDia: Punto[] = r.topDia.map((t) => ({ clave: t.id, etiqueta: t.nombre, valor: Math.round(t.kilos / t.dias), detalle: `${t.contratista} · ${num(t.kilos)} kg en ${t.dias} día(s)`, color: colContr[t.contratista] }));
  const leyTop = (l: { contratista: string }[]) => [...new Set(l.map((t) => t.contratista))].sort().map((c) => ({ nombre: c, color: colContr[c] }));
  const rangoTxt = vista === 'Diario' ? 'Últimos 7 días hasta la fecha' : 'Temporada';

  // ---------- Indicadores por hectárea ----------
  const nomVar: Record<string, string> = Object.fromEntries(variedades.filas.map((v) => [v.id, v.nombre]));
  const espVar: Record<string, string> = Object.fromEntries(variedades.filas.map((v) => [v.id, v.especie_id]));
  const cuartelesF = cuarteles.filas.filter((c) => Number(c.superficie_ha) > 0 && (!huertoId || c.huerto_id === huertoId)
    && (!variedadId || c.variedad_id === variedadId) && (!especieId || espVar[c.variedad_id] === especieId));
  const kgCuartel = new Map<string, { kilos: number; envases: number; jornadas: Set<string>; pago: number }>();
  for (const f of validas) {
    const a = kgCuartel.get(f.cuartel_id) || { kilos: 0, envases: 0, jornadas: new Set<string>(), pago: 0 };
    a.kilos += Number(f.kilos_estimados); a.envases += Number(f.cantidad); a.jornadas.add(f.trabajador_id + f.fecha); a.pago += Number(f.monto_total ?? f.monto ?? 0);
    kgCuartel.set(f.cuartel_id, a);
  }
  // Superficie = solo la de los cuarteles con cosecha en el período (en el día, en la vista diaria).
  // Kg/ha = kilos ÷ ha de esos cuarteles: promedio ponderado por superficie del kg/ha de cada cuartel,
  // así un cuartel sin cosechar no diluye el valor y uno chico no pesa lo mismo que uno grande
  const conCosecha = (c: any) => (kgCuartel.get(c.id)?.kilos ?? 0) > 0;
  const cuartelesHa = cuartelesF.filter(conCosecha);
  const varsConCosecha = new Set(cuartelesHa.map((c) => c.variedad_id));
  const nombresVarHa = [...varsConCosecha].map((id) => nomVar[id] || 'Sin variedad').sort();
  const haTotal = cuartelesHa.reduce((t, c) => t + Number(c.superficie_ha), 0);
  const porHa = (v: number) => (haTotal ? v / haTotal : 0);
  // Nombre base del cuartel sin la variedad ("Cuartel 1 Regina" → "Cuartel 1"), para comparar variedades en el mismo eje
  const baseCuartel = (c: any) => { const v = nomVar[c.variedad_id]; const b = v ? c.nombre.replace(new RegExp(`\\s*${v}\\s*`, 'i'), ' ').trim() : c.nombre; return b || c.nombre; };
  const catsHa = [...new Set(cuartelesHa.map(baseCuartel))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).map((b) => ({ clave: b, etiqueta: b.replace(/^cuartel\s*/i, 'C') }));
  const varsHa = [...new Set(cuartelesHa.map((c) => nomVar[c.variedad_id] || 'Sin variedad'))].sort();
  const kgHa = (c: any) => (kgCuartel.get(c.id)?.kilos ?? 0) / Number(c.superficie_ha);
  const seriesHa = varsHa.filter((v) => !varHa || v === varHa).map((v) => ({
    nombre: v, color: colVariedad[v] ?? asignarColores(varsHa)[v],
    valores: catsHa.map((cat) => { const c = cuartelesF.find((x) => baseCuartel(x) === cat.clave && (nomVar[x.variedad_id] || 'Sin variedad') === v); return c && conCosecha(c) ? Math.round(kgHa(c)) : null; }),
  }));
  const pHaCuartel: Punto[] = cuartelesHa.filter((c) => !varHa || nomVar[c.variedad_id] === varHa)
    .map((c) => ({ clave: c.id, etiqueta: `${baseCuartel(c)} · ${nomVar[c.variedad_id] ?? ''}`, valor: Math.round(kgHa(c)), detalle: `${num(kgCuartel.get(c.id)?.kilos ?? 0)} kg en ${num(Number(c.superficie_ha), 2)} ha`, color: colVariedad[nomVar[c.variedad_id]] }))
    .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es', { numeric: true }));
  // Por variedad: kilos de la variedad ÷ superficie de sus cuarteles con cosecha (ponderado por superficie)
  const pHaVariedad: Punto[] = varsHa.map((v) => {
    const cs = cuartelesHa.filter((c) => (nomVar[c.variedad_id] || 'Sin variedad') === v);
    const ha = cs.reduce((t, c) => t + Number(c.superficie_ha), 0);
    const kg = cs.reduce((t, c) => t + (kgCuartel.get(c.id)?.kilos ?? 0), 0);
    return { clave: v, etiqueta: v, valor: ha ? Math.round(kg / ha) : 0, detalle: `${num(kg)} kg en ${num(ha, 2)} ha` };
  }).filter((p) => p.detalle && !p.detalle.endsWith(' 0 ha')).sort((a, b) => b.valor - a.valor);
  const kgHaVar: Record<string, number> = Object.fromEntries(pHaVariedad.map((p) => [p.clave, p.valor]));
  // Cuarteles con kg/ha muy por sobre su variedad: lo habitual es que la cosecha se registró en otro cuartel
  const raros = cuartelesHa.filter((c) => { const k = kgHa(c), ref = kgHaVar[nomVar[c.variedad_id]]; return ref > 0 && k > 3 * ref && k > 30000; });
  const kilosHaBase = cuartelesHa.reduce((t, c) => t + (kgCuartel.get(c.id)?.kilos ?? 0), 0);
  const envHaBase = cuartelesHa.reduce((t, c) => t + (kgCuartel.get(c.id)?.envases ?? 0), 0);
  const jorHaBase = cuartelesHa.reduce((t, c) => t + (kgCuartel.get(c.id)?.jornadas.size ?? 0), 0);
  const pagoHaBase = cuartelesHa.reduce((t, c) => t + (kgCuartel.get(c.id)?.pago ?? 0), 0);

  // ---------- Reporte a gerencia (PDF, 2 páginas) ----------
  async function reporteGerencia() {
    setGenerando(true);
    try {
      const nom = (l: any[], id: string, def: string) => (id ? l.find((x) => x.id === id)?.nombre ?? def : def);
      const filtros = [`Huerto: ${nom(huertos.filas, huertoId, 'Todos')}`, `Especie: ${nom(especies.filas, especieId, 'Todas')}`, `Variedad: ${nom(variedades.filas, variedadId, 'Todas')}`].join(' · ');
      const periodo = diario ? `Día ${fechaCL(fecha)}` : `${temporadaSel ? 'Temporada ' + temporadaSel + ' · ' : ''}${fechaCL(desde)} al ${fechaCL(fecha)}`;
      const pg = (l: Punto[], col?: Record<string, string>) => l.map((p) => ({ etiqueta: p.etiqueta, valor: p.valor, color: p.color ?? col?.[p.clave] }));
      const topVar = r.porVariedad[0], topCua = r.porCuadrilla[0];
      const resumen = r.kilos ? [
        `${diario ? 'En el día se cosecharon' : 'En el período se cosecharon'} ${num(r.kilos)} kg en ${num(r.envases)} envases, con ${num(r.trabajadores)} trabajadores (${num(r.jornadas)} jornadas${diario ? '' : ` en ${r.dias} días con cosecha`}).`,
        `Rendimiento promedio: ${num(rendimiento, 1)} kg por trabajador al día${haTotal ? ` y ${num(porHa(kilosHaBase))} kg por hectárea (${num(haTotal, 2)} ha de ${cuartelesHa.length} cuarteles con cosecha, ${nombresVarHa.join(', ')})` : ''}.`,
        topVar && r.porVariedad.length > 1 ? `La variedad con más kilos fue ${topVar.etiqueta} (${num((topVar.kilos / r.kilos) * 100)}%).` : '',
        topCua && r.porCuadrilla.length > 1 ? `La cuadrilla con más kilos fue ${topCua.etiqueta} (${num(topCua.kilos)} kg).` : '',
        `Costo total de cosecha $${num(r.pago)}, equivalente a $${num(r.pago / r.kilos, 1)} por kg.`,
      ].filter(Boolean) : ['Sin cosecha registrada para los filtros aplicados.'];
      const tendencia: Grafico = diario
        ? { tipo: 'columnas', titulo: 'Kilos por hora', sub: 'Kilos estimados entregados en cada hora del día', unidad: 'kg', datos: pg(pHoraKg), color: 'var(--s4)' }
        : { tipo: 'columnas', titulo: 'Kilos por día', sub: 'Avance diario del período', unidad: 'kg', datos: pg(pDia), color: 'var(--s4)' };
      const pagina2: Grafico[] = [
        { tipo: 'apiladas', titulo: 'Trabajadores cosechando por día', sub: `Separados por contratista · ${rangoTxt}`, unidad: 'trab.', categorias: trabDia.map((t) => t.etiqueta), series: contrCols, colores: colContr, valores: trabDia.map((t) => t.por) },
        { tipo: 'indicador', titulo: 'Kg por trabajador', sub: 'Kilos ÷ jornadas (trabajador-día), general y por contratista', unidad: 'kg/trab.', decimales: 1,
          general: rendimiento, datos: rendC.map((c, i) => ({ etiqueta: `${c.nombre} (${num(c.jornadas)} jor.)`, valor: pKgTrab[i].valor, color: pKgTrab[i].color })) },
        { tipo: 'indicador', titulo: 'Totes por trabajador', sub: 'Envases ÷ jornadas (trabajador-día), general y por contratista', unidad: 'totes/trab.', decimales: 1,
          general: totesTrab, datos: rendC.map((c, i) => ({ etiqueta: `${c.nombre} (${num(c.jornadas)} jor.)`, valor: pTotesTrab[i].valor, color: pTotesTrab[i].color })) },
        { tipo: 'columnas', titulo: 'Rendimiento diario por trabajador', sub: `Kg promedio por trabajador cada día · ${rangoTxt}`, unidad: 'kg/trab.', datos: pg(pRend), color: 'var(--s3)' },
        ...(diario ? [{ tipo: 'columnas', titulo: 'Trabajadores por hora', sub: 'Trabajadores distintos que entregaron en cada hora', unidad: 'trab.', datos: pg(pHoraTrab), color: 'var(--s5)' } as Grafico] : []),
        { tipo: 'barras', titulo: 'Top 10 kilos por día', sub: diario ? 'Kilos del trabajador en el día' : 'Kilos ÷ días trabajados', unidad: 'kg/día', datos: pg(pTopDia) },
        { tipo: 'barras', titulo: 'Top 10 kilos por hora', sub: 'Kilos ÷ horas entre la primera y la última entrega del día', unidad: 'kg/h', datos: pg(pTopHora) },
      ];
      const datos: DatosGerencia = {
        empresa: perfil?.empresa?.nombre || '', empresaRut: perfil?.empresa?.rut ? formatearRut(perfil.empresa.rut) : '',
        periodo, filtros, resumen,
        kpis: [
          { titulo: 'Producción', items: [
            { v: num(r.kilos), l: 'Kilos estimados', color: 'var(--s4)' }, { v: num(r.envases), l: 'Envases', color: 'var(--s2)' },
            { v: num(r.trabajadores), l: 'Trabajadores', color: 'var(--s5)' }, { v: num(rendimiento, 1), l: 'Kg por trabajador al día', color: 'var(--s3)' },
            diario ? { v: ultima ? horaCorta(ultima.leido_en) : '-', l: 'Última lectura', color: 'var(--s6)' } : { v: String(r.dias), l: 'Días con cosecha', color: 'var(--s6)' },
          ] },
          { titulo: 'Costos', items: [
            { v: '$' + num(r.pagoTrab), l: 'A pagar a trabajadores', color: 'var(--s2)' },
            { v: '$' + num(r.recargo), l: `A pagar a contratistas${pctContratistas ? ' · ' + pctContratistas : ''}`, color: 'var(--s7)' },
            { v: '$' + num(r.pago), l: 'Total a pagar', destacado: true },
            { v: r.kilos ? '$' + num(r.pago / r.kilos, 1) : '-', l: 'Costo de cosecha por kg', color: 'var(--s3)' },
          ] },
          { titulo: 'Por hectárea', items: [
            { v: haTotal ? num(porHa(kilosHaBase)) : '-', l: `Kg por hectárea${haTotal ? ` (${num(haTotal, 2)} ha con cosecha)` : ''}`, color: 'var(--s4)' },
            { v: haTotal ? num(porHa(envHaBase)) : '-', l: 'Envases por hectárea', color: 'var(--s2)' },
            { v: haTotal ? num(porHa(jorHaBase), 1) : '-', l: 'Jornadas por hectárea', color: 'var(--s5)' },
            { v: haTotal ? '$' + num(porHa(pagoHaBase)) : '-', l: 'Costo de cosecha por hectárea', color: 'var(--s7)' },
          ] },
        ],
        pagina1: [
          tendencia,
          { tipo: 'barras', titulo: 'Kilos por variedad', sub: diario ? 'Cosechado en el día' : 'Acumulado del período', unidad: 'kg', datos: pg(pVariedad, colVariedad) },
          { tipo: 'barras', titulo: 'Kg por hectárea por variedad', sub: 'Kilos de la variedad ÷ hectáreas de sus cuarteles con cosecha (ponderado)', unidad: 'kg/ha', datos: pg(pHaVariedad, colVariedad) },
          { tipo: 'barras', titulo: 'Kilos por cuadrilla', sub: 'Cuadrilla o jefe que registró la entrega', unidad: 'kg', datos: pg(pCuadrilla, colCuadrilla), max: 8 },
          { tipo: 'barras', titulo: 'Kilos por cuartel y variedad', sub: 'Principales cuarteles', unidad: 'kg', datos: pg(pCuartel, colCuartel), max: 8 },
        ],
        pagina2,
        contratistas: r.contratistas.map((c) => ({ nombre: c.nombre, pct: [...c.pcts].map((p) => num(p, 1) + '%').join(' / ') || '0%', base: c.base, recargo: c.recargo })),
        acopio: binsF.length ? [
          { v: String(ac.cosechados), l: 'Bins cosechados en campo', color: 'var(--s4)' }, { v: String(ac.recibidos), l: 'Recibidos en acopio', color: 'var(--s2)' },
          { v: String(ac.pendientes), l: 'Sin recepción', color: 'var(--s7)' }, { v: String(ac.despachados), l: 'Despachados', color: 'var(--s5)' },
          { v: ac.minutos == null ? '-' : num(ac.minutos), l: 'Min. de campo a acopio', color: 'var(--s3)' },
        ] : undefined,
        cuarteles: cuartelesHa.map((c) => {
          const v = nomVar[c.variedad_id] || 'Sin variedad', k = kgHa(c), ref = kgHaVar[v];
          return { huerto: huertos.filas.find((h) => h.id === c.huerto_id)?.nombre ?? '', cuartel: baseCuartel(c), variedad: v, color: colVariedad[v],
            ha: Number(c.superficie_ha), kilos: kgCuartel.get(c.id)?.kilos ?? 0, envases: kgCuartel.get(c.id)?.envases ?? 0, kgHa: k, vsVariedad: ref ? (k / ref - 1) * 100 : null };
        }).sort((a, b) => a.huerto.localeCompare(b.huerto, 'es') || a.cuartel.localeCompare(b.cuartel, 'es', { numeric: true }) || a.variedad.localeCompare(b.variedad, 'es')),
      };
      const { pdfGerencia } = await import('@/lib/reporteGerencia');
      await pdfGerencia(datos);
    } catch (e: any) { setError('No se pudo generar el reporte: ' + e.message); }
    setGenerando(false);
  }

  return (
    <div className="dashboard">
      <div className="encabezado">
        <h1>Dashboard</h1>
        <div className="acciones no-print">
          <button onClick={cargar}>Actualizar</button>
          <button onClick={() => window.print()}>PDF</button>
          <button className="primario" onClick={reporteGerencia} disabled={generando || cargando}>{generando ? 'Generando…' : '📄 Reporte gerencia'}</button>
        </div>
      </div>

      <div className="tabs no-print">
        {(['Diario', 'Temporada'] as Vista[]).map((v) => (
          <button key={v} className={vista === v ? 'activo' : ''} onClick={() => { setVista(v); if (v === 'Temporada' && desde > fecha) elegirTemporada(temporadas[0]); }}>{v}</button>
        ))}
      </div>

      <div className="fila filtros">
        {!diario && (
          <div className="campo">
            <label>Temporada</label>
            <select value={temporadaSel} onChange={(e) => elegirTemporada(e.target.value)}>
              {!temporadaSel && <option value="">Rango personalizado</option>}
              {temporadas.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        )}
        {!diario && <div className="campo"><label>Inicio temporada</label><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></div>}
        <div className="campo"><label>{diario ? 'Fecha' : 'Hasta'}</label><input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></div>
        <div className="campo">
          <label>Huerto</label>
          <select value={huertoId} onChange={(e) => setHuertoId(e.target.value)}>
            <option value="">Todos</option>
            {huertos.filas.map((h) => <option key={h.id} value={h.id}>{h.nombre}</option>)}
          </select>
        </div>
        <div className="campo">
          <label>Especie</label>
          <select value={especieId} onChange={(e) => { setEspecieId(e.target.value); setVariedadId(''); }}>
            <option value="">Todas</option>
            {especies.filas.map((h) => <option key={h.id} value={h.id}>{h.nombre}</option>)}
          </select>
        </div>
        <div className="campo">
          <label>Variedad</label>
          <select value={variedadId} onChange={(e) => setVariedadId(e.target.value)}>
            <option value="">Todas</option>
            {variedadesF.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
          </select>
        </div>
      </div>

      {sinMaestros && (
        <div className="tarjeta">
          <h3 style={{ marginTop: 0 }}>Primeros pasos</h3>
          <ol style={{ margin: 0, paddingLeft: '1.2rem', lineHeight: 1.8 }}>
            <li>Crea huertos, variedades, cuarteles y envases en <a href="/admin/maestros/">Huertos y maestros</a>.</li>
            <li>Ajusta las reglas de captura y las tarifas en <a href="/admin/config/">Reglas y tarifas</a>.</li>
            <li>Carga trabajadores en <a href="/admin/trabajadores/">Trabajadores</a> (o se crean en terreno al asignar credencial).</li>
            <li>Genera e imprime credenciales en <a href="/admin/tarjetas/">Tarjetas QR</a>.</li>
            <li>Invita a los jefes de cuadrilla en <a href="/admin/usuarios/">Usuarios</a>; ellos instalan la app desde <b>/campo</b> en su teléfono.</li>
          </ol>
        </div>
      )}

      {!diario && desde > fecha && <div className="alerta aviso">La fecha de inicio es posterior a la fecha Hasta: elige una temporada o corrige las fechas.</div>}
      {error && <div className="alerta error">{error}</div>}
      {porConciliar > 0 && (
        <div className="alerta aviso">{porConciliar} bin(s) con diferencias entre campo y acopio. Revísalos en <a href="/admin/acopio/">Acopio y bins → Conciliación</a>.</div>
      )}

      <div className="kpis">
        <div className="kpi acento-4"><div className="v">{num(r.kilos)}</div><div className="l">Kilos estimados</div></div>
        <div className="kpi acento-2"><div className="v">{num(r.envases)}</div><div className="l">Envases</div></div>
        <div className="kpi acento-5"><div className="v">{num(r.trabajadores)}</div><div className="l">Trabajadores</div></div>
        <div className="kpi acento-3"><div className="v">{num(rendimiento, 1)}</div><div className="l">Kg por trabajador{diario ? '' : ' al día'}</div></div>
        {diario
          ? <div className="kpi acento-6"><div className="v">{ultima ? horaCorta(ultima.leido_en) : '—'}</div><div className="l">Última lectura</div></div>
          : <div className="kpi acento-6"><div className="v">{r.dias}</div><div className="l">Días con cosecha</div></div>}
      </div>
      <div className="kpis kpis-pago">
        <div className="kpi acento-2"><div className="v">${num(r.pagoTrab)}</div><div className="l">A pagar a trabajadores</div></div>
        <div className="kpi acento-7" title={r.contratistas.map((c) => `${c.nombre}: ${[...c.pcts].join(' / ') || 0}% sobre $${num(c.base)} = $${num(c.recargo)}`).join('\n')}>
          <div className="v">${num(r.recargo)}</div>
          <div className="l">A pagar a contratistas{pctContratistas ? ` · ${pctContratistas}` : ''}</div>
        </div>
        <div className="kpi kpi-total"><div className="v">${num(r.pago)}</div><div className="l">Total a pagar</div></div>
      </div>
      <div className="kpis kpis-ha" title="Kilos de cada variedad cosechada ÷ hectáreas de esa variedad (las variedades sin cosecha en el período no se consideran)">
        <div className="kpi acento-4"><div className="v">{haTotal ? num(porHa(kilosHaBase)) : '—'}</div><div className="l">Kg por hectárea <span className="muted">({num(haTotal, 2)} ha en {cuartelesHa.length} cuartel{cuartelesHa.length === 1 ? '' : 'es'} con cosecha · ponderado)</span></div></div>
        <div className="kpi acento-2"><div className="v">{haTotal ? num(porHa(envHaBase)) : '—'}</div><div className="l">Envases por hectárea</div></div>
        <div className="kpi acento-5"><div className="v">{haTotal ? num(porHa(jorHaBase), 1) : '—'}</div><div className="l">Jornadas por hectárea</div></div>
        <div className="kpi acento-7"><div className="v">{haTotal ? `$${num(porHa(pagoHaBase))}` : '—'}</div><div className="l">Costo de cosecha por hectárea</div></div>
        <div className="kpi acento-3"><div className="v">{kilosHaBase ? `$${num(pagoHaBase / kilosHaBase, 1)}` : '—'}</div><div className="l">Costo de cosecha por kg</div></div>
      </div>

      {dupl.length > 0 && (
        <div className="alerta aviso">
          {dupl.length} lectura(s) de caja duplicada(s) quedaron fuera del total. Revísalas en <a href="/admin/reportes/">Reportes</a> → Detalle.
        </div>
      )}
      {cargando && !filas.length && <p className="muted">Cargando…</p>}

      <div className="graf-grilla">
        {diario ? (
          <>
            <TarjetaGrafico color="var(--s4)" titulo="Kilos por hora" sub="Kilos estimados entregados en cada hora" tabla={<TablaPuntos datos={pHoraKg} cab="Hora" unidad="Kilos" />}>
              <Columnas datos={pHoraKg} unidad="kg" color="var(--s4)" />
            </TarjetaGrafico>
            <TarjetaGrafico color="var(--s5)" titulo="Trabajadores por hora" sub="Trabajadores distintos que entregaron en cada hora" tabla={<TablaPuntos datos={pHoraTrab} cab="Hora" unidad="Trabajadores" />}>
              <Columnas datos={pHoraTrab} unidad="trab." color="var(--s5)" />
            </TarjetaGrafico>
          </>
        ) : (
          <TarjetaGrafico color="var(--s4)" titulo="Kilos por día" sub="Avance diario de la temporada" tabla={<TablaPuntos datos={pDia} cab="Día" unidad="Kilos" />}>
            <Columnas datos={pDia} unidad="kg" color="var(--s4)" />
          </TarjetaGrafico>
        )}

        <TarjetaGrafico titulo="Kilos por cuadrilla" sub="Cuadrilla o jefe que registró la entrega" tabla={<TablaPuntos datos={pCuadrilla} cab="Cuadrilla" unidad="Kilos" />}>
          <BarrasH datos={pCuadrilla} unidad="kg" colores={colCuadrilla} />
        </TarjetaGrafico>

        <TarjetaGrafico titulo="Kilos por cuartel y variedad" sub={diario ? 'Cosechado en el día' : 'Acumulado de la temporada'} tabla={<TablaPuntos datos={pCuartel} cab="Cuartel" unidad="Kilos" />}>
          <BarrasH datos={pCuartel} unidad="kg" colores={colCuartel} />
        </TarjetaGrafico>

        <TarjetaGrafico titulo="Kilos por variedad" sub={diario ? 'Cosechado en el día' : 'Acumulado de la temporada'} tabla={<TablaPuntos datos={pVariedad} cab="Variedad" unidad="Kilos" />}>
          <BarrasH datos={pVariedad} unidad="kg" colores={colVariedad} />
        </TarjetaGrafico>

        <TarjetaGrafico color="var(--s4)" titulo="Kg por hectárea por cuartel" sub={`Kilos ÷ superficie de cada cuartel con cosecha · ${diario ? 'en el día' : 'acumulado de la temporada'}`}
          tabla={<TablaPuntos datos={pHaCuartel} cab="Cuartel" unidad="Kg/ha" />}>
          <div className="no-print" style={{ marginBottom: '.4rem' }}>
            <select value={varHa} onChange={(e) => setVarHa(e.target.value)} aria-label="Variedad del gráfico">
              <option value="">Todas las variedades (líneas)</option>
              {varsHa.map((v) => <option key={v} value={v}>{v} (barras)</option>)}
            </select>
          </div>
          {varHa ? <BarrasH datos={pHaCuartel} unidad="kg/ha" /> : <Lineas categorias={catsHa} series={seriesHa} unidad="kg/ha" />}
          {raros.length > 0 && (
            <div className="muted" style={{ fontSize: '.82rem', marginTop: '.4rem' }}>
              ⚠ {raros.map((c) => `${baseCuartel(c)} ${nomVar[c.variedad_id] ?? ''}`).join(', ')}: kg/ha muy sobre su variedad. Probablemente la cosecha se registró en ese cuartel aunque vino de otros (pasa en las temporadas importadas). Para comparar, usa el kg/ha por variedad.
            </div>
          )}
          {!cuartelesF.length && <div className="muted" style={{ fontSize: '.82rem' }}>Carga la superficie (ha) de cada cuartel en Huertos y maestros.</div>}
          {cuartelesF.length > 0 && !cuartelesHa.length && <div className="muted" style={{ fontSize: '.82rem' }}>Sin cosecha en cuarteles con superficie cargada.</div>}
        </TarjetaGrafico>

        <TarjetaGrafico color="var(--s2)" titulo="Kg por hectárea por variedad" sub={`Kilos de la variedad ÷ superficie de sus cuarteles con cosecha${diario ? ' en el día' : ''} (ponderado por superficie)`}
          tabla={<TablaPuntos datos={pHaVariedad} cab="Variedad" unidad="Kg/ha" />}>
          <BarrasH datos={pHaVariedad} unidad="kg/ha" colores={colVariedad} />
        </TarjetaGrafico>

        <TarjetaGrafico color="var(--s4)" titulo="Kg por trabajador" sub="Kilos ÷ jornadas (trabajador-día), general y por contratista"
          tabla={<TablaKgTotes filas={rendC} valor={(c) => c.kilos} unidad="Kilos" />}>
          <IndicadorPorGrupo general={rendimiento} unidad="kg/trab." datos={pKgTrab} />
        </TarjetaGrafico>

        <TarjetaGrafico color="var(--s2)" titulo="Totes por trabajador" sub="Envases ÷ jornadas (trabajador-día), general y por contratista"
          tabla={<TablaKgTotes filas={rendC} valor={(c) => c.envases} unidad="Envases" />}>
          <IndicadorPorGrupo general={totesTrab} unidad="totes/trab." datos={pTotesTrab} />
        </TarjetaGrafico>

        <TarjetaGrafico color="var(--s3)" titulo="Rendimiento diario por trabajador" sub={`Kg promedio por trabajador cada día · ${rangoTxt}`} tabla={<TablaPuntos datos={pRend} cab="Día" unidad="Kg/trabajador" />}>
          <Columnas datos={pRend} unidad="kg/trab." color="var(--s3)" />
        </TarjetaGrafico>

        <TarjetaGrafico titulo="Trabajadores cosechando por día" sub={`Separados por contratista · ${rangoTxt}`}
          tabla={(
            <table>
              <thead><tr><th>Día</th>{contrCols.map((c) => <th key={c} className="n">{c}</th>)}<th className="n">Total</th></tr></thead>
              <tbody>
                {!trabDia.length && <tr><td colSpan={contrCols.length + 2} className="muted">Sin datos.</td></tr>}
                {trabDia.map((d) => <tr key={d.clave}><td>{d.etiqueta}</td>{contrCols.map((c) => <td key={c} className="n">{d.por[c] || ''}</td>)}<td className="n"><b>{d.total}</b></td></tr>)}
              </tbody>
            </table>
          )}>
          <ColumnasApiladas datos={trabDia} series={contrCols} colores={colContr} unidad="trab." />
          {contrCols.length > 0 && trabDia.length > 0 && (
            <div className="muted" style={{ fontSize: '.85rem', marginTop: '.4rem' }}>
              {diario ? 'Hoy' : 'Último día'}: {contrCols.map((c) => `${c} ${trabDia[trabDia.length - 1].por[c] || 0}`).join(' · ')}
            </div>
          )}
        </TarjetaGrafico>

        <TarjetaGrafico titulo="Top 10 kilos por hora" sub="Kilos ÷ horas entre la primera y la última entrega del día (mínimo 1 h)" tabla={<TablaPuntos datos={pTopHora} cab="Trabajador" unidad="Kg/hora" />}>
          <BarrasH datos={pTopHora} unidad="kg/h" />
          <Leyenda items={leyTop(r.topHora)} />
        </TarjetaGrafico>

        <TarjetaGrafico titulo="Top 10 kilos por día" sub={diario ? 'Kilos del trabajador en el día' : 'Kilos ÷ días trabajados en la temporada'} tabla={<TablaPuntos datos={pTopDia} cab="Trabajador" unidad="Kg/día" />}>
          <BarrasH datos={pTopDia} unidad="kg/día" />
          <Leyenda items={leyTop(r.topDia)} />
        </TarjetaGrafico>
      </div>

      {binsF.length > 0 && (
        <>
          <h2>Acopio</h2>
          <div className="kpis">
            <div className="kpi acento-4"><div className="v">{ac.cosechados}</div><div className="l">Bins cosechados en campo</div></div>
            <div className="kpi acento-2"><div className="v">{ac.recibidos}</div><div className="l">Recibidos en acopio{ac.armados ? ` (${ac.armados} armados allí)` : ''}</div></div>
            <div className="kpi acento-7"><div className="v">{ac.pendientes}</div><div className="l">Sin recepción</div></div>
            <div className="kpi acento-6"><div className="v">{ac.camara}</div><div className="l">En cámara</div></div>
            <div className="kpi acento-5"><div className="v">{ac.despachados}</div><div className="l">Despachados</div></div>
            <div className="kpi acento-3"><div className="v">{ac.minutos == null ? '—' : num(ac.minutos)}</div><div className="l">Min. promedio de campo a acopio</div></div>
          </div>
          <div className="graf-grilla">
            <TarjetaGrafico titulo="Bins por cuadrilla" sub="Bins llenados; el detalle muestra recibidos y sin recepción"
              tabla={(
                <table>
                  <thead><tr><th>Cuadrilla</th><th className="n">Bins</th><th className="n">Recibidos</th><th className="n">Sin recepción</th><th className="n">Kilos</th></tr></thead>
                  <tbody>{porCuadrillaBins.map((a) => <tr key={a.clave}><td>{a.etiqueta}</td><td className="n">{a.total}</td><td className="n">{a.recibidos}</td><td className="n">{a.pendientes}</td><td className="n">{num(a.kilos)}</td></tr>)}</tbody>
                </table>
              )}>
              <BarrasH datos={pBinsCuadrilla} unidad="bins" colores={colCuadrilla} />
            </TarjetaGrafico>
          </div>
          <p className="muted" style={{ marginTop: '-.4rem' }}>Detalle de cada bin en <a href="/admin/acopio/">Acopio y bins</a>.</p>
        </>
      )}

      {r.contratistas.length > 0 && (
        <>
          <h2>Pago a contratistas</h2>
          <div className="tabla-wrap" style={{ marginBottom: '1rem' }}>
            <table>
              <thead><tr><th>Contratista</th><th className="n">% asignado</th><th className="n">Pago a sus trabajadores</th><th className="n">A pagar al contratista</th><th className="n">Total</th></tr></thead>
              <tbody>
                {r.contratistas.map((c) => (
                  <tr key={c.nombre}><td>{c.nombre}</td><td className="n">{[...c.pcts].map((p) => num(p, 1) + '%').join(' / ') || '0%'}</td><td className="n">${num(c.base)}</td><td className="n"><b>${num(c.recargo)}</b></td><td className="n">${num(c.base + c.recargo)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2>Trabajadores</h2>
      <div className="tabla-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
        <table>
          <thead><tr><th>#</th><th>Trabajador</th><th className="n">Envases</th><th className="n">Kilos</th><th className="n">A pagar</th></tr></thead>
          <tbody>
            {!r.porTrab.length && <tr><td colSpan={5} className="muted">Sin entregas.</td></tr>}
            {r.porTrab.map((a, i) => <tr key={a.clave}><td className="muted">{i + 1}</td><td>{a.etiqueta}</td><td className="n">{num(a.envases)}</td><td className="n">{num(a.kilos)}</td><td className="n">{num(a.monto)}</td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Tabla de las tarjetas Kg y Totes por trabajador */
function TablaKgTotes({ filas, valor, unidad }: { filas: { id: string; nombre: string; jornadas: number; kilos: number; envases: number }[]; valor: (c: any) => number; unidad: string }) {
  const tv = filas.reduce((t, c) => t + valor(c), 0), tj = filas.reduce((t, c) => t + c.jornadas, 0);
  return (
    <table>
      <thead><tr><th>Contratista</th><th className="n">{unidad}</th><th className="n">Jornadas</th><th className="n">Por trabajador</th></tr></thead>
      <tbody>
        {!filas.length && <tr><td colSpan={4} className="muted">Sin datos.</td></tr>}
        {filas.map((c) => <tr key={c.id}><td>{c.nombre}</td><td className="n">{num(valor(c))}</td><td className="n">{num(c.jornadas)}</td><td className="n">{num(valor(c) / c.jornadas, 1)}</td></tr>)}
        {filas.length > 0 && <tr className="fila-total"><td><b>General</b></td><td className="n"><b>{num(tv)}</b></td><td className="n"><b>{num(tj)}</b></td><td className="n"><b>{tj ? num(tv / tj, 1) : '-'}</b></td></tr>}
      </tbody>
    </table>
  );
}
