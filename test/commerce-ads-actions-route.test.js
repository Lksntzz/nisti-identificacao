import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isCacheableViewPath } from '../src/ga/commerce-read-cache.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const store = read('src/ga/commerce-supabase-store.js');
const router = read('src/ga/commerce-admin-router.js');

test('store: commerceAdsActions chama commerce_ads_actions_v1 com p_days (padrão 30)', () => {
  assert.match(store, /export async function commerceAdsActions\(/);
  assert.match(store, /'commerce_ads_actions_v1',\{p_days:/);
});

test('router: /ads-actions só aceita 30, 60 ou 90 e chama commerceAdsActions', () => {
  assert.match(router, /BASE_PATH\+'\/ads-actions'/);
  assert.match(router, /commerceAdsActions\(env,\{days\}\)/);
  assert.match(router, /Filtro inválido\. Escolha 30, 60 ou 90 dias\./);
});

test('cache de borda: /ads-actions é leitura cacheável (só GET)', () => {
  assert.equal(isCacheableViewPath('GET', '/api/admin/commerce/ads-actions', '/api/admin/commerce'), true);
  assert.equal(isCacheableViewPath('POST', '/api/admin/commerce/ads-actions', '/api/admin/commerce'), false);
});

test('GA-019: rota /ads-actions/ml-funnel valida o id e usa a função SQL só de leitura', () => {
  const router = readFileSync(new URL('../src/ga/commerce-admin-router.js', import.meta.url), 'utf8');
  const store = readFileSync(new URL('../src/ga/commerce-supabase-store.js', import.meta.url), 'utf8');
  const sql = readFileSync(new URL('../supabase/migrations/20261204130000_commerce_ml_listing_funnel_v1.sql', import.meta.url), 'utf8');
  assert.match(router, /\/ads-actions\/ml-funnel/);
  assert.match(router, /Anúncio inválido/);
  assert.match(store, /commerce_ml_listing_funnel_v1/);
  assert.match(sql, /stable/);
  assert.match(sql, /revoke all on function public\.commerce_ml_listing_funnel_v1\(text\) from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.commerce_ml_listing_funnel_v1\(text\) to service_role/);
});

test('GA-022: rota /ads-actions/variation-months valida o id; SQL só de leitura com revoke/grant', () => {
  const router = readFileSync(new URL('../src/ga/commerce-admin-router.js', import.meta.url), 'utf8');
  const store = readFileSync(new URL('../src/ga/commerce-supabase-store.js', import.meta.url), 'utf8');
  const sql = readFileSync(new URL('../supabase/migrations/20261204170000_commerce_shopee_variation_months_v1.sql', import.meta.url), 'utf8');
  assert.match(router, /\/ads-actions\/variation-months/); assert.match(store, /commerce_shopee_variation_months_v1/);
  assert.match(sql, /stable/); assert.match(sql, /revoke all on function public\.commerce_shopee_variation_months_v1\(text\) from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.commerce_shopee_variation_months_v1\(text\) to service_role/);
});
