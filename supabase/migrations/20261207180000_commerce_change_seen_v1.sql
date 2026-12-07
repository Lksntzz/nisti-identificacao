-- GA-035 — chip "Atualização" do Anúncios: o que mudou na última importação de vendas fica visível até alguém marcar como visto.
-- Só acrescenta a coluna seen_at, o campo 'seen' na resposta de commerce_change_snapshot_v1 e a função commerce_change_seen_v1.
alter table public.commerce_change_snapshots_v1 add column if not exists seen_at timestamptz;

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
  out := jsonb_build_object('import_key', k, 'import_at', at_, 'saved', n>0,
    'seen', exists(select 1 from public.commerce_change_snapshots_v1 z where z.scope=p_scope and z.import_key=k and z.seen_at is not null), 'previous',
    case when prev.import_key is null then null
         else jsonb_build_object('import_key', prev.import_key, 'import_at', prev.import_at, 'taken_at', prev.taken_at, 'payload', prev.payload) end);
  return out;
end $$;

-- Marca como visto a importação de vendas atual (todas as janelas 30/60/90). Idempotente.
create or replace function public.commerce_change_seen_v1()
returns jsonb language plpgsql volatile set search_path to 'public' as $$
declare k text; n int;
begin
  k := public.commerce_import_marker_v1()->>'key';
  update public.commerce_change_snapshots_v1 set seen_at=now() where scope='ads_actions' and import_key=k and seen_at is null;
  get diagnostics n = row_count;
  return jsonb_build_object('import_key', k, 'marked', n);
end $$;

revoke all on function public.commerce_change_snapshot_v1(text,int,jsonb) from public, anon, authenticated;
grant execute on function public.commerce_change_snapshot_v1(text,int,jsonb) to service_role;
revoke all on function public.commerce_change_seen_v1() from public, anon, authenticated;
grant execute on function public.commerce_change_seen_v1() to service_role;
