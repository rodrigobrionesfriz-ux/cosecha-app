-- Borrado masivo: además de las entregas, incluye los datos de acopio del rango (bins, recepciones,
-- despachos, eventos y conciliaciones). Lo de acopio se guarda en una papelera (borrados_detalle) y se
-- elimina; "Recuperar" lo vuelve a insertar tal cual.

create table if not exists public.borrados_detalle (
  id bigserial primary key,
  borrado_id uuid not null references public.borrados(id),
  tabla text not null check (tabla in ('despachos','bins','eventos_bin','conciliaciones_bin')),
  fila jsonb not null
);
create index if not exists borrados_detalle_idx on public.borrados_detalle (borrado_id, tabla);
alter table public.borrados_detalle enable row level security;   -- solo se usa desde funciones (sin políticas = sin acceso directo)

alter table public.borrados add column if not exists bins int not null default 0;
alter table public.borrados add column if not exists despachos int not null default 0;

-- Bins y despachos de acopio que caen en el rango (fechas en hora de Chile)
create or replace function public._acopio_en_rango(p_emp uuid, p_desde date, p_hasta date, p_huerto uuid,
  out bins uuid[], out despachos uuid[])
language sql stable security definer set search_path = public as $$
  with b as (
    select id, despacho_id from public.bins
     where empresa_id = p_emp
       and (coalesce(abierto_en, recibido_en) at time zone 'America/Santiago')::date between p_desde and p_hasta
       and (p_huerto is null or huerto_id = p_huerto or acopio_huerto_id = p_huerto)
  ), d as (
    -- despachos del rango o de esos bins, siempre que no les queden bins fuera del borrado
    select x.id from public.despachos x
     where x.empresa_id = p_emp
       and (x.id in (select despacho_id from b) or ((x.abierto_en at time zone 'America/Santiago')::date between p_desde and p_hasta and p_huerto is null))
       and not exists (select 1 from public.bins y where y.despacho_id = x.id and y.id not in (select id from b))
  )
  select coalesce((select array_agg(id) from b), '{}'), coalesce((select array_agg(id) from d), '{}');
$$;
revoke execute on function public._acopio_en_rango(uuid,date,date,uuid) from public, anon, authenticated;

