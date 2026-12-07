-- GA-033 — Quadro "Importações": última importação por plataforma × tipo. SÓ LEITURA.
-- Não cria tabela, não altera nenhuma tabela nem view de vendas. Cada linha = um tipo de arquivo de uma plataforma.
--   sales       : último lote de vendas aplicado (data_through = último dia com dados) + quantos lotes pendentes
--   performance : último relatório de desempenho (período digitado na importação)
--   ads         : último relatório do Shopee Ads
--   aftercare   : último relatório de pós-venda Shopee
--   catalog     : última atualização dos anúncios da plataforma (a tabela de lotes de catálogo não guarda "aplicado")
create or replace function public.commerce_import_status_v1()
returns jsonb
language sql
stable
set search_path = public
as $$
with cells as (
  -- Vendas Shopee / ML (lotes aplicados)
  select platform_code::text as platform, 'sales'::text as kind, max(committed_at) as last_at,
         null::date as period_start, max(data_through) as period_end, count(*)::int as n, 0::int as pending
    from public.commerce_sales_import_batches where status = 'COMMITTED' group by platform_code
  union all
  select platform_code::text, 'sales', null, null, null, 0, count(*)::int
    from public.commerce_sales_import_batches where status = 'STAGED' group by platform_code
  -- Vendas Amazon (CSV do Bling)
  union all
  select 'AMAZON', 'sales', max(finished_at), min(first_date), max(last_date), count(*)::int, 0
    from public.commerce_amazon_sales_imports_v1 where finished_at is not null
  -- Desempenho
  union all
  select 'SHOPEE', 'performance', max(imported_at), null, null, count(*)::int, 0 from public.commerce_shopee_performance_reports_v1
  union all
  select 'AMAZON', 'performance', max(imported_at), null, null, count(*)::int, 0 from public.commerce_amazon_performance_reports_v1
  union all
  select 'ML_' || account_code, 'performance', max(imported_at), null, null, count(*)::int, 0
    from public.commerce_ml_performance_reports_v1 group by account_code
  -- Shopee Ads e Pós-venda
  union all
  select 'SHOPEE', 'ads', max(inserted_at), null, null, count(*)::int, 0 from public.commerce_shopee_ads_reports_v1
  union all
  select 'SHOPEE', 'aftercare', max(imported_at), null, null, count(*)::int, 0 from public.commerce_shopee_aftercare_reports_v1
  -- Catálogo (anúncios cadastrados)
  union all
  select case m.code when 'MERCADO_LIVRE' then 'ML_' || l.account_code else m.code end, 'catalog',
         max(greatest(l.updated_at, l.last_checked_at)), null, null, count(*)::int, 0
    from public.commerce_listings l join public.commerce_marketplaces m on m.id = l.marketplace_id
   group by m.code, l.account_code
),
merged as (
  select platform, kind, max(last_at) as last_at, max(period_start) as period_start, max(period_end) as period_end,
         sum(n)::int as n, sum(pending)::int as pending
    from cells group by platform, kind
),
perf_latest as (
  -- período do relatório MAIS RECENTE de cada desempenho (não o maior fim de período de todos)
  select 'SHOPEE'::text as platform, period_start, period_end from (select period_start, period_end from public.commerce_shopee_performance_reports_v1 order by imported_at desc, id desc limit 1) a
  union all
  select 'AMAZON', period_start, period_end from (select period_start, period_end from public.commerce_amazon_performance_reports_v1 order by imported_at desc, id desc limit 1) b
  union all
  select 'ML_' || x.account_code, x.period_start, x.period_end from (
    select distinct on (account_code) account_code, period_start, period_end from public.commerce_ml_performance_reports_v1 order by account_code, imported_at desc, id desc) x
),
ads_latest as (
  select period_start, period_end from public.commerce_shopee_ads_reports_v1 order by inserted_at desc, id desc limit 1
),
care_latest as (
  select period_start, period_end from public.commerce_shopee_aftercare_reports_v1 order by imported_at desc, id desc limit 1
)
select jsonb_build_object(
  'cells', coalesce((select jsonb_agg(jsonb_build_object(
      'platform', m.platform, 'kind', m.kind, 'last_at', m.last_at,
      'period_start', case m.kind when 'performance' then (select p.period_start from perf_latest p where p.platform = m.platform)
                                  when 'ads' then (select period_start from ads_latest)
                                  when 'aftercare' then (select period_start from care_latest) else m.period_start end,
      'period_end', case m.kind when 'performance' then (select p.period_end from perf_latest p where p.platform = m.platform)
                                when 'ads' then (select period_end from ads_latest)
                                when 'aftercare' then (select period_end from care_latest) else m.period_end end,
      'count', m.n, 'pending', m.pending) order by m.platform, m.kind)
    from merged m where m.n > 0 or m.pending > 0), '[]'::jsonb),
  'generated_at', now()
);
$$;

revoke all on function public.commerce_import_status_v1() from public, anon, authenticated;
grant execute on function public.commerce_import_status_v1() to service_role;
