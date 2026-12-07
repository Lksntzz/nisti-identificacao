-- Inteligência de Mercado: migração validada em PostgreSQL descartável. Aplicação em produção separada do deploy.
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

-- UF: usa os mesmos lotes/snapshots da view canônica; extras ausentes ou inconsistentes não viram zero.
create function public.commerce_market_shopee_regions_v1(p_start date,p_end date,p_sex text)
returns jsonb language sql stable security invoker set search_path='' as $$
with uf_codes(name,code) as (values ('Rondônia','11'),('Acre','12'),('Amazonas','13'),('Roraima','14'),('Pará','15'),('Amapá','16'),('Tocantins','17'),('Maranhão','21'),('Piauí','22'),('Ceará','23'),('Rio Grande do Norte','24'),('Paraíba','25'),('Pernambuco','26'),('Alagoas','27'),('Sergipe','28'),('Bahia','29'),('Minas Gerais','31'),('Espírito Santo','32'),('Rio de Janeiro','33'),('São Paulo','35'),('Paraná','41'),('Santa Catarina','42'),('Rio Grande do Sul','43'),('Mato Grosso do Sul','50'),('Mato Grosso','51'),('Goiás','52'),('Distrito Federal','53')),
native_days as (
 select distinct b.id batch_id,d.sale_date,coalesce(b.snapshot_id,0) snapshot_id
 from public.commerce_sales_import_batches b join public.commerce_sales_import_stage_summary s on s.batch_id=b.id and s.period_start=s.period_end
 join public.commerce_sales_listing_daily_v1 d on d.batch_id=b.id and d.sale_date=s.period_start
 where b.platform_code='SHOPEE' and b.status='COMMITTED' and d.sale_date between p_start and p_end
), native_selected as (
 select batch_id,sale_date from (select *,max(snapshot_id) over(partition by sale_date) top from native_days) x where snapshot_id=top
), raw_days as (
 select distinct b.id batch_id,d.sale_date,coalesce(b.snapshot_id,0) snapshot_id
 from public.commerce_sales_import_batches b join public.commerce_shopee_sales_sku_daily_v1 d on d.batch_id=b.id
 where b.platform_code='SHOPEE' and b.status='COMMITTED' and d.sale_date between p_start and p_end
 and not exists(select 1 from native_selected n where n.sale_date=d.sale_date)
), selected as (
 select * from native_selected union all select batch_id,sale_date from (select *,max(snapshot_id) over(partition by sale_date) top from raw_days) x where snapshot_id=top
), owner_map as (
 select source_sku_norm,min(canonical_sku_norm) canonical from public.commerce_shopee_sku_owner_reviewed_v1 group by 1 having count(*)=1
), canonical as (
 select sale_date,sku_norm,sum(units)::bigint units from public.commerce_current_sales_listing_daily_v1 where platform_code='SHOPEE' and sale_date between p_start and p_end and sku_norm like (case p_sex when 'F' then 'VACMNA%' when 'M' then 'VACMNO%' end) group by 1,2
), extras as (
 select e.sale_date,coalesce(o.canonical,e.sku_norm) sku,e.units,e.uf_units
 from selected s join public.commerce_shopee_order_extras_daily_v1 e on e.batch_id=s.batch_id and e.sale_date=s.sale_date
 left join owner_map o on o.source_sku_norm=e.sku_norm
 where coalesce(o.canonical,e.sku_norm) like (case p_sex when 'F' then 'VACMNA%' when 'M' then 'VACMNO%' end)
), good as (
 select e.*,g.total
 from extras e cross join lateral (select sum(case when value ~ '^[0-9]{1,9}$' then value::bigint end) total,count(*) filter(where value is null or value !~ '^[0-9]{1,9}$') invalid from jsonb_each_text(case when jsonb_typeof(e.uf_units)='object' then e.uf_units else '{}'::jsonb end)) g
 where g.invalid=0 and g.total between 0 and e.units
), matched as (
 select g.sale_date,g.sku from good g join canonical c on c.sale_date=g.sale_date and c.sku_norm=g.sku group by 1,2 having sum(g.units)<=max(c.units)
), regional as (
 select date_trunc('month',g.sale_date)::date as month_start,g.sku,u.code,sum(j.value::bigint) units from good g join matched m on m.sale_date=g.sale_date and m.sku=g.sku cross join lateral jsonb_each_text(g.uf_units) j join uf_codes u on u.name=j.key group by 1,2,3
), monthly_sku as (
 select date_trunc('month',sale_date)::date as month_start,sku_norm sku,sum(units)::bigint national from canonical group by 1,2
), detail as (
 select m.month_start,m.sku,m.national,coalesce(sum(r.units),0)::bigint identified,coalesce(jsonb_object_agg(r.code,r.units) filter(where r.code is not null),'{}'::jsonb) states
 from monthly_sku m left join regional r on r.month_start=m.month_start and r.sku=m.sku group by m.month_start,m.sku,m.national
), catalog_names as (
 select regexp_replace(upper(s.sku),'[^A-Z0-9]','','g') sku,min(p.name) name
 from public.commerce_product_skus s join public.commerce_products p on p.id=s.product_id
 where regexp_replace(upper(s.sku),'[^A-Z0-9]','','g') in (select sku from monthly_sku)
 and (s.valid_from_year is null or s.valid_from_year<=extract(year from p_start))
 and (s.valid_to_year is null or s.valid_to_year>=extract(year from p_end))
 group by 1 having count(distinct p.id)=1
), state_totals as (
 select code,sum(units)::bigint units from regional group by code
), totals as (
 select (select sum(units) from canonical) national,(select coalesce(sum(units),0) from regional) identified
)
select jsonb_build_object('national',national,'identified',identified,'unidentified',case when national is not null then national-identified end,'states',coalesce((select jsonb_object_agg(code,units) from state_totals),'{}'::jsonb),'details',coalesce((select jsonb_agg(jsonb_build_object('month',extract(month from d.month_start)::int,'sku',d.sku,'name',n.name,'national',d.national,'identified',d.identified,'unidentified',d.national-d.identified,'states',d.states) order by d.month_start,d.sku) from detail d left join catalog_names n on n.sku=d.sku),'[]'::jsonb)) from totals
$$;
revoke all on function public.commerce_market_shopee_regions_v1(date,date,text) from public,anon,authenticated;
grant execute on function public.commerce_market_shopee_regions_v1(date,date,text) to service_role;
commit;
