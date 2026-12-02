-- GA-017 — tela "Anúncios: o que fazer". Só leitura. Uma linha por anúncio + variação (Shopee) ou por anúncio (demais).
-- Janela, base e régua de grupos = commerce_problem_groups_v1. Totais por anúncio vêm sempre da view commerce_current_sales_listing_daily_v1;
-- a venda por variação vem de commerce_shopee_sales_sku_daily_v1 via commerce_shopee_sku_owner_reviewed_v1 e o que sobra
-- (listing - variações identificadas) vira a linha "Sem variação identificada", então a soma das linhas = total do anúncio.
CREATE OR REPLACE FUNCTION public.commerce_ads_actions_v1(p_days integer DEFAULT 30)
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
 plat as (select platform_code as pc, max(sale_date)-1 as e, min(sale_date) as first_day from cs group by 1),
 win as (
   select pc,e,first_day,e-p_days+1 as cur_start,
     (date_trunc('month',e-p_days+1)::date-1) as base_end,
     (date_trunc('month',e-p_days+1)-interval '3 months')::date as base_start
   from plat
 ),
 lst as materialized (
   select l.id as listing_id, l.external_listing_id as ext, l.title, (l.listing_status='ACTIVE') as active,
     case when mk.code='SHOPEE' then 'SHOPEE' when mk.code='AMAZON' then 'AMAZON' else 'ML_'||l.account_code end as pc
   from public.commerce_listings l join public.commerce_marketplaces mk on mk.id=l.marketplace_id
   where mk.code in ('SHOPEE','AMAZON') or (mk.code='MERCADO_LIVRE' and l.account_code in ('ANTIGO','NOVO'))
 ),
 lsales as materialized (
   select s.platform_code as pc, s.external_listing_id as ext,
     sum(s.units) as u_all,
     coalesce(sum(s.units) filter (where s.sale_date>=w.cur_start and s.sale_date<=w.e),0) as u_cur,
     coalesce(sum(s.product_revenue) filter (where s.sale_date>=w.cur_start and s.sale_date<=w.e),0) as r_cur,
     coalesce(sum(s.units) filter (where s.sale_date>=w.base_start and s.sale_date<=w.base_end),0) as u_base,
     coalesce(sum(s.product_revenue) filter (where s.sale_date>=w.base_start and s.sale_date<=w.base_end),0) as r_base,
     max(s.sale_date) filter (where s.units>0) as last_sale
   from cs s join win w on w.pc=s.platform_code
   group by 1,2
 ),
 lweek as (
   select s.platform_code as pc, s.external_listing_id as ext, 12-((w.e-s.sale_date)/7) as wk, sum(s.units) as u
   from cs s join win w on w.pc=s.platform_code
   where s.sale_date<=w.e and s.sale_date>w.e-91 group by 1,2,3
 ),
 sw as (select * from win where pc='SHOPEE'),
 vsales as materialized (
   select o.external_listing_id as ext, o.variation_id,
     sum(s.units) as u_all,
     coalesce(sum(s.units) filter (where s.sale_date>=sw.cur_start and s.sale_date<=sw.e),0) as u_cur,
     coalesce(sum(s.product_revenue) filter (where s.sale_date>=sw.cur_start and s.sale_date<=sw.e),0) as r_cur,
     coalesce(sum(s.units) filter (where s.sale_date>=sw.base_start and s.sale_date<=sw.base_end),0) as u_base,
     coalesce(sum(s.product_revenue) filter (where s.sale_date>=sw.base_start and s.sale_date<=sw.base_end),0) as r_base,
     max(s.sale_date) filter (where s.units>0) as last_sale
   from public.commerce_shopee_sales_sku_daily_v1 s
   join public.commerce_shopee_sku_owner_reviewed_v1 o on o.source_sku_norm=s.sku_norm and o.variation_id is not null
   cross join sw
   group by 1,2
 ),
 vweek as (
   select o.external_listing_id as ext, o.variation_id, 12-((sw.e-s.sale_date)/7) as wk, sum(s.units) as u
   from public.commerce_shopee_sales_sku_daily_v1 s
   join public.commerce_shopee_sku_owner_reviewed_v1 o on o.source_sku_norm=s.sku_norm and o.variation_id is not null
   cross join sw
   where s.sale_date<=sw.e and s.sale_date>sw.e-91 group by 1,2,3
 ),
 vars as (
   select distinct on (l.ext, lp.variation_id) l.ext, lp.variation_id, lp.variation_name, lp.platform_sku as sku
   from public.commerce_listing_products lp join lst l on l.listing_id=lp.listing_id and l.pc='SHOPEE'
   where lp.relation_status<>'REMOVED' and nullif(lp.variation_id,'') is not null and l.active
   order by l.ext, lp.variation_id, lp.id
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
 -- linhas com variação identificada (Shopee)
 vraw as (
   select l.pc,l.listing_id,l.ext,l.title,l.active,v.variation_id,v.variation_name,v.sku,
     coalesce(s.u_all,0) as u_all,coalesce(s.u_cur,0) as u_cur,coalesce(s.r_cur,0) as r_cur,
     coalesce(s.u_base,0) as u_base,coalesce(s.r_base,0) as r_base,s.last_sale,
     (select jsonb_agg(coalesce(x.u,0) order by g) from generate_series(0,12) g
        left join vweek x on x.ext=v.ext and x.variation_id=v.variation_id and x.wk=g) as weekly
   from vars v join lst l on l.ext=v.ext and l.pc='SHOPEE'
   left join vsales s on s.ext=v.ext and s.variation_id=v.variation_id
 ),
 -- A fonte por SKU pode somar mais que a view por anúncio (dias nativos). A view é a verdade: se a soma das variações passa
 -- do total do anúncio, cada variação é reduzida na mesma proporção, então a soma nunca passa do anúncio.
 vrows as (
   select x.pc,x.listing_id,x.ext,x.title,x.active,x.variation_id,x.variation_name,x.sku,
     x.u_all*f.k_ua as u_all,x.u_cur*f.k_uc as u_cur,x.r_cur*f.k_rc as r_cur,x.u_base*f.k_ub as u_base,x.r_base*f.k_rb as r_base,
     x.last_sale,x.weekly
   from vraw x
   join (
     select t.ext,
       case when t.s_ua>coalesce(ls.u_all,0) and t.s_ua>0 then coalesce(ls.u_all,0)/t.s_ua else 1 end as k_ua,
       case when t.s_uc>coalesce(ls.u_cur,0) and t.s_uc>0 then coalesce(ls.u_cur,0)/t.s_uc else 1 end as k_uc,
       case when t.s_rc>coalesce(ls.r_cur,0) and t.s_rc>0 then coalesce(ls.r_cur,0)/t.s_rc else 1 end as k_rc,
       case when t.s_ub>coalesce(ls.u_base,0) and t.s_ub>0 then coalesce(ls.u_base,0)/t.s_ub else 1 end as k_ub,
       case when t.s_rb>coalesce(ls.r_base,0) and t.s_rb>0 then coalesce(ls.r_base,0)/t.s_rb else 1 end as k_rb
     from (select ext,sum(u_all) s_ua,sum(u_cur) s_uc,sum(r_cur) s_rc,sum(u_base) s_ub,sum(r_base) s_rb from vraw group by 1) t
     left join lsales ls on ls.pc='SHOPEE' and ls.ext=t.ext
   ) f on f.ext=x.ext
 ),
 vsum as (
   select ext,sum(u_all) as u_all,sum(u_cur) as u_cur,sum(r_cur) as r_cur,sum(u_base) as u_base,sum(r_base) as r_base from vrows group by 1
 ),
 resid as (
   select l.pc,l.listing_id,l.ext,l.title,l.active,
     null::text as variation_id,
     case when exists(select 1 from vars v where v.ext=l.ext) then 'Sem variação identificada' end as variation_name,
     null::text as sku,
     greatest(0,coalesce(ls.u_all,0)-coalesce(vs.u_all,0)) as u_all,
     greatest(0,coalesce(ls.u_cur,0)-coalesce(vs.u_cur,0)) as u_cur,
     greatest(0,coalesce(ls.r_cur,0)-coalesce(vs.r_cur,0)) as r_cur,
     greatest(0,coalesce(ls.u_base,0)-coalesce(vs.u_base,0)) as u_base,
     greatest(0,coalesce(ls.r_base,0)-coalesce(vs.r_base,0)) as r_base,
     ls.last_sale,
     (select jsonb_agg(coalesce(x.u,0) order by g) from generate_series(0,12) g
        left join lweek x on x.pc=l.pc and x.ext=l.ext and x.wk=g) as weekly
   from lst l left join lsales ls on ls.pc=l.pc and ls.ext=l.ext
   left join vsum vs on vs.ext=l.ext and l.pc='SHOPEE'
   where l.pc<>'SHOPEE' or not exists(select 1 from vars v where v.ext=l.ext)
      or greatest(0,coalesce(ls.u_all,0)-coalesce(vs.u_all,0))>0.5
 ),
 allrows as (
   select * from vrows
   union all
   select * from resid where u_all>0 or active
 ),
 base as (
   select a.*,w.cur_start,w.e,(w.base_end-w.base_start+1) as base_days,(w.first_day<=w.base_start) as base_ok,
     case when a.pc='SHOPEE' then current_date-sn.first_seen end as age,
     lp.impressions as l_imp,lp.visitors as l_vis,lp.orders_placed as l_ord,
     coalesce(lq.u_cur,0) as l_ucur
   from allrows a
   left join lsales lq on lq.pc=a.pc and lq.ext=a.ext
   join win w on w.pc=a.pc
   left join seen sn on a.pc='SHOPEE' and sn.ext=a.ext
   left join latest lp on a.pc='SHOPEE' and lp.ext=a.ext
 ),
 cls as (
   select b.*,
     -- variação de anúncio que ainda vende só "para" se vendia pelo menos 3 unidades na base (evita ruído de variação rara)
     (b.active and b.u_all>0 and b.u_cur<0.5 and (b.variation_id is null or b.l_ucur<0.5 or b.u_base>=3)) as is_parou,
     (b.active and b.u_all>0 and b.u_cur>=0.5 and b.base_ok and b.u_base>=10
        and b.u_cur<=0.7*(b.u_base::numeric/b.base_days*p_days)) as is_queda,
     (b.pc='SHOPEE' and b.active and (select age from rep)<=90 and b.l_imp>=1000 and b.l_vis>=100
        and (b.l_ord::numeric/b.l_vis)<0.5*(select conv from store)) as is_pior,
     (b.pc='SHOPEE' and b.active and b.u_all=0 and b.age>90) as is_nunca,
     (b.active and b.base_ok and b.u_base>=10 and b.u_cur>=1.3*(b.u_base::numeric/b.base_days*p_days)) as is_sobe
   from base b
 ),
 grp as (
   select c.*,
     case when is_parou then 'PAROU' when is_queda then 'QUEDA' when is_pior then 'PIOR' when is_nunca then 'NUNCA' when is_sobe then 'SOBE' when not active then 'INATIVO' else 'OK' end as g,
     (case when is_parou or is_queda then greatest(0,round(r_base/base_days*p_days-r_cur,2)) else 0 end) as lost
   from cls c
 )
 select jsonb_build_object(
   'window',(select jsonb_build_object('days',p_days,'start',cur_start,'end',e,'base_start',base_start,'base_end',base_end) from win order by e desc limit 1),
   'per_platform',(select jsonb_object_agg(pc,jsonb_build_object('start',cur_start,'end',e,'base_start',base_start,'base_end',base_end,'base_ok',(first_day<=base_start))) from win),
   'store_conv_pct',(select round(conv*100,2) from store),
   'report',(select jsonb_build_object('id',id,'start',period_start,'end',period_end,'age_days',age) from rep),
   'rows',coalesce((select jsonb_agg(jsonb_build_object(
      'platform',pc,'listing_id',listing_id,'external_listing_id',ext,'title',left(title,160),'active',active,
      'variation_id',variation_id,'variation_name',variation_name,'sku',sku,
      'units_cur',round(u_cur),'units_base',round(u_base::numeric/base_days*p_days,1),
      'revenue_cur',round(r_cur,2),'revenue_base',round(r_base/base_days*p_days,2),
      'delta_pct',case when base_ok and u_base>0 then round((u_cur/(u_base::numeric/base_days*p_days)-1)*100,1) end,
      'lost_revenue',lost,'last_sale',last_sale,'weekly',weekly,
      'impressions',l_imp,'visitors',l_vis,'conv_pct',case when l_vis>0 then round(l_ord::numeric/l_vis*100,2) end,
      'group',g)
      order by lost desc,l_vis desc nulls last,ext,variation_id nulls last)
      from grp where active or u_cur>0 or u_base>0),'[]'::jsonb)
 ) into r;
 return r;
end $function$;
REVOKE ALL ON FUNCTION public.commerce_ads_actions_v1(integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commerce_ads_actions_v1(integer) TO service_role;
