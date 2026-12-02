-- GA: a Amazon passa a fazer parte de "Todas as plataformas" (passo 1: gráficos, totais, pizza, tabela, "Em alta"/queda, sem vendas, parou).
-- Ajuste pontual sobre a definição ATUAL de 4 funções (cada troca é conferida; se o trecho esperado não existir, a migração falha e nada muda):
--   1) o filtro do consolidado deixa de excluir a Amazon;
--   2) series_v2 e monthly_v1 devolvem os campos da Amazon também no consolidado (antes só quando a plataforma escolhida era a Amazon).
-- Shopee, ML Antigo, ML Novo e Amazon escolhidas isoladamente continuam devolvendo exatamente o mesmo resultado.
-- Fora deste passo (ficam para o passo 2): commerce_dashboard_abc_v2, commerce_abc_units_monthly_v1, commerce_decision_units_v1 e demais.
-- create or replace mantém owner e grants (service_role).
do $$
declare
  fn text;
  r record;
  d text;
  o text;
  n int;
  f1 constant text := '((p.plat=''TODAS'' and v.platform_code<>''AMAZON'') or v.platform_code=p.plat)';
  t1 constant text := '(p.plat=''TODAS'' or v.platform_code=p.plat)';
  f2 constant text := '((p.plat=''TODAS'' and m.code<>''AMAZON'') or ';
  t2 constant text := '(p.plat=''TODAS'' or ';
  f3 constant text := 'case when (select plat from params)=''AMAZON'' then jsonb_build_object(';
  t3 constant text := 'case when (select plat from params) in (''AMAZON'',''TODAS'') then jsonb_build_object(';
begin
  foreach fn in array array['commerce_dashboard_series_v2','commerce_dashboard_monthly_v1','commerce_dashboard_overview_v1','commerce_dashboard_v1'] loop
    for r in
      select p.oid from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
      where ns.nspname='public' and p.proname=fn and p.pronargs=case when fn='commerce_dashboard_monthly_v1' then 1 else 3 end
    loop
      d := pg_get_functiondef(r.oid);
      o := d;
      -- 1) filtro do consolidado (a função overview tem uma segunda ocorrência, no catálogo de anúncios)
      n := (length(d)-length(replace(d,f1,'')))/length(f1);
      if n<>1 then raise exception 'AMAZON_CONSOLIDADO: % trecho de filtro esperado 1 vez, achei % vez(es)',fn,n; end if;
      d := replace(d,f1,t1);
      if fn='commerce_dashboard_overview_v1' then
        n := (length(d)-length(replace(d,f2,'')))/length(f2);
        if n<>1 then raise exception 'AMAZON_CONSOLIDADO: % trecho do catálogo esperado 1 vez, achei % vez(es)',fn,n; end if;
        d := replace(d,f2,t2);
      end if;
      -- 2) campos da Amazon também no consolidado
      if fn in ('commerce_dashboard_series_v2','commerce_dashboard_monthly_v1') then
        n := (length(d)-length(replace(d,f3,'')))/length(f3);
        if n<>1 then raise exception 'AMAZON_CONSOLIDADO: % trecho dos campos da Amazon esperado 1 vez, achei % vez(es)',fn,n; end if;
        d := replace(d,f3,t3);
      end if;
      if d=o then raise exception 'AMAZON_CONSOLIDADO: % nao mudou',fn; end if;
      execute d;
    end loop;
  end loop;
end $$;
