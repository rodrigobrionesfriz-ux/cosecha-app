-- Importación de cosecha histórica (export "Producción Agrícola" de HubCrop u otro sistema).
-- Cada importación queda registrada y se puede deshacer. Cada fila lleva una referencia única
-- (ref_import), así que volver a importar el mismo archivo no duplica registros.

create table if not exists public.importaciones (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  archivo text not null,
  origen text not null default 'hubcrop',
  filas int not null default 0,
  insertadas int not null default 0,
  desde date,
  hasta date,
  estado text not null default 'en_curso' check (estado in ('en_curso','completa','deshecha')),
  creado_por uuid references public.perfiles(user_id) default auth.uid(),
  creado_en timestamptz not null default now(),
  deshecha_en timestamptz
);
alter table public.importaciones enable row level security;
create policy importaciones_sel on public.importaciones for select to authenticated
  using (empresa_id = public.mi_empresa() and public.es_admin());
create policy importaciones_ins on public.importaciones for insert to authenticated
  with check (empresa_id = public.mi_empresa() and public.es_admin());
create policy importaciones_upd on public.importaciones for update to authenticated
  using (empresa_id = public.mi_empresa() and public.es_admin()) with check (empresa_id = public.mi_empresa() and public.es_admin());

alter table public.entregas add column if not exists importacion_id uuid references public.importaciones(id);
alter table public.entregas add column if not exists ref_import text;
alter table public.entregas add column if not exists lote text;
create unique index if not exists entregas_ref_import_uq on public.entregas (empresa_id, ref_import) where ref_import is not null;
create index if not exists entregas_importacion_idx on public.entregas (importacion_id) where importacion_id is not null;
create index if not exists entregas_lote_idx on public.entregas (empresa_id, lote) where lote is not null;

-- Registros de cosecha: se agrega el lote (búsqueda por lote)
create or replace view public.v_registros_cosecha with (security_invoker = true) as
select d.*,
       coalesce(eq.nombre, e.dispositivo) as equipo,
       e.bin_id,
       b.codigo as bin_codigo,
       b.estado as bin_estado,
       case when b.estado in ('recibido','en_camara','enfriado') then 'acopio'
            when b.estado = 'despachado' then 'despachado'
            else 'cosechado' end as etapa,
       e.lote,
       e.importacion_id
  from public.v_entregas_detalle d
  join public.entregas e on e.id = d.id
  left join public.equipos eq on eq.user_id = e.jefe_user_id and eq.empresa_id = e.empresa_id
  left join public.bins b on b.id = e.bin_id;
grant select on public.v_registros_cosecha to authenticated;

-- Inserta un bloque de filas ya resueltas a ids del sistema. Devuelve cuántas se insertaron.
create or replace function public.importar_entregas_historicas(p_importacion uuid, p_filas jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare v_emp uuid := public.mi_empresa(); n int;
begin
  if not public.es_admin() then raise exception 'Solo administradores pueden importar'; end if;
  if not exists (select 1 from public.importaciones where id = p_importacion and empresa_id = v_emp and estado = 'en_curso') then
    raise exception 'Importación no encontrada o ya cerrada';
  end if;
  with x as (
    select * from jsonb_to_recordset(p_filas) as r(
      ref text, cuartel_id uuid, envase_id uuid, calidad_id uuid, cuadrilla_id uuid, contratista_id uuid,
      trabajador_id uuid, fecha date, hora text, cantidad numeric, kilos numeric, lote text, lat numeric, lng numeric)
  ), ok as (
    -- solo ids que pertenecen a la empresa
    select x.*, c.huerto_id, c.variedad_id, t.rut
      from x
      join public.cuarteles c on c.id = x.cuartel_id
      join public.huertos h on h.id = c.huerto_id and h.empresa_id = v_emp
      join public.trabajadores t on t.id = x.trabajador_id and t.empresa_id = v_emp
      join public.envases en on en.id = x.envase_id and en.empresa_id = v_emp
     where (x.calidad_id is null or exists (select 1 from public.calidades q where q.id = x.calidad_id and q.empresa_id = v_emp))
       and (x.cuadrilla_id is null or exists (select 1 from public.cuadrillas q where q.id = x.cuadrilla_id and q.empresa_id = v_emp))
       and (x.contratista_id is null or exists (select 1 from public.contratistas q where q.id = x.contratista_id and q.empresa_id = v_emp))
  ), ins as (
    insert into public.entregas (id, empresa_id, huerto_id, cuartel_id, variedad_id, envase_id, calidad_id, cuadrilla_id, contratista_id,
      trabajador_id, codigo_credencial, cantidad, kilos_estimados, leido_en, fecha, lat, lng, dispositivo, jefe_user_id, estado,
      importacion_id, ref_import, lote)
    select gen_random_uuid(), v_emp, huerto_id, cuartel_id, variedad_id, envase_id, calidad_id, cuadrilla_id, contratista_id,
      trabajador_id, 'IMPORTADO', coalesce(nullif(cantidad, 0), 1), coalesce(kilos, 0),
      (fecha + coalesce(nullif(hora, ''), '00:00')::time) at time zone 'America/Santiago', fecha, lat, lng,
      'Importado HubCrop', auth.uid(), 'A', p_importacion, ref, nullif(lote, '')
      from ok
    on conflict (empresa_id, ref_import) where ref_import is not null do nothing
    returning 1
  )
  select count(*) into n from ins;
  update public.importaciones set insertadas = insertadas + n where id = p_importacion;
  return n;
end $$;

-- Deshace una importación: borra sus registros (y su bitácora de cambios) y la marca como deshecha
create or replace function public.deshacer_importacion(p_importacion uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_emp uuid := public.mi_empresa(); n int;
begin
  if not public.es_admin() then raise exception 'Solo administradores'; end if;
  if not exists (select 1 from public.importaciones where id = p_importacion and empresa_id = v_emp and estado <> 'deshecha') then
    raise exception 'Importación no encontrada o ya deshecha';
  end if;
  if exists (select 1 from public.entregas where importacion_id = p_importacion and bin_id is not null) then
    raise exception 'Hay registros de esta importación asociados a bins; no se puede deshacer';
  end if;
  delete from public.auditoria_entregas a using public.entregas e
   where a.entrega_id = e.id and e.importacion_id = p_importacion and e.empresa_id = v_emp;
  delete from public.entregas where importacion_id = p_importacion and empresa_id = v_emp;
  get diagnostics n = row_count;
  update public.importaciones set estado = 'deshecha', deshecha_en = now() where id = p_importacion;
  return n;
end $$;

revoke execute on function public.importar_entregas_historicas(uuid, jsonb) from public, anon;
revoke execute on function public.deshacer_importacion(uuid) from public, anon;
grant execute on function public.importar_entregas_historicas(uuid, jsonb) to authenticated;
grant execute on function public.deshacer_importacion(uuid) to authenticated;
