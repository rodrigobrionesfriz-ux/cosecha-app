-- App "QSecha Guías": control de guías de despacho, fletes y materiales (reemplaza CONTROL_GUIAS_DESPACHO.xlsx).
-- Tablas propias (gd_*), separadas de la cosecha. Acceso: administradores y administrativos de la empresa.

create or replace function public.gd_acceso() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.mi_rol() in ('admin','administrativo'), false);
$$;
revoke execute on function public.gd_acceso() from public, anon;
grant execute on function public.gd_acceso() to authenticated;

create table public.gd_destinos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default public.mi_empresa() references public.empresas(id),
  nombre text not null,
  alias text[] not null default '{}',          -- textos que aparecen en la guía (razón social del receptor)
  valor_flete numeric,                          -- valor por viaje por defecto
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (empresa_id, nombre)
);

create table public.gd_choferes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default public.mi_empresa() references public.empresas(id),
  rut text not null,
  chofer text not null,
  transportista text,
  patente text,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (empresa_id, rut)
);

create table public.gd_guias (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default public.mi_empresa() references public.empresas(id),
  fecha date not null,
  folio int not null,                           -- N° guía de despacho propia
  variedad text,
  guia_hidrocooler text,
  lote text,
  bins numeric not null default 0,
  totes numeric not null default 0,
  esponjas_grandes numeric not null default 0,
  esponjas numeric not null default 0,
  kilos numeric not null default 0,             -- kilos despachados (según guía)
  destino text,
  patente text,
  rut_chofer text,
  transportista text,
  chofer text,
  cuartel text,
  fecha_cosecha date,
  receptor text,
  receptor_rut text,
  bins_exp numeric,                             -- informado por el packing
  kg_prom_exp numeric,                          -- kg promedio exportable por tote, informado por el packing
  viajes numeric not null default 1,
  valor_flete numeric,
  observacion text,
  origen_dato text not null default 'manual' check (origen_dato in ('manual','foto','excel')),
  creado_por uuid default auth.uid() references public.perfiles(user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (empresa_id, folio)
);
create index gd_guias_fecha_idx on public.gd_guias (empresa_id, fecha);
create trigger gd_guias_updated before update on public.gd_guias for each row execute function public.tg_updated_at();

-- Movimientos de materiales que no salen de una guía de despacho de fruta (entradas desde packing, devoluciones, etc.).
-- Las salidas de bins, totes y esponjas de cada guía se calculan desde gd_guias.
create table public.gd_materiales (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default public.mi_empresa() references public.empresas(id),
  fecha date not null,
  origen text,
  guia text,
  material text not null,
  tipo text not null check (tipo in ('ENTRADA','SALIDA')),
  cantidad numeric not null check (cantidad > 0),
  um text not null default 'UNID',
  observacion text,
  creado_por uuid default auth.uid() references public.perfiles(user_id),
  created_at timestamptz not null default now()
);
create index gd_materiales_fecha_idx on public.gd_materiales (empresa_id, fecha);

-- Fletes que no corresponden a una guía de fruta (traslado de materiales, grúa, viajes compartidos, etc.)
create table public.gd_fletes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default public.mi_empresa() references public.empresas(id),
  fecha date not null,
  transportista text,
  origen text,
  destino text,
  guia text,
  descripcion text,
  valor numeric not null default 0,
  creado_por uuid default auth.uid() references public.perfiles(user_id),
  created_at timestamptz not null default now()
);
create index gd_fletes_fecha_idx on public.gd_fletes (empresa_id, fecha);

do $$
declare t text;
begin
  foreach t in array array['gd_destinos','gd_choferes','gd_guias','gd_materiales','gd_fletes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (empresa_id = (select public.mi_empresa()) and (select public.gd_acceso()))', t || '_sel', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (empresa_id = (select public.mi_empresa()) and (select public.gd_acceso()))', t || '_ins', t);
    execute format('create policy %I on public.%I for update to authenticated using (empresa_id = (select public.mi_empresa()) and (select public.gd_acceso())) with check (empresa_id = (select public.mi_empresa()) and (select public.gd_acceso()))', t || '_upd', t);
    execute format('create policy %I on public.%I for delete to authenticated using (empresa_id = (select public.mi_empresa()) and (select public.gd_acceso()))', t || '_del', t);
  end loop;
end $$;
