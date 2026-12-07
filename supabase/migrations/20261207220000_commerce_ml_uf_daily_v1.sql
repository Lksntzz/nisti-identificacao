-- GA-040: estado do comprador nas vendas do Mercado Livre, somado por dia e SKU (nenhum pedido ou comprador vai ao banco).
-- Tabela nova e independente. Lotes antigos ficam sem estado até serem reimportados (viram "sem UF" no painel).
create table if not exists public.commerce_ml_uf_daily_v1 (
  batch_id bigint not null references public.commerce_sales_import_batches(id) on delete cascade,
  sale_date date not null,
  sku_norm text not null,
  units integer not null check (units>=0),
  uf_units jsonb not null default '{}'::jsonb,
  primary key (batch_id, sale_date, sku_norm)
);
create index if not exists commerce_ml_uf_daily_lookup on public.commerce_ml_uf_daily_v1 (sku_norm, sale_date);
alter table public.commerce_ml_uf_daily_v1 enable row level security;
revoke all on public.commerce_ml_uf_daily_v1 from public,anon,authenticated;
grant select,insert,update,delete on public.commerce_ml_uf_daily_v1 to service_role;

create function public.commerce_append_ml_uf_v1(p_batch_id bigint,p_rows jsonb)
returns integer language plpgsql security invoker set search_path='' as $fn$
declare v_count integer;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)<1 or jsonb_array_length(p_rows)>100
  then raise exception 'ml_uf_rows deve conter 1 a 100 linhas.'; end if;
  if not exists(select 1 from public.commerce_sales_import_batches b
    where b.id=p_batch_id and b.platform_code in ('ML_NOVO','ML_ANTIGO') and b.status in ('UPLOADED','STAGED'))
  then raise exception 'Lote de vendas Mercado Livre inválido ou fechado.'; end if;
  if exists(select 1 from jsonb_array_elements(p_rows) r where
    (r->>'sale_date') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
    or nullif(public.commerce_nisti_sku_norm_v1(r->>'sku_norm'),'') is null
    or (r->>'units') !~ '^[0-9]{1,9}$'
    or jsonb_typeof(r->'uf_units') is distinct from 'object'
    or exists(select 1 from jsonb_each_text(r->'uf_units') e where
         e.key not in ('11','12','13','14','15','16','17','21','22','23','24','25','26','27','28','29','31','32','33','35','41','42','43','50','51','52','53')
         or e.value !~ '^[0-9]{1,9}$')
    or (select coalesce(sum(e.value::bigint),0) from jsonb_each_text(r->'uf_units') e)>(r->>'units')::bigint)
  then raise exception 'Dados de estado das vendas Mercado Livre inválidos.'; end if;
  insert into public.commerce_ml_uf_daily_v1(batch_id,sale_date,sku_norm,units,uf_units)
  select p_batch_id,(r->>'sale_date')::date,public.commerce_nisti_sku_norm_v1(r->>'sku_norm'),(r->>'units')::integer,r->'uf_units'
  from jsonb_array_elements(p_rows) r
  on conflict(batch_id,sale_date,sku_norm) do update set units=excluded.units,uf_units=excluded.uf_units;
  get diagnostics v_count=row_count;
  return v_count;
end $fn$;
revoke all on function public.commerce_append_ml_uf_v1(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.commerce_append_ml_uf_v1(bigint,jsonb) to service_role;

-- Estados das vendas ML por plataforma e mês. Mesma escolha de lote da view canônica (snapshot mais novo por dia).
-- Só conta o estado de um dia/SKU quando as unidades do estado batem com as unidades do lote; senão fica "sem UF".
create function public.commerce_market_ml_states_v1(p_start date,p_end date,p_sex text)
returns jsonb language sql stable security invoker set search_path='' as $$
with src as (
  select b.platform_code,d.sale_date,b.id batch_id,coalesce(b.snapshot_id,0::bigint) sn
  from public.commerce_sales_import_batches b
  join public.commerce_sales_import_stage_summary s on s.batch_id=b.id and s.period_start=s.period_end
  join public.commerce_sales_listing_daily_v1 d on d.batch_id=b.id and d.sale_date=s.period_start
  where b.status='COMMITTED' and b.platform_code in ('ML_NOVO','ML_ANTIGO') and d.sale_date between p_start and p_end
    and p_end>=p_start and p_end-p_start<=366 and p_sex in ('F','M')
  group by 1,2,3,4
), top as (select platform_code,sale_date,max(sn) sn from src group by 1,2),
sel as (select s.* from src s join top t on t.platform_code=s.platform_code and t.sale_date=s.sale_date and t.sn=s.sn),
sales as (
  select sel.platform_code,sel.sale_date,sel.batch_id,d.sku_norm,sum(d.units)::bigint units
  from sel join public.commerce_sales_listing_daily_v1 d on d.batch_id=sel.batch_id and d.sale_date=sel.sale_date
  where (p_sex='F' and d.sku_norm like 'VACMNA%') or (p_sex='M' and d.sku_norm like 'VACMNO%')
  group by 1,2,3,4
), good as (
  select s.platform_code,s.sale_date,u.uf_units
  from sales s join public.commerce_ml_uf_daily_v1 u on u.batch_id=s.batch_id and u.sale_date=s.sale_date and u.sku_norm=s.sku_norm
  where u.units=s.units
), exploded as (
  select g.platform_code,date_trunc('month',g.sale_date)::date month_start,e.key code,sum(e.value::bigint) units
  from good g cross join lateral jsonb_each_text(g.uf_units) e group by 1,2,3
)
select coalesce(jsonb_agg(jsonb_build_object('platform',platform_code,'month',month_start,'states',states) order by platform_code,month_start),'[]'::jsonb)
from (select platform_code,month_start,jsonb_object_agg(code,units) states from exploded group by 1,2) t
$$;
revoke all on function public.commerce_market_ml_states_v1(date,date,text) from public,anon,authenticated;
grant execute on function public.commerce_market_ml_states_v1(date,date,text) to service_role;
