-- GA-019: visitas e conversao de UM anuncio do Mercado Livre em cada relatorio de desempenho importado.
-- Somente leitura. Visitas sao do anuncio (repetem em cada variacao: usa o maior valor); vendas somam as variacoes.
create or replace function public.commerce_ml_listing_funnel_v1(p_external_listing_id text)
returns jsonb
language sql
stable
set search_path = public
as $$
  with ext as (select 'MLB' || regexp_replace(coalesce(p_external_listing_id, ''), '\D', '', 'g') as id),
  agg as (
    select r.id as report_id, r.account_code, r.period_start, r.period_end,
           (r.period_end - r.period_start + 1) as days,
           max(x.visits) as visits, sum(x.sales_count) as sales_count,
           sum(x.units) as units, max(x.quality) as quality, max(x.experience) as experience
    from public.commerce_ml_performance_rows_v1 x
    join public.commerce_ml_performance_reports_v1 r on r.id = x.report_id
    where x.external_listing_id = (select id from ext)
    group by r.id, r.account_code, r.period_start, r.period_end
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'report_id', report_id, 'account', account_code, 'start', period_start, 'end', period_end, 'days', days,
    'visits', visits, 'sales', sales_count, 'units', units,
    'conv_pct', case when coalesce(visits, 0) > 0 and sales_count is not null then round(sales_count::numeric / visits * 100, 2) end,
    'quality', quality, 'experience', experience
  ) order by period_start, period_end, report_id), '[]'::jsonb)
  from agg;
$$;
revoke all on function public.commerce_ml_listing_funnel_v1(text) from public, anon, authenticated;
grant execute on function public.commerce_ml_listing_funnel_v1(text) to service_role;
