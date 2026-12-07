-- GA-041: estado do comprador nas vendas da Amazon.
-- 1) Coluna `uf` (código IBGE de 2 dígitos) em cada linha de pedido. Só o código sobe; endereço, CEP e CPF continuam no computador.
-- 2) A importação (v2, alterada no lugar) aceita a chave opcional `f` por linha. Sem `f`, não mexe no estado já gravado.
-- 3) commerce_market_amazon_states_v1: unidades por estado e mês (só cadernetas, sexo F ou M), no mesmo formato do Mercado Livre.
alter table public.commerce_amazon_sales_lines_v1 add column if not exists uf text;
do $$ begin
  if not exists(select 1 from pg_constraint where conname='commerce_amazon_sales_lines_uf_chk') then
    alter table public.commerce_amazon_sales_lines_v1 add constraint commerce_amazon_sales_lines_uf_chk
      check (uf is null or uf ~ '^(1[1-7]|2[1-9]|3[1235]|4[123]|5[0-3])$');
  end if;
end $$;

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
    select btrim(e->>'o') order_no, btrim(coalesce(e->>'s','')) sku, (e->>'d')::date sale_date, (e->>'u')::integer units, (e->>'r')::numeric rev, nullif(btrim(coalesce(e->>'f','')),'') uf
      from jsonb_array_elements(p_lines) e) t
   where order_no is null or order_no='' or length(order_no)>40 or length(sku)>80 or sale_date is null
      or sale_date<date '2020-01-01' or sale_date>current_date+1 or units is null or units<0 or units>10000
      or rev is null or rev<0 or rev>1000000 or (units=0 and rev<>0)
      or (uf is not null and uf !~ '^(1[1-7]|2[1-9]|3[1235]|4[123]|5[0-3])$');
  if v_bad>0 then raise exception 'amazon_lines_invalid_rows:%', v_bad; end if;
  with src as (
    select btrim(e->>'o') order_no, btrim(coalesce(e->>'s','')) sku, min((e->>'d')::date) sale_date,
           sum((e->>'u')::integer)::integer units, round(sum((e->>'r')::numeric),2) rev,
           max(nullif(btrim(coalesce(e->>'f','')),'')) uf
      from jsonb_array_elements(p_lines) e group by 1,2),
  del as (
    delete from commerce_amazon_sales_lines_v1 l using src s
     where s.units=0 and l.order_no=s.order_no and l.sku=s.sku returning 1),
  up as (
    insert into commerce_amazon_sales_lines_v1(order_no,sku,sale_date,units,product_revenue,import_id,uf)
    select order_no,sku,sale_date,units,rev,p_import_id,uf from src where units>0
    on conflict (order_no,sku) do update set sale_date=excluded.sale_date, units=excluded.units, product_revenue=excluded.product_revenue, import_id=excluded.import_id,
      uf=coalesce(excluded.uf, commerce_amazon_sales_lines_v1.uf)
    returning (xmax=0) as inserted)
  select (select count(*) filter (where inserted) from up), (select count(*) filter (where not inserted) from up), (select count(*) from del) into v_ins, v_upd, v_del;
  return jsonb_build_object('inserted',v_ins,'updated',v_upd,'removed',v_del);
end $function$;
revoke all on function public.commerce_amazon_sales_import_lines_v2(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.commerce_amazon_sales_import_lines_v2(bigint, jsonb) to service_role;

create or replace function public.commerce_market_amazon_states_v1(p_start date, p_end date, p_sex text)
returns jsonb
language sql
stable
set search_path to ''
as $function$
select coalesce(jsonb_agg(jsonb_build_object('platform','AMAZON','month',m,'states',s) order by m),'[]'::jsonb)
from (
  select month_start m, jsonb_object_agg(uf,u) s
  from (
    select date_trunc('month',l.sale_date)::date month_start, l.uf, sum(l.units)::bigint u
    from public.commerce_amazon_sales_lines_v1 l
    where l.uf is not null and btrim(l.sku)<>'' and p_end>=p_start and p_end-p_start<=366
      and l.sale_date between p_start and p_end and p_sex in ('F','M')
      and ((p_sex='F' and public.commerce_sku_canon_v1(l.sku) like 'VACMNA%') or (p_sex='M' and public.commerce_sku_canon_v1(l.sku) like 'VACMNO%'))
    group by 1,2) x
  group by 1) y
$function$;
revoke all on function public.commerce_market_amazon_states_v1(date,date,text) from public, anon, authenticated;
grant execute on function public.commerce_market_amazon_states_v1(date,date,text) to service_role;
