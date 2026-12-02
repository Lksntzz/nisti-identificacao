-- Desempenho por anúncio da Amazon (sessões, visualizações, unidades, conversão), importado da "Análise personalizada" da Amazon
-- (painel "Vendas e tráfego da página de detalhes", bloco "Por produto child"). Dados ISOLADOS: nunca alteram vendas, pedidos nem SKUs.
-- O arquivo exportado NÃO traz o ASIN (só o nome): a importação cruza com os anúncios do GA e NUNCA adivinha.
--   1) se a linha trouxer ASIN, usa o ASIN;
--   2) senão, título igual (sem diferença de maiúsculas/espaços) a UM anúncio da Amazon;
--   3) título repetido em mais de um anúncio: desempata pelas unidades vendidas no GA no período do relatório
--      (só se o melhor candidato fica a até max(5, 10%) das unidades da linha e o segundo fica fora dessa folga);
--   4) o que sobra fica como AMBIGUOUS/UNMATCHED e aparece na lista de pendências, sem entrar nas métricas.
-- Trava: se menos de 60% das linhas casarem, a importação é recusada (arquivo ou plataforma errados).
-- O relatório é um TOTAL do período (sem dia a dia). Cada importação é guardada com as suas datas, digitadas por quem importa.
create table if not exists public.commerce_amazon_performance_reports_v1 (
 id bigint generated always as identity primary key,
 sha256 text not null unique check(sha256 ~ '^[0-9a-f]{64}$'),
 filename text not null check(length(filename) between 1 and 220),
 period_start date not null, period_end date not null,
 row_count int not null check(row_count between 1 and 5000),
 matched_count int not null default 0, ambiguous_count int not null default 0, unmatched_count int not null default 0,
 imported_at timestamptz not null default now(),
 constraint amazon_performance_period check(period_end>=period_start and period_end-period_start<=400)
);
create table if not exists public.commerce_amazon_performance_rows_v1 (
 report_id bigint not null references public.commerce_amazon_performance_reports_v1(id) on delete cascade,
 row_no int not null,
 external_listing_id text check(external_listing_id is null or external_listing_id ~ '^[A-Z0-9]{10}$'),
 listing_id bigint references public.commerce_listings(id) on delete set null,
 title text check(length(title)<=300),
 sku text check(length(sku)<=120),
 sessions bigint check(sessions is null or sessions>=0),
 page_views bigint check(page_views is null or page_views>=0),
 buy_box_pct numeric(6,2) check(buy_box_pct is null or buy_box_pct between 0 and 100),
 units bigint check(units is null or units>=0),
 orders bigint check(orders is null or orders>=0),
 revenue numeric(14,2) check(revenue is null or revenue>=0),
 match_status text not null check(match_status in ('MATCHED','AMBIGUOUS','UNMATCHED')),
 match_method text check(match_method is null or match_method in ('ASIN','TITLE','TITLE_UNITS')),
 primary key(report_id,row_no)
);
create unique index if not exists amazon_performance_rows_asin_uidx
 on public.commerce_amazon_performance_rows_v1(report_id,external_listing_id) where external_listing_id is not null;
alter table public.commerce_amazon_performance_reports_v1 enable row level security;
alter table public.commerce_amazon_performance_rows_v1 enable row level security;
revoke all on public.commerce_amazon_performance_reports_v1,public.commerce_amazon_performance_rows_v1 from public,anon,authenticated;
grant select,insert,update on public.commerce_amazon_performance_reports_v1 to service_role;
grant select,insert on public.commerce_amazon_performance_rows_v1 to service_role;
grant usage,select on sequence public.commerce_amazon_performance_reports_v1_id_seq to service_role;

create or replace function public.commerce_amazon_performance_import_v1(p_report jsonb,p_rows jsonb)
returns jsonb language plpgsql volatile security invoker set search_path=public
as $fn$
declare
 v_id bigint; v_market bigint; v_start date; v_end date; v_n int;
 rw record; v_ext text; v_lid bigint; v_method text; v_status text; v_cnt int; v_units numeric;
 v_best_d numeric; v_second_d numeric; v_best_ext text; v_best_lid bigint;
 v_units_total numeric:=0; v_rev_total numeric:=0; v_ga_units numeric; v_ga_rev numeric;
 v_used text[]:='{}'; v_matched int:=0; v_amb int:=0; v_un int:=0; v_sess_total bigint:=0; v_sess_matched bigint:=0;
