-- Amazon entra na visão compartilhada de vendas por dia (Etapa A).
-- Shopee e Mercado Livre não mudam: só se acrescenta um bloco UNION ALL com linhas AMAZON.
-- Fonte: commerce_amazon_sales_lines_v1 (pedidos do Bling). Sem SKU no pedido = fora da visão (continua na tela provisória até ela sair).

create or replace view public.commerce_amazon_daily_v1 as
with l as (
  select a.sale_date, public.commerce_sku_canon_v1(a.sku) as sku_norm, a.order_no, a.units, a.product_revenue
    from public.commerce_amazon_sales_lines_v1 a
   where btrim(a.sku) <> ''
), lk as (
  select distinct on (x.canon) x.canon, x.asin
    from (select public.commerce_sku_canon_v1(lp.platform_sku) as canon, li.external_listing_id as asin, lp.id
            from public.commerce_listing_products lp
            join public.commerce_listings li on li.id = lp.listing_id
            join public.commerce_marketplaces mk on mk.id = li.marketplace_id
           where mk.code = 'AMAZON' and lp.relation_status = 'ACTIVE') x
   order by x.canon, x.id
)
select 'AMAZON'::text as platform_code,
       l.sale_date,
       coalesce(lk.asin, 'SEM-ANUNCIO')::text as external_listing_id,
       l.sku_norm,
       sum(l.units)::integer as units,
       count(distinct l.order_no)::integer as orders_with_item,
       round(sum(l.product_revenue), 2)::numeric(14,2) as product_revenue
  from l left join lk on lk.canon = l.sku_norm
 group by l.sale_date, coalesce(lk.asin, 'SEM-ANUNCIO'), l.sku_norm;

revoke all on public.commerce_amazon_daily_v1 from public, anon, authenticated;
grant select on public.commerce_amazon_daily_v1 to service_role;

create or replace view public.commerce_current_sales_listing_daily_v1 as
 WITH ml_src AS (
         SELECT b.platform_code,
            d.sale_date,
            b.id AS batch_id,
            COALESCE(b.snapshot_id, (0)::bigint) AS snapshot_id
           FROM ((commerce_sales_import_batches b
             JOIN commerce_sales_import_stage_summary s ON (((s.batch_id = b.id) AND (s.period_start = s.period_end))))
             JOIN commerce_sales_listing_daily_v1 d ON (((d.batch_id = b.id) AND (d.sale_date = s.period_start))))
          WHERE (b.status = 'COMMITTED'::text)
          GROUP BY b.platform_code, d.sale_date, b.id, COALESCE(b.snapshot_id, (0)::bigint)
        ), ml_top AS (
         SELECT ml_src.platform_code,
            ml_src.sale_date,
            max(ml_src.snapshot_id) AS snapshot_id
           FROM ml_src
          GROUP BY ml_src.platform_code, ml_src.sale_date
        ), base_days AS (
         SELECT s.platform_code,
            s.sale_date,
            s.batch_id
           FROM (ml_src s
             JOIN ml_top t ON (((t.platform_code = s.platform_code) AND (t.sale_date = s.sale_date) AND (t.snapshot_id = s.snapshot_id))))
        ), native_rows AS (
         SELECT bd.platform_code,
            d.sale_date,
            d.external_listing_id,
            d.sku_norm,
            (sum(d.units))::integer AS units,
            (sum(d.orders_with_item))::integer AS orders_with_item,
            (round(sum(d.product_revenue), 2))::numeric(14,2) AS product_revenue
           FROM (base_days bd
             JOIN commerce_sales_listing_daily_v1 d ON (((d.batch_id = bd.batch_id) AND (d.sale_date = bd.sale_date))))
          GROUP BY bd.platform_code, d.sale_date, d.external_listing_id, d.sku_norm
        ), sku_source AS (
         SELECT d.sale_date,
            d.sku_norm,
            d.units,
            d.orders_with_item,
            d.product_revenue,
            COALESCE(b.snapshot_id, (0)::bigint) AS snapshot_id
           FROM (commerce_shopee_sales_sku_daily_v1 d
             JOIN commerce_sales_import_batches b ON ((b.id = d.batch_id)))
          WHERE ((b.platform_code = 'SHOPEE'::text) AND (b.status = 'COMMITTED'::text))
        ), most_recent AS (
         SELECT sku_source.sale_date,
            max(sku_source.snapshot_id) AS snapshot_id
           FROM sku_source
          GROUP BY sku_source.sale_date
        ), current_sku AS (
         SELECT s.sale_date,
            s.sku_norm,
            (sum(s.units))::integer AS units,
            (sum(s.orders_with_item))::integer AS orders_with_item,
            (round(sum(s.product_revenue), 2))::numeric(14,2) AS product_revenue
           FROM (sku_source s
             JOIN most_recent v ON (((v.sale_date = s.sale_date) AND (v.snapshot_id = s.snapshot_id))))
          GROUP BY s.sale_date, s.sku_norm
        ), sku_owner AS (
         SELECT commerce_shopee_sku_owner_reviewed_v1.source_sku_norm,
            commerce_shopee_sku_owner_reviewed_v1.canonical_sku_norm,
            commerce_shopee_sku_owner_reviewed_v1.external_listing_id
           FROM commerce_shopee_sku_owner_reviewed_v1
        ), matched_sku AS (
         SELECT 'SHOPEE'::text AS platform_code,
            s.sale_date,
            o.external_listing_id,
            o.canonical_sku_norm AS sku_norm,
            s.units,
            s.orders_with_item,
            s.product_revenue
           FROM (current_sku s
             JOIN sku_owner o ON ((o.source_sku_norm = s.sku_norm)))
          WHERE (NOT (EXISTS ( SELECT 1
                   FROM native_rows n
                  WHERE ((n.platform_code = 'SHOPEE'::text) AND (n.sale_date = s.sale_date)))))
        )
 SELECT native_rows.platform_code,
    native_rows.sale_date,
    native_rows.external_listing_id,
    native_rows.sku_norm,
    native_rows.units,
    native_rows.orders_with_item,
    native_rows.product_revenue
   FROM native_rows
UNION ALL
 SELECT matched_sku.platform_code,
    matched_sku.sale_date,
    matched_sku.external_listing_id,
    matched_sku.sku_norm,
    matched_sku.units,
    matched_sku.orders_with_item,
    matched_sku.product_revenue
   FROM matched_sku
UNION ALL
 SELECT a.platform_code,
    a.sale_date,
    a.external_listing_id,
    a.sku_norm,
    a.units,
    a.orders_with_item,
    a.product_revenue
   FROM commerce_amazon_daily_v1 a;
