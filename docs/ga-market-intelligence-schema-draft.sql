-- RASCUNHO NÃO APLICADO. Transformar em migração pelo Supabase CLI após testes locais.
-- Fase 1B: armazenamento atômico anual de Brasil/UF. Município fica em etapa posterior.
begin;
create table public.commerce_market_sources_v1 (
  code text primary key,
  label text not null,
  official_url text not null
);
create table public.commerce_market_indicators_v1 (
  source_code text not null references public.commerce_market_sources_v1(code),
  code text not null,
  label text not null,
  unit text not null,
  primary key(source_code,code)
);
create table public.commerce_market_imports_v1 (
  id bigint generated always as identity primary key,
  source_code text not null,
  indicator_code text not null,
  reference_year integer not null check(reference_year between 2000 and 2099),
  content_hash text not null,
  filename text not null,
  imported_by text not null,
  imported_at timestamptz not null default now(),
  active boolean not null default false,
  foreign key(source_code,indicator_code) references public.commerce_market_indicators_v1(source_code,code),
  unique(source_code,indicator_code,reference_year,content_hash)
);
create unique index commerce_market_import_active_v1 on public.commerce_market_imports_v1(source_code,indicator_code,reference_year) where active;
create table public.commerce_market_observations_v1 (
  import_id bigint not null references public.commerce_market_imports_v1(id),
  period date not null check(extract(day from period)=1),
  dimension text not null,
  level text not null check(level in ('brasil','uf','municipio')),
  uf text not null default '',
  municipality text not null default '',
  status text not null check(status in ('preliminar','definitivo')),
  value bigint not null check(value>=0),
  check((level='brasil' and uf='' and municipality='') or (level='uf' and uf ~ '^[0-9]{2}$' and municipality='') or (level='municipio' and uf ~ '^[0-9]{2}$' and municipality ~ '^[0-9]{6}$' and left(municipality,2)=uf)),
  primary key(import_id,period,dimension,level,uf,municipality)
);
alter table public.commerce_market_sources_v1 enable row level security;
alter table public.commerce_market_indicators_v1 enable row level security;
alter table public.commerce_market_imports_v1 enable row level security;
alter table public.commerce_market_observations_v1 enable row level security;
revoke all on public.commerce_market_sources_v1,public.commerce_market_indicators_v1,public.commerce_market_imports_v1,public.commerce_market_observations_v1 from public,anon,authenticated;
grant select,insert,update on public.commerce_market_sources_v1,public.commerce_market_indicators_v1,public.commerce_market_imports_v1,public.commerce_market_observations_v1 to service_role;
grant usage,select on sequence public.commerce_market_imports_v1_id_seq to service_role;
insert into public.commerce_market_sources_v1 values ('SINASC','Sistema de Informações sobre Nascidos Vivos','https://dadosabertos.saude.gov.br/dataset/sistema-de-informacao-sobre-nascidos-vivos-sinasc');
insert into public.commerce_market_indicators_v1 values ('SINASC','nascidos_vivos','Nascidos vivos','pessoas');

create function public.commerce_market_import_sinasc_v1(p_year integer,p_rows jsonb,p_filename text,p_actor text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_id bigint;
  v_active boolean;
  v_hash text;
  v_rows jsonb;
begin
  if p_year is null or p_year not between 2000 and 2099 or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)<>672 or nullif(trim(p_filename),'') is null then
    raise exception 'market_invalid_import';
  end if;
  -- Todos os registros são normalizados e conferidos no banco, independentemente do cliente.
  if exists(
    select 1 from jsonb_to_recordset(p_rows) as r(period date,sex text,level text,uf text,status text,value bigint)
    where period is null or extract(year from period)<>p_year or extract(day from period)<>1
      or sex is null or sex not in ('F','M') or level is null or level not in ('brasil','uf')
      or uf is null or (level='brasil' and uf<>'') or (level='uf' and uf not in ('11','12','13','14','15','16','17','21','22','23','24','25','26','27','28','29','31','32','33','35','41','42','43','50','51','52','53'))
      or status is null or status not in ('preliminar','definitivo') or value is null or value<0 or value>10000000
  ) then raise exception 'market_invalid_row'; end if;
  if (select count(distinct (period,sex,level,uf)) from jsonb_to_recordset(p_rows) as r(period date,sex text,level text,uf text))<>672 then
    raise exception 'market_duplicate_row';
  end if;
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
  insert into public.commerce_market_imports_v1(source_code,indicator_code,reference_year,content_hash,filename,imported_by)
    values('SINASC','nascidos_vivos',p_year,v_hash,left(p_filename,200),left(coalesce(nullif(trim(p_actor),''),'Administrador'),120)) returning id into v_id;
  insert into public.commerce_market_observations_v1(import_id,period,dimension,level,uf,status,value)
    select v_id,period,sex,level,uf,status,value from jsonb_to_recordset(v_rows) as r(period date,sex text,level text,uf text,status text,value bigint);
  update public.commerce_market_imports_v1 set active=false where source_code='SINASC' and indicator_code='nascidos_vivos' and reference_year=p_year and active;
  update public.commerce_market_imports_v1 set active=true where id=v_id;
  return jsonb_build_object('id',v_id,'duplicate',false,'active',true,'rows',672);
end $$;

create function public.commerce_market_read_sinasc_v1(p_year integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce((select jsonb_build_object('id',i.id,'filename',i.filename,'year',i.reference_year,'imported_at',i.imported_at,
    'rows',(select jsonb_agg(jsonb_build_object('source',i.source_code,'indicator',i.indicator_code,'period',o.period,'sex',o.dimension,'level',o.level,'uf',o.uf,'municipality',o.municipality,'status',o.status,'value',o.value) order by o.period,o.dimension,o.level,o.uf)
      from public.commerce_market_observations_v1 o where o.import_id=i.id))
    from public.commerce_market_imports_v1 i where i.source_code='SINASC' and i.indicator_code='nascidos_vivos' and i.active and (p_year is null or i.reference_year=p_year)
    order by i.reference_year desc limit 1),jsonb_build_object('rows','[]'::jsonb))
$$;

-- Fonte canônica por anúncio, que preserva o SKU histórico revisado. Somente Brasil, sem inventar UF.
create function public.commerce_market_shopee_sales_v1(p_start date,p_end date,p_sex text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('units',sum(units),'records',count(*))
  from public.commerce_current_sales_listing_daily_v1
  where platform_code='SHOPEE' and sale_date between p_start and p_end
    and ((p_sex='F' and sku_norm like 'VACMNA%') or (p_sex='M' and sku_norm like 'VACMNO%'))
    and p_end>=p_start and p_end-p_start<=365
$$;
revoke all on function public.commerce_market_import_sinasc_v1(integer,jsonb,text,text),public.commerce_market_read_sinasc_v1(integer),public.commerce_market_shopee_sales_v1(date,date,text) from public,anon,authenticated;
grant execute on function public.commerce_market_import_sinasc_v1(integer,jsonb,text,text),public.commerce_market_read_sinasc_v1(integer),public.commerce_market_shopee_sales_v1(date,date,text) to service_role;
commit;
