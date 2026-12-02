import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261202220000_commerce_current_sales_listing_daily_speed_v1.sql', import.meta.url), 'utf8');

test('view de vendas atuais: anti-join olha lista de dias distintos, não native_rows inteira', () => {
  assert.match(sql, /native_shopee_days AS \(\s*SELECT DISTINCT sale_date FROM native_rows WHERE platform_code = 'SHOPEE'::text/);
  assert.match(sql, /FROM native_shopee_days n\s+WHERE n\.sale_date = s\.sale_date/);
  assert.doesNotMatch(sql, /FROM native_rows n\b/);
});

test('view de vendas atuais: mantém as 3 fontes e as 7 colunas na mesma ordem; não troca de nome nem apaga dados', () => {
  assert.match(sql, /create or replace view public\.commerce_current_sales_listing_daily_v1/);
  assert.equal((sql.match(/UNION ALL/g) || []).length, 2);
  assert.match(sql, /FROM commerce_amazon_daily_v1 a/);
  const cols = ['platform_code', 'sale_date', 'external_listing_id', 'sku_norm', 'units', 'orders_with_item', 'product_revenue'];
  for (const c of cols) assert.ok(sql.includes('native_rows.' + c));
  assert.doesNotMatch(sql, /\b(drop|delete|truncate)\b/i);
});
