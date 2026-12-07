-- Desfaz a GA-035: volta a função da GA-031 (sem 'seen') e remove a marcação.
drop function if exists public.commerce_change_seen_v1();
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
revoke all on function public.commerce_change_snapshot_v1(text,int,jsonb) from public, anon, authenticated;
grant execute on function public.commerce_change_snapshot_v1(text,int,jsonb) to service_role;
alter table public.commerce_change_snapshots_v1 drop column if exists seen_at;
