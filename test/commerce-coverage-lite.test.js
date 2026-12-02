import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const store=read('src/ga/commerce-supabase-store.js');
const abc=read('src/ga/commerce-abc-store.js');
const sql=read('supabase/migrations/20261202120000_commerce_data_quality_cover_v1.sql');

test('GA-018 leve: Visão estratégica, Central de decisões e Evolução ABC leem a cobertura leve; Dashboard e Qualidade seguem na completa',()=>{
  assert.equal(store.split('quality:commerceCoverage').length-1,2,'Estratégica e Decisões');
  assert.match(abc,/quality:commerceCoverage/);
  assert.doesNotMatch(abc,/quality:commerceDataQuality/);
  const router=read('src/ga/commerce-admin-router.js');
  assert.match(router,/commerceDataQuality\(env,\{platform,start:start\|\|null,end:end\|\|null,detail\}\)/,'a tela Qualidade dos dados continua na GA-018 completa');
});
test('GA-018 leve: Amazon usa a cobertura própria; as outras chamam a função leve com os mesmos parâmetros',()=>{
  const fn=store.slice(store.indexOf('export async function commerceCoverage'),store.indexOf('export async function commerceSalesImportHistory'));
  assert.match(fn,/AMAZON'\)return commerceDataQuality\(env,filters\)/);
  assert.match(fn,/'commerce_data_quality_cover_v1',\{\s*p_platform:cleanText\(filters\.platform\),\s*p_start:filters\.start\|\|null,\s*p_end:filters\.end\|\|null\s*\}/);
  assert.doesNotMatch(fn,/p_detail/);
});
test('GA-018 leve: função SQL nova _v1, só service_role, e não redefine a GA-018 antiga',()=>{
  const code=sql.replace(/--.*$/gm,'');
  assert.match(code,/create or replace function public\.commerce_data_quality_cover_v1\(/);
  assert.match(code,/revoke all on function public\.commerce_data_quality_cover_v1\(text, date, date\) from public, anon, authenticated/);
  assert.match(code,/grant execute on function public\.commerce_data_quality_cover_v1\(text, date, date\) to service_role/);
  assert.doesNotMatch(code,/function public\.commerce_data_quality_v1\b/);
  for(const k of ['requested_days','complete_days','partial_days','days_with_records_unverified','days_without_information','missing_ranges','last_sale_day','last_import_at'])assert.ok(code.includes("'"+k+"'"),k);
});