begin
 if jsonb_typeof(p_report)<>'object' or jsonb_typeof(p_rows)<>'array'
    or jsonb_array_length(p_rows) not between 1 and 5000
    or coalesce(p_report->>'sha256','') !~ '^[0-9a-f]{64}$'
    or length(coalesce(p_report->>'filename','')) not between 1 and 220
    or coalesce(p_report->>'start','') !~ '^20\d\d-\d\d-\d\d$'
    or coalesce(p_report->>'end','') !~ '^20\d\d-\d\d-\d\d$'
    or (p_report->>'end')::date < (p_report->>'start')::date
    or ((p_report->>'end')::date-(p_report->>'start')::date)>400
 then raise exception 'Relatório de desempenho da Amazon inválido.'; end if;
 if exists (select 1 from jsonb_array_elements(p_rows) x(v) where jsonb_typeof(x.v)<>'object'
      or (coalesce(x.v->>'asin','')<>'' and (x.v->>'asin') !~ '^[A-Za-z0-9]{10}$')
      or (coalesce(x.v->>'asin','')='' and length(trim(coalesce(x.v->>'title','')))=0)
      or coalesce(x.v->>'sessions','0') !~ '^[0-9]{1,12}$'
      or coalesce(x.v->>'page_views','0') !~ '^[0-9]{1,12}$'
      or coalesce(x.v->>'units','0') !~ '^[0-9]{1,12}$'
      or coalesce(x.v->>'orders','0') !~ '^[0-9]{1,12}$'
      or coalesce(x.v->>'revenue','0') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$'
      or coalesce(x.v->>'buy_box','0') !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$'
      or coalesce(x.v->>'buy_box','0')::numeric>100)
 then raise exception 'Linhas de desempenho da Amazon inválidas.'; end if;
 select id into v_market from public.commerce_marketplaces where code='AMAZON';
 if v_market is null then raise exception 'Marketplace Amazon não encontrado.'; end if;
 v_start:=(p_report->>'start')::date; v_end:=(p_report->>'end')::date; v_n:=jsonb_array_length(p_rows);
 insert into public.commerce_amazon_performance_reports_v1(sha256,filename,period_start,period_end,row_count)
 values (p_report->>'sha256',p_report->>'filename',v_start,v_end,v_n)
 on conflict (sha256) do nothing returning id into v_id;
 if v_id is null then
   select id into v_id from public.commerce_amazon_performance_reports_v1 where sha256=p_report->>'sha256';
   return jsonb_build_object('created',false,'report_id',v_id);
 end if;
 for rw in select t.ord,t.v from jsonb_array_elements(p_rows) with ordinality t(v,ord) order by t.ord loop
   v_ext:=null; v_lid:=null; v_method:=null; v_status:='UNMATCHED'; v_units:=coalesce((rw.v->>'units')::numeric,0);
   if coalesce(rw.v->>'asin','')<>'' then
     select l.id,l.external_listing_id into v_lid,v_ext from public.commerce_listings l
      where l.marketplace_id=v_market and l.external_listing_id=upper(rw.v->>'asin') limit 1;
     if v_ext is not null then v_method:='ASIN'; v_status:='MATCHED'; end if;
   end if;
   if v_ext is null and length(trim(coalesce(rw.v->>'title','')))>0 then
     select count(*) into v_cnt from public.commerce_listings l
      where l.marketplace_id=v_market and lower(trim(l.title))=lower(trim(rw.v->>'title'));
     if v_cnt=1 then
       select l.id,l.external_listing_id into v_lid,v_ext from public.commerce_listings l
        where l.marketplace_id=v_market and lower(trim(l.title))=lower(trim(rw.v->>'title')) limit 1;
       v_method:='TITLE'; v_status:='MATCHED';
     elsif v_cnt>1 then
       with c as (
         select l.id lid,l.external_listing_id ext,
           abs(coalesce((select sum(s.units) from public.commerce_current_sales_listing_daily_v1 s
                          where s.platform_code='AMAZON' and s.external_listing_id=l.external_listing_id
                            and s.sale_date between v_start and v_end),0)-v_units) d
         from public.commerce_listings l
         where l.marketplace_id=v_market and lower(trim(l.title))=lower(trim(rw.v->>'title'))
       ), r as (select c.*,row_number() over (order by c.d,c.ext) rn from c)
       select (select lid from r where rn=1),(select ext from r where rn=1),(select d from r where rn=1),(select d from r where rn=2)
         into v_best_lid,v_best_ext,v_best_d,v_second_d;
       if v_best_d<=greatest(5,0.10*v_units) and v_second_d>greatest(5,0.10*v_units) then
         v_lid:=v_best_lid; v_ext:=v_best_ext; v_method:='TITLE_UNITS'; v_status:='MATCHED';
       else v_status:='AMBIGUOUS'; end if;
     end if;
   end if;
   -- o mesmo anúncio nunca recebe duas linhas do mesmo relatório
   if v_ext is not null and v_ext=any(v_used) then v_ext:=null; v_lid:=null; v_method:=null; v_status:='AMBIGUOUS'; end if;
   if v_ext is not null then v_used:=v_used||v_ext; v_matched:=v_matched+1; v_sess_matched:=v_sess_matched+coalesce((rw.v->>'sessions')::bigint,0);
   elsif v_status='AMBIGUOUS' then v_amb:=v_amb+1; else v_un:=v_un+1; end if;
   v_sess_total:=v_sess_total+coalesce((rw.v->>'sessions')::bigint,0);
   v_units_total:=v_units_total+v_units; v_rev_total:=v_rev_total+coalesce((rw.v->>'revenue')::numeric,0);
   insert into public.commerce_amazon_performance_rows_v1(report_id,row_no,external_listing_id,listing_id,title,sku,sessions,page_views,
     buy_box_pct,units,orders,revenue,match_status,match_method)
   values (v_id,rw.ord::int,v_ext,v_lid,left(rw.v->>'title',300),left(rw.v->>'sku',120),(rw.v->>'sessions')::bigint,(rw.v->>'page_views')::bigint,
     (rw.v->>'buy_box')::numeric,(rw.v->>'units')::bigint,(rw.v->>'orders')::bigint,(rw.v->>'revenue')::numeric,v_status,v_method);
 end loop;
 if v_matched < 0.60*v_n
 then raise exception 'Só % de % linhas casaram com anúncios da Amazon no GA. Confira se o arquivo é o da Análise personalizada por produto (child).',v_matched,v_n; end if;
 -- conferência com as vendas do GA no mesmo período (só informação; a diferença pequena é esperada: o relatório conta pedidos feitos)
 select coalesce(sum(s.units),0),coalesce(sum(s.product_revenue),0) into v_ga_units,v_ga_rev
   from public.commerce_current_sales_listing_daily_v1 s where s.platform_code='AMAZON' and s.sale_date between v_start and v_end;
 update public.commerce_amazon_performance_reports_v1 set matched_count=v_matched,ambiguous_count=v_amb,unmatched_count=v_un where id=v_id;
 return jsonb_build_object('created',true,'report_id',v_id,'rows',v_n,'matched',v_matched,'ambiguous',v_amb,'unmatched',v_un,
   'sessions_total',v_sess_total,'sessions_matched',v_sess_matched,
   'units_total',v_units_total,'revenue_total',round(v_rev_total,2),'ga_units',v_ga_units,'ga_revenue',round(v_ga_rev,2),
   'pending',coalesce((select jsonb_agg(jsonb_build_object('row_no',p.row_no,'title',p.title,'sessions',p.sessions,'units',p.units,'status',p.match_status)
        order by p.sessions desc nulls last,p.row_no)
      from (select * from public.commerce_amazon_performance_rows_v1 where report_id=v_id and match_status<>'MATCHED'
            order by sessions desc nulls last,row_no limit 30) p),'[]'::jsonb));
