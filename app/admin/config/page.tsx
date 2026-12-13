'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { useTabla, errorAmigable } from '@/lib/datos';
import Crud from '@/components/Crud';

const DEF = {
  modo_captura: 'credencial_cantidad',
  horas_bloqueo_caja: 12,
  segundos_entre_lecturas: 10,
  max_cajas_por_lectura: 10,
  exige_calidad: true,
  exige_turno: false,
  exige_contratista: false,
  con_gps: false,
  permite_rut_extranjero: true,
  envase_id: null,
  calidad_id: null,
  hora_inicio_tarde: '13:00',
  usa_bins: true,
  max_envases_bin: 24,
  exige_calidad_recepcion: false,
};

const pesos = (n: number) => '$' + n.toLocaleString('es-CL');

/** Pago al cosechero de contratista: si no se define, igual al de propios */
const valorContr = (f: any) => Number(f.valor_contratista ?? f.valor) || 0;

export default function Config() {
  const { perfil } = useAuth();
  const huertos = useTabla<any>('huertos', 'id,nombre', 'orden');
  const envases = useTabla<any>('envases', 'id,nombre', 'nombre');
  const calidades = useTabla<any>('calidades', 'id,nombre', 'orden');
  const especies = useTabla<any>('especies', 'id,nombre', 'nombre');
  const variedades = useTabla<any>('variedades', 'id,nombre,especie_id', 'nombre');
  const [huerto, setHuerto] = useState('');
  const [cfg, setCfg] = useState<any>(null);
  const [msg, setMsg] = useState<{ t: string; m: string } | null>(null);

  useEffect(() => { if (!huerto && huertos.filas[0]) setHuerto(huertos.filas[0].id); }, [huertos.filas, huerto]);
  useEffect(() => {
    if (!huerto) return;
    supabase.from('config_huerto').select('*').eq('huerto_id', huerto).maybeSingle().then(({ data }) => {
      setCfg(data || { ...DEF, huerto_id: huerto });
      setMsg(null);
    });
  }, [huerto]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const { updated_at, ...d } = cfg;
    const { error } = await supabase.from('config_huerto').upsert({ ...d, huerto_id: huerto, empresa_id: perfil!.empresa_id });
    setMsg(error ? { t: 'error', m: errorAmigable(error.message) } : { t: 'ok', m: 'Reglas guardadas. Los teléfonos las toman en la próxima sincronización.' });
  }

  const set = (k: string, v: any) => setCfg({ ...cfg, [k]: v });
  const op = (l: any[]) => l.map((x) => ({ v: x.id, t: x.nombre }));

  return (
    <div>
      <h1>Reglas y tarifas</h1>

      <h2>Configuración por huerto</h2>
      {!huertos.filas.length && <div className="alerta aviso">Primero crea un huerto en <a href="/admin/maestros/">Huertos y maestros</a>.</div>}
      {huertos.filas.length > 0 && (
        <div className="campo" style={{ maxWidth: 320 }}>
          <label>Huerto</label>
          <select value={huerto} onChange={(e) => setHuerto(e.target.value)}>
            {huertos.filas.map((h) => <option key={h.id} value={h.id}>{h.nombre}</option>)}
          </select>
        </div>
      )}
      {cfg && (
        <form className="tarjeta" onSubmit={guardar}>
          <h3 style={{ marginTop: 0 }}>Lo que ve el jefe de cuadrilla (no lo puede cambiar)</h3>
          <div className="fila">
            <div className="campo">
              <label>Envase *</label>
              <select required value={cfg.envase_id ?? ''} onChange={(e) => set('envase_id', e.target.value || null)}>
                <option value="">Seleccionar…</option>
                {envases.filas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              </select>
            </div>
            <div className="campo">
              <label>Calidad *</label>
              <select required={calidades.filas.length > 0} value={cfg.calidad_id ?? ''} onChange={(e) => set('calidad_id', e.target.value || null)}>
                <option value="">Seleccionar…</option>
                {calidades.filas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              </select>
            </div>
            <div className="campo">
              <label>Jornada Tarde desde (hora)</label>
              <input type="time" value={(cfg.hora_inicio_tarde || '13:00').slice(0, 5)} onChange={(e) => set('hora_inicio_tarde', e.target.value)} />
            </div>
          </div>
          <p className="muted" style={{ marginTop: 0 }}>
            La jornada se asigna sola: antes de esa hora es <b>Mañana</b> y desde esa hora es <b>Tarde</b>, usando los turnos que contienen esas palabras en su nombre.
          </p>
          <h3>Reglas de captura</h3>
          <div className="fila">
            <div className="campo">
              <label>Modo de registro</label>
              <select value={cfg.modo_captura} onChange={(e) => set('modo_captura', e.target.value)}>
                <option value="credencial_cantidad">Credencial + cantidad (sin etiqueta de caja)</option>
                <option value="credencial_caja">Credencial + QR del envase (ej. tote)</option>
              </select>
            </div>
            <div className="campo">
              <label>{cfg.modo_captura === 'credencial_caja' ? 'Máximo de envases QR por credencial' : 'Máximo de envases por lectura'}</label>
              <input type="number" min={1} max={50} value={cfg.max_cajas_por_lectura} onChange={(e) => set('max_cajas_por_lectura', +e.target.value)} />
            </div>
            <div className="campo">
              <label>Segundos mínimos entre lecturas del mismo trabajador</label>
              <input type="number" min={0} value={cfg.segundos_entre_lecturas} onChange={(e) => set('segundos_entre_lecturas', +e.target.value)} />
            </div>
            <div className="campo">
              <label>Horas de bloqueo de una etiqueta de caja</label>
              <input type="number" min={0} value={cfg.horas_bloqueo_caja} onChange={(e) => set('horas_bloqueo_caja', +e.target.value)} disabled={cfg.modo_captura !== 'credencial_caja'} />
            </div>
          </div>
          {cfg.modo_captura === 'credencial_caja' && (
            <p className="muted" style={{ marginTop: 0 }}>
              Flujo en terreno: el jefe abre el bin con su tarja, lee la credencial del cosechero y luego escanea el QR de cada envase (etiquetas tipo B de Credenciales y etiquetas).
              Al llegar al máximo vuelve solo a pedir la siguiente credencial. Un mismo QR de envase no se acepta de nuevo dentro de las horas de bloqueo.
            </p>
          )}
          <div className="fila" style={{ gap: '1.2rem' }}>
            {[
              ['exige_contratista', 'Exigir contratista'],
              ['con_gps', 'Guardar ubicación GPS'],
              ['permite_rut_extranjero', 'Permitir trabajadores extranjeros (sin RUT)'],
            ].map(([k, t]) => (
              <label key={k} className="check" style={{ flex: '0 1 auto' }}>
                <input type="checkbox" checked={!!cfg[k]} onChange={(e) => set(k, e.target.checked)} /> {t}
              </label>
            ))}
          </div>
          <h3>Bins y acopio</h3>
          <div className="fila">
            <label className="check" style={{ flex: '0 1 auto' }}>
              <input type="checkbox" checked={!!cfg.usa_bins} onChange={(e) => set('usa_bins', e.target.checked)} /> El jefe abre un bin con su tarja antes de registrar (recomendado para trazabilidad)
            </label>
            <div className="campo" style={{ flex: '0 1 220px' }}>
              <label>Máximo de envases por bin (0 = sin límite)</label>
              <input type="number" min={0} value={cfg.max_envases_bin ?? 0} onChange={(e) => set('max_envases_bin', +e.target.value)} disabled={!cfg.usa_bins} />
            </div>
            <label className="check" style={{ flex: '0 1 auto' }}>
              <input type="checkbox" checked={!!cfg.exige_calidad_recepcion} onChange={(e) => set('exige_calidad_recepcion', e.target.checked)} /> Pedir parámetros de calidad al recibir en acopio
            </label>
          </div>
          {msg && <div className={`alerta ${msg.t}`}>{msg.m}</div>}
          <div style={{ marginTop: '1rem' }}><button className="primario">Guardar reglas</button></div>
        </form>
      )}

      <Crud tabla="tarifas" titulo="Tarifas de pago por envase" orden="vigente_desde"
        ayuda="Ingresa lo que recibe el cosechero por envase según su forma de contratación: propio / interno y de contratista (ej. $1.800). Si el pago de contratista queda vacío se usa el mismo de los propios. El % de recargo se calcula sobre el pago al cosechero de contratista y se paga al contratista (ej. 65% de $1.800 = $1.170). Para pagar distinto según la variedad, crea una tarifa por variedad (ej. Kordia $2.200 y Regina $2.500); una tarifa sin variedad aplica a todas las que no tengan la suya. Igual con la calidad: sin calidad, aplica a todas. Para cada entrega se usa primero la tarifa de su variedad, luego la de su calidad, y entre esas la vigente más reciente a la fecha de la entrega."
        calculadas={[
          { t: 'Recargo contratista $/envase', fn: (f) => pesos(Math.round(valorContr(f) * (Number(f.porcentaje_contratista) || 0) / 100)) },
          { t: 'Total contratista $/envase', fn: (f) => pesos(Math.round(valorContr(f) * (1 + (Number(f.porcentaje_contratista) || 0) / 100))) },
        ]}
        campos={[
          { k: 'envase_id', t: 'Envase', tipo: 'select', opciones: op(envases.filas), req: true },
          { k: 'variedad_id', t: 'Variedad', tipo: 'select', opciones: variedades.filas.map((v: any) => ({ v: v.id, t: `${v.nombre}${especies.filas.length > 1 ? ' · ' + (especies.filas.find((e: any) => e.id === v.especie_id)?.nombre ?? '') : ''}` })) },
          { k: 'calidad_id', t: 'Calidad', tipo: 'select', opciones: op(calidades.filas) },
          { k: 'especie_id', t: 'Especie', tipo: 'select', opciones: op(especies.filas) },
          { k: 'valor', t: 'Pago cosechero propio $/envase', tipo: 'number', req: true, ancho: 170 },
          { k: 'valor_contratista', t: 'Pago cosechero contratista $/envase', tipo: 'number', ancho: 190 },
          { k: 'porcentaje_contratista', t: 'Recargo contratista %', tipo: 'number', req: true, ancho: 160, def: 65 },
          { k: 'vigente_desde', t: 'Vigente desde (AAAA-MM-DD)', req: true, ancho: 200, def: new Date().toISOString().slice(0, 10) },
        ]} />
    </div>
  );
}
