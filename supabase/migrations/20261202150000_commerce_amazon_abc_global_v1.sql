-- GA: a Amazon passa a fazer parte da Curva ABC global (passo 2). Ajuste pontual sobre a definição ATUAL de commerce_dashboard_abc_v2:
-- o consolidado deixa de excluir a Amazon. A troca é conferida: se o trecho esperado não existir exatamente 1 vez, a migração falha e nada muda.
-- Plataformas escolhidas isoladamente devolvem resultado idêntico ao anterior. No consolidado, o produto é a chave (SKU canônico), então o mesmo
-- produto vendido na Amazon e em outra plataforma vira um só item; a receita total do consolidado = antigo + Amazon.
-- commerce_abc_units_monthly_v1, commerce_abc_names_v1 e commerce_decision_units_v1 já são por plataforma e já aceitam a Amazon: não mudam.
-- create or replace mantém owner e grants (service_role).
do $$
declare
  r record;
  d text;
  n int;
  f1 constant text := '((prm.plat=''TODAS'' and v.platform_code<>''AMAZON'') or v.platform_code=prm.plat)';
  t1 constant text := '(prm.plat=''TODAS'' or v.platform_code=prm.plat)';
begin
  for r in select p.oid from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='public' and p.proname='commerce_dashboard_abc_v2' and p.pronargs=3 loop
    d := pg_get_functiondef(r.oid);
    n := (length(d)-length(replace(d,f1,'')))/length(f1);
    if n<>1 then raise exception 'AMAZON_ABC_GLOBAL: trecho de filtro esperado 1 vez, achei % vez(es)',n; end if;
    execute replace(d,f1,t1);
  end loop;
end $$;
