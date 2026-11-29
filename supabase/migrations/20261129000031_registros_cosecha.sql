-- Módulo "Registros de cosecha" (administrador): lista de entregas con su equipo, bin y etapa.
-- Editar / eliminar (anular con motivo y bitácora) solo mientras el registro está en etapa "cosechado":
-- si su bin ya fue recibido en acopio o despachado, primero hay que quitarlo del acopio.
-- La conciliación automática de acopio sigue usando editar_entrega / anular_entrega directamente.

create or replace view public.v_registros_cosecha with (security_invoker = true) as
select d.*,
       coalesce(eq.nombre, e.dispositivo) as equipo,
       e.bin_id,
       b.codigo as bin_codigo,
       b.estado as bin_estado,
       case when b.estado in ('recibido','en_camara','enfriado') then 'acopio'
            when b.estado = 'despachado' then 'despachado'
            else 'cosechado' end as etapa
  from public.v_entregas_detalle d
  join public.entregas e on e.id = d.id
  left join public.equipos eq on eq.user_id = e.jefe_user_id and eq.empresa_id = e.empresa_id
  left join public.bins b on b.id = e.bin_id;

grant select on public.v_registros_cosecha to authenticated;

-- Devuelve el motivo por el que un registro no se puede tocar (null = se puede)
create or replace function public.bloqueo_registro_cosecha(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
           when b.estado = 'despachado' then
             format('El bin %s ya fue despachado. Primero quítalo del camión y deshaz su recepción en acopio.', b.codigo)
           when b.estado in ('recibido','en_camara','enfriado') then
             format('El bin %s ya fue recibido en acopio. Primero deshaz su recepción en acopio.', b.codigo)
         end
    from public.entregas e
    join public.bins b on b.id = e.bin_id
   where e.id = p_id and e.empresa_id = public.mi_empresa();
$$;

create or replace function public.editar_registro_cosecha(p_id uuid, p_cambios jsonb, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare v_bloqueo text;
begin
  if not public.es_admin() then raise exception 'Solo administradores pueden editar registros'; end if;
  perform 1 from public.entregas where id = p_id and empresa_id = public.mi_empresa() for update;
  v_bloqueo := public.bloqueo_registro_cosecha(p_id);
  if v_bloqueo is not null then raise exception '%', v_bloqueo; end if;
  perform public.editar_entrega(p_id, p_cambios, p_motivo);
end $$;

create or replace function public.eliminar_registro_cosecha(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare v_bloqueo text;
begin
  if not public.es_admin() then raise exception 'Solo administradores pueden eliminar registros'; end if;
  perform 1 from public.entregas where id = p_id and empresa_id = public.mi_empresa() for update;
  v_bloqueo := public.bloqueo_registro_cosecha(p_id);
  if v_bloqueo is not null then raise exception '%', v_bloqueo; end if;
  perform public.anular_entrega(p_id, p_motivo);
end $$;

revoke execute on function public.bloqueo_registro_cosecha(uuid) from public, anon;
revoke execute on function public.editar_registro_cosecha(uuid, jsonb, text) from public, anon;
revoke execute on function public.eliminar_registro_cosecha(uuid, text) from public, anon;
grant execute on function public.bloqueo_registro_cosecha(uuid) to authenticated;
grant execute on function public.editar_registro_cosecha(uuid, jsonb, text) to authenticated;
grant execute on function public.eliminar_registro_cosecha(uuid, text) to authenticated;

create index if not exists bins_empresa_codigo_idx on public.bins (empresa_id, codigo);
