-- Dashboard: a plataforma AMAZON passa a ser aceita nas 4 funções que alimentam a tela (dashboard_v1, overview, monthly, series_v2).
-- Para TODAS, SHOPEE, ML_ANTIGO e ML_NOVO o resultado fica idêntico (chaves novas só aparecem no escopo AMAZON).
-- Cada troca confere que o trecho existe exatamente 1x na definição ATUAL.
create or replace function pg_temp.amz_swap(p_name text, p_args text, p_pairs text[]) returns void language plpgsql as $f$
declare d text; n int; i int; o text; nw text;
begin
  d := pg_get_functiondef(format('public.%I(%s)', p_name, p_args)::regprocedure);
  for i in 1 .. array_length(p_pairs,1) by 2 loop
    o := p_pairs[i]; nw := p_pairs[i+1];
    n := (length(d)-length(replace(d,o,'')))/length(o);
    if n<>1 then raise exception 'trecho esperado 1x em %, achei % (%)', p_name, n, left(o,60); end if;
    d := replace(d,o,nw);
  end loop;
  execute d;
end $f$;

do $m$
declare
  inl text := 'in (''SHOPEE'',''ML_ANTIGO'',''ML_NOVO'')';
  inl2 text := 'in (''SHOPEE'',''ML_ANTIGO'',''ML_NOVO'',''AMAZON'')';
  w_old text := 'where (p.plat=''TODAS'' or v.platform_code=p.plat)';
  w_new text := 'where ((p.plat=''TODAS'' and v.platform_code<>''AMAZON'') or v.platform_code=p.plat)';
  cat_expr text := '(case when m.code=''MERCADO_LIVRE'' then case upper(coalesce(l.account_code,'''')) when ''NOVO'' then ''ML_NOVO'' else ''ML_ANTIGO'' end else m.code end)';
begin
  perform pg_temp.amz_swap('commerce_dashboard_v1','text,integer,text',array[inl,inl2]);

  perform pg_temp.amz_swap('commerce_dashboard_monthly_v1','text',array[
    inl,inl2,
    w_old,w_new,
    'coalesce(sum(units) filter (where platform_code=''ML_NOVO''),0) units_ml_novo,',
    'coalesce(sum(units) filter (where platform_code=''ML_NOVO''),0) units_ml_novo,
    coalesce(sum(product_revenue) filter (where platform_code=''AMAZON''),0) amazon,
    coalesce(sum(units) filter (where platform_code=''AMAZON''),0) units_amazon,',
    '''days_with_sales'',days_with_sales,''first_day'',first_day,''last_day'',last_day)',
    '''days_with_sales'',days_with_sales,''first_day'',first_day,''last_day'',last_day)
      || case when (select plat from params)=''AMAZON'' then jsonb_build_object(''amazon'',round(amazon,2),''units_amazon'',units_amazon) else ''{}''::jsonb end']);

  perform pg_temp.amz_swap('commerce_dashboard_series_v2','text,integer,text',array[
    inl,inl2,
    w_old,w_new,
    'coalesce(sum(b.units) filter (where b.sale_date=d.prev_day and b.platform_code=''ML_NOVO''),0) pu_mn',
    'coalesce(sum(b.units) filter (where b.sale_date=d.prev_day and b.platform_code=''ML_NOVO''),0) pu_mn,
    coalesce(sum(b.product_revenue) filter (where b.sale_date=d.cur_day and b.platform_code=''AMAZON''),0) r_az,
    coalesce(sum(b.units) filter (where b.sale_date=d.cur_day and b.platform_code=''AMAZON''),0) u_az,
    coalesce(sum(b.product_revenue) filter (where b.sale_date=d.prev_day and b.platform_code=''AMAZON''),0) pr_az,
    coalesce(sum(b.units) filter (where b.sale_date=d.prev_day and b.platform_code=''AMAZON''),0) pu_az',
    '''units'',u_sh+u_ma+u_mn,','''units'',u_sh+u_ma+u_mn+u_az,',
    '''prev_revenue'',round(pr_sh+pr_ma+pr_mn,2),','''prev_revenue'',round(pr_sh+pr_ma+pr_mn+pr_az,2),',
    '''prev_units'',pu_sh+pu_ma+pu_mn)',
    '''prev_units'',pu_sh+pu_ma+pu_mn+pu_az)
    || case when (select plat from params)=''AMAZON'' then jsonb_build_object(''amazon'',round(r_az,2),''units_amazon'',u_az,''prev_amazon'',round(pr_az,2),''prev_units_amazon'',pu_az) else ''{}''::jsonb end']);

  perform pg_temp.amz_swap('commerce_dashboard_overview_v1','text,integer,text',array[
    inl,inl2,
    'where m.code<>''AMAZON'' and (p.plat=''TODAS'' or '||cat_expr||'=p.plat)',
    'where ((p.plat=''TODAS'' and m.code<>''AMAZON'') or '||cat_expr||'=p.plat)',
    'where report_kind=''GENERAL'' order by period_end desc,id desc limit 1',
    'where report_kind=''GENERAL'' and not exists(select 1 from params where plat=''AMAZON'') order by period_end desc,id desc limit 1']);
end $m$;
