-- Importação da Amazon passa a usar o relatório de pedidos da própria Amazon (traz a situação do pedido).
-- Função NOVA (_v2): igual à v1, mas aceita unidades = 0, que significa "pedido/item cancelado": apaga a linha (pedido, SKU) se já existir.
-- (Pedido que estava pendente numa importação e depois foi cancelado deixa de contar.) A v1 continua como está.
create or replace function public.commerce_amazon_sales_import_lines_v2(p_import_id bigint, p_lines jsonb)
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare v_bad int; v_ins int; v_upd int; v_del int;
begin
  if not exists(select 1 from commerce_amazon_sales_imports_v1 where id=p_import_id) then raise exception 'amazon_import_not_found'; end if;
  if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 1000 then raise exception 'amazon_lines_invalid'; end if;
  select count(*) into v_bad from (
    select btrim(e->>'o') order_no, btrim(coalesce(e->>'s','')) sku, (e->>'d')::date sale_date, (e->>'u')::integer units, (e->>'r')::numeric rev
      from jsonb_array_elements(p_lines) e) t
   where order_no is null or order_no='' or length(order_no)>40 or length(sku)>80 or sale_date is null
      or sale_date<date '2020-01-01' or sale_date>current_date+1 or units is null or units<0 or units>10000
      or rev is null or rev<0 or rev>1000000 or (units=0 and rev<>0);
  if v_bad>0 then raise exception 'amazon_lines_invalid_rows:%', v_bad; end if;
  with src as (
    select btrim(e->>'o') order_no, btrim(coalesce(e->>'s','')) sku, min((e->>'d')::date) sale_date,
           sum((e->>'u')::integer)::integer units, round(sum((e->>'r')::numeric),2) rev
      from jsonb_array_elements(p_lines) e group by 1,2),
  del as (
    delete from commerce_amazon_sales_lines_v1 l using src s
     where s.units=0 and l.order_no=s.order_no and l.sku=s.sku returning 1),
  up as (
    insert into commerce_amazon_sales_lines_v1(order_no,sku,sale_date,units,product_revenue,import_id)
    select order_no,sku,sale_date,units,rev,p_import_id from src where units>0
    on conflict (order_no,sku) do update set sale_date=excluded.sale_date, units=excluded.units, product_revenue=excluded.product_revenue, import_id=excluded.import_id
    returning (xmax=0) as inserted)
  select (select count(*) filter (where inserted) from up), (select count(*) filter (where not inserted) from up), (select count(*) from del) into v_ins, v_upd, v_del;
  return jsonb_build_object('inserted',v_ins,'updated',v_upd,'removed',v_del);
end $function$;
revoke all on function public.commerce_amazon_sales_import_lines_v2(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.commerce_amazon_sales_import_lines_v2(bigint, jsonb) to service_role;
