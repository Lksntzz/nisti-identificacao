-- GA — cache das vendas diárias (Shopee, ML Novo, ML Antigo). A Amazon NÃO entra: a view dela depende de apelidos de SKU e vínculos de anúncio.
-- commerce_sales_daily_source_v2 é lida em quase todas as telas (cobertura, conciliação, última venda) e recalcula tudo a cada chamada.
-- Regra de segurança: o cache SÓ é usado quando provadamente igual à fonte; caso contrário a função calcula como antes.
--   * Qualquer escrita nas 4 tabelas de origem (statement-level, na MESMA transação da escrita) soma 1 em gen.
--   * O cache só vale se built_gen = gen. Escrita ainda não confirmada nunca é vista por outras transações, e o próprio
--     gravador (que já enxerga gen novo) cai no cálculo ao vivo. Se o cache for refeito durante uma escrita aberta,
--     fica com built_gen antigo e é ignorado até nova atualização.
-- A fonte ao vivo é a definição de produção de 02/12/2026, renomeada sem alterar uma linha do corpo.
alter function public.commerce_sales_daily_source_v2(text,date,date) rename to commerce_sales_daily_source_live_v2;

create table if not exists public.commerce_sales_daily_cache_state_v1 (
  id int primary key check (id = 1), gen bigint not null default 0, built_gen bigint, built_at timestamptz);
insert into public.commerce_sales_daily_cache_state_v1(id) values (1) on conflict do nothing;
create table if not exists public.commerce_sales_daily_cache_v1 (
  platform_code text not null check (platform_code in ('SHOPEE','ML_NOVO','ML_ANTIGO')),
  sale_date date not null, units bigint not null, revenue numeric,
  primary key (platform_code, sale_date));
alter table public.commerce_sales_daily_cache_state_v1 enable row level security;
alter table public.commerce_sales_daily_cache_v1 enable row level security;
revoke all on public.commerce_sales_daily_cache_state_v1, public.commerce_sales_daily_cache_v1 from public, anon, authenticated;
grant select, update on public.commerce_sales_daily_cache_state_v1 to service_role;
grant select, insert, delete on public.commerce_sales_daily_cache_v1 to service_role;

create or replace function public.commerce_sales_daily_cache_bump_v1() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  update public.commerce_sales_daily_cache_state_v1 set gen = gen + 1 where id = 1;
  return null;
end $fn$;
revoke all on function public.commerce_sales_daily_cache_bump_v1() from public, anon, authenticated;

drop trigger if exists commerce_sales_daily_cache_bump_batches on public.commerce_sales_import_batches;
create trigger commerce_sales_daily_cache_bump_batches after insert or update or delete on public.commerce_sales_import_batches
  for each statement execute function public.commerce_sales_daily_cache_bump_v1();
drop trigger if exists commerce_sales_daily_cache_trunc_batches on public.commerce_sales_import_batches;
create trigger commerce_sales_daily_cache_trunc_batches after truncate on public.commerce_sales_import_batches
  for each statement execute function public.commerce_sales_daily_cache_bump_v1();
drop trigger if exists commerce_sales_daily_cache_bump_summary on public.commerce_sales_import_stage_summary;
create trigger commerce_sales_daily_cache_bump_summary after insert or update or delete on public.commerce_sales_import_stage_summary
  for each statement execute function public.commerce_sales_daily_cache_bump_v1();
drop trigger if exists commerce_sales_daily_cache_trunc_summary on public.commerce_sales_import_stage_summary;
create trigger commerce_sales_daily_cache_trunc_summary after truncate on public.commerce_sales_import_stage_summary
  for each statement execute function public.commerce_sales_daily_cache_bump_v1();
drop trigger if exists commerce_sales_daily_cache_bump_listing on public.commerce_sales_listing_daily_v1;
create trigger commerce_sales_daily_cache_bump_listing after insert or update or delete on public.commerce_sales_listing_daily_v1
  for each statement execute function public.commerce_sales_daily_cache_bump_v1();
drop trigger if exists commerce_sales_daily_cache_trunc_listing on public.commerce_sales_listing_daily_v1;
create trigger commerce_sales_daily_cache_trunc_listing after truncate on public.commerce_sales_listing_daily_v1
  for each statement execute function public.commerce_sales_daily_cache_bump_v1();
drop trigger if exists commerce_sales_daily_cache_bump_shopee on public.commerce_shopee_sales_sku_daily_v1;
create trigger commerce_sales_daily_cache_bump_shopee after insert or update or delete on public.commerce_shopee_sales_sku_daily_v1
  for each statement execute function public.commerce_sales_daily_cache_bump_v1();
drop trigger if exists commerce_sales_daily_cache_trunc_shopee on public.commerce_shopee_sales_sku_daily_v1;
create trigger commerce_sales_daily_cache_trunc_shopee after truncate on public.commerce_shopee_sales_sku_daily_v1
  for each statement execute function public.commerce_sales_daily_cache_bump_v1();

-- Mesma assinatura e mesma resposta de antes. Cache válido = lê o cache; senão = cálculo ao vivo.
create or replace function public.commerce_sales_daily_source_v2(p_platform text, p_from date, p_to date)
returns table(sale_date date, units bigint, revenue numeric)
language plpgsql stable set search_path = public as $fn$
begin
  if p_platform in ('SHOPEE','ML_NOVO','ML_ANTIGO') and exists (
       select 1 from public.commerce_sales_daily_cache_state_v1 s where s.id = 1 and s.built_gen is not distinct from s.gen) then
    return query select c.sale_date, c.units, c.revenue from public.commerce_sales_daily_cache_v1 c
      where c.platform_code = p_platform and c.sale_date between p_from and p_to;
  else
    return query select l.sale_date, l.units, l.revenue from public.commerce_sales_daily_source_live_v2(p_platform, p_from, p_to) l;
  end if;
end $fn$;
revoke all on function public.commerce_sales_daily_source_v2(text,date,date) from public, anon, authenticated;
grant execute on function public.commerce_sales_daily_source_v2(text,date,date) to service_role;

-- Refaz o cache. Lê gen ANTES de recalcular: se algo for gravado no meio, built_gen fica velho e o cache é ignorado (seguro).
create or replace function public.commerce_sales_daily_cache_refresh_v1() returns jsonb
language plpgsql volatile set search_path = public as $fn$
declare g bigint; n bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('commerce_sales_daily_cache_refresh', 2026));
  select s.gen into g from public.commerce_sales_daily_cache_state_v1 s where s.id = 1;
  delete from public.commerce_sales_daily_cache_v1;
  insert into public.commerce_sales_daily_cache_v1(platform_code, sale_date, units, revenue)
  select p.code, x.sale_date, x.units, x.revenue
  from (values ('SHOPEE'), ('ML_NOVO'), ('ML_ANTIGO')) p(code),
       lateral public.commerce_sales_daily_source_live_v2(p.code, date '1900-01-01', date '2999-12-31') x;
  get diagnostics n = row_count;
  update public.commerce_sales_daily_cache_state_v1 set built_gen = g, built_at = now() where id = 1;
  return jsonb_build_object('gen', g, 'rows', n, 'built_at', now());
end $fn$;
revoke all on function public.commerce_sales_daily_cache_refresh_v1() from public, anon, authenticated;
grant execute on function public.commerce_sales_daily_cache_refresh_v1() to service_role;
