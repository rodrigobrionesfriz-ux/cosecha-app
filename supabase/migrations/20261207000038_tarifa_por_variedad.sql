-- Tarifa diferenciada por variedad: una tarifa puede indicar variedad; si no la indica aplica a todas.
-- Prioridad al elegir la tarifa de una entrega: la de su variedad, luego la de su calidad, luego la más reciente vigente.
alter table public.tarifas add column if not exists variedad_id uuid references public.variedades(id) on delete cascade;
create index if not exists tarifas_busqueda_idx on public.tarifas (empresa_id, envase_id, vigente_desde desc);

create or replace view public.v_entregas_detalle with (security_invoker = false) as
 SELECT e.id, e.empresa_id, e.fecha, e.leido_en, e.estado, e.observacion,
    h.nombre AS huerto, c.nombre AS cuartel, va.nombre AS variedad, en.nombre AS envase, ca.nombre AS calidad,
    tu.nombre AS turno, co.nombre AS contratista, cu.nombre AS cuadrilla,
    COALESCE(op.nombre, p.nombre) AS jefe, t.rut,
    TRIM(BOTH FROM ((((t.nombres || ' '::text) || COALESCE(t.apellido_paterno, ''::text)) || ' '::text) || COALESCE(t.apellido_materno, ''::text))) AS trabajador,
    e.codigo_credencial, e.codigo_caja, e.cantidad, e.kilos_estimados,
    e.huerto_id, e.cuartel_id, e.envase_id, e.calidad_id, e.trabajador_id, e.contratista_id,
    round((tv.valor * e.cantidad)) AS monto,
    e.editada, e.anulada_en, e.motivo_anulacion, pa.nombre AS anulada_por_nombre, e.turno_id,
    tv.valor AS tarifa,
    CASE WHEN (e.contratista_id IS NOT NULL) THEN COALESCE(ta.porcentaje_contratista, (0)::numeric) ELSE (0)::numeric END AS porcentaje_contratista,
    CASE WHEN (e.contratista_id IS NOT NULL) THEN round((((tv.valor * e.cantidad) * COALESCE(ta.porcentaje_contratista, (0)::numeric)) / (100)::numeric)) ELSE (0)::numeric END AS monto_recargo,
    (round((tv.valor * e.cantidad)) +
     CASE WHEN (e.contratista_id IS NOT NULL) THEN round((((tv.valor * e.cantidad) * COALESCE(ta.porcentaje_contratista, (0)::numeric)) / (100)::numeric)) ELSE (0)::numeric END) AS monto_total,
    e.variedad_id, va.especie_id, es.nombre AS especie, e.cuadrilla_id, e.operador_id
   FROM entregas e
     JOIN huertos h ON h.id = e.huerto_id
     JOIN cuarteles c ON c.id = e.cuartel_id
     LEFT JOIN variedades va ON va.id = e.variedad_id
     LEFT JOIN especies es ON es.id = va.especie_id
     JOIN envases en ON en.id = e.envase_id
     LEFT JOIN calidades ca ON ca.id = e.calidad_id
     LEFT JOIN turnos tu ON tu.id = e.turno_id
     LEFT JOIN contratistas co ON co.id = e.contratista_id
     LEFT JOIN cuadrillas cu ON cu.id = e.cuadrilla_id
     LEFT JOIN perfiles p ON p.user_id = e.jefe_user_id
     LEFT JOIN operadores op ON op.id = e.operador_id
     LEFT JOIN perfiles pa ON pa.user_id = e.anulada_por
     JOIN trabajadores t ON t.id = e.trabajador_id
     LEFT JOIN LATERAL ( SELECT x.valor, x.valor_contratista, x.porcentaje_contratista
           FROM tarifas x
          WHERE x.empresa_id = e.empresa_id AND x.envase_id = e.envase_id
            AND (x.calidad_id IS NULL OR x.calidad_id = e.calidad_id)
            AND (x.variedad_id IS NULL OR x.variedad_id = e.variedad_id)
            AND x.vigente_desde <= e.fecha
          ORDER BY (x.variedad_id IS NOT NULL) DESC, (x.calidad_id IS NOT NULL) DESC, x.vigente_desde DESC
         LIMIT 1) ta ON true
     CROSS JOIN LATERAL ( SELECT COALESCE(
                CASE WHEN (e.contratista_id IS NOT NULL) THEN COALESCE(ta.valor_contratista, ta.valor) ELSE ta.valor END, (0)::numeric) AS valor) tv
  WHERE e.empresa_id = ( SELECT mi_empresa() AS mi_empresa);
