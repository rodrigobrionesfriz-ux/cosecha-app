'use client';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { cargarTabla } from '@/lib/datos';
import { fechaCL, num } from '@/lib/util';
import { empiezaCon, FilaHist, igual, leerContratistasHubcrop, leerExportHubcrop, Lectura, LecturaContratistas, separarApellidos } from '@/lib/importarHistorico';

const CREAR = '__crear__';
const BLOQUE = 2000;

type Maestros = { huertos: any[]; cuarteles: any[]; variedades: any[]; envases: any[]; calidades: any[]; cuadrillas: any[]; contratistas: any[]; trabajadores: any[] };

export default function ImportarHistorico() {
  const { perfil } = useAuth();
  const esAdmin = perfil?.rol === 'admin';
  const [m, setM] = useState<Maestros | null>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [lect, setLect] = useState<Lectura | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [error, setError] = useState('');
  const [mapHuerto, setMapHuerto] = useState<Record<string, string>>({});
  const [mapCuartel, setMapCuartel] = useState<Record<string, string>>({});
  const [mapEnvase, setMapEnvase] = useState<Record<string, string>>({});
  const [mapCalidad, setMapCalidad] = useState<Record<string, string>>({});
  const [mapCuadrilla, setMapCuadrilla] = useState<Record<string, string>>({});
  const [mapContratista, setMapContratista] = useState<Record<string, string>>({});
  // Contratista: se toma de la ficha del trabajador; la elección por cuadrilla solo aplica a quienes no lo tienen
  const [usarFicha, setUsarFicha] = useState(true);
  // Segundo archivo opcional: "Producción por trabajador" de HubCrop, que trae el contratista de cada trabajador
  const [archivoC, setArchivoC] = useState<File | null>(null);
  const [lectC, setLectC] = useState<LecturaContratistas | null>(null);
  const [mapContrArch, setMapContrArch] = useState<Record<string, string>>({});
  const [actualizarFichas, setActualizarFichas] = useState(true);
  const [progreso, setProgreso] = useState<{ etapa: string; hechas: number; total: number } | null>(null);
  const [resultado, setResultado] = useState<{ insertadas: number; total: number } | null>(null);
  const [historial, setHistorial] = useState<any[]>([]);

  async function cargarMaestros() {
    const [huertos, cuarteles, variedades, envases, calidades, cuadrillas, contratistas, trabajadores] = await Promise.all([
      cargarTabla('huertos', 'id,nombre', undefined, 'nombre'),
      cargarTabla('cuarteles', 'id,nombre,huerto_id,variedad_id', undefined, 'nombre'),
      cargarTabla('variedades', 'id,nombre', undefined, 'nombre'),
      cargarTabla('envases', 'id,nombre,alias,kilos_referencia', undefined, 'nombre'),
      cargarTabla('calidades', 'id,nombre', undefined, 'nombre'),
      cargarTabla('cuadrillas', 'id,nombre', undefined, 'nombre'),
      cargarTabla('contratistas', 'id,nombre', undefined, 'nombre'),
      cargarTabla('trabajadores', 'id,rut,contratista_id'),
    ]);
    const r = { huertos, cuarteles, variedades, envases, calidades, cuadrillas, contratistas, trabajadores };
    setM(r);
    return r;
  }
  async function cargarHistorial() {
    const { data } = await supabase.from('importaciones').select('*').order('creado_en', { ascending: false });
    setHistorial(data || []);
  }
  useEffect(() => { if (esAdmin) { cargarMaestros(); cargarHistorial(); } }, [esAdmin]);

  // Valores distintos del archivo
  const unicos = useMemo(() => {
    const f = lect?.filas || [];
    const u = (fn: (x: FilaHist) => string) => [...new Set(f.map(fn))].sort();
    return {
      huertos: u((x) => x.huerto),
      cuarteles: u((x) => `${x.huerto}|${x.cuartel}|${x.variedad}`),
      envases: u((x) => x.envase),
      calidades: u((x) => x.calidad),
      cuadrillas: u((x) => x.cuadrilla).filter(Boolean),
    };
  }, [lect]);

  const temporadas = useMemo(() => {
    const t = new Map<string, { filas: number; kilos: number; desde: string; hasta: string; ruts: Set<string>; dias: Set<string> }>();
    for (const f of lect?.filas || []) {
      let x = t.get(f.temporada);
      if (!x) { x = { filas: 0, kilos: 0, desde: f.fecha, hasta: f.fecha, ruts: new Set(), dias: new Set() }; t.set(f.temporada, x); }
      x.filas++; x.kilos += f.kilos; x.ruts.add(f.rut); x.dias.add(f.fecha);
      if (f.fecha < x.desde) x.desde = f.fecha;
      if (f.fecha > x.hasta) x.hasta = f.fecha;
    }
    return [...t.entries()].sort();
  }, [lect]);

  const contrFicha = useMemo(() => new Map<string, string>((m?.trabajadores || []).filter((t) => t.contratista_id).map((t) => [t.rut, t.contratista_id])), [m]);
  const existeRut = useMemo(() => new Set<string>((m?.trabajadores || []).map((t) => t.rut)), [m]);
  const nombreArch = (f: FilaHist) => lectC ? (lectC.porRutFecha.get(`${f.rut}|${f.fecha}`) ?? lectC.porRut.get(f.rut)) : undefined;
  const contratistaDe = (f: FilaHist, mapaArch = mapContrArch) => {
    const na = nombreArch(f);
    if (na && mapaArch[na]) return mapaArch[na];
    return (usarFicha ? contrFicha.get(f.rut) : undefined) || (f.cuadrilla && mapContratista[f.cuadrilla]) || null;
  };

  // Resumen de cómo queda el contratista de cada registro
  const porContratista = useMemo(() => {
    const r = new Map<string, { origen: string; ruts: Set<string>; filas: number }>();
    for (const f of lect?.filas || []) {
      const ficha = usarFicha ? contrFicha.get(f.rut) : undefined;
      const na = nombreArch(f);
      const id = contratistaDe(f) ?? '';
      const origen = na && mapContrArch[na] ? (mapContrArch[na] === CREAR ? `Archivo de contratistas (se crea «${na}»)` : 'Archivo de contratistas') : ficha ? 'Ficha del trabajador' : !existeRut.has(f.rut) ? 'Trabajador nuevo · por cuadrilla' : 'Ficha sin contratista · por cuadrilla';
      const k = `${id}|${origen}`;
      let x = r.get(k);
      if (!x) { x = { origen, ruts: new Set(), filas: 0 }; r.set(k, x); }
      x.ruts.add(f.rut); x.filas++;
    }
    const nombre = (id: string) => id === CREAR ? 'Nuevo contratista' : m?.contratistas.find((c) => c.id === id)?.nombre ?? 'Directo (propios)';
    return [...r.entries()].map(([k, x]) => ({ contratista: nombre(k.split('|')[0]), ...x })).sort((a, b) => a.contratista.localeCompare(b.contratista));
  }, [lect, m, usarFicha, contrFicha, existeRut, mapContratista, lectC, mapContrArch]);

  // Cuadre de cajas por trabajador y día entre los dos archivos
  const descuadres = useMemo(() => {
    if (!lect || !lectC || !lectC.cajas.size) return null;
    const a = new Map<string, number>();
    for (const f of lect.filas) a.set(`${f.rut}|${f.fecha}`, (a.get(`${f.rut}|${f.fecha}`) ?? 0) + f.cantidad);
    const fechas = new Set(lect.filas.map((f) => f.fecha));
    const claves = new Set([...a.keys(), ...[...lectC.cajas.keys()].filter((k) => fechas.has(k.split('|')[1]))]);
    const d = [...claves].filter((k) => (a.get(k) ?? 0) !== (lectC.cajas.get(k) ?? 0))
      .map((k) => ({ rut: k.split('|')[0], fecha: k.split('|')[1], prod: a.get(k) ?? 0, trab: lectC.cajas.get(k) ?? 0 }));
    return { d, total: claves.size };
  }, [lect, lectC]);

  const sinArchivo = useMemo(() => lectC ? new Set((lect?.filas || []).filter((f) => !nombreArch(f)).map((f) => f.rut)) : new Set<string>(), [lect, lectC]);

  // Cuadrillas que tienen trabajadores sin contratista en su ficha (solo ahí sirve elegir)
  const cuadSinFicha = useMemo(() => {
    const s = new Map<string, Set<string>>();
    for (const f of lect?.filas || []) {
      const na = nombreArch(f);
      if (!f.cuadrilla || (na && mapContrArch[na]) || (usarFicha && contrFicha.has(f.rut))) continue;
      if (!s.has(f.cuadrilla)) s.set(f.cuadrilla, new Set());
      s.get(f.cuadrilla)!.add(f.rut);
    }
    return s;
  }, [lect, usarFicha, contrFicha, lectC, mapContrArch]);

  // Propuesta automática de equivalencias
  useEffect(() => {
    if (!lect || !m) return;
    const h: Record<string, string> = {};
    for (const x of unicos.huertos) h[x] = (m.huertos.find((y) => igual(y.nombre, x)) ?? (m.huertos.length === 1 ? m.huertos[0] : null))?.id ?? '';
    setMapHuerto(h);
    const e: Record<string, string> = {};
    for (const x of unicos.envases) e[x] = (m.envases.find((y) => igual(y.nombre, x) || igual(y.alias ?? '', x)) ?? (m.envases.length === 1 ? m.envases[0] : null))?.id ?? '';
    setMapEnvase(e);
    const q: Record<string, string> = {};
    for (const x of unicos.calidades) q[x] = m.calidades.find((y) => igual(y.nombre, x) || (x.length >= 3 && empiezaCon(y.nombre, x)))?.id ?? '';
    setMapCalidad(q);
    const c: Record<string, string> = {};
    for (const x of unicos.cuadrillas) c[x] = m.cuadrillas.find((y) => igual(y.nombre, x))?.id ?? CREAR;
    setMapCuadrilla(c);
  }, [lect, m, unicos]);

  useEffect(() => {
    if (!lect || !m) return;
    const c: Record<string, string> = {};
    for (const k of unicos.cuarteles) {
      const [hu, cu, va] = k.split('|');
      const hid = mapHuerto[hu];
      const variedad = m.variedades.find((v) => igual(v.nombre, va));
      const cands = m.cuarteles.filter((x) => x.huerto_id === hid);
      const hit = cands.find((x) => igual(x.nombre, `${cu} ${va}`))
        ?? cands.find((x) => igual(x.nombre, cu) && (!variedad || x.variedad_id === variedad.id))
        ?? cands.find((x) => empiezaCon(x.nombre, cu + ' ') && variedad && x.variedad_id === variedad.id);
      c[k] = hit?.id ?? (hid && variedad ? CREAR : '');
    }
    setMapCuartel(c);
  }, [lect, m, unicos, mapHuerto]);

  useEffect(() => {
    if (!lectC || !m) return;
    const c: Record<string, string> = {};
    for (const x of lectC.nombres) c[x] = m.contratistas.find((y) => igual(y.nombre, x))?.id ?? CREAR;
    setMapContrArch(c);
  }, [lectC, m]);

  async function leerC(f: File) {
    setArchivoC(f); setLectC(null); setError(''); setResultado(null);
    try { setLectC(await leerContratistasHubcrop(f)); } catch (e: any) { setError(e.message); setArchivoC(null); }
  }

  async function leer(f: File) {
    setArchivo(f); setLect(null); setError(''); setResultado(null); setLeyendo(true);
    try { setLect(await leerExportHubcrop(f)); } catch (e: any) { setError(e.message); } finally { setLeyendo(false); }
  }

  const faltantes = [
    ...unicos.huertos.filter((x) => !mapHuerto[x]).map((x) => `huerto «${x}»`),
    ...unicos.cuarteles.filter((x) => !mapCuartel[x]).map((x) => `cuartel «${x.split('|').slice(1).join(' · ')}»`),
    ...unicos.envases.filter((x) => !mapEnvase[x]).map((x) => `envase «${x}»`),
    ...(lectC?.nombres || []).filter((x) => !mapContrArch[x]).map((x) => `contratista «${x}»`),
  ];

  async function importar() {
    if (!lect || !m || !archivo) return;
    setError(''); setResultado(null);
    try {
      // 1. Cuadrillas nuevas
      setProgreso({ etapa: 'Creando cuadrillas y cuarteles', hechas: 0, total: 1 });
      const cuad = { ...mapCuadrilla };
      for (const [nombre, v] of Object.entries(cuad)) {
        if (v !== CREAR) continue;
        const hu = lect.filas.find((f) => f.cuadrilla === nombre)?.huerto;
        const { data, error } = await supabase.from('cuadrillas').insert({ empresa_id: perfil!.empresa_id, nombre, huerto_id: hu ? mapHuerto[hu] : null }).select('id').single();
        if (error) throw new Error(`Cuadrilla ${nombre}: ${error.message}`);
        cuad[nombre] = data.id;
      }
      // 1b. Contratistas nuevos del archivo de contratistas
      const contrArch = { ...mapContrArch };
      for (const [nombre, v] of Object.entries(contrArch)) {
        if (v !== CREAR) continue;
        const { data, error } = await supabase.from('contratistas').insert({ empresa_id: perfil!.empresa_id, nombre }).select('id').single();
        if (error) throw new Error(`Contratista ${nombre}: ${error.message}`);
        contrArch[nombre] = data.id;
      }
      const contrArchDe = (f: FilaHist) => { const na = nombreArch(f); return na ? contrArch[na] || null : null; };
      // 2. Cuarteles nuevos
      const cuar = { ...mapCuartel };
      for (const [k, v] of Object.entries(cuar)) {
        if (v !== CREAR) continue;
        const [hu, cu, va] = k.split('|');
        const variedad = m.variedades.find((x) => igual(x.nombre, va));
        const { data, error } = await supabase.from('cuarteles').insert({
          empresa_id: perfil!.empresa_id, huerto_id: mapHuerto[hu], nombre: `${cu} ${va}`, variedad_id: variedad?.id ?? null, en_cosecha: false,
        }).select('id').single();
        if (error) throw new Error(`Cuartel ${cu} ${va}: ${error.message}`);
        cuar[k] = data.id;
      }
      // 3. Trabajadores nuevos
      const actuales = await cargarTabla<any>('trabajadores', 'id,rut,nombres,apellido_paterno');
      const existentes = new Map(actuales.map((t) => [t.rut, t.id]));
      // Trabajadores que existen sin nombre (creados en terreno como "S/N"): se completan con el nombre del archivo
      const sinNombre = new Map(actuales.filter((t) => /^(s\/n|\(sin nombre\))?$/i.test(String(t.nombres ?? '').trim()) || String(t.apellido_paterno ?? '').startsWith('(')).map((t) => [t.rut, t.id]));
      const completados = new Set<string>();
      for (const f of lect.filas) {
        const id = sinNombre.get(f.rut);
        if (!id || completados.has(f.rut) || !f.nombres || !f.apellidos) continue;
        const [pat, mat] = separarApellidos(f.apellidos);
        const { error } = await supabase.from('trabajadores').update({ nombres: f.nombres, apellido_paterno: pat || null, apellido_materno: mat || null }).eq('id', id);
        if (error) throw new Error(`Trabajador ${f.rut}: ${error.message}`);
        completados.add(f.rut);
      }
      const nuevos = new Map<string, any>();
      for (const f of lect.filas) {
        if (existentes.has(f.rut) || nuevos.has(f.rut)) continue;
        const [pat, mat] = separarApellidos(f.apellidos);
        nuevos.set(f.rut, { empresa_id: perfil!.empresa_id, rut: f.rut, nombres: f.nombres || '(sin nombre)', apellido_paterno: pat || null, apellido_materno: mat || null, contratista_id: contrArchDe(f) });
      }
      const lista = [...nuevos.values()];
      for (let i = 0; i < lista.length; i += 500) {
        setProgreso({ etapa: 'Creando trabajadores', hechas: i, total: lista.length });
        const { error } = await supabase.from('trabajadores').upsert(lista.slice(i, i + 500), { onConflict: 'empresa_id,rut', ignoreDuplicates: true });
        if (error) throw new Error(`Trabajadores: ${error.message}`);
      }
      // 3b. Actualizar el contratista en la ficha de los trabajadores existentes según el archivo de contratistas (el día más reciente)
      if (lectC && actualizarFichas) {
        const ultimo = new Map<string, FilaHist>();
        for (const f of lect.filas) { const u = ultimo.get(f.rut); if (!u || f.fecha >= u.fecha) ultimo.set(f.rut, f); }
        const porContr = new Map<string, string[]>();
        for (const [rut, f] of ultimo) {
          const c = contrArchDe(f);
          if (!c || !existentes.has(rut) || contrFicha.get(rut) === c) continue;
          if (!porContr.has(c)) porContr.set(c, []);
          porContr.get(c)!.push(existentes.get(rut));
        }
        for (const [c, ids] of porContr) {
          setProgreso({ etapa: 'Actualizando contratista en fichas', hechas: 0, total: ids.length });
          for (let i = 0; i < ids.length; i += 200) {
            const { error } = await supabase.from('trabajadores').update({ contratista_id: c }).in('id', ids.slice(i, i + 200));
            if (error) throw new Error(`Contratista en fichas: ${error.message}`);
          }
        }
      }
      const trab = new Map((await cargarTabla<any>('trabajadores', 'id,rut')).map((t) => [t.rut, t.id]));

      // 4. Registro de la importación
      const fechas = lect.filas.map((f) => f.fecha).sort();
      const { data: imp, error: e1 } = await supabase.from('importaciones').insert({
        empresa_id: perfil!.empresa_id, archivo: archivo.name, filas: lect.filas.length, desde: fechas[0], hasta: fechas[fechas.length - 1],
      }).select('id').single();
      if (e1) throw new Error(e1.message);

      // 5. Registros de cosecha por bloques
      const filas = lect.filas.map((f) => ({
        ref: f.ref, cuartel_id: cuar[`${f.huerto}|${f.cuartel}|${f.variedad}`], envase_id: mapEnvase[f.envase],
        calidad_id: mapCalidad[f.calidad] || null, cuadrilla_id: f.cuadrilla ? cuad[f.cuadrilla] : null,
        contratista_id: contrArchDe(f) ?? contratistaDe(f, {}), trabajador_id: trab.get(f.rut),
        fecha: f.fecha, hora: f.hora, cantidad: f.cantidad, kilos: Math.round(f.kilos * 100) / 100, lote: f.lote, lat: f.lat, lng: f.lng,
      }));
      let insertadas = 0;
      for (let i = 0; i < filas.length; i += BLOQUE) {
        setProgreso({ etapa: 'Importando registros', hechas: i, total: filas.length });
        const { data, error } = await supabase.rpc('importar_entregas_historicas', { p_importacion: imp.id, p_filas: filas.slice(i, i + BLOQUE) });
        if (error) throw new Error(`Bloque ${i / BLOQUE + 1}: ${error.message}. Puedes volver a importar el mismo archivo: lo ya cargado no se duplica.`);
        insertadas += data as number;
      }
      await supabase.from('importaciones').update({ estado: 'completa' }).eq('id', imp.id);
      setResultado({ insertadas, total: filas.length });
      cargarHistorial(); cargarMaestros();
    } catch (e: any) {
      setError(e.message);
      cargarHistorial();
    } finally {
      setProgreso(null);
    }
  }

  async function deshacer(i: any) {
    if (!confirm(`Se borrarán los ${num(i.insertadas)} registros importados desde «${i.archivo}». Los trabajadores, cuadrillas y cuarteles creados se mantienen. ¿Continuar?`)) return;
    const { data, error } = await supabase.rpc('deshacer_importacion', { p_importacion: i.id });
    if (error) setError(error.message); else { setError(''); alert(`Se borraron ${num(data as number)} registros.`); }
    cargarHistorial();
  }

  if (!esAdmin) return <div className="alerta error">Este módulo es solo para administradores.</div>;

  const sel = (valor: string, set: (v: string) => void, opciones: any[], crear?: string, vacio = 'Elegir…') => (
    <select value={valor} onChange={(e) => set(e.target.value)} className={valor ? '' : 'alerta-fila'}>
      <option value="">{vacio}</option>
      {crear && <option value={CREAR}>+ Crear «{crear}»</option>}
      {opciones.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
    </select>
  );

  return (
    <div>
      <h1>Importar cosecha histórica</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Carga el export <b>Producción Agrícola</b> de HubCrop (Excel). Los registros quedan como cosecha normal del sistema, así que aparecen en
        el dashboard, reportes, informe diario y registros de cosecha. Volver a importar el mismo archivo no duplica datos, y cada importación se puede deshacer.
      </p>

      <section className="tarjeta">
        <div className="campo">
          <label>Archivo Excel</label>
          <input type="file" accept=".xlsx,.xls" disabled={!!progreso} onChange={(e) => e.target.files?.[0] && leer(e.target.files[0])} />
        </div>
        <div className="campo">
          <label>Contratistas (opcional): export «Producción por trabajador» de HubCrop</label>
          <input type="file" accept=".xlsx,.xls" disabled={!!progreso} onChange={(e) => e.target.files?.[0] && leerC(e.target.files[0])} />
          {lectC && <div className="muted" style={{ fontSize: '.85rem' }}>{archivoC?.name}: {num(lectC.porRut.size)} trabajadores, {lectC.nombres.length} contratistas ({lectC.nombres.join(', ')}).</div>}
        </div>
        {leyendo && <p className="muted">Leyendo el archivo… (puede tardar unos segundos)</p>}
      </section>

      {error && <div className="alerta error">{error}</div>}

      {lect && m && (
        <>
          <section className="tarjeta">
            <h3 style={{ marginTop: 0 }}>Resumen del archivo</h3>
            <div className="tabla-wrap">
              <table>
                <thead><tr><th>Temporada</th><th>Desde</th><th>Hasta</th><th className="n">Días</th><th className="n">Registros</th><th className="n">Trabajadores</th><th className="n">Kilos</th></tr></thead>
                <tbody>
                  {temporadas.map(([t, x]) => (
                    <tr key={t}><td><b>{t}</b></td><td>{fechaCL(x.desde)}</td><td>{fechaCL(x.hasta)}</td><td className="n">{x.dias.size}</td>
                      <td className="n">{num(x.filas)}</td><td className="n">{num(x.ruts.size)}</td><td className="n">{num(x.kilos, 1)}</td></tr>
                  ))}
                  <tr><td><b>Total</b></td><td></td><td></td><td></td><td className="n"><b>{num(lect.filas.length)}</b></td><td></td>
                    <td className="n"><b>{num(lect.filas.reduce((s, f) => s + f.kilos, 0), 1)}</b></td></tr>
                </tbody>
              </table>
            </div>
            {lect.identicas > 0 && <div className="alerta info">{num(lect.identicas)} filas son idénticas a otra (mismo trabajador, fecha, hora y lote). HubCrop las registró como entregas separadas, así que se importan todas.</div>}
            {lect.omitidas > 0 && <div className="alerta aviso">{num(lect.omitidas)} filas se omiten por no estar activas o no tener fecha o RUT.</div>}
            {lect.rutsInvalidos.length > 0 && <div className="alerta aviso">RUT con dígito verificador incorrecto (se importan igual, revísalos en Trabajadores): {lect.rutsInvalidos.slice(0, 10).join(', ')}{lect.rutsInvalidos.length > 10 ? '…' : ''}</div>}
          </section>

          <section className="tarjeta">
            <h3 style={{ marginTop: 0 }}>Equivalencias con el sistema</h3>
            <p className="muted" style={{ marginTop: 0 }}>Revisa cómo se asocia cada valor del archivo. Lo marcado en rojo hay que elegirlo.</p>
            <div className="tabla-wrap">
              <table>
                <thead><tr><th>En el archivo</th><th>En el sistema</th></tr></thead>
                <tbody>
                  {unicos.huertos.map((x) => <tr key={'h' + x}><td>Huerto <b>{x}</b></td><td>{sel(mapHuerto[x] ?? '', (v) => setMapHuerto({ ...mapHuerto, [x]: v }), m.huertos)}</td></tr>)}
                  {unicos.cuarteles.map((k) => {
                    const [hu, cu, va] = k.split('|');
                    const ops = m.cuarteles.filter((c) => c.huerto_id === mapHuerto[hu]);
                    const puedeCrear = !!mapHuerto[hu] && m.variedades.some((v) => igual(v.nombre, va));
                    return <tr key={'c' + k}><td>Cuartel <b>{cu}</b> · {va}</td><td>{sel(mapCuartel[k] ?? '', (v) => setMapCuartel({ ...mapCuartel, [k]: v }), ops, puedeCrear ? `${cu} ${va}` : undefined)}</td></tr>;
                  })}
                  {unicos.envases.map((x) => <tr key={'e' + x}><td>Envase <b>{x}</b> <span className="muted">(los kilos se toman del archivo)</span></td><td>{sel(mapEnvase[x] ?? '', (v) => setMapEnvase({ ...mapEnvase, [x]: v }), m.envases)}</td></tr>)}
                  {unicos.calidades.map((x) => <tr key={'q' + x}><td>Calidad <b>{x}</b></td><td>{sel(mapCalidad[x] ?? '', (v) => setMapCalidad({ ...mapCalidad, [x]: v }), m.calidades, undefined, 'Sin calidad')}</td></tr>)}
                  {unicos.cuadrillas.map((x) => (
                    <tr key={'u' + x}>
                      <td>Cuadrilla <b>{x}</b></td>
                      <td style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                        {sel(mapCuadrilla[x] ?? '', (v) => setMapCuadrilla({ ...mapCuadrilla, [x]: v }), m.cuadrillas, x, 'Sin cuadrilla')}
                        {cuadSinFicha.has(x) ? (
                          <select value={mapContratista[x] ?? ''} onChange={(e) => setMapContratista({ ...mapContratista, [x]: e.target.value })}
                            title={`${cuadSinFicha.get(x)!.size} trabajadores de esta cuadrilla no tienen contratista en su ficha`}>
                            <option value="">{usarFicha ? `Sin contratista en ficha (${cuadSinFicha.get(x)!.size}): Directo` : 'Directo (propios)'}</option>
                            {m.contratistas.map((c) => <option key={c.id} value={c.id}>{usarFicha ? `Sin contratista en ficha (${cuadSinFicha.get(x)!.size}): ${c.nombre}` : c.nombre}</option>)}
                          </select>
                        ) : <span className="muted" style={{ alignSelf: 'center' }}>Contratista según ficha</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3>Contratista de cada registro</h3>
            {lectC && (
              <>
                <p className="muted" style={{ marginTop: 0 }}>Manda el archivo de contratistas; la ficha y la cuadrilla solo se usan para quienes no aparecen en él.</p>
                <div className="tabla-wrap">
                  <table>
                    <thead><tr><th>Contratista en el archivo</th><th>En el sistema</th></tr></thead>
                    <tbody>
                      {lectC.nombres.map((x) => <tr key={'ca' + x}><td><b>{x}</b></td><td>{sel(mapContrArch[x] ?? '', (v) => setMapContrArch({ ...mapContrArch, [x]: v }), m.contratistas, x)}</td></tr>)}
                    </tbody>
                  </table>
                </div>
                <label style={{ display: 'flex', gap: '.5rem', alignItems: 'center', margin: '.5rem 0' }}>
                  <input type="checkbox" checked={actualizarFichas} onChange={(e) => setActualizarFichas(e.target.checked)} />
                  Actualizar el contratista en la ficha de los trabajadores según este archivo (así la app de terreno y las próximas importaciones lo reconocen)
                </label>
                {sinArchivo.size > 0 && <div className="alerta aviso">{num(sinArchivo.size)} trabajadores de la producción no están en el archivo de contratistas.</div>}
                {descuadres && (descuadres.d.length === 0
                  ? <div className="alerta ok">Las cajas cuadran entre los dos archivos para los {num(descuadres.total)} trabajadores-día.</div>
                  : <div className="alerta aviso">Cajas que no cuadran entre los archivos ({num(descuadres.d.length)}): {descuadres.d.slice(0, 8).map((x) => `${x.rut} ${fechaCL(x.fecha)}: ${x.prod} vs ${x.trab}`).join('; ')}{descuadres.d.length > 8 ? '…' : ''}</div>)}
              </>
            )}
            <label style={{ display: 'flex', gap: '.5rem', alignItems: 'center', marginBottom: '.5rem' }}>
              <input type="checkbox" checked={usarFicha} onChange={(e) => setUsarFicha(e.target.checked)} />
              Tomar el contratista de la ficha de cada trabajador (recomendado: en HubCrop un mismo trabajador pasa por varias cuadrillas)
            </label>
            <div className="tabla-wrap">
              <table>
                <thead><tr><th>Contratista</th><th>Origen</th><th className="n">Trabajadores</th><th className="n">Registros</th></tr></thead>
                <tbody>
                  {porContratista.map((x) => (
                    <tr key={x.contratista + x.origen}><td><b>{x.contratista}</b></td><td>{x.origen}</td><td className="n">{num(x.ruts.size)}</td><td className="n">{num(x.filas)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            {usarFicha && cuadSinFicha.size > 0 && (
              <div className="alerta aviso">
                Hay trabajadores sin contratista en su ficha (o que aún no existen en el sistema). Para ellos se usa lo elegido en cada cuadrilla, o Directo si no eliges.
                Si son de un contratista, lo ideal es completar su ficha en <a href="/admin/ingresos/">Ingreso de personal</a> antes de importar.
              </div>
            )}
            <div className="alerta info">
              Los trabajadores se buscan por RUT; los que no existen se crean con su nombre del archivo, y los que estaban sin nombre (S/N) se completan con el nombre del archivo. Los pagos de estas temporadas se calculan con las
              tarifas vigentes en cada fecha: si quieres ver pagos históricos, agrega en <a href="/admin/config/">Reglas y tarifas</a> las tarifas con su fecha de inicio.
            </div>
            {faltantes.length > 0 && <div className="alerta error">Falta asociar: {faltantes.join(', ')}.</div>}
            <div className="acciones">
              <button className="primario" disabled={!!progreso || faltantes.length > 0} onClick={importar}>
                Importar {num(lect.filas.length)} registros
              </button>
            </div>
            {progreso && (
              <div style={{ marginTop: '.8rem' }}>
                <div className="muted">{progreso.etapa}… {progreso.total > 1 ? `${num(progreso.hechas)} de ${num(progreso.total)}` : ''}</div>
                <progress style={{ width: '100%' }} max={progreso.total} value={progreso.hechas} />
                <div className="muted" style={{ fontSize: '.8rem' }}>No cierres esta página hasta que termine.</div>
              </div>
            )}
            {resultado && (
              <div className="alerta ok">
                Listo: se importaron <b>{num(resultado.insertadas)}</b> registros{resultado.insertadas < resultado.total ? ` (${num(resultado.total - resultado.insertadas)} ya estaban cargados)` : ''}.
                Revisa el <a href="/admin/">Dashboard</a> en vista Temporada o los <a href="/admin/reportes/">Reportes</a>.
              </div>
            )}
          </section>
        </>
      )}

      <section className="tarjeta">
        <h3 style={{ marginTop: 0 }}>Importaciones realizadas</h3>
        <div className="tabla-wrap">
          <table>
            <thead><tr><th>Fecha</th><th>Archivo</th><th>Período</th><th className="n">Registros</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {!historial.length && <tr><td colSpan={6} className="muted">Aún no hay importaciones.</td></tr>}
              {historial.map((i) => (
                <tr key={i.id}>
                  <td>{new Date(i.creado_en).toLocaleString('es-CL')}</td>
                  <td>{i.archivo}</td>
                  <td>{i.desde ? `${fechaCL(i.desde)} a ${fechaCL(i.hasta)}` : '—'}</td>
                  <td className="n">{num(i.insertadas)} de {num(i.filas)}</td>
                  <td><span className={`badge ${i.estado === 'completa' ? 'ok' : i.estado === 'deshecha' ? 'err' : 'av'}`}>{i.estado === 'en_curso' ? 'Incompleta' : i.estado === 'completa' ? 'Completa' : 'Deshecha'}</span></td>
                  <td>{i.estado !== 'deshecha' && <button className="chico peligro" onClick={() => deshacer(i)}>Deshacer</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
