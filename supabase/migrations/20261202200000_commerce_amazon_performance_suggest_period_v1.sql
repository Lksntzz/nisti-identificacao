-- Sugere o período de um relatório de desempenho da Amazon (o arquivo não traz as datas).
-- Compara as unidades e a receita do relatório com as vendas da Amazon que o GA já tem, em janelas que terminam até 7 dias antes da
-- data da exportação (a Amazon atrasa os dados). SOMENTE LEITURA: não grava nada. O resultado é só uma SUGESTÃO que a pessoa confere.
create or replace function public.commerce_amazon_performance_suggest_period_v1(p_units bigint,p_revenue numeric,p_exported date)
returns jsonb language plpgsql stable security invoker set search_path=public
as $fn$
declare v_max date; v_res jsonb;
begin
 if p_units is null or p_units<1 or p_revenue is null or p_revenue<0 or p_exported is null
    or p_exported>current_date+1 or p_exported<date '2020-01-01'
 then return null; end if;
 select max(s.sale_date) into v_max from public.commerce_current_sales_listing_daily_v1 s
  where s.platform_code='AMAZON' and s.sale_date between p_exported-430 and p_exported;
 if v_max is null then return null; end if;
 with days as (
   select g::date d from generate_series(p_exported-431,p_exported,interval '1 day') g
 ), daily as (
   select d.d,coalesce(sum(s.units),0) u,coalesce(sum(s.product_revenue),0) r
   from days d left join public.commerce_current_sales_listing_daily_v1 s on s.platform_code='AMAZON' and s.sale_date=d.d
   group by d.d
 ), cum as (
   select d,sum(u) over (order by d) cu,sum(r) over (order by d) cr from daily
 ), cand as (
   select b.d s,e.d e,e.cu-b.cu+(select u from daily where d=b.d) wu,e.cr-b.cr+(select r from daily where d=b.d) wr
   from cum e join cum b on b.d between e.d-400 and e.d
   where e.d between p_exported-7 and p_exported and b.d>=p_exported-430
 ), scored as (
   select s,e,wu,wr,
     abs(wu-p_units)::numeric/greatest(p_units,1) du,
     abs(wr-p_revenue)/greatest(p_revenue,1) dr
   from cand where wu>0
 )
 select jsonb_build_object('start',s,'end',e,'units',wu,'revenue',round(wr,2),
     'units_diff_pct',round(du*100,1),'revenue_diff_pct',round(dr*100,1),'confident',(du<=0.03 and dr<=0.03))
   into v_res
 from scored order by round(du+dr,4),(e>v_max),e desc,s desc limit 1;
 return v_res;
end $fn$;
revoke all on function public.commerce_amazon_performance_suggest_period_v1(bigint,numeric,date) from public,anon,authenticated;
grant execute on function public.commerce_amazon_performance_suggest_period_v1(bigint,numeric,date) to service_role;