create or replace function public.previsualizar_borrado(p_desde date, p_hasta date, p_huerto uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_emp uuid := public.mi_empresa(); r jsonb; a record;
begin
  if not public.es_admin() then raise exception 'Solo administradores'; end if;
  select jsonb_build_object('cantidad', count(*), 'envases', coalesce(sum(cantidad),0),
    'trabajadores', count(distinct trabajador_id), 'dias', count(distinct fecha),
    'jefes', count(distinct jefe_user_id), 'desde', min(fecha), 'hasta', max(fecha))
  into r from public.entregas
  where empresa_id = v_emp and estado <> 'B' and fecha between p_desde and p_hasta
    and (p_huerto is null or huerto_id = p_huerto);
  select * into a from public._acopio_en_rango(v_emp, p_desde, p_hasta, p_huerto);
  return r || jsonb_build_object(
    'bins', cardinality(a.bins),
    'recibidos', (select count(*) from public.bins where id = any(a.bins) and recibido_en is not null),
    'despachos', cardinality(a.despachos),
    'eventos', (select count(*) from public.eventos_bin where bin_id = any(a.bins)));
end $$;

create or replace function public.borrar_entregas(
  p_desde date, p_hasta date, p_huerto uuid, p_tipo text, p_motivo text,
  p_confirmacion text, p_cantidad_esperada int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_emp uuid := public.mi_empresa(); v_id uuid; v_n int; v_env numeric; a record;
begin
  if not public.es_admin() then raise exception 'Solo administradores pueden borrar datos'; end if;
  if p_confirmacion is distinct from 'BORRAR' then raise exception 'Confirmación incorrecta: debes escribir BORRAR'; end if;
  if length(trim(coalesce(p_motivo,''))) < 10 then raise exception 'El motivo debe tener al menos 10 caracteres'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then raise exception 'Rango de fechas inválido'; end if;
  select count(*), coalesce(sum(cantidad),0) into v_n, v_env from public.entregas
   where empresa_id = v_emp and estado <> 'B' and fecha between p_desde and p_hasta
     and (p_huerto is null or huerto_id = p_huerto);
  select * into a from public._acopio_en_rango(v_emp, p_desde, p_hasta, p_huerto);
  if v_n = 0 and cardinality(a.bins) = 0 and cardinality(a.despachos) = 0 then raise exception 'No hay registros para borrar con esos filtros'; end if;
  if v_n <> p_cantidad_esperada then
    raise exception 'La cantidad cambió (vista previa: %, ahora: %). Revisa de nuevo antes de borrar.', p_cantidad_esperada, v_n;
  end if;
  insert into public.borrados(empresa_id, tipo, motivo, filtros, cantidad, envases, creado_por_nombre, bins, despachos)
  values (v_emp, p_tipo, trim(p_motivo),
          jsonb_build_object('desde', p_desde, 'hasta', p_hasta, 'huerto_id', p_huerto,
                             'huerto', (select nombre from public.huertos where id = p_huerto)),
          v_n, v_env, (select nombre from public.perfiles where user_id = auth.uid()),
          cardinality(a.bins), cardinality(a.despachos))
  returning id into v_id;

  -- Entregas: borrado lógico, como antes
  update public.entregas set estado_previo = estado, estado = 'B', borrado_id = v_id
   where empresa_id = v_emp and estado <> 'B' and fecha between p_desde and p_hasta
     and (p_huerto is null or huerto_id = p_huerto);

  -- Acopio: copia a la papelera y se elimina
  insert into public.borrados_detalle (borrado_id, tabla, fila)
    select v_id, 'conciliaciones_bin', to_jsonb(x) from public.conciliaciones_bin x where x.bin_id = any(a.bins)
    union all select v_id, 'eventos_bin', to_jsonb(x) from public.eventos_bin x where x.bin_id = any(a.bins)
    union all select v_id, 'bins', to_jsonb(x) from public.bins x where x.id = any(a.bins)
    union all select v_id, 'despachos', to_jsonb(x) from public.despachos x where x.id = any(a.despachos);
  delete from public.conciliaciones_bin where bin_id = any(a.bins);
  delete from public.eventos_bin where bin_id = any(a.bins);
  delete from public.bins where id = any(a.bins);
  delete from public.despachos where id = any(a.despachos);

  return jsonb_build_object('id', v_id, 'cantidad', v_n, 'bins', cardinality(a.bins), 'despachos', cardinality(a.despachos));
end $$;

create or replace function public.recuperar_borrado(p_id uuid, p_motivo text)
returns int language plpgsql security definer set search_path = public as $$
declare v_emp uuid := public.mi_empresa(); v_b public.borrados%rowtype; v_n int;
begin
  if not public.es_admin() then raise exception 'Solo administradores'; end if;
  if length(trim(coalesce(p_motivo,''))) < 3 then raise exception 'Indica el motivo de la recuperación'; end if;
  select * into v_b from public.borrados where id = p_id and empresa_id = v_emp for update;
  if not found then raise exception 'Borrado no encontrado'; end if;
  if v_b.recuperado_en is not null then raise exception 'Este borrado ya fue recuperado'; end if;
  update public.entregas set estado = coalesce(estado_previo, 'A'), estado_previo = null, borrado_id = null
   where borrado_id = p_id and empresa_id = v_emp;
  get diagnostics v_n = row_count;

  -- Acopio: se reinsertan tal cual (orden por dependencias). Los eventos se reinsertan sin volver a procesarlos.
  insert into public.despachos overriding system value select (jsonb_populate_record(null::public.despachos, fila)).* from public.borrados_detalle
   where borrado_id = p_id and tabla = 'despachos' on conflict (id) do nothing;
  insert into public.bins overriding system value select (jsonb_populate_record(null::public.bins, fila)).* from public.borrados_detalle
   where borrado_id = p_id and tabla = 'bins' on conflict (id) do nothing;
  alter table public.eventos_bin disable trigger user;
  insert into public.eventos_bin overriding system value select (jsonb_populate_record(null::public.eventos_bin, fila)).* from public.borrados_detalle
   where borrado_id = p_id and tabla = 'eventos_bin' on conflict (id) do nothing;
  alter table public.eventos_bin enable trigger user;
  insert into public.conciliaciones_bin overriding system value select (jsonb_populate_record(null::public.conciliaciones_bin, fila)).* from public.borrados_detalle
   where borrado_id = p_id and tabla = 'conciliaciones_bin' on conflict (id) do nothing;
  delete from public.borrados_detalle where borrado_id = p_id;

  update public.borrados set recuperado_en = now(), motivo_recuperacion = trim(p_motivo),
         recuperado_por_nombre = (select nombre from public.perfiles where user_id = auth.uid())
   where id = p_id;
  return v_n;
end $$;
