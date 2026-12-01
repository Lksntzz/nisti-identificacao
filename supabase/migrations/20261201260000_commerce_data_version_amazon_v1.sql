-- A versão dos dados (que invalida o cache de leitura do banco) passa a incluir as importações da Amazon.
-- Sem isso, o Dashboard da Amazon seguia mostrando a resposta vazia guardada antes da importação.
-- Muda só uma linha da definição ATUAL; precisa existir exatamente 1x.
do $m$
declare d text; n int; r record;
  o text := '||''|''||(select count(*) from public.commerce_sku_alias_v1)';
  w text := '||''|''||(select count(*) from public.commerce_sku_alias_v1)'
         || E'\n    ||''|''||coalesce((select max(finished_at)::text||'':''||count(*) from public.commerce_amazon_sales_imports_v1 where finished_at is not null),'''')';
begin
  select oid into r from pg_proc where pronamespace='public'::regnamespace and proname='commerce_data_version_v1';
  d := pg_get_functiondef(r.oid);
  n := (length(d)-length(replace(d,o,'')))/length(o);
  if n<>1 then raise exception 'data_version: trecho esperado 1x, achei %', n; end if;
  execute replace(d,o,w);
end $m$;
