-- GA — Vendas da Amazon (fonte: pedidos do Bling, filtro Amazon FBA).
-- Tabela PRÓPRIA: não entra em commerce_current_sales_listing_daily_v1 nem em nenhuma tela de vendas existente,
-- então os números da Shopee e do Mercado Livre não mudam. Sem dados pessoais: só número do pedido do Bling
-- (interno), SKU do vendedor, data, unidades e valor do produto.

create table if not exists public.commerce_amazon_sales_imports_v1(
  id bigserial primary key,
  source text not null default 'BLING',
  source_filename text,
  created_by text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  rows_count integer,
  units integer,
  first_date date,
  last_date date
);

-- Uma linha por (pedido, SKU). Reimportar o mesmo arquivo, ou um arquivo que repete um dia (exportação cortada),
-- não duplica: a chave é (pedido, SKU).
create table if not exists public.commerce_amazon_sales_lines_v1(
  order_no text not null check (btrim(order_no)<>'' and length(order_no)<=40),
  sku text not null check (length(sku)<=80),
  sale_date date not null,
  units integer not null check (units>0 and units<=10000),
  product_revenue numeric(14,2) not null check (product_revenue>=0 and product_revenue<=1000000),
  import_id bigint not null references public.commerce_amazon_sales_imports_v1(id),
  primary key (order_no, sku)
);
create index if not exists commerce_amazon_sales_lines_date_idx on public.commerce_amazon_sales_lines_v1(sale_date);

alter table public.commerce_amazon_sales_imports_v1 enable row level security;
alter table public.commerce_amazon_sales_lines_v1 enable row level security;
revoke all on public.commerce_amazon_sales_imports_v1, public.commerce_amazon_sales_lines_v1 from public, anon, authenticated;
revoke all on sequence public.commerce_amazon_sales_imports_v1_id_seq from public, anon, authenticated;

