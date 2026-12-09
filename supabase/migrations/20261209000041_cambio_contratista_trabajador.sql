-- Cambio de contratista de un trabajador con opción de corregir días anteriores.
-- Las entregas guardan su propio contratista_id (el pago y las proformas se calculan con él), así que cambiar
-- el contratista del trabajador solo afecta lo que se registre desde ahora. Esta función además cambia el
-- contratista de las entregas de los días elegidos, dejando cada cambio en auditoria_entregas.
-- No toca kilos ni bins: solo cambia contratista_id.

create or replace function public.cambiar_contratista_trabajador(
  p_trabajador uuid, p_contratista uuid, p_fechas date[] default '{}', p_motivo text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid := public.mi_empresa();
  v_trab public.trabajadores%rowtype;
  v_nombre_nuevo text;
  v_motivo text;
  v_usuario text := (select nombre from public.perfiles where user_id = auth.uid());
  r public.entregas%rowtype;
  v_despues public.entregas%rowtype;
  n integer := 0;
begin
  if not public.es_admin() then raise exception 'Solo administradores pueden cambiar el contratista'; end if;
  select * into v_trab from public.trabajadores where id = p_trabajador and empresa_id = v_emp for update;
  if not found then raise exception 'Trabajador no encontrado'; end if;
  if p_contratista is not null then
    select nombre into v_nombre_nuevo from public.contratistas where id = p_contratista and empresa_id = v_emp;
    if not found then raise exception 'Contratista no válido'; end if;
  end if;

  update public.trabajadores set contratista_id = p_contratista, updated_at = now() where id = v_trab.id;

  v_motivo := coalesce(nullif(trim(p_motivo), ''),
    'Cambio de contratista del trabajador a ' || coalesce(v_nombre_nuevo, 'Propio / interno'));

  if coalesce(array_length(p_fechas, 1), 0) = 0 then return 0; end if;

  for r in
    select * from public.entregas
     where empresa_id = v_emp and trabajador_id = v_trab.id and fecha = any(p_fechas)
       and estado <> 'B' and contratista_id is distinct from p_contratista
     for update
  loop
    update public.entregas set contratista_id = p_contratista, editada = true, updated_at = now()
     where id = r.id returning * into v_despues;
    insert into public.auditoria_entregas(empresa_id, entrega_id, accion, motivo, antes, despues, usuario_nombre)
    values (v_emp, r.id, 'editar', v_motivo, to_jsonb(r), to_jsonb(v_despues), v_usuario);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function public.cambiar_contratista_trabajador(uuid, uuid, date[], text) from public, anon;
grant execute on function public.cambiar_contratista_trabajador(uuid, uuid, date[], text) to authenticated;
