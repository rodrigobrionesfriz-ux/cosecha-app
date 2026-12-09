-- Cuadre exacto con los kilos de packing: cada entrega guarda sus kilos con 3 decimales, así que kg/envase × cantidad
-- redondeado deja una diferencia de décimas en el total. Cuando se informan los kilos de packing, esa diferencia se
-- reparte de a 0,001 kg entre las entregas para que el total quede igual al packing.

create or replace function public.tg_entrega_kilos_envase() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_kg numeric;
begin
  if current_setting('app.cuadre_kilos', true) = '1' then return new; end if; -- reparto del cuadre: no recalcular
  if new.estado = 'B' and new.borrado_id is not null then return new; end if;
  select k.kg_por_envase into v_kg from kilos_envase_dia k
   where k.empresa_id = new.empresa_id and k.fecha = new.fecha and k.variedad_id = new.variedad_id and k.envase_id = new.envase_id;
  if v_kg is not null then
    if tg_op = 'INSERT' or new.kilos_previos is null then
      new.kilos_previos := coalesce(new.kilos_previos, new.kilos_estimados);
    end if;
    new.kilos_estimados := round(new.cantidad * v_kg, 3);
  elsif tg_op = 'UPDATE' and new.kilos_previos is not null
        and (new.fecha, new.variedad_id, new.envase_id) is distinct from (old.fecha, old.variedad_id, old.envase_id) then
    new.kilos_estimados := new.kilos_previos; new.kilos_previos := null;
  end if;
  return new;
end $$;

create or replace function public.guardar_kilos_envase(p_fecha date, p_variedad uuid, p_envase uuid, p_kg numeric, p_kilos_packing numeric default null)
returns integer language plpgsql security definer set search_path = public as $$
declare v_emp uuid := public.mi_empresa(); n integer; v_dif integer; v_paso numeric;
begin
  if v_emp is null or public.mi_rol() not in ('admin','administrativo') then
    raise exception 'Solo administración o administrativo pueden ajustar los kilos';
  end if;
  if p_kg is null then
    delete from kilos_envase_dia where empresa_id = v_emp and fecha = p_fecha and variedad_id = p_variedad and envase_id = p_envase;
    update entregas set kilos_estimados = kilos_previos, kilos_previos = null
     where empresa_id = v_emp and fecha = p_fecha and variedad_id = p_variedad and envase_id = p_envase
       and kilos_previos is not null and borrado_id is null;
    get diagnostics n = row_count;
    return n;
  end if;
  if p_kg <= 0 or p_kg >= 1000 then raise exception 'Kilos por envase no válidos'; end if;
  insert into kilos_envase_dia(empresa_id, fecha, variedad_id, envase_id, kg_por_envase, kilos_packing, actualizado_por, updated_at)
  values (v_emp, p_fecha, p_variedad, p_envase, p_kg, p_kilos_packing, auth.uid(), now())
  on conflict (empresa_id, fecha, variedad_id, envase_id) do update
    set kg_por_envase = excluded.kg_por_envase, kilos_packing = excluded.kilos_packing, actualizado_por = auth.uid(), updated_at = now();
  update entregas set kilos_estimados = kilos_estimados
   where empresa_id = v_emp and fecha = p_fecha and variedad_id = p_variedad and envase_id = p_envase and borrado_id is null;
  get diagnostics n = row_count;

  -- cuadre: repartir la diferencia de redondeo (en milésimas) entre las entregas válidas
  if p_kilos_packing is not null then
    select round((p_kilos_packing - coalesce(sum(kilos_estimados), 0)) * 1000)::int into v_dif
      from entregas where empresa_id = v_emp and fecha = p_fecha and variedad_id = p_variedad and envase_id = p_envase and estado = 'A' and borrado_id is null;
    if v_dif <> 0 then
      v_paso := sign(v_dif) * 0.001;
      perform set_config('app.cuadre_kilos', '1', true);
      update entregas e set kilos_estimados = e.kilos_estimados + v_paso
       where e.id in (select id from entregas
                       where empresa_id = v_emp and fecha = p_fecha and variedad_id = p_variedad and envase_id = p_envase
                         and estado = 'A' and borrado_id is null and kilos_estimados > 0.01
                       order by id limit abs(v_dif));
      perform set_config('app.cuadre_kilos', '0', true);
    end if;
  end if;
  return n;
end $$;
