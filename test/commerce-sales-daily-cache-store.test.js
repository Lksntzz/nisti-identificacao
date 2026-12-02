import test from 'node:test';
import assert from 'node:assert/strict';
import { commerceCommitSalesImport, commerceRefreshSalesDailyCache } from '../src/ga/commerce-supabase-store.js';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
async function withFetch(handler, fn) {
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url) => { const name = decodeURIComponent(String(url).split('/rpc/')[1]); calls.push(name); return handler(name); };
  const err = console.error; console.error = () => {};
  try { return await fn(calls); } finally { globalThis.fetch = real; console.error = err; }
}

test('importação confirmada atualiza o cache das vendas diárias depois do commit', async () => {
  await withFetch((n) => (n === 'commerce_commit_sales_import_v2' ? reply({ status: 'COMMITTED' }) : reply({})), async (calls) => {
    const r = await commerceCommitSalesImport(ENV, 7);
    assert.equal(r.status, 'COMMITTED');
    assert.ok(calls.includes('commerce_sales_daily_cache_refresh_v1'));
    assert.ok(calls.indexOf('commerce_sales_daily_cache_refresh_v1') > calls.indexOf('commerce_commit_sales_import_v2'));
  });
});

test('importação que não confirmou (aguardando partes) não mexe no cache', async () => {
  await withFetch((n) => reply({ status: 'WAITING_PARTS' }), async (calls) => {
    await commerceCommitSalesImport(ENV, 7);
    assert.ok(!calls.includes('commerce_sales_daily_cache_refresh_v1'));
  });
});

test('falha ao atualizar o cache nunca derruba nem desfaz a importação', async () => {
  await withFetch((n) => (n === 'commerce_sales_daily_cache_refresh_v1' ? reply({ message: 'boom' }, 500) : reply({ status: 'COMMITTED' })), async () => {
    const r = await commerceCommitSalesImport(ENV, 7);
    assert.equal(r.status, 'COMMITTED');
    assert.equal(await commerceRefreshSalesDailyCache(ENV), null);
  });
});

import { readFileSync } from 'node:fs';
test('migração do cache: fechada ao público, gatilhos nas 4 tabelas de origem, sem apagar vendas', () => {
  const m = readFileSync(new URL('../supabase/migrations/20261202210000_commerce_sales_daily_cache_v1.sql', import.meta.url), 'utf8');
  for (const t of ['commerce_sales_import_batches', 'commerce_sales_import_stage_summary', 'commerce_sales_listing_daily_v1', 'commerce_shopee_sales_sku_daily_v1'])
    assert.match(m, new RegExp('after insert or update or delete on public\\.' + t));
  assert.match(m, /revoke all on function public\.commerce_sales_daily_source_v2\(text,date,date\) from public, anon, authenticated/);
  assert.match(m, /grant execute on function public\.commerce_sales_daily_cache_refresh_v1\(\) to service_role/);
  assert.doesNotMatch(m, /(delete from|truncate|drop table) public\.commerce_(sales_rows|sales_import|shopee_sales|sales_listing)/i);
});
