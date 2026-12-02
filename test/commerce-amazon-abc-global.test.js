import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const mig = read('supabase/migrations/20261202150000_commerce_amazon_abc_global_v1.sql');

test('migração: a ABC global deixa de excluir a Amazon, com conferência do trecho', () => {
  assert.match(mig, /commerce_dashboard_abc_v2/);
  assert.match(mig, /t1 constant text := '\(prm\.plat=''TODAS'' or v\.platform_code=prm\.plat\)'/);
  assert.match(mig, /raise exception 'AMAZON_ABC_GLOBAL/);
});

test('migração: só a ABC global muda; sem apagar nada e sem mexer nas funções por plataforma', () => {
  assert.doesNotMatch(mig, /delete from|truncate|drop table|insert into/i);
  assert.doesNotMatch(mig, /proname='commerce_abc_units_monthly_v1'|proname='commerce_decision_units_v1'/);
});

test('tela: o card ABC do consolidado tem a aba Amazon', () => {
  const d = read('src/ga/commerce-dashboard.jsx');
  assert.match(d, /\['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'\]\.map\(v=><button key=\{v\}/);
});
