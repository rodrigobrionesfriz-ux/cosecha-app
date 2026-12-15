-- Costos de cosecha: gastos registrados a mano con su documento (factura, boleta, etc.).
-- La mano de obra de contratistas NO se guarda aquí: se calcula desde las entregas con costos_mano_obra().
-- Una fila con contratista_id + mes_cosecha es la factura del contratista por esa mano de obra:
-- sirve para comparar lo facturado con lo calculado y no se suma como costo (evita contarla dos veces).
create table public.costos_cosecha (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default public.mi_empresa() references public.empresas(id) on delete cascade,
  fecha date not null,
  concepto text not null check (btrim(concepto) <> ''),
  tipo_documento text not null check (tipo_documento in ('factura','factura_exenta','boleta','boleta_honorarios','sin_documento')),
  numero_documento text,
  proveedor text,
  proveedor_rut text,
  neto numeric(14,0) not null check (neto > 0),            -- costo: neto en facturas, total en boletas (IVA no recuperable)
  iva numeric(14,0) not null default 0 check (iva >= 0),
  total numeric(14,0) generated always as (neto + iva) stored,
  contratista_id uuid references public.contratistas(id),
  mes_cosecha text check (mes_cosecha ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  observacion text,
  archivo_path text,                                       -- bucket costos-documentos
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (tipo_documento = 'factura' or iva = 0),
  check (tipo_documento = 'sin_documento' or btrim(coalesce(numero_documento, '')) <> ''),
  check ((contratista_id is null) = (mes_cosecha is null))
);
create index costos_cosecha_emp_fecha on public.costos_cosecha (empresa_id, fecha);
create index costos_cosecha_contratista on public.costos_cosecha (contratista_id);
create trigger costos_cosecha_updated before update on public.costos_cosecha for each row execute function public.tg_updated_at();

alter table public.costos_cosecha enable row level security;
revoke all on public.costos_cosecha from anon;
create policy costos_cosecha_sel on public.costos_cosecha for select to authenticated
  using (empresa_id = (select public.mi_empresa()) and (select public.mi_rol()) in ('admin','consulta'));
create policy costos_cosecha_ins on public.costos_cosecha for insert to authenticated
  with check (empresa_id = (select public.mi_empresa()) and (select public.es_admin())
    and (contratista_id is null or exists (select 1 from public.contratistas c where c.id = contratista_id and c.empresa_id = (select public.mi_empresa()))));
create policy costos_cosecha_upd on public.costos_cosecha for update to authenticated
  using (empresa_id = (select public.mi_empresa()) and (select public.es_admin()))
  with check (empresa_id = (select public.mi_empresa()) and (select public.es_admin())
    and (contratista_id is null or exists (select 1 from public.contratistas c where c.id = contratista_id and c.empresa_id = (select public.mi_empresa()))));
create policy costos_cosecha_del on public.costos_cosecha for delete to authenticated
  using (empresa_id = (select public.mi_empresa()) and (select public.es_admin()));

-- Mano de obra calculada por mes y contratista (contratista_id nulo = propio / interno), solo entregas válidas.
-- v_entregas_detalle ya filtra por la empresa del usuario y aplica la tarifa vigente.
create or replace function public.costos_mano_obra(p_desde date, p_hasta date)
returns table (mes text, contratista_id uuid, contratista text, trabajadores bigint, envases numeric, kilos numeric,
               pago_trabajadores numeric, comision numeric, neto numeric)
language sql stable security invoker set search_path = public as $$
  select to_char(v.fecha, 'YYYY-MM'), v.contratista_id, max(v.contratista), count(distinct v.trabajador_id),
         sum(v.cantidad), sum(v.kilos_estimados), sum(v.monto), sum(v.monto_recargo), sum(v.monto_total)
  from public.v_entregas_detalle v
  where v.fecha between p_desde and p_hasta and v.estado = 'A'
    and (select public.mi_rol()) in ('admin','consulta')
  group by 1, 2
  order by 1, 3;
$$;
revoke execute on function public.costos_mano_obra(date, date) from public, anon;
grant execute on function public.costos_mano_obra(date, date) to authenticated;

-- Archivos de los documentos (PDF o foto), privados por empresa
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('costos-documentos', 'costos-documentos', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp']);
create policy costos_doc_sel on storage.objects for select to authenticated
  using (bucket_id = 'costos-documentos' and (storage.foldername(name))[1] = (public.mi_empresa())::text and public.mi_rol() in ('admin','consulta'));
create policy costos_doc_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'costos-documentos' and (storage.foldername(name))[1] = (public.mi_empresa())::text and public.es_admin());
create policy costos_doc_del on storage.objects for delete to authenticated
  using (bucket_id = 'costos-documentos' and (storage.foldername(name))[1] = (public.mi_empresa())::text and public.es_admin());
