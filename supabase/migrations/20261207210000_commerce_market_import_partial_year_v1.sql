-- GA-039: a importação SINASC aceita ano parcial (meses completos, ambos os sexos, todas as UFs).
-- Mudança sobre a definição em produção: só a contagem de linhas (672 fixo -> múltiplos de 56, 1 a 12 meses),
-- exigência de ambos os sexos em cada mês e bloqueio de trocar uma base com mais meses por outra com menos.
create or replace function public.commerce_market_import_sinasc_v1(p_year integer,p_rows jsonb,p_filename text,p_actor text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_id bigint;
  v_active boolean;
  v_hash text;
  v_rows jsonb;
  v_len integer;
  v_months integer;
begin
  v_len:=case when jsonb_typeof(p_rows)='array' then jsonb_array_length(p_rows) end;
  if p_year is null or p_year not between 2000 and 2099 or v_len is null or v_len not between 56 and 672 or v_len%56<>0 or nullif(trim(p_filename),'') is null then
    raise exception 'market_invalid_import';
  end if;
  if exists(
    select 1 from jsonb_to_recordset(p_rows) as r(period date,sex text,level text,uf text,status text,value bigint)
    where period is null or extract(year from period)<>p_year or extract(day from period)<>1
      or sex is null or sex not in ('F','M') or level is null or level not in ('brasil','uf')
      or uf is null or (level='brasil' and uf<>'') or (level='uf' and uf not in ('11','12','13','14','15','16','17','21','22','23','24','25','26','27','28','29','31','32','33','35','41','42','43','50','51','52','53'))
      or status is null or status not in ('preliminar','definitivo') or value is null or value<0 or value>10000000
  ) then raise exception 'market_invalid_row'; end if;
  if (select count(distinct (period,sex,level,uf)) from jsonb_to_recordset(p_rows) as r(period date,sex text,level text,uf text))<>v_len then
    raise exception 'market_duplicate_row';
  end if;
  select count(distinct period) into v_months from jsonb_to_recordset(p_rows) as r(period date);
  if v_months*56<>v_len then raise exception 'market_incomplete_months'; end if;
  if exists(
    select period,sex from jsonb_to_recordset(p_rows) as r(period date,sex text,level text,uf text,status text,value bigint)
    group by period,sex having count(*)<>28 or count(*) filter(where level='brasil')<>1 or count(distinct status)<>1
       or sum(value) filter(where level='uf') is distinct from max(value) filter(where level='brasil')
  ) then raise exception 'market_unreconciled'; end if;
  select jsonb_agg(to_jsonb(r) order by period,sex,level,uf) into v_rows
    from jsonb_to_recordset(p_rows) as r(period date,sex text,level text,uf text,status text,value bigint);
  v_hash:=md5(v_rows::text);
  perform pg_advisory_xact_lock(hashtext('commerce_market_sinasc'),p_year);
  select id,active into v_id,v_active from public.commerce_market_imports_v1
    where source_code='SINASC' and indicator_code='nascidos_vivos' and reference_year=p_year and content_hash=v_hash;
  if found then
    return jsonb_build_object('id',v_id,'duplicate',true,'active',v_active);
  end if;
  if exists(
    select 1 from public.commerce_market_imports_v1 i
    where i.source_code='SINASC' and i.indicator_code='nascidos_vivos' and i.reference_year=p_year and i.active
      and (select count(distinct o.period) from public.commerce_market_observations_v1 o where o.import_id=i.id)>v_months
  ) then raise exception 'market_partial_downgrade'; end if;
  insert into public.commerce_market_imports_v1(source_code,indicator_code,reference_year,content_hash,filename,imported_by)
    values('SINASC','nascidos_vivos',p_year,v_hash,left(p_filename,200),left(coalesce(nullif(trim(p_actor),''),'Administrador'),120)) returning id into v_id;
  insert into public.commerce_market_observations_v1(import_id,period,dimension,level,uf,status,value)
    select v_id,period,sex,level,uf,status,value from jsonb_to_recordset(v_rows) as r(period date,sex text,level text,uf text,status text,value bigint);
  update public.commerce_market_imports_v1 set active=false where source_code='SINASC' and indicator_code='nascidos_vivos' and reference_year=p_year and active;
  update public.commerce_market_imports_v1 set active=true where id=v_id;
  return jsonb_build_object('id',v_id,'duplicate',false,'active',true,'rows',v_len,'months',v_months);
end $$;

-- Vendas do Brasil por plataforma e mês (SKUs VACMNA = meninas, VACMNO = meninos), da view canônica de vendas.
create function public.commerce_market_platform_sales_v1(p_start date,p_end date,p_sex text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('platform',platform_code,'month',month_start,'units',units) order by platform_code,month_start),'[]'::jsonb)
  from (
    select platform_code,date_trunc('month',sale_date)::date month_start,sum(units)::bigint units
    from public.commerce_current_sales_listing_daily_v1
    where sale_date between p_start and p_end and p_end>=p_start and p_end-p_start<=366
      and p_sex in ('F','M')
      and ((p_sex='F' and sku_norm like 'VACMNA%') or (p_sex='M' and sku_norm like 'VACMNO%'))
    group by 1,2
  ) t
$$;
revoke all on function public.commerce_market_platform_sales_v1(date,date,text) from public,anon,authenticated;
grant execute on function public.commerce_market_platform_sales_v1(date,date,text) to service_role;
