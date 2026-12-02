-- GA: a Amazon passa a fazer parte de "Anúncios sem vendas", do diagnóstico "Atenção" e dos grupos de "Anúncios com problema" (passo 3).
-- Ajustes pontuais sobre a definição ATUAL de 3 funções; cada troca é conferida (exatamente 1 ocorrência) e, se faltar, a migração falha e nada muda:
--   commerce_sales_report_no_sales_v1: aceita AMAZON e deixa de excluir os anúncios da Amazon do consolidado;
--   commerce_platform_diagnosis_v1: a Amazon entra na comparação por plataforma (comparação com ano anterior segue desligada pelo próprio ly_ok);
--   commerce_problem_groups_v1: os anúncios ativos da Amazon entram nos grupos (antes a janela da Amazon existia, mas sem anúncios: contagem 0 enganosa).
-- Grupos baseados em relatório de desempenho da Shopee (PIOR, NUNCA da Shopee) continuam só da Shopee. Shopee/ML ficam idênticos.
-- Fora do passo: categorias, comparativo anual, desempenho/por que parou, série mês a mês (sem dados da Amazon ou sem tela). create or replace mantém grants.
do $$
declare
  v record;
  r record;
  d text;
  n int;
begin
  for v in select * from (values
    ('commerce_sales_report_no_sales_v1',3,$q$in ('SHOPEE','ML_ANTIGO','ML_NOVO') then upper(p_platform)$q$,$q$in ('SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON') then upper(p_platform)$q$),
    ('commerce_sales_report_no_sales_v1',3,$q$where l.listing_status='ACTIVE' and m.code<>'AMAZON'$q$,$q$where l.listing_status='ACTIVE'$q$),
    ('commerce_platform_diagnosis_v1',1,$q$from public.commerce_current_sales_listing_daily_v1 where platform_code<>'AMAZON' group by 1$q$,$q$from public.commerce_current_sales_listing_daily_v1 group by 1$q$),
    ('commerce_platform_diagnosis_v1',1,$q$case when mk.code='SHOPEE' then 'SHOPEE' else 'ML_'||l.account_code end as pc$q$,$q$case when mk.code='SHOPEE' then 'SHOPEE' when mk.code='AMAZON' then 'AMAZON' else 'ML_'||l.account_code end as pc$q$),
    ('commerce_platform_diagnosis_v1',1,$q$mk.code='SHOPEE' or (mk.code='MERCADO_LIVRE'$q$,$q$mk.code in ('SHOPEE','AMAZON') or (mk.code='MERCADO_LIVRE'$q$),
    ('commerce_problem_groups_v1',1,$q$case when mk.code='SHOPEE' then 'SHOPEE' else 'ML_'||l.account_code end as pc$q$,$q$case when mk.code='SHOPEE' then 'SHOPEE' when mk.code='AMAZON' then 'AMAZON' else 'ML_'||l.account_code end as pc$q$),
    ('commerce_problem_groups_v1',1,$q$mk.code='SHOPEE' or (mk.code='MERCADO_LIVRE'$q$,$q$mk.code in ('SHOPEE','AMAZON') or (mk.code='MERCADO_LIVRE'$q$)
  ) t(fn,nargs,a,b) loop
    for r in select p.oid from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='public' and p.proname=v.fn and p.pronargs=v.nargs loop
      d := pg_get_functiondef(r.oid);
      n := (length(d)-length(replace(d,v.a,'')))/length(v.a);
      if n<>1 then raise exception 'AMAZON_TELAS: % trecho esperado 1 vez, achei % vez(es): %',v.fn,n,v.a; end if;
      execute replace(d,v.a,v.b);
    end loop;
  end loop;
end $$;
