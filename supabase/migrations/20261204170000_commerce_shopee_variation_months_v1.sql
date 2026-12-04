-- GA-022: vendas mes a mes de CADA VARIACAO de um anuncio da Shopee (unidades e faturamento), mais o total do anuncio mes a mes.
-- Somente leitura. A fonte por variacao e a venda por SKU (commerce_shopee_sales_sku_daily_v1 + dono revisado do SKU); o total do anuncio vem
-- da view commerce_current_sales_listing_daily_v1 (a verdade). Quando a soma das variacoes de um mes passa do total do anuncio,
-- cada variacao e reduzida na mesma proporcao (mesma regra de commerce_ads_actions_v1). Arredondamento pode deixar a soma +-1 unidade.
create or replace function public.commerce_shopee_variation_months_v1(p_external_listing_id text)
returns jsonb language sql stable set search_path=public
as $fn$
with ext as (select regexp_replace(coalesce(p_external_listing_id,''),'\D','','g') as id),
vraw as (
  select o.variation_id, to_char(s.sale_date,'YYYY-MM') ym, sum(s.units) units, sum(s.product_revenue) revenue
  from public.commerce_shopee_sales_sku_daily_v1 s
  join public.commerce_shopee_sku_owner_reviewed_v1 o on o.source_sku_norm=s.sku_norm and o.variation_id is not null
  where o.external_listing_id=(select id from ext) and (select id from ext)<>''
  group by 1,2
), l as (
  select to_char(sale_date,'YYYY-MM') ym, sum(units) units, sum(product_revenue) revenue
  from public.commerce_current_sales_listing_daily_v1
  where platform_code='SHOPEE' and external_listing_id=(select id from ext) and (select id from ext)<>''
  group by 1
), k as (
  select r.ym,
    case when sum(r.units)>coalesce(max(l.units),0) and sum(r.units)>0 then coalesce(max(l.units),0)/sum(r.units) else 1 end as ku,
    case when sum(r.revenue)>coalesce(max(l.revenue),0) and sum(r.revenue)>0 then coalesce(max(l.revenue),0)/sum(r.revenue) else 1 end as kr
  from vraw r left join l on l.ym=r.ym group by r.ym
), v as (
  select r.variation_id,r.ym,round(r.units*k.ku) as units,round(r.revenue*k.kr,2) as revenue
  from vraw r join k on k.ym=r.ym
)
select jsonb_build_object(
  'variations',coalesce((select jsonb_object_agg(variation_id,m)
    from (select variation_id,jsonb_agg(jsonb_build_object('month',ym,'units',units,'revenue',revenue) order by ym) m from v group by 1) t),'{}'::jsonb),
  'listing',coalesce((select jsonb_agg(jsonb_build_object('month',ym,'units',units,'revenue',round(revenue,2)) order by ym) from l),'[]'::jsonb));
$fn$;
revoke all on function public.commerce_shopee_variation_months_v1(text) from public, anon, authenticated;
grant execute on function public.commerce_shopee_variation_months_v1(text) to service_role;
