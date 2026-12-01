import { supabase } from '@/lib/supabase';
import type { Guia } from './datos';
import { Chofer, GuiaLeida, normalizarRut, rutValido } from './interpretar';

const t = (v: any) => (typeof v === 'string' ? v.trim() || null : v ?? null);

/** Fila lista para gd_guias a partir del formulario */
export function aDatos(g: Partial<Guia>, empresa_id: string) {
  return {
    empresa_id, fecha: g.fecha, folio: Number(g.folio), variedad: t(g.variedad)?.toUpperCase() ?? null,
    guia_hidrocooler: t(g.guia_hidrocooler), lote: t(g.lote), bins: Number(g.bins) || 0, totes: Number(g.totes) || 0,
    esponjas_grandes: Number(g.esponjas_grandes) || 0, esponjas: Number(g.esponjas) || 0, kilos: Number(g.kilos) || 0,
    destino: t(g.destino), patente: t(g.patente)?.toUpperCase().replace(/[^A-Z0-9]/g, '') ?? null,
    rut_chofer: g.rut_chofer ? normalizarRut(g.rut_chofer) : null, transportista: t(g.transportista)?.toUpperCase() ?? null, chofer: t(g.chofer)?.toUpperCase() ?? null,
    cuartel: t(g.cuartel), fecha_cosecha: g.fecha_cosecha || null, receptor: t(g.receptor), receptor_rut: t(g.receptor_rut),
    bins_exp: g.bins_exp ?? null, kg_prom_exp: g.kg_prom_exp ?? null, viajes: g.viajes ?? 1, valor_flete: g.valor_flete ?? null,
    observacion: t(g.observacion), origen_dato: g.origen_dato || 'manual',
  };
}

/** Graba (inserta o actualiza) una guía y agrega su chofer a la lista si es nuevo. Devuelve un mensaje de error o null. */
export async function guardarGuia(g: Partial<Guia>, empresa_id: string, choferes: Chofer[]): Promise<string | null> {
  if (!g.folio || !g.fecha) return 'Faltan el N° de guía y la fecha.';
  if (g.rut_chofer && !rutValido(g.rut_chofer)) return `El RUT del chofer ${g.rut_chofer} no es válido.`;
  const datos = aDatos(g, empresa_id);
  const r = g.id ? await supabase.from('gd_guias').update(datos).eq('id', g.id) : await supabase.from('gd_guias').insert(datos);
  if (r.error) return /duplicate|unique/i.test(r.error.message) ? `La guía N° ${g.folio} ya está registrada.` : r.error.message;
  const limpio = (x: string) => x.replace(/[^0-9K]/gi, '').toUpperCase();
  if (datos.rut_chofer && datos.chofer && !choferes.some((c) => limpio(c.rut) === limpio(datos.rut_chofer!))) {
    await supabase.from('gd_choferes').insert({ empresa_id, rut: datos.rut_chofer, chofer: datos.chofer, transportista: datos.transportista, patente: datos.patente });
  }
  return null;
}

/** Guía a partir de lo leído (foto, PDF o XML), completando lote y flete según el destino */
export function guiaDesdeLectura(c: GuiaLeida, base: Partial<Guia>, guias: Guia[], destinos: { nombre: string; valor_flete?: number | null }[]): Partial<Guia> {
  const dest = destinos.find((d) => d.nombre === c.destino);
  const destino = c.destino ?? base.destino;
  const ls = guias.filter((x) => x.destino === destino && /^\d+$/.test(x.lote || '')).map((x) => Number(x.lote));
  return {
    ...base,
    folio: c.folio ?? base.folio, fecha: c.fecha ?? base.fecha, variedad: c.variedad ?? base.variedad, kilos: c.kilos ?? base.kilos,
    bins: c.bins ?? base.bins, totes: c.totes ?? base.totes, esponjas_grandes: c.esponjas_grandes ?? base.esponjas_grandes, esponjas: c.esponjas ?? base.esponjas,
    cuartel: c.cuartel ?? base.cuartel, fecha_cosecha: c.fecha_cosecha ?? base.fecha_cosecha, receptor_rut: c.receptor_rut ?? base.receptor_rut,
    destino, rut_chofer: c.rut_chofer ?? base.rut_chofer, chofer: c.chofer ?? base.chofer,
    transportista: c.transportista ?? base.transportista, patente: c.patente ?? base.patente,
    lote: base.lote || (destino && ls.length ? String(Math.max(...ls) + 1) : base.lote || ''),
    valor_flete: base.valor_flete ?? dest?.valor_flete ?? null,
  };
}
