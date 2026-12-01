-- Central de decisões aceita a Amazon (só unidades; sem relatório de desempenho/visitas/impressões, que a Amazon não tem).
-- Muda só trechos pontuais das definições ATUAIS; cada trecho precisa existir exatamente 1x, senão a migração aborta.
-- Shopee/ML: resultado idêntico (conferido por hash antes/depois).
do $m$
declare
  d text; n int; r record;
  -- commerce_decision_units_v1
  u_old text[] := array[
    'p_platform not in (''SHOPEE'', ''ML_ANTIGO'', ''ML_NOVO'')',
    'or (p_platform <> ''SHOPEE'' and m.code = ''MERCADO_LIVRE'' and l.account_code = v_acct)',
    'select nullif(btrim(s.external_listing_id), '''') as ext'];
  u_new text[] := array[
    'p_platform not in (''SHOPEE'', ''ML_ANTIGO'', ''ML_NOVO'', ''AMAZON'')',
    'or (p_platform in (''ML_ANTIGO'', ''ML_NOVO'') and m.code = ''MERCADO_LIVRE'' and l.account_code = v_acct)
       or (p_platform = ''AMAZON'' and m.code = ''AMAZON'')',
    'select nullif(nullif(btrim(s.external_listing_id), ''''), ''SEM-ANUNCIO'') as ext'];
  -- commerce_sales_daily_source_v2
  s_old text[] := array[
    'where p_platform <> ''SHOPEE'' and b.platform_code = p_platform',
    'group by md.sale_date;'];
  s_new text[] := array[
    'where p_platform not in (''SHOPEE'', ''AMAZON'') and b.platform_code = p_platform',
    'group by md.sale_date
  union all
  select a.sale_date, sum(a.units)::bigint, round(sum(a.product_revenue), 2)
  from public.commerce_amazon_daily_v1 a
  where p_platform = ''AMAZON'' and a.sale_date between p_from and p_to
  group by a.sale_date;'];
  i int;
begin
  select oid into r from pg_proc where pronamespace='public'::regnamespace and proname='commerce_decision_units_v1';
  d := pg_get_functiondef(r.oid);
  for i in 1..array_length(u_old,1) loop
    n := (length(d)-length(replace(d,u_old[i],'')))/length(u_old[i]);
    if n<>1 then raise exception 'decision_units: trecho % esperado 1x, achei %', i, n; end if;
    d := replace(d,u_old[i],u_new[i]);
  end loop;
  execute d;

  select oid into r from pg_proc where pronamespace='public'::regnamespace and proname='commerce_sales_daily_source_v2';
  d := pg_get_functiondef(r.oid);
  for i in 1..array_length(s_old,1) loop
    n := (length(d)-length(replace(d,s_old[i],'')))/length(s_old[i]);
    if n<>1 then raise exception 'daily_source: trecho % esperado 1x, achei %', i, n; end if;
    d := replace(d,s_old[i],s_new[i]);
  end loop;
  execute d;
end $m$;
