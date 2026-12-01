-- Enquanto a Amazon não tem importação de vendas, os anúncios dela não entram nas contas de "sem vendas":
-- Visão geral do Dashboard (commerce_dashboard_overview_v1) e Relatório de anúncios sem vendas (commerce_sales_report_no_sales_v1).
-- Reaplica a definição ATUAL de cada função trocando só o filtro do catálogo. Pode ser rodada de novo sem efeito.
do $mig$
declare d text; n text;
begin
  select pg_get_functiondef('public.commerce_dashboard_overview_v1(text,integer,text)'::regprocedure) into d;
  if d not like '%m.code<>''AMAZON''%' then
    n := replace(d, E'from public.commerce_listings l join public.commerce_marketplaces m on m.id=l.marketplace_id, params p\n  where p.plat=''TODAS'' or (', E'from public.commerce_listings l join public.commerce_marketplaces m on m.id=l.marketplace_id, params p\n  where m.code<>''AMAZON'' and (p.plat=''TODAS'' or (');
    n := replace(n, E'=p.plat\n), hist as (', E'=p.plat)\n), hist as (');
    if n = d then raise exception 'overview: trecho não encontrado'; end if;
    execute n;
  end if;
  select pg_get_functiondef('public.commerce_sales_report_no_sales_v1(text,integer,text)'::regprocedure) into d;
  if d not like '%m.code<>''AMAZON''%' then
    n := replace(d, E'where l.listing_status=''ACTIVE''\n    and (p.plat=''TODAS''', E'where l.listing_status=''ACTIVE'' and m.code<>''AMAZON''\n    and (p.plat=''TODAS''');
    if n = d then raise exception 'relatorio: trecho não encontrado'; end if;
    execute n;
  end if;
end
$mig$;
