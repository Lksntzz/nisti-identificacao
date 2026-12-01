-- Curva ABC aceita a Amazon: ABC do Dashboard (por faturamento), Evolução ABC (só unidades) e nomes dos SKUs.
-- Muda só trechos pontuais das definições ATUAIS; cada trecho precisa existir exatamente 1x, senão a migração aborta.
-- Consolidado (TODAS) segue só com Shopee + ML: a lista de anúncios por produto também deixa a Amazon de fora.
do $m$
declare
  d text; n int; r record; i int; j int;
  fn text[] := array['commerce_dashboard_abc_v2','commerce_abc_units_monthly_v1','commerce_abc_names_v1'];
  o1 text[] := array[
    'in (''TODAS'',''SHOPEE'',''ML_ANTIGO'',''ML_NOVO'')',
    'where (prm.plat=''TODAS'' or v.platform_code=prm.plat)',
    'select * from lv where platform_code like ''ML%'''];
  n1 text[] := array[
    'in (''TODAS'',''SHOPEE'',''ML_ANTIGO'',''ML_NOVO'',''AMAZON'')',
    'where ((prm.plat=''TODAS'' and v.platform_code<>''AMAZON'') or v.platform_code=prm.plat)',
    'select * from lv where platform_code like ''ML%'' or platform_code=''AMAZON'''];
  o2 text[] := array[
    'p_platform not in (''SHOPEE'', ''ML_ANTIGO'', ''ML_NOVO'')',
    'else ''ANUNCIOS_ML'' end'];
  n2 text[] := array[
    'p_platform not in (''SHOPEE'', ''ML_ANTIGO'', ''ML_NOVO'', ''AMAZON'')',
    'when p_platform = ''AMAZON'' then ''VENDAS_AMAZON'' else ''ANUNCIOS_ML'' end'];
  o3 text[] := array['p_platform not in (''SHOPEE'', ''ML_ANTIGO'', ''ML_NOVO'')'];
  n3 text[] := array['p_platform not in (''SHOPEE'', ''ML_ANTIGO'', ''ML_NOVO'', ''AMAZON'')'];
  o text[]; nw text[];
begin
  for j in 1..3 loop
    select oid into r from pg_proc where pronamespace='public'::regnamespace and proname=fn[j];
    d := pg_get_functiondef(r.oid);
    o := case j when 1 then o1 when 2 then o2 else o3 end;
    nw := case j when 1 then n1 when 2 then n2 else n3 end;
    for i in 1..array_length(o,1) loop
      n := (length(d)-length(replace(d,o[i],'')))/length(o[i]);
      if n<>1 then raise exception '%: trecho % esperado 1x, achei %', fn[j], i, n; end if;
      d := replace(d,o[i],nw[i]);
    end loop;
    execute d;
  end loop;
end $m$;
