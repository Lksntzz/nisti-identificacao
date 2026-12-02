import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mig = readFileSync(new URL('../supabase/migrations/20261202130000_commerce_amazon_no_consolidado_v1.sql', import.meta.url), 'utf8');

test('migração: consolidado deixa de excluir a Amazon nas 4 funções do dashboard', () => {
  for (const fn of ['commerce_dashboard_series_v2', 'commerce_dashboard_monthly_v1', 'commerce_dashboard_overview_v1', 'commerce_dashboard_v1']) assert.ok(mig.includes(fn), fn);
  assert.match(mig, /t1 constant text := '\(p\.plat=''TODAS'' or v\.platform_code=p\.plat\)'/);
  assert.match(mig, /t2 constant text := '\(p\.plat=''TODAS'' or '/);
});

test('migração: séries e mensal devolvem os campos da Amazon também no consolidado', () => {
  assert.match(mig, /in \(''AMAZON'',''TODAS''\) then jsonb_build_object\(/);
});

test('migração: cada troca é conferida e a migração falha se o trecho esperado não existir', () => {
  assert.equal((mig.match(/raise exception 'AMAZON_CONSOLIDADO/g) || []).length >= 4, true);
});

test('migração: não toca em ABC nem em dados (passo 2) e não apaga nada', () => {
  assert.doesNotMatch(mig, /delete from|truncate|drop table|insert into/i);
  assert.doesNotMatch(mig, /array\[[^\]]*commerce_dashboard_abc_v2/);
});

test('tela: o consolidado mostra a Amazon e avisa sobre o histórico curto', () => {
  const c = readFileSync(new URL('../src/ga/commerce-dashboard-charts.jsx', import.meta.url), 'utf8');
  const d = readFileSync(new URL('../src/ga/commerce-dashboard.jsx', import.meta.url), 'utf8');
  assert.match(c, /const visible=\(platform,code\)=>platform==='TODAS'\|\|platform===code;/);
  assert.match(d, /platform==='TODAS'&&<p className="ndb-notice is-sem" role="note" data-notice="CONSOLIDADO_AMAZON"/);
});
