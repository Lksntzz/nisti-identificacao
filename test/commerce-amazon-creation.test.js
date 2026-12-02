import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const mig = read('supabase/migrations/20261202100000_commerce_creation_amazon_v1.sql');

test('migração: tabela de datas aceita AMAZON e "Cadastros por mês" aceita o filtro AMAZON', () => {
  assert.match(mig, /check \(platform in \('SHOPEE','ML','AMAZON'\)\)/);
  assert.match(mig, /in \('SHOPEE','ML','AMAZON'\) then upper\(p_platform\)/);
});

test('migração: "Todas as plataformas" continua sem a Amazon (como a Curva ABC)', () => {
  assert.match(mig, /\(p\.plat='TODAS' and c\.platform<>'AMAZON'\) or c\.platform=p\.plat/);
});

test('migração: só estrutura, sem dados de negócio nem apagar dados; grants só service_role', () => {
  assert.doesNotMatch(mig, /insert into|delete from|truncate|drop table/i);
  assert.match(mig, /revoke all on function public\.commerce_listing_cohorts_v4\(text,text\) from public,anon,authenticated/);
  assert.match(mig, /grant execute on function public\.commerce_listing_cohorts_v4\(text,text\) to service_role/);
});

test('servidor: a rota e o store de cadastros por mês aceitam AMAZON', () => {
  const store = read('src/ga/commerce-supabase-store.js');
  const router = read('src/ga/commerce-admin-router.js');
  assert.match(store, /\['SHOPEE','ML','AMAZON'\]\.includes\(platform\)\?platform:'TODAS'/);
  assert.match(router, /\['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'\]\.includes\(platform\)\)\s*\n?\s*return json\(\{error:'Filtro do dashboard inválido\./);
});

test('Dashboard: a coluna "Criado em" também é buscada para a Amazon', () => {
  const dash = read('src/ga/commerce-dashboard.jsx');
  assert.doesNotMatch(dash, /if\(tab!=='best'\|\|!showCreated\|\|isAz\)return;/);
  assert.match(dash, /if\(tab!=='best'\|\|!showCreated\)return;/);
});
