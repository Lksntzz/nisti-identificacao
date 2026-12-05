-- EXECUTAR SOMENTE EM BANCO LOCAL/DE TESTE após o SQL da fase 1B/1C.
-- A transação não deixa os registros sintéticos persistirem.
begin;
do $$
declare
  payload jsonb;
  changed jsonb;
  first_result jsonb;
  repeated jsonb;
  newer jsonb;
  historical jsonb;
  loaded jsonb;
  invalid_rejected boolean:=false;
begin
  if exists(select 1 from public.commerce_market_imports_v1 where reference_year=2098) then raise exception 'Use um banco de teste vazio'; end if;
  select jsonb_agg(jsonb_build_object('period',make_date(2098,m,1),'sex',s,'level',l,'uf',u,'status','preliminar','value',v)) into payload
  from generate_series(1,12) m cross join (values ('F'),('M')) sex(s)
  cross join (select 'brasil' l,'' u,27 v union all select 'uf',uf,1 from unnest(array['11','12','13','14','15','16','17','21','22','23','24','25','26','27','28','29','31','32','33','35','41','42','43','50','51','52','53']) uf) levels;
  first_result:=public.commerce_market_import_sinasc_v1(2098,payload,'synthetic.csv','test');
  if first_result->>'duplicate'<>'false' or first_result->>'rows'<>'672' then raise exception 'Primeira importação inválida'; end if;
  repeated:=public.commerce_market_import_sinasc_v1(2098,payload,'same.csv','test');
  if repeated->>'duplicate'<>'true' or repeated->>'id'<>first_result->>'id' then raise exception 'Reimportação não idempotente'; end if;
  begin
    perform public.commerce_market_import_sinasc_v1(2098,payload-0,'invalid.csv','test');
  exception when others then
    if sqlerrm<>'market_invalid_import' then raise; end if;
    invalid_rejected:=true;
  end;
  if not invalid_rejected then raise exception 'Base incompleta aceita'; end if;
  select jsonb_agg(case when x->>'level'='brasil' then jsonb_set(x,'{value}','54'::jsonb) else jsonb_set(x,'{value}','2'::jsonb) end) into changed from jsonb_array_elements(payload) x;
  newer:=public.commerce_market_import_sinasc_v1(2098,changed,'updated.csv','test');
  historical:=public.commerce_market_import_sinasc_v1(2098,payload,'old.csv','test');
  loaded:=public.commerce_market_read_sinasc_v1(2098);
  if newer->>'id'=first_result->>'id' or historical->>'active'<>'false' or loaded->>'id'<>newer->>'id' or jsonb_array_length(loaded->'rows')<>672 then raise exception 'Versões inconsistentes'; end if;
  if has_function_privilege('anon','public.commerce_market_import_sinasc_v1(integer,jsonb,text,text)','EXECUTE') or has_function_privilege('authenticated','public.commerce_market_read_sinasc_v1(integer)','EXECUTE') or has_function_privilege('authenticated','public.commerce_market_shopee_regions_v1(date,date,text)','EXECUTE') or has_table_privilege('anon','public.commerce_market_observations_v1','SELECT') then raise exception 'Acesso público indevido'; end if;
  if not has_function_privilege('service_role','public.commerce_market_import_sinasc_v1(integer,jsonb,text,text)','EXECUTE') then raise exception 'Permissão service_role ausente'; end if;
end $$;
rollback;
