-- GA-021: commerce_ads_actions_v1 passa a devolver também 'listings': UMA linha por anúncio com o grupo calculado sobre o TOTAL do anúncio
-- (mesma régua de commerce_problem_groups_v1, então bate com o Dashboard). 'rows' continua igual (anúncio + variação).
-- Só acrescenta CTEs lbase/lgrp e a chave 'listings' no JSON. Nada mais muda.
DO $do$
declare d text;
begin
 d:=pg_get_functiondef('public.commerce_ads_actions_v1(integer)'::regprocedure);
 d:=replace(d,E' )\n select jsonb_build_object(\n   ''window''',
 ' ),\n lbase as (\n'
 ' select l.pc,l.listing_id,l.ext,l.title,l.active,\n'
 '   coalesce(s.u_all,0) as u_all,coalesce(s.u_cur,0) as u_cur,coalesce(s.r_cur,0) as r_cur,\n'
 '   coalesce(s.u_base,0) as u_base,coalesce(s.r_base,0) as r_base,s.last_sale,\n'
 '   (w.base_end-w.base_start+1) as base_days,(w.first_day<=w.base_start) as base_ok,\n'
 '   case when l.pc=''SHOPEE'' then current_date-sn.first_seen end as age,\n'
 '   lp.impressions as l_imp,lp.visitors as l_vis,lp.orders_placed as l_ord,cr.created_on,\n'
 '   (select jsonb_agg(coalesce(x.u,0) order by g) from generate_series(0,12) g left join lweek x on x.pc=l.pc and x.ext=l.ext and x.wk=g) as weekly,\n'
 '   (select count(*) from grp g2 where g2.pc=l.pc and g2.ext=l.ext and g2.variation_id is not null) as n_variations\n'
 ' from lst l join win w on w.pc=l.pc\n'
 ' left join lsales s on s.pc=l.pc and s.ext=l.ext\n'
 ' left join seen sn on l.pc=''SHOPEE'' and sn.ext=l.ext\n'
 ' left join latest lp on l.pc=''SHOPEE'' and lp.ext=l.ext\n'
 ' left join public.commerce_listing_creation_v1 cr on cr.external_listing_id=l.ext and cr.platform=(case when l.pc like ''ML%'' then ''ML'' else l.pc end)\n'
 ' ),\n lgrp as (\n'
 ' select b.*,\n'
 '   case\n'
 '     when b.active and b.u_all>0 and b.u_cur<0.5 then ''PAROU''\n'
 '     when b.active and b.u_all>0 and b.u_cur>=0.5 and b.base_ok and b.u_base>=10 and b.u_cur<=0.7*(b.u_base::numeric/b.base_days*p_days) then ''QUEDA''\n'
 '     when b.pc=''SHOPEE'' and b.active and (select age from rep)<=90 and b.l_imp>=1000 and b.l_vis>=100 and (b.l_ord::numeric/b.l_vis)<0.5*(select conv from store) then ''PIOR''\n'
 '     when b.pc=''SHOPEE'' and b.active and b.u_all=0 and b.age>90 then ''NUNCA''\n'
 '     when b.active and b.base_ok and b.u_base>=10 and b.u_cur>=1.3*(b.u_base::numeric/b.base_days*p_days) then ''SOBE''\n'
 '     when not b.active then ''INATIVO'' else ''OK'' end as g\n'
 ' from lbase b\n'
 ' )\n select jsonb_build_object(\n   ''window''');
 d:=replace(d,E'from grp where active or u_cur>0 or u_base>0),''[]''::jsonb)\n ) into r;',
 'from grp where active or u_cur>0 or u_base>0),''[]''::jsonb),\n'
 '   ''listings'',coalesce((select jsonb_agg(jsonb_build_object(\n'
 '      ''platform'',pc,''listing_id'',listing_id,''external_listing_id'',ext,''title'',left(title,160),''active'',active,\n'
 '      ''variation_id'',null,''variation_name'',null,''sku'',null,''n_variations'',n_variations,\n'
 '      ''units_cur'',round(u_cur),''units_base'',round(u_base::numeric/base_days*p_days,1),\n'
 '      ''revenue_cur'',round(r_cur,2),''revenue_base'',round(r_base/base_days*p_days,2),\n'
 '      ''delta_pct'',case when base_ok and u_base>0 then round((u_cur/(u_base::numeric/base_days*p_days)-1)*100,1) end,\n'
 '      ''lost_revenue'',case when g in (''PAROU'',''QUEDA'') then greatest(0,round(r_base/base_days*p_days-r_cur,2)) else 0 end,\n'
 '      ''created_on'',created_on,''last_sale'',last_sale,''weekly'',weekly,\n'
 '      ''impressions'',l_imp,''visitors'',l_vis,''conv_pct'',case when l_vis>0 then round(l_ord::numeric/l_vis*100,2) end,\n'
 '      ''group'',g)\n'
 '      order by case when g in (''PAROU'',''QUEDA'') then greatest(0,round(r_base/base_days*p_days-r_cur,2)) else 0 end desc,l_vis desc nulls last,ext)\n'
 '      from lgrp where active or u_cur>0 or u_base>0),''[]''::jsonb)\n ) into r;');
 if position('lgrp as (' in d)=0 or position('''listings'',coalesce' in d)=0 then raise exception 'substituição não aplicada'; end if;
 execute d;
end $do$;
