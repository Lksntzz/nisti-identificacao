-- GA-031 — "o que mudou desde a última importação" do Diagnóstico de anúncios.
-- Guarda uma foto compacta (anúncio -> unidades e grupo) por janela (30/60/90 dias) e por importação de vendas,
-- e devolve a foto da importação anterior para o Worker comparar. Só leitura das vendas; grava apenas esta tabela.
-- Retenção: as 10 importações mais recentes por escopo e janela (cada foto tem ~20 kB).

create table if not exists public.commerce_change_snapshots_v1 (
  id bigint generated always as identity primary key,
  scope text not null default 'ads_actions' check (scope in ('ads_actions')),
  days int not null check (days in (30,60,90)),
  import_key text not null check (length(import_key) between 8 and 64),
  import_at timestamptz,
  taken_at timestamptz not null default now(),
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  unique (scope, days, import_key)
);
alter table public.commerce_change_snapshots_v1 enable row level security;
revoke all on public.commerce_change_snapshots_v1 from public, anon, authenticated;

-- Marcador da última importação de vendas confirmada (Shopee/ML + Amazon). Muda só quando entra importação nova.
create or replace function public.commerce_import_marker_v1()
returns jsonb language sql stable set search_path to 'public' as $$
  with a as (select max(committed_at) at, count(*) n from public.commerce_sales_import_batches where status='COMMITTED'),
       z as (select max(finished_at) at, count(*) n from public.commerce_amazon_sales_imports_v1 where finished_at is not null)
  select jsonb_build_object(
    'key', md5(coalesce(a.at::text,'')||':'||a.n||'|'||coalesce(z.at::text,'')||':'||z.n),
    'at', greatest(a.at, z.at))
  from a, z;
$$;

-- Grava a foto atual (uma vez por importação) e devolve a da importação anterior, se houver.
create or replace function public.commerce_change_snapshot_v1(p_scope text, p_days int, p_payload jsonb)
returns jsonb language plpgsql volatile set search_path to 'public' as $$
declare m jsonb; k text; at_ timestamptz; n int := 0; prev record; out jsonb;
begin
  if p_scope is distinct from 'ads_actions' or p_days not in (30,60,90) or jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'ARGUMENTO_INVALIDO';
  end if;
  m := public.commerce_import_marker_v1();
  k := m->>'key'; at_ := nullif(m->>'at','')::timestamptz;
  insert into public.commerce_change_snapshots_v1(scope, days, import_key, import_at, payload)
  values (p_scope, p_days, k, at_, p_payload)
  on conflict (scope, days, import_key) do nothing;
  get diagnostics n = row_count;
  delete from public.commerce_change_snapshots_v1 s
   where s.scope=p_scope and s.days=p_days
     and s.id not in (select id from public.commerce_change_snapshots_v1 x
                       where x.scope=p_scope and x.days=p_days order by x.import_at desc nulls last, x.id desc limit 10);
  select s.import_key, s.import_at, s.taken_at, s.payload into prev
    from public.commerce_change_snapshots_v1 s
   where s.scope=p_scope and s.days=p_days and s.import_key<>k
   order by s.import_at desc nulls last, s.id desc limit 1;
  out := jsonb_build_object('import_key', k, 'import_at', at_, 'saved', n>0, 'previous',
    case when prev.import_key is null then null
         else jsonb_build_object('import_key', prev.import_key, 'import_at', prev.import_at, 'taken_at', prev.taken_at, 'payload', prev.payload) end);
  return out;
end $$;

revoke all on function public.commerce_import_marker_v1() from public, anon, authenticated;
grant execute on function public.commerce_import_marker_v1() to service_role;
revoke all on function public.commerce_change_snapshot_v1(text,int,jsonb) from public, anon, authenticated;
grant execute on function public.commerce_change_snapshot_v1(text,int,jsonb) to service_role;
