-- Rendimiento con cosecha histórica (decenas de miles de registros):
-- 1) Las reglas de seguridad evalúan mi_empresa()/es_admin()/mi_rol()/es_superadmin() una sola vez por consulta
--    (envueltas en SELECT), en vez de una vez por fila. Lo que cada usuario puede ver o modificar no cambia.
-- 2) v_entregas_detalle filtra por la empresa del usuario una vez (entregas_sel es solo "misma empresa") y no
--    re-aplica las reglas en cada tabla unida, que solo aportan nombres de la misma empresa.
do $$
declare p record; q text; w text; d text;
begin
  for p in select schemaname, tablename, policyname, qual, with_check from pg_policies where schemaname = 'public' loop
    q := p.qual; w := p.with_check;
    if q is not null then q := regexp_replace(q, '(?<!SELECT )(public\.)?(mi_empresa|es_admin|mi_rol|es_superadmin)\(\)', '(SELECT public.\2())', 'g'); end if;
    if w is not null then w := regexp_replace(w, '(?<!SELECT )(public\.)?(mi_empresa|es_admin|mi_rol|es_superadmin)\(\)', '(SELECT public.\2())', 'g'); end if;
    if q is distinct from p.qual or w is distinct from p.with_check then
      execute format('alter policy %I on %I.%I %s %s', p.policyname, p.schemaname, p.tablename,
        case when q is not null then 'using (' || q || ')' else '' end,
        case when w is not null then 'with check (' || w || ')' else '' end);
    end if;
  end loop;
  d := rtrim(rtrim(pg_get_viewdef('public.v_entregas_detalle'::regclass, true)), ';');
  if d !~* 'WHERE e\.empresa_id = \( SELECT mi_empresa' then
    execute 'create or replace view public.v_entregas_detalle with (security_invoker = false) as ' || d || E'\n  WHERE e.empresa_id = (SELECT public.mi_empresa())';
  end if;
end $$;
revoke all on public.v_entregas_detalle from anon;
