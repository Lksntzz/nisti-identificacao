import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('migração: fechada a anon/authenticated, só service_role executa, nunca altera vendas ou anúncios', () => {
  const m = read('supabase/migrations/20261202190000_commerce_amazon_performance_v1.sql');
  assert.match(m, /revoke all on function public\.commerce_amazon_performance_import_v1/);
  assert.match(m, /grant execute on function public\.commerce_amazon_performance_import_v1\(jsonb, ?jsonb\) to service_role/);
  assert.match(m, /grant execute on function public\.commerce_amazon_performance_latest_v1\(bigint\) to service_role/);
  assert.match(m, /enable row level security/i);
  assert.doesNotMatch(m, /\b(delete from|drop table|truncate)\b/i);
  assert.doesNotMatch(m, /\bupdate public\.commerce_(listings|products|current_sales)/i);
});

test('rotas, loja, importação e dashboard ligados', () => {
  const router = read('src/ga/commerce-admin-router.js');
  assert.ok(router.includes('/amazon/performance/reports') && router.includes('/amazon/performance/latest'));
  assert.ok(read('src/ga/commerce-supabase-store.js').includes('commerce_amazon_performance_import_v1'));
  assert.ok(read('src/ga/commerce-performance-import.jsx').includes('CommerceAmazonPerformanceImport'));
  assert.ok(read('src/ga/commerce-dashboard.jsx').includes('/amazon/performance/latest'));
  assert.doesNotMatch(read('src/ga/commerce-dashboard.jsx'), /desempenho \(visitas e conversão\) ainda não existem/);
});

test('sugestão de período: função só leitura, fechada ao público, rota e tela ligadas', () => {
  const m = read('supabase/migrations/20261202200000_commerce_amazon_performance_suggest_period_v1.sql');
  assert.match(m, /revoke all on function public\.commerce_amazon_performance_suggest_period_v1/);
  assert.match(m, /grant execute on function public\.commerce_amazon_performance_suggest_period_v1\(bigint,numeric,date\) to service_role/);
  assert.doesNotMatch(m, /\b(insert into|update public|delete from|drop |truncate)\b/i);
  assert.ok(read('src/ga/commerce-admin-router.js').includes('/amazon/performance/suggest-period'));
  assert.ok(read('src/ga/commerce-amazon-performance-import.jsx').includes('suggest-period'));
});
