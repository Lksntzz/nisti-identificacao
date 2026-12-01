-- Cobertura de vendas da Amazon no mesmo formato da GA-018 (só a parte "sales"), para a Visão estratégica e a faixa de qualidade.
-- Regra: dia sem pedido no período = dado ausente (nunca zero vendas). Dia só é COMPLETO se foi importado em dia posterior a ele.
create or replace function public.commerce_amazon_data_quality_v1(p_start date default null, p_end date default null)
returns jsonb language sql stable set search_path = public, pg_temp as $$
with rg as (
  select coalesce(p_start, coalesce(p_end, t.today - 1) - 89) s, coalesce(p_end, t.today - 1) e, t.today
    from (select (now() at time zone 'America/Sao_Paulo')::date today) t
), days as (
  select g::date d from rg, generate_series(rg.s::timestamp, rg.e::timestamp, interval '1 day') g
), per_day as (
  select l.sale_date d, max((i.finished_at at time zone 'America/Sao_Paulo')::date) last_imp
    from commerce_amazon_sales_lines_v1 l
    join commerce_amazon_sales_imports_v1 i on i.id = l.import_id
   where l.sale_date between (select s from rg) and (select e from rg)
   group by 1
), st as (
  select d.d, (pd.d is not null) has_rec,
         (pd.d is not null and pd.last_imp > d.d and d.d < (select today from rg)) complete
    from days d left join per_day pd on pd.d = d.d
), grp as (
  select d, d - (row_number() over (order by d))::int k from st where not has_rec
), rngs as (
  select min(d) s, max(d) e, count(*)::int n from grp group by k
), lastv as (
  select (select max(sale_date) from commerce_amazon_sales_lines_v1) last_sale,
         (select max(finished_at) from commerce_amazon_sales_imports_v1 where finished_at is not null) last_imp
)
select jsonb_build_object(
  'platform', 'AMAZON',
  'period', jsonb_build_object('start', (select s from rg), 'end', (select e from rg), 'today', (select today from rg)),
  'generated_at', now(),
  'sales', jsonb_build_object(
    'status', case when (select last_sale from lastv) is null then 'SEM_INFORMACAO'
                   when (select count(*) from st where complete) = (select count(*) from st) then 'COMPLETA' else 'PARCIAL' end,
    'requested_days', (select count(*) from st),
    'complete_days', (select count(*) from st where complete),
    'partial_days', (select count(*) from st where has_rec and not complete),
    'days_without_information', (select count(*) from st where not has_rec),
    'days_with_records_unverified', 0,
    'missing_ranges', coalesce((select jsonb_agg(jsonb_build_object('start', s, 'end', e, 'days', n) order by s) from rngs), '[]'::jsonb),
    'last_sale_day', (select last_sale from lastv),
    'last_import_at', (select last_imp from lastv),
    'days_behind', (select (select today from rg) - last_sale from lastv),
    'threshold_days', 1,
    'freshness', case when (select last_sale from lastv) is null then 'SEM_INFORMACAO'
                      when (select today from rg) - (select last_sale from lastv) <= 1 then 'ATUALIZADO' else 'DESATUALIZADO' end,
    'reconciliation', jsonb_build_object('status', 'SEM_INFORMACAO',
      'scope', 'Amazon: pedidos do Bling, sem resumo mensal para conciliar; não conferido na Amazon'),
    'note', 'Fonte: pedidos do Bling. Dia sem pedidos é dado ausente, nunca venda zero. O dia da última importação conta como parcial.'),
  'reports', '[]'::jsonb,
  'disclaimer', 'Cobertura calculada pelos dias com pedidos importados do Bling; não prova exatidão perante a Amazon.');
$$;
revoke all on function public.commerce_amazon_data_quality_v1(date, date) from public, anon, authenticated;
grant execute on function public.commerce_amazon_data_quality_v1(date, date) to service_role;
