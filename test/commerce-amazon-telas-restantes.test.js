import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const mig = read('supabase/migrations/20261202170000_commerce_amazon_telas_restantes_v1.sql');

test('migração: sem vendas, diagnóstico e grupos de problemas incluem a Amazon, com conferência', () => {
  for (const fn of ['commerce_sales_report_no_sales_v1', 'commerce_platform_diagnosis_v1', 'commerce_problem_groups_v1']) assert.ok(mig.includes(fn), fn);
  assert.match(mig, /raise exception 'AMAZON_TELAS/);
  assert.match(mig, /when mk\.code='AMAZON' then 'AMAZON'/);
  assert.match(mig, /m\.code<>'AMAZON'\$q\$,\$q\$where l\.listing_status='ACTIVE'\$q\$/);
});

test('migração: sem apagar nada e sem tocar em performance, categorias ou anual', () => {
  assert.doesNotMatch(mig, /delete from|truncate|drop table|insert into/i);
  assert.doesNotMatch(mig, /commerce_categories|commerce_annual|commerce_shopee_performance|why_stopped/);
});

test('servidor: relatório sem vendas aceita AMAZON na rota e no store', () => {
  assert.match(read('src/ga/commerce-admin-router.js'), /\['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'\]\.includes\(platform\)\|\|!\[7,30,60,90\]\.includes\(days\)/);
  assert.match(read('src/ga/commerce-supabase-store.js'), /p_platform:\['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'\]\.includes\(platform\)\?platform:'TODAS',\s*\n\s*p_days:\[7,30,60,90\]/);
});

test('tela: Atenção, relatório, resumo e problemas conhecem a Amazon', () => {
  const dash = read('src/ga/commerce-dashboard.jsx');
  assert.match(dash, /const problemDays=\[30,60,90\]\.includes\(days\)&&!month\?days:null;/);
  assert.match(dash, /mode==='overview'&&<button type="button" className="ndb-help-btn"/);
  assert.match(read('src/ga/commerce-dashboard-problems.jsx'), /PLATS\.filter\(p=>platform==='TODAS'\|\|platform===p\[0\]\)/);
  assert.match(read('src/ga/commerce-problems-logic.js'), /AMAZON:'Amazon'/);
  assert.match(read('src/ga/commerce-sales-report-logic.js'), /PLATFORM_ORDER=\['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'\]/);
});
