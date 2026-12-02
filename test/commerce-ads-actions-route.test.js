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