end $fn$;
revoke all on function public.commerce_amazon_performance_import_v1(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.commerce_amazon_performance_import_v1(jsonb,jsonb) to service_role;

-- Leitura (somente leitura): o relatório escolhido (ou o de período mais recente) e as métricas por ASIN.
-- Só linhas MATCHED entram em "items"; as pendentes aparecem em "pending" e nunca nas métricas.
create or replace function public.commerce_amazon_performance_latest_v1(p_report_id bigint default null)
returns jsonb language sql stable security invoker set search_path=public
as $fn$
with sel as (
  select * from public.commerce_amazon_performance_reports_v1 r
  where p_report_id is null or r.id=p_report_id
  order by r.period_end desc,(r.period_end-r.period_start) desc,r.id desc limit 1
)
select jsonb_build_object(
  'reports',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'filename',r.filename,'start',r.period_start,'end',r.period_end,
      'imported_at',r.imported_at,'rows',r.row_count,'matched',r.matched_count,'ambiguous',r.ambiguous_count,'unmatched',r.unmatched_count)
      order by r.period_end desc,(r.period_end-r.period_start) desc,r.id desc)
    from public.commerce_amazon_performance_reports_v1 r),'[]'::jsonb),
  'selected',(select jsonb_build_object('id',s.id,'filename',s.filename,'start',s.period_start,'end',s.period_end,'imported_at',s.imported_at,
      'rows',s.row_count,'matched',s.matched_count,'ambiguous',s.ambiguous_count,'unmatched',s.unmatched_count,
      'sessions_total',(select coalesce(sum(w.sessions),0) from public.commerce_amazon_performance_rows_v1 w where w.report_id=s.id),
      'sessions_matched',(select coalesce(sum(w.sessions),0) from public.commerce_amazon_performance_rows_v1 w where w.report_id=s.id and w.match_status='MATCHED'))
    from sel s),
  'items',coalesce((select jsonb_object_agg(w.external_listing_id,jsonb_build_object(
      'visits',w.sessions,'page_views',w.page_views,'buy_box_pct',w.buy_box_pct,'units',w.units,'orders',w.orders,'gross',w.revenue,
      'conversion_pct',case when w.sessions>0 then round(w.units::numeric/w.sessions*100,2) end))
    from public.commerce_amazon_performance_rows_v1 w join sel s on s.id=w.report_id
    where w.match_status='MATCHED' and w.external_listing_id is not null),'{}'::jsonb),
  'pending',coalesce((select jsonb_agg(jsonb_build_object('title',p.title,'sessions',p.sessions,'units',p.units,'status',p.match_status)
      order by p.sessions desc nulls last,p.row_no)
    from (select w.* from public.commerce_amazon_performance_rows_v1 w join sel s on s.id=w.report_id
          where w.match_status<>'MATCHED' order by w.sessions desc nulls last,w.row_no limit 30) p),'[]'::jsonb));
$fn$;
revoke all on function public.commerce_amazon_performance_latest_v1(bigint) from public,anon,authenticated;
grant execute on function public.commerce_amazon_performance_latest_v1(bigint) to service_role;
