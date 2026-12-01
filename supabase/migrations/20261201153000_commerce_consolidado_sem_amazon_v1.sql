-- Consolidado (TODAS) continua sendo só Shopee + ML Antigo + ML Novo enquanto a Amazon não é ligada tela a tela.
-- Muda só uma linha em cada função (lida da definição ATUAL); confere que o trecho existe antes de trocar.
do $m$
declare
  d text; n int; r record;
  p_old text := 'where (p.plat=''TODAS'' or v.platform_code=p.plat)';
  p_new text := 'where ((p.plat=''TODAS'' and v.platform_code<>''AMAZON'') or v.platform_code=p.plat)';
  g_old text := 'from public.commerce_current_sales_listing_daily_v1 group by 1';
  g_new text := 'from public.commerce_current_sales_listing_daily_v1 where platform_code<>''AMAZON'' group by 1';
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.pronargs>0
            and p.proname in ('commerce_dashboard_overview_v1','commerce_dashboard_v1') loop
    d := pg_get_functiondef(r.oid);
    n := (length(d)-length(replace(d,p_old,'')))/length(p_old);
    if n<>1 then raise exception 'trecho esperado 1x em %, achei %', r.proname, n; end if;
    execute replace(d,p_old,p_new);
  end loop;
  select oid into r from pg_proc where pronamespace='public'::regnamespace and proname='commerce_platform_diagnosis_v1';
  d := pg_get_functiondef(r.oid);
  n := (length(d)-length(replace(d,g_old,'')))/length(g_old);
  if n<>1 then raise exception 'trecho esperado 1x em diagnosis, achei %', n; end if;
  execute replace(d,g_old,g_new);
end $m$;
