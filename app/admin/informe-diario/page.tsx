'use client';
import { useEffect, useMemo, useState } from 'react';
import GenerarProformas from '@/components/GenerarProformas';
import VerProformas from '@/components/VerProformas';
import KilosPorEnvase from '@/components/KilosPorEnvase';
import { useAuth } from '@/lib/auth';
import { cargarTabla, useTabla } from '@/lib/datos';
import { armarInforme, calcularAjustes, detalleOrdenado, excelContratista, excelInforme, OrdenDetalle, pdfInforme, periodoTxt, textoPacking, TITULO, trabajadoresOrdenados } from '@/lib/informeDiario';
import { cargarEntregas, Fila } from '@/lib/reportes';
import { supabase } from '@/lib/supabase';
import { fechaCL, formatearRut, hoyISO, num } from '@/lib/util';

const pesos = (n: number) => '$' + num(n);
const kg = (n: number) => num(n, 1);
/** suma días a una fecha ISO (yyyy-mm-dd) sin problemas de zona horaria */
const sumarDias = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const NOTA_RANGO = 'Kilos ajustados a packing en los días que tienen kilos por envase registrados; el resto, kilos estimados.';

export default function InformeDiario() {
  const { perfil } = useAuth();
  const esAdmin = perfil?.rol === 'admin';
  const huertos = useTabla<any>('huertos', 'id,nombre', 'nombre');
  const contratistas = useTabla<any>('contratistas', 'id,nombre,rut', 'nombre');
  const [desde, setDesde] = useState(hoyISO());
  const [hasta, setHasta] = useState(hoyISO());
  const rango = desde !== hasta;
  /** mantiene desde ≤ hasta al cambiar cualquiera de las dos */
  const cambiarDesde = (v: string) => { if (!v) return; setDesde(v); if (v > hasta) setHasta(v); };
  const cambiarHasta = (v: string) => { if (!v) return; setHasta(v); if (v < desde) setDesde(v); };
  const atajo = (d: string, h: string) => { setDesde(d); setHasta(h); };
  const hoy = hoyISO();
  const [huertoId, setHuertoId] = useState('');
  const [contratista, setContratista] = useState('');
  const [orden, setOrden] = useState<OrdenDetalle>(() => { try { return (localStorage.getItem('informe.orden') as OrdenDetalle) || 'hora'; } catch { return 'hora'; } });
  useEffect(() => { try { localStorage.setItem('informe.orden', orden); } catch { /* sin almacenamiento */ } }, [orden]);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [notaKilos, setNotaKilos] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [abierto, setAbierto] = useState<Record<string, boolean>>({});
  const [proformas, setProformas] = useState(false);
  const [verProformas, setVerProformas] = useState(false);
  const [repContr, setRepContr] = useState(false);

  async function cargar() {
    setCargando(true); setError(''); setAviso('');
    try {
      setFilas(await cargarEntregas(desde, hasta, huertoId || undefined));
    } catch (e: any) { setError(e.message); }
    setCargando(false);
  }
  useEffect(() => { cargar(); }, [desde, hasta, huertoId]); // eslint-disable-line

  // los kilos ya vienen ajustados a packing desde la base (kilos por envase por día y variedad): sin factor por huerto
  const ajustes = useMemo(() => calcularAjustes(filas, {}), [filas]);
  const rutContratista = useMemo(() => Object.fromEntries(contratistas.filas.map((c) => [c.id, c.rut || ''])), [contratistas.filas]);
  const opcionesContr = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of filas) if (f.estado === 'A') m.set(f.contratista_id || 'propio', f.contratista || 'Propio / interno');
    return [...m.entries()].sort((a, b) => (a[0] === 'propio' ? -1 : b[0] === 'propio' ? 1 : a[1].localeCompare(b[1])));
  }, [filas]);
  const inf = useMemo(() => armarInforme(filas, {
    empresa: perfil?.empresa?.nombre || '', empresaRut: perfil?.empresa?.rut || '', fecha: desde, hasta,
    huerto: huertoId ? (huertos.filas.find((h) => h.id === huertoId)?.nombre || '') : 'Todos',
    ajustes, rutContratista, contratista: contratista || undefined, notaKilos: rango ? NOTA_RANGO : (notaKilos || undefined),
  }), [filas, perfil, desde, hasta, rango, huertoId, huertos.filas, ajustes, rutContratista, contratista, notaKilos]);

  const hayDatos = inf.grupos.length > 0;

  return (
    <div className="informe-diario">
      <div className="encabezado">
        <h1>{TITULO}</h1>
        <div className="acciones">
          <button onClick={() => (inf.grupos.length === 1 ? excelContratista(inf, inf.grupos[0]) : setRepContr(true))} disabled={!hayDatos}
            title="Excel para enviar a cada contratista con el período elegido: rendimientos por trabajador y detalle de cosecha, sin valores a pagar">📤 Reporte a contratistas</button>
          <button onClick={() => setProformas(true)} disabled={!esAdmin} title={esAdmin ? '' : 'Solo administradores'}>🧾 Generar proformas</button>
          <button onClick={() => setVerProformas(true)}>📂 Ver proformas</button>
          <button onClick={() => excelInforme(inf, orden)} disabled={!hayDatos}>⬇ Excel</button>
          <button className="primario" onClick={() => pdfInforme(inf, orden)} disabled={!hayDatos}>⬇ PDF</button>
        </div>
      </div>

      <div className="tarjeta fila">
        <div className="campo"><label>Desde</label><input type="date" value={desde} max={hoy} onChange={(e) => cambiarDesde(e.target.value)} /></div>
        <div className="campo"><label>Hasta</label><input type="date" value={hasta} max={hoy} onChange={(e) => cambiarHasta(e.target.value)} /></div>
        <div className="campo" style={{ flex: '0 0 auto' }}>
          <label>Período rápido</label>
          <div style={{ display: 'flex', gap: '.3rem', flexWrap: 'wrap' }}>
            <button className="chico" onClick={() => atajo(hoy, hoy)}>Hoy</button>
            <button className="chico" onClick={() => atajo(sumarDias(hoy, -1), sumarDias(hoy, -1))}>Ayer</button>
            <button className="chico" onClick={() => atajo(sumarDias(hoy, -6), hoy)}>Últimos 7 días</button>
            <button className="chico" onClick={() => atajo(hoy.slice(0, 8) + '01', hoy)}>Este mes</button>
          </div>
        </div>
        <div className="campo">
          <label>Huerto</label>
          <select value={huertoId} onChange={(e) => setHuertoId(e.target.value)}>
            <option value="">Todos</option>
            {huertos.filas.map((h) => <option key={h.id} value={h.id}>{h.nombre}</option>)}
          </select>
        </div>
        <div className="campo">
          <label>Contratista</label>
          <select value={contratista} onChange={(e) => setContratista(e.target.value)}>
            <option value="">Todos</option>
            {opcionesContr.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </select>
        </div>
        <div className="campo">
          <label>Detalle de entregas</label>
          <select value={orden} onChange={(e) => setOrden(e.target.value as OrdenDetalle)}>
            <option value="hora">Por hora (cronológico)</option>
            <option value="trabajador">Agrupado por trabajador, por RUT</option>
          </select>
        </div>
        <div className="campo" style={{ flex: '0 0 auto' }}><button onClick={cargar} disabled={cargando}>{cargando ? 'Cargando…' : 'Actualizar'}</button></div>
      </div>

      {error && <div className="alerta error">{error}</div>}
      {aviso && <div className="alerta ok">{aviso}</div>}

      {rango
        ? <div className="alerta aviso" style={{ fontSize: '.88rem' }}>Período de {periodoTxt(inf)}. Los kilos por envase (packing) se ajustan día a día: para editarlos elige un solo día (Desde = Hasta). Los días ya ajustados se reflejan en este informe.</div>
        : <KilosPorEnvase fecha={desde} puedeEditar={perfil?.rol === 'admin' || perfil?.rol === 'administrativo'} onGuardado={cargar} onNota={setNotaKilos} />}

      {!cargando && !hayDatos && <div className="tarjeta muted">No hay entregas válidas {rango ? 'entre el ' + fechaCL(desde) + ' y el ' + fechaCL(hasta) : 'para el ' + fechaCL(desde)}{contratista ? ' con ese contratista' : ''}.</div>}

      {hayDatos && (
        <div className="informe-hoja">
          <div className="informe-cab">
            <div>
              <div className="informe-empresa">{inf.empresa}</div>
              {inf.empresaRut && <div className="informe-sub">RUT {formatearRut(inf.empresaRut)}</div>}
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="informe-titulo">{TITULO}</div>
              <div className="informe-sub">{rango ? 'Período ' : ''}{periodoTxt(inf)} · Huerto: {inf.huerto}</div>
            </div>
          </div>
          <p className="muted" style={{ fontSize: '.85rem', margin: '.2rem 0 1rem' }}>{textoPacking(inf)}</p>

          <div className="kpis">
            <div className="kpi acento-5"><div className="v">{num(inf.tot.trabajadores)}</div><div className="l">Trabajadores</div></div>
            <div className="kpi acento-2"><div className="v">{num(inf.tot.totes)}</div><div className="l">Totes</div></div>
            <div className="kpi acento-4"><div className="v">{kg(inf.tot.kilos)}</div><div className="l">Kilos{notaKilos ? ' (packing)' : ' estimados'}</div></div>
          </div>
          <div className="kpis kpis-pago">
            <div className="kpi acento-2"><div className="v">{pesos(inf.tot.pagoTrab)}</div><div className="l">A pagar a trabajadores</div></div>
            <div className="kpi acento-7"><div className="v">{pesos(inf.tot.pagoContr)}</div><div className="l">A pagar a contratistas</div></div>
            <div className="kpi kpi-total"><div className="v">{pesos(inf.tot.total)}</div><div className="l">Total a pagar</div></div>
          </div>

          <h2>Resumen por contratista</h2>
          <div className="tabla-wrap" style={{ marginBottom: '1rem' }}>
            <table>
              <thead><tr><th>Contratista</th><th>RUT</th><th className="n">% contr.</th><th className="n">Trab.</th><th className="n">Totes</th><th className="n">Kilos</th><th className="n">Pago trabajadores</th><th className="n">Pago contratista</th><th className="n">Total</th></tr></thead>
              <tbody>
                {inf.grupos.map((g) => (
                  <tr key={g.clave}><td>{g.contratista}</td><td>{g.rut ? formatearRut(g.rut) : ''}</td><td className="n">{g.pct}</td><td className="n">{g.trabajadores.length}</td><td className="n">{num(g.totes)}</td><td className="n">{kg(g.kilos)}</td><td className="n">{pesos(g.pagoTrab)}</td><td className="n">{pesos(g.pagoContr)}</td><td className="n"><b>{pesos(g.total)}</b></td></tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>Total</td><td className="n">{inf.tot.trabajadores}</td><td className="n">{num(inf.tot.totes)}</td><td className="n">{kg(inf.tot.kilos)}</td><td className="n">{pesos(inf.tot.pagoTrab)}</td><td className="n">{pesos(inf.tot.pagoContr)}</td><td className="n">{pesos(inf.tot.total)}</td></tr></tfoot>
            </table>
          </div>
          {inf.duplicadas > 0 && <div className="alerta aviso">{inf.duplicadas} lectura(s) duplicada(s) por revisar quedaron fuera del informe. Revísalas en <a href="/admin/reportes/">Reportes</a> → Detalle.</div>}

          {inf.grupos.map((g) => (
            <section key={g.clave} className="tarjeta informe-contr">
              <div className="encabezado" style={{ marginBottom: '.6rem' }}>
                <h3 style={{ margin: 0 }}>{g.contratista}{g.rut ? <span className="muted" style={{ fontWeight: 400 }}> · RUT {formatearRut(g.rut)}</span> : null} <span className="muted" style={{ fontWeight: 400 }}>· {g.pct}</span></h3>
                <span><b>{pesos(g.total)}</b> <span className="muted">total</span></span>
              </div>

              <h4>Trabajadores</h4>
              <div className="tabla-wrap">
                <table>
                  <thead><tr><th>RUT</th><th>Trabajador</th><th className="n">Entregas</th><th className="n">Totes</th><th className="n">Kilos</th><th className="n">Pago trabajador</th><th className="n">Pago contratista</th><th className="n">Total</th></tr></thead>
                  <tbody>
                    {trabajadoresOrdenados(g, orden).map((t) => (
                      <tr key={t.id}><td className="mono">{formatearRut(t.rut)}</td><td>{t.nombre}</td><td className="n">{t.entregas}</td><td className="n">{num(t.totes)}</td><td className="n">{kg(t.kilos)}</td><td className="n">{pesos(t.pagoTrab)}</td><td className="n">{pesos(t.pagoContr)}</td><td className="n"><b>{pesos(t.total)}</b></td></tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td colSpan={2}>Total · {g.trabajadores.length} trabajador(es)</td><td className="n">{g.entregas.length}</td><td className="n">{num(g.totes)}</td><td className="n">{kg(g.kilos)}</td><td className="n">{pesos(g.pagoTrab)}</td><td className="n">{pesos(g.pagoContr)}</td><td className="n">{pesos(g.total)}</td></tr></tfoot>
                </table>
              </div>

              <div className="encabezado" style={{ margin: '1rem 0 .4rem' }}>
                <h4 style={{ margin: 0 }}>{orden === 'trabajador' ? 'Detalle de entregas por trabajador, ordenado por RUT' : 'Detalle de entregas por tote'} ({g.entregas.length})</h4>
                <button className="chico" onClick={() => setAbierto({ ...abierto, [g.clave]: !abierto[g.clave] })}>{abierto[g.clave] ? 'Ocultar' : 'Ver detalle'}</button>
              </div>
              {abierto[g.clave] && (
                <div className="tabla-wrap" style={{ maxHeight: 480, overflowY: 'auto' }}>
                  <table>
                    <thead><tr>{rango && <th>Fecha</th>}<th>Hora</th><th>Trabajador</th><th>Jefe de cuadrilla</th><th>Cuartel</th><th>Variedad</th><th className="n">Cant.</th><th className="n">Kilos</th><th className="n">Pago trab.</th><th className="n">Pago contr.</th><th className="n">Total</th></tr></thead>
                    <tbody>
                      {detalleOrdenado(g, orden).map((x, i) => { const e = x as any; return e.subtotal ? (
                        <tr key={'s' + i} className="fila-total">{rango && <td></td>}<td></td><td><b>Subtotal {e.trabajador}</b> <span className="muted">· {formatearRut(e.rut)} · {e.entregas} entrega(s)</span></td><td></td><td></td><td></td><td className="n"><b>{num(e.cantidad, e.cantidad % 1 ? 1 : 0)}</b></td><td className="n"><b>{kg(e.kilos)}</b></td><td className="n"><b>{pesos(e.pagoTrab)}</b></td><td className="n"><b>{pesos(e.pagoContr)}</b></td><td className="n"><b>{pesos(e.total)}</b></td></tr>
                      ) : (
                        <tr key={e.id}>{rango && <td>{fechaCL(e.fecha)}</td>}<td>{e.hora}</td><td>{e.trabajador}</td><td>{e.jefe}</td><td>{e.cuartel}</td><td>{e.variedad}</td><td className="n">{num(e.cantidad, e.cantidad % 1 ? 1 : 0)}</td><td className="n">{kg(e.kilos)}</td><td className="n">{pesos(e.pagoTrab)}</td><td className="n">{pesos(e.pagoContr)}</td><td className="n">{pesos(e.total)}</td></tr>
                      ); })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
        </div>
      )}
      {repContr && (
        <div className="modal-fondo" onClick={() => setRepContr(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="encabezado" style={{ marginBottom: '.5rem' }}>
              <h3 style={{ margin: 0 }}>Reporte a contratistas · {periodoTxt(inf)}</h3>
              <button className="chico" onClick={() => setRepContr(false)}>✕</button>
            </div>
            <p className="muted" style={{ marginTop: 0 }}>Un Excel por contratista con rendimientos por trabajador{rango ? ', resumen por día' : ''} y detalle de cosecha{rango ? ' de todo el período' : ''}. No incluye valores a pagar. Usa los mismos filtros del informe (fechas, huerto y contratista).</p>
            <table>
              <thead><tr><th>Contratista</th><th className="n">Trab.</th><th className="n">Envases</th><th className="n">Kilos</th><th></th></tr></thead>
              <tbody>
                {inf.grupos.map((g) => (
                  <tr key={g.clave}>
                    <td>{g.contratista}</td><td className="n">{g.trabajadores.length}</td><td className="n">{num(g.totes)}</td><td className="n">{kg(g.kilos)}</td>
                    <td className="n"><button className="chico" onClick={() => excelContratista(inf, g)}>⬇ Excel</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ marginTop: '.8rem', textAlign: 'right' }}>
              <button className="primario" onClick={async () => { for (const g of inf.grupos) { await excelContratista(inf, g); await new Promise((r) => setTimeout(r, 600)); } }}>⬇ Descargar todos ({inf.grupos.length})</button>
            </div>
          </div>
        </div>
      )}
      {verProformas && <VerProformas esAdmin={esAdmin} onCerrar={() => setVerProformas(false)} />}
      {proformas && <GenerarProformas empresa={perfil?.empresa?.nombre || ''} empresaRut={perfil?.empresa?.rut || ''} onCerrar={() => setProformas(false)} />}
    </div>
  );
}