create or replace function public.commerce_amazon_sales_import_start_v1(p_filename text, p_created_by text)
returns bigint language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_id bigint;
begin
  insert into commerce_amazon_sales_imports_v1(source_filename,created_by)
  values (left(coalesce(p_filename,''),200), left(coalesce(p_created_by,''),120)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.commerce_amazon_sales_import_lines_v1(p_import_id bigint, p_lines jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_bad int; v_ins int; v_upd int;
begin
  if not exists(select 1 from commerce_amazon_sales_imports_v1 where id=p_import_id) then raise exception 'amazon_import_not_found'; end if;
  if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 1000 then raise exception 'amazon_lines_invalid'; end if;
  select count(*) into v_bad from (
    select btrim(e->>'o') order_no, btrim(coalesce(e->>'s','')) sku, (e->>'d')::date sale_date, (e->>'u')::integer units, (e->>'r')::numeric rev
      from jsonb_array_elements(p_lines) e) t
   where order_no is null or order_no='' or length(order_no)>40 or length(sku)>80 or sale_date is null
      or sale_date<date '2020-01-01' or sale_date>current_date+1 or units is null or units<=0 or units>10000
      or rev is null or rev<0 or rev>1000000;
  if v_bad>0 then raise exception 'amazon_lines_invalid_rows:%', v_bad; end if;
  with src as (
    select btrim(e->>'o') order_no, btrim(coalesce(e->>'s','')) sku, (e->>'d')::date sale_date, (e->>'u')::integer units, (e->>'r')::numeric rev
      from jsonb_array_elements(p_lines) e),
  up as (
    insert into commerce_amazon_sales_lines_v1(order_no,sku,sale_date,units,product_revenue,import_id)
    select order_no,sku,min(sale_date),sum(units)::integer,round(sum(rev),2),p_import_id from src group by order_no,sku
    on conflict (order_no,sku) do update set sale_date=excluded.sale_date, units=excluded.units, product_revenue=excluded.product_revenue, import_id=excluded.import_id
    returning (xmax=0) as inserted)
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_ins, v_upd from up;
  return jsonb_build_object('inserted',v_ins,'updated',v_upd);
end $$;

create or replace function public.commerce_amazon_sales_import_finish_v1(p_import_id bigint)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r record;
begin
  select count(*) rows_count, coalesce(sum(units),0) units, min(sale_date) first_date, max(sale_date) last_date into r
    from commerce_amazon_sales_lines_v1 where import_id=p_import_id;
  update commerce_amazon_sales_imports_v1 set finished_at=now(), rows_count=r.rows_count, units=r.units, first_date=r.first_date, last_date=r.last_date where id=p_import_id;
  if not found then raise exception 'amazon_import_not_found'; end if;
  return jsonb_build_object('rows',r.rows_count,'units',r.units,'first_date',r.first_date,'last_date',r.last_date);
end $$;

-- Painel: tudo em um JSON (meses, produtos com unidades por mês, últimos dias). Somente leitura.
create or replace function public.commerce_amazon_sales_dashboard_v1()
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
with l as (
  select to_char(sale_date,'YYYY-MM') m, sale_date, sku, order_no, units, product_revenue from commerce_amazon_sales_lines_v1
), months as (
  select m, sum(units)::int units, count(distinct order_no)::int orders, round(sum(product_revenue),2) revenue from l group by m
), per_sku_month as (
  select sku, m, sum(units)::int units from l group by sku, m
), per_sku as (
  select sku, sum(units)::int total, min(sale_date) first_sale, max(sale_date) last_sale from l group by sku
), skus as (
  select p.sku, p.total, p.first_sale, p.last_sale,
         (select jsonb_object_agg(m, units) from per_sku_month x where x.sku=p.sku) by_month
    from per_sku p
), matched as (
  select s.sku,
         lk.listing_id, lk.asin,
         coalesce(lk.product_id, pk.product_id) product_id
    from skus s
    left join lateral (
      select lp.listing_id, lp.product_id, li.external_listing_id asin
        from commerce_listing_products lp
        join commerce_listings li on li.id=lp.listing_id
        join commerce_marketplaces mk on mk.id=li.marketplace_id
       where mk.code='AMAZON' and lp.relation_status='ACTIVE'
         and commerce_sku_canon_v1(lp.platform_sku)=commerce_sku_canon_v1(s.sku)
       order by (upper(btrim(lp.platform_sku))=upper(btrim(s.sku))) desc, lp.id limit 1) lk on true
    left join lateral (
      select ps.product_id from commerce_product_skus ps
       where upper(btrim(ps.sku))=upper(btrim(s.sku)) limit 1) pk on true
)
select jsonb_build_object(
  'generated_at', now(),
  'first_date', (select min(sale_date) from l),
  'last_date', (select max(sale_date) from l),
  'last_import', (select jsonb_build_object('at',finished_at,'file',source_filename) from commerce_amazon_sales_imports_v1 where finished_at is not null order by id desc limit 1),
  'months', coalesce((select jsonb_agg(jsonb_build_object('m',m,'units',units,'orders',orders,'revenue',revenue) order by m) from months),'[]'::jsonb),
  'days', coalesce((select jsonb_agg(jsonb_build_object('d',d,'units',u) order by d) from (select sale_date d, sum(units)::int u from l where sale_date>=(select max(sale_date) from l)-89 group by sale_date) t),'[]'::jsonb),
  'skus', coalesce((select jsonb_agg(jsonb_build_object(
      'sku', case when s.sku='' then '(sem SKU)' else s.sku end,
      'name', pr.name, 'asin', mt.asin, 'product_id', mt.product_id,
      'product_status', pr.internal_status,
      'in_catalog', mt.product_id is not null,
      'active_listing', mt.listing_id is not null,
      'total', s.total, 'first_sale', s.first_sale, 'last_sale', s.last_sale, 'by_month', s.by_month
    ) order by s.total desc)
    from skus s join matched mt on mt.sku=s.sku left join commerce_products pr on pr.id=mt.product_id),'[]'::jsonb)
);
$$;

do $$ declare f text; begin
  foreach f in array array[
    'commerce_amazon_sales_import_start_v1(text,text)',
    'commerce_amazon_sales_import_lines_v1(bigint,jsonb)',
    'commerce_amazon_sales_import_finish_v1(bigint)',
    'commerce_amazon_sales_dashboard_v1()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
