-- Kilos reales por envase (packing), por día y variedad.
-- Al guardar un ajuste se reemplazan los kilos de todas las entregas de ese día, variedad y envase
-- (las registradas en terreno y las importadas desde HubCrop), y las que lleguen después lo toman solas.
-- El valor anterior queda en entregas.kilos_previos para poder deshacer el ajuste.

alter table public.entregas add column if not exists kilos_previos numeric;

create table if not exists public.kilos_envase_dia (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  fecha date not null,
  variedad_id uuid not null references public.variedades(id) on delete cascade,
  envase_id uuid not null references public.envases(id) on delete cascade,
  kg_por_envase numeric not null check (kg_por_envase > 0 and kg_por_envase < 1000),
  kilos_packing numeric check (kilos_packing is null or kilos_packing >= 0),
  actualizado_por uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (empresa_id, fecha, variedad_id, envase_id)
);
alter table public.kilos_envase_dia enable row level security;
drop policy if exists kilos_envase_dia_ver on public.kilos_envase_dia;
create policy kilos_envase_dia_ver on public.kilos_envase_dia for select to authenticated
  using (empresa_id = (select public.mi_empresa()));
-- escritura solo por la función guardar_kilos_envase

-- Toda entrega nueva o modificada de un día/variedad/envase con ajuste toma esos kilos
create or replace function public.tg_entrega_kilos_envase() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_kg numeric;
begin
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
    -- se movió a un día/variedad sin ajuste: vuelve a sus kilos originales
    new.kilos_estimados := new.kilos_previos; new.kilos_previos := null;
  end if;
  return new;
end $$;
drop trigger if exists entregas_kilos_envase on public.entregas;
create trigger entregas_kilos_envase before insert or update of cantidad, fecha, variedad_id, envase_id, kilos_estimados
  on public.entregas for each row execute function public.tg_entrega_kilos_envase();

-- Guarda (o quita, con p_kg null) el ajuste y recalcula las entregas existentes. Devuelve cuántas cambió.
create or replace function public.guardar_kilos_envase(p_fecha date, p_variedad uuid, p_envase uuid, p_kg numeric, p_kilos_packing numeric default null)
returns integer language plpgsql security definer set search_path = public as $$
declare v_emp uuid := public.mi_empresa(); n integer;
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
  -- el trigger aplica el valor
  update entregas set kilos_estimados = kilos_estimados
   where empresa_id = v_emp and fecha = p_fecha and variedad_id = p_variedad and envase_id = p_envase and borrado_id is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.guardar_kilos_envase(date, uuid, uuid, numeric, numeric) from public, anon;
grant execute on function public.guardar_kilos_envase(date, uuid, uuid, numeric, numeric) to authenticated;
