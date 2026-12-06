'use client';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { cargarTabla, errorAmigable } from '@/lib/datos';
import { formatearRut } from '@/lib/util';
import { Ficha } from '@/lib/ingresos';
import { descargarPlantilla, FilaImport, leerPlanilla, PROPIO_TXT } from '@/lib/ingresosExcel';

/** Importación masiva de ingresos desde la plantilla Excel */
export default function ImportarIngresos({ contratistas, onListo }: { contratistas: { id: string; nombre: string }[]; onListo: () => void }) {
  const { perfil } = useAuth();
  const [filas, setFilas] = useState<FilaImport[] | null>(null);
  const [existentes, setExistentes] = useState<Map<string, Ficha | true>>(new Map());
  const [msg, setMsg] = useState<{ t: 'ok' | 'error' | 'aviso' | 'info'; m: string } | null>(null);
  const [progreso, setProgreso] = useState('');
  const [archivo, setArchivo] = useState('');
  const [verSolo, setVerSolo] = useState<'todas' | 'error'>('todas');
  const nomContr = new Map(contratistas.map((c) => [c.id, c.nombre]));

  async function leer(f: File) {
    setMsg(null); setFilas(null); setArchivo(f.name);
    try {
      const l = await leerPlanilla(f, contratistas);
      if (!l.length) { setMsg({ t: 'aviso', m: 'La planilla no tiene filas con datos.' }); return; }
      // trabajadores y fichas que ya existen (para avisar y para no borrar datos guardados)
      const ruts = [...new Set(l.filter((x) => !x.errores.length).map((x) => x.rut))];
      const ex = new Map<string, Ficha | true>();
      for (let i = 0; i < ruts.length; i += 150) {
        const parte = ruts.slice(i, i + 150);
        const [fi, tr] = await Promise.all([
          cargarTabla<Ficha>('v_fichas_ingreso', '*', (q) => q.in('rut', parte)),
          cargarTabla<any>('trabajadores', 'rut', (q) => q.in('rut', parte)),
        ]);
        tr.forEach((t) => ex.set(t.rut, true));
        fi.forEach((x) => ex.set(x.rut, x));
      }
      setExistentes(ex); setFilas(l);
      const malas = l.filter((x) => x.errores.length).length;
      setVerSolo(malas ? 'error' : 'todas');
      setMsg(malas
        ? { t: 'aviso', m: `${l.length - malas} fila(s) listas para importar y ${malas} con errores. Corrige las filas con error en el Excel y vuelve a subirlo, o importa solo las válidas.` }
        : { t: 'ok', m: `Las ${l.length} filas están correctas.` });
    } catch (e: any) { setMsg({ t: 'error', m: e.message || String(e) }); }
  }

  async function importar() {
    if (!filas) return;
    const validas = filas.filter((x) => !x.errores.length);
    if (!validas.length || !confirm(`¿Importar ${validas.length} trabajador(es)?`)) return;
    let ok = 0; const fallas: string[] = [];
    for (let i = 0; i < validas.length; i++) {
      const x = validas[i], d = x.datos, ant = existentes.get(x.rut);
      const prev = ant && ant !== true ? ant : null;
      const v = (nuevo: string, viejo: string | null | undefined) => (nuevo ? nuevo : viejo ?? ''); // vacío en el Excel no borra lo guardado
      setProgreso(`Importando ${i + 1} de ${validas.length}…`);
      const { error } = await supabase.rpc('registrar_ingreso', {
        p: {
          rut: x.rut, extranjero: false, nombres: d.nombres, apellido_paterno: d.apellido_paterno, apellido_materno: v(d.apellido_materno, prev?.apellido_materno),
          fecha_nacimiento: v(x.fecha_nacimiento, prev?.fecha_nacimiento), contratista_id: x.contratista_id,
          sexo: d.sexo, nacionalidad: d.nacionalidad, cedula_serie: d.cedula_serie, cedula_vencimiento: d.cedula_vencimiento,
          fecha_emision: d.fecha_emision, lugar_nacimiento: d.lugar_nacimiento, visa: d.visa,
          direccion: v(d.direccion, prev?.direccion), comuna: v(d.comuna, prev?.comuna),
          contacto_nombre: v(d.contacto_nombre, prev?.contacto_nombre), contacto_parentesco: v(d.contacto_parentesco, prev?.contacto_parentesco),
          contacto_celular: d.celular ? '+569' + d.celular : prev?.contacto_celular ?? '',
          fecha_ingreso: d.fecha_ingreso || !prev ? x.fecha_ingreso : prev.fecha_ingreso, observacion: v(d.observacion, prev?.observacion),
        },
      });
      if (error) fallas.push(`Fila ${x.fila} (${formatearRut(x.rut)}): ${errorAmigable(error.message)}`); else ok++;
    }
    setProgreso('');
    setMsg(fallas.length
      ? { t: 'aviso', m: `Se importaron ${ok} de ${validas.length}. No se pudieron importar: ${fallas.join(' · ')}` }
      : { t: 'ok', m: `Listo: ${ok} trabajador(es) importados. Los encuentras en «Listado y reportes»; los que no traen domicilio o contacto aparecen como «datos pendientes».` });
    if (ok) { setFilas(null); setArchivo(''); onListo(); }
  }

  const validas = filas?.filter((x) => !x.errores.length).length ?? 0;
  const vista = (filas ?? []).filter((x) => verSolo === 'todas' || x.errores.length);

  return (
    <div>
      <section className="tarjeta">
        <h3 style={{ marginTop: 0 }}>1. Descarga la plantilla</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Obligatorios en cada fila: <b>RUT</b> (con dígito verificador), <b>Nombres</b>, <b>Apellido paterno</b> y <b>Contratista</b>.
          El contratista se elige de una lista desplegable con los {contratistas.length} contratistas activos de hoy (más «{PROPIO_TXT}»).
          Si agregas un contratista nuevo, vuelve a descargar la plantilla.
        </p>
        <button className="primario" onClick={() => descargarPlantilla(contratistas.map((c) => c.nombre), perfil?.empresa?.nombre ?? '')}>⬇ Descargar plantilla Excel</button>
      </section>

      <section className="tarjeta">
        <h3 style={{ marginTop: 0 }}>2. Sube la planilla llena</h3>
        <input type="file" accept=".xlsx,.xls" onChange={(e) => { const f = e.target.files?.[0]; if (f) leer(f); e.target.value = ''; }} />
        {archivo && <p className="muted" style={{ margin: '.4rem 0 0' }}>Archivo: {archivo}</p>}
      </section>

      {msg && <div className={`alerta ${msg.t}`}>{msg.m}</div>}

      {filas && (
        <section className="tarjeta">
          <div className="encabezado" style={{ marginBottom: '.5rem' }}>
            <h3 style={{ margin: 0 }}>3. Revisa e importa</h3>
            <div className="acciones">
              <select value={verSolo} onChange={(e) => setVerSolo(e.target.value as any)} style={{ width: 'auto' }}>
                <option value="todas">Todas las filas ({filas.length})</option>
                <option value="error">Solo con errores ({filas.length - validas})</option>
              </select>
              <button className="primario" onClick={importar} disabled={!validas || !!progreso}>{progreso || `Importar ${validas} fila(s) válidas`}</button>
            </div>
          </div>
          <div className="tabla-wrap">
            <table>
              <thead><tr><th>Fila</th><th>RUT</th><th>Nombre</th><th>Contratista</th><th>Ingreso</th><th>Estado</th></tr></thead>
              <tbody>
                {vista.map((x) => {
                  const ex = existentes.get(x.rut);
                  return (
                    <tr key={x.fila} className={x.errores.length ? 'alerta-fila' : ''}>
                      <td>{x.fila}</td>
                      <td className="mono">{x.rut && !x.errores.some((e) => e.startsWith('RUT')) ? formatearRut(x.rut) : String(x.datos.rut || '')}</td>
                      <td>{[x.datos.nombres, x.datos.apellido_paterno, x.datos.apellido_materno].filter(Boolean).join(' ')}</td>
                      <td>{x.errores.some((e) => e.startsWith('Contratista') || e.startsWith('Falta el contratista')) ? String(x.datos.contratista || '') : x.contratista_id ? nomContr.get(x.contratista_id) : PROPIO_TXT}</td>
                      <td>{x.fecha_ingreso.split('-').reverse().join('-')}</td>
                      <td>
                        {x.errores.length
                          ? <span className="txt-err">{x.errores.join(' · ')}</span>
                          : <span className={`badge ${ex ? 'av' : 'ok'}`}>{ex ? (ex === true ? 'ya registrado: se crea su ficha' : 'ya tiene ficha: se actualiza') : 'nuevo'}</span>}
                        {x.avisos.length > 0 && <div className="muted" style={{ fontSize: '.8rem' }}>{x.avisos.join(' · ')}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
