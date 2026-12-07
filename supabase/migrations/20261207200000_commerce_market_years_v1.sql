-- GA-038: anos com base SINASC ativa, para o filtro Ano do painel de Inteligência de Mercado.
create function public.commerce_market_years_v1()
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(reference_year order by reference_year),'[]'::jsonb)
  from public.commerce_market_imports_v1
  where source_code='SINASC' and indicator_code='nascidos_vivos' and active
$$;
revoke all on function public.commerce_market_years_v1() from public,anon,authenticated;
grant execute on function public.commerce_market_years_v1() to service_role;
