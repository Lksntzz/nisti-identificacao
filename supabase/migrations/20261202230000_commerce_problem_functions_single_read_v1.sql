-- GA — etapa 2b da aceleração: commerce_problem_groups_v1 e commerce_platform_diagnosis_v1.
-- Ambas liam commerce_current_sales_listing_daily_v1 (~500 ms) DUAS vezes (última data por plataforma + soma por anúncio).
-- Única mudança: a view é lida uma vez, num CTE MATERIALIZED `cs`, reaproveitado pelos dois usos. Resto idêntico.
-- Provado em produção antes de aplicar (bloco DO com TESTE_OK): JSON antigo = JSON novo para 30, 60 e 90 dias nas duas funções;
-- tempo ~1,7 s -> ~0,9 s por chamada.
CREATE OR REPLACE FUNCTION public.commerce_platform_diagnosis_v1(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
 if p_days is null or p_days not in (30,60,90) then raise exception 'Janela inválida: escolha 30, 60 ou 90 dias.'; end if;
 with cs as materialized (
   select platform_code, external_listing_id, sale_date, units, product_revenue from public.commerce_current_sales_listing_daily_v1
 ),
 plat as (
   select platform_code as pc, max(sale_date)-1 as e, min(sale_date) as first_day
   from cs group by 1
 ),
 win as (
   select pc,e,first_day,e-p_days+1 as cur_start,
     (date_trunc('month',e-p_days+1)::date-1) as base_end,
     (date_trunc('month',e-p_days+1)-interval '3 months')::date as base_start,
     (e-p_days+1-interval '1 year')::date as ly_start,(e-interval '1 year')::date as ly_end
   from plat
 ),
 lst as materialized (
   select l.id as listing_id, l.external_listing_id as ext, l.title, (l.listing_status='ACTIVE') as active,
     case when mk.code='SHOPEE' then 'SHOPEE' when mk.code='AMAZON' then 'AMAZON' else 'ML_'||l.account_code end as pc
   from public.commerce_listings l join public.commerce_marketplaces mk on mk.id=l.marketplace_id
   where mk.code in ('SHOPEE','AMAZON') or (mk.code='MERCADO_LIVRE' and l.account_code in ('ANTIGO','NOVO'))
 ),
 sales as materialized (
   select s.platform_code as pc, s.external_listing_id as ext,
     coalesce(sum(s.product_revenue) filter (where s.sale_date>=w.cur_start and s.sale_date<=w.e),0) as r_cur,
     coalesce(sum(s.product_revenue) filter (where s.sale_date>=w.base_start and s.sale_date<=w.base_end),0) as r_base,
     coalesce(sum(s.product_revenue) filter (where s.sale_date>=w.ly_start and s.sale_date<=w.ly_end),0) as r_ly
   from cs s join win w on w.pc=s.platform_code
   group by 1,2
 ),
 pl as (
   select w.pc,w.first_day,w.cur_start,w.e,w.base_start,w.base_end,w.ly_start,w.ly_end,(w.base_end-w.base_start+1) as bd,
     coalesce(sum(s.r_cur),0) as rc,coalesce(sum(s.r_base),0) as rb,coalesce(sum(s.r_ly),0) as rl,
     (w.first_day<=w.base_start and coalesce(sum(s.r_base),0)>0) as ok,
     (w.first_day<=w.ly_start) as lyok
   from win w left join sales s on s.pc=w.pc
   group by w.pc,w.first_day,w.cur_start,w.e,w.base_start,w.base_end,w.ly_start,w.ly_end
 ),
 contrib as (
   select s.pc,s.ext,l.listing_id,coalesce(l.title,'Anúncio '||s.ext) as title,coalesce(l.active,false) as active,
     greatest(0,s.r_base/pl.bd*p_days-s.r_cur) as loss
   from sales s join pl on pl.pc=s.pc and pl.ok
   left join lst l on l.pc=s.pc and l.ext=s.ext
 ),
 tot as (
   select pc,sum(loss) as gross,sum(loss) filter (where not active) as gross_inactive from contrib group by pc
 ),
 ranked as (
   select c.*,round(c.loss/nullif(t.gross,0)*100,1) as share,row_number() over (partition by c.pc order by c.loss desc,c.ext) as rn
   from contrib c join tot t on t.pc=c.pc where c.loss>0
 )
 select jsonb_build_object(
   'window',(select jsonb_build_object('days',p_days,'start',cur_start,'end',e,'base_start',base_start,'base_end',base_end)
             from win order by e desc limit 1),
   'platforms',(select jsonb_agg(jsonb_build_object(
        'platform',pl.pc,
        'rev_per_day_cur',round(pl.rc/p_days,2),
        'rev_per_day_base',case when ok then round(pl.rb/pl.bd,2) end,
        'base_ok',ok,
        'var_pct',case when ok then round(((pl.rc/p_days)-(pl.rb/pl.bd))/(pl.rb/pl.bd)*100,1) end,
        'lost_revenue',case when ok then greatest(0,round(pl.rb/pl.bd*p_days-pl.rc,2)) else 0 end,
        'rev_per_day_ly',case when lyok then round(pl.rl/p_days,2) end,
        'ly_ok',lyok,
        'var_ly_pct',case when lyok and pl.rl>0 then round((pl.rc-pl.rl)/pl.rl*100,1) end,
        'inactive_share_pct',coalesce(round(t.gross_inactive/nullif(t.gross,0)*100,1),0),
        'top',coalesce((select jsonb_agg(jsonb_build_object('listing_id',rk.listing_id,'external_listing_id',rk.ext,
              'title',left(rk.title,160),'active',rk.active,'lost_revenue',round(rk.loss,2),'share_pct',rk.share) order by rk.rn)
              from ranked rk where rk.pc=pl.pc and rk.rn<=5),'[]'::jsonb))
        order by pl.pc) from pl left join tot t on t.pc=pl.pc)
 ) into r;
 return r;
end $function$;

CREATE OR REPLACE FUNCTION public.commerce_problem_groups_v1(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
 if p_days is null or p_days not in (30,60,90) then raise exception 'Janela inválida: escolha 30, 60 ou 90 dias.'; end if;
 with cs as materialized (
   select platform_code, external_listing_id, sale_date, units, product_revenue from public.commerce_current_sales_listing_daily_v1
 ),
 plat as (
   select platform_code as pc, max(sale_date)-1 as e, min(sale_date) as first_day
   from cs group by 1
 ),
 win as (
   select pc,e,first_day,e-p_days+1 as cur_start,
     (date_trunc('month',e-p_days+1)::date-1) as base_end,
     (date_trunc('month',e-p_days+1)-interval '3 months')::date as base_start
   from plat
 ),
 sales as materialized (
   select s.platform_code as pc, s.external_listing_id as ext,
     sum(s.units) as u_all,
     coalesce(sum(s.units) filter (where s.sale_date>=w.cur_start and s.sale_date<=w.e),0) as u_cur,
     coalesce(sum(s.product_revenue) filter (where s.sale_date>=w.cur_start and s.sale_date<=w.e),0) as r_cur,
     coalesce(sum(s.units) filter (where s.sale_date>=w.base_start and s.sale_date<=w.base_end),0) as u_base,
     coalesce(sum(s.product_revenue) filter (where s.sale_date>=w.base_start and s.sale_date<=w.base_end),0) as r_base,
     coalesce(sum(s.units) filter (where s.sale_date>w.e-90),0) as u90,
     max(s.sale_date) filter (where s.units>0) as last_sale
   from cs s join win w on w.pc=s.platform_code
   group by 1,2
 ),
 lst as (
   select l.id as listing_id, l.external_listing_id as ext, l.title,
     case when mk.code='SHOPEE' then 'SHOPEE' when mk.code='AMAZON' then 'AMAZON' else 'ML_'||l.account_code end as pc
   from public.commerce_listings l join public.commerce_marketplaces mk on mk.id=l.marketplace_id
   where l.listing_status='ACTIVE' and (mk.code in ('SHOPEE','AMAZON') or (mk.code='MERCADO_LIVRE' and l.account_code in ('ANTIGO','NOVO')))
 ),
 rep as (
   select id,period_start,period_end,(current_date-period_end) as age
   from public.commerce_shopee_performance_reports_v1 order by period_end desc,id desc limit 1
 ),
 latest as materialized (
   select external_item_id as ext,impressions,visitors,orders_placed
   from public.commerce_shopee_performance_rows_v1 where report_id=(select id from rep)
 ),
 store as (select sum(orders_placed)::numeric/nullif(sum(visitors),0) as conv from latest),
 seen as materialized (
   select x.external_item_id as ext,min(rp.period_start) as first_seen
   from public.commerce_shopee_performance_rows_v1 x join public.commerce_shopee_performance_reports_v1 rp on rp.id=x.report_id
   group by 1
 ),
 base as (
   select l.listing_id,l.ext,l.title,l.pc,
     coalesce(s.u_all,0) as u_all,coalesce(s.u_cur,0) as u_cur,coalesce(s.r_cur,0) as r_cur,
     coalesce(s.u_base,0) as u_base,coalesce(s.r_base,0) as r_base,coalesce(s.u90,0) as u90,s.last_sale,
     (w.base_end-w.base_start+1) as base_days,(w.first_day<=w.base_start) as base_ok,
     case when l.pc='SHOPEE' then current_date-sn.first_seen end as age,
     lp.impressions as l_imp,lp.visitors as l_vis,lp.orders_placed as l_ord
   from lst l
   join win w on w.pc=l.pc
   left join sales s on s.pc=l.pc and s.ext=l.ext
   left join seen sn on l.pc='SHOPEE' and sn.ext=l.ext
   left join latest lp on l.pc='SHOPEE' and lp.ext=l.ext
 ),
 cls as (
   select b.*,
     (b.u_all>0 and b.u_cur=0) as is_parou,
     (b.u_all>0 and b.u_cur>0 and b.base_ok and b.u_base>=10
        and b.u_cur<=0.7*(b.u_base::numeric/b.base_days*p_days)) as is_queda,
     (b.pc='SHOPEE' and (select age from rep)<=90 and b.l_imp>=1000 and b.l_vis>=100
        and (b.l_ord::numeric/b.l_vis)<0.5*(select conv from store)) as is_pior,
     (b.pc='SHOPEE' and b.u_all=0 and b.age>90) as is_nunca
   from base b
 ),
 grp as (
   select c.*,
     case when is_parou then 'PAROU' when is_queda then 'QUEDA' when is_pior then 'PIOR' when is_nunca then 'NUNCA' end as g,
     (c.is_queda and c.is_pior) as also_low
   from cls c
 )
 select jsonb_build_object(
   'window',(select jsonb_build_object('days',p_days,'start',cur_start,'end',e,'base_start',base_start,'base_end',base_end)
             from win order by e desc limit 1),
   'per_platform',(select jsonb_object_agg(pc,jsonb_build_object('start',cur_start,'end',e,'base_start',base_start,'base_end',base_end,'base_ok',(first_day<=base_start))) from win),
   'report',(select jsonb_build_object('id',id,'start',period_start,'end',period_end,'age_days',age) from rep),
   'store_conv_pct',(select round(conv*100,2) from store),
   'counts',(select jsonb_object_agg(w.pc,jsonb_build_object(
        'PAROU',(select count(*) from grp where pc=w.pc and g='PAROU'),
        'QUEDA',(select count(*) from grp where pc=w.pc and g='QUEDA'),
        'PIOR',(select count(*) from grp where pc=w.pc and g='PIOR'),
        'NUNCA',(select count(*) from grp where pc=w.pc and g='NUNCA'),
        'EM_TESTE',(select count(*) from grp where pc=w.pc and pc='SHOPEE' and u_all=0 and g is null),
        'SEM_IDADE',(select count(*) from grp where pc=w.pc and pc<>'SHOPEE' and u_all=0)))
      from win w),
   'items',coalesce((select jsonb_agg(jsonb_build_object(
        'platform',pc,'listing_id',listing_id,'external_listing_id',ext,'title',left(title,160),'group',g,
        'drop_pct',case when g='PAROU' then 100 when g='QUEDA' then round((1-u_cur/(u_base::numeric/base_days*p_days))*100,1) end,
        'units_cur',u_cur,'units_base',round(u_base::numeric/base_days*p_days,1),
        'lost_revenue',case when g in ('PAROU','QUEDA') then greatest(0,round(r_base/base_days*p_days-r_cur,2)) else 0 end,
        'last_sale',last_sale,'age_days_min',age,'also_low_conv',also_low,
        'impressions',l_imp,'visitors',l_vis,'conv_pct',case when l_vis>0 then round(l_ord::numeric/l_vis*100,2) end)
      order by case when g in ('PAROU','QUEDA') then greatest(0,r_base/base_days*p_days-r_cur) else 0 end desc,listing_id)
      from grp where g is not null),'[]'::jsonb)
 ) into r;
 return r;
end $function$;
