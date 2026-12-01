import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const sql=f=>readFileSync(new URL('../supabase/migrations/'+f,import.meta.url),'utf8');

test('a view compartilhada ganha só um bloco AMAZON e a view auxiliar não é pública',()=>{
  const s=sql('20261201150000_commerce_amazon_na_visao_compartilhada_v1.sql');
  assert.match(s,/create or replace view public\.commerce_current_sales_listing_daily_v1/);
  assert.match(s,/FROM commerce_amazon_daily_v1 a/);
  assert.match(s,/revoke all on public\.commerce_amazon_daily_v1 from public, anon, authenticated/);
  assert.match(s,/btrim\(a\.sku\) <> ''/);
});

test('Consolidado continua sem Amazon nas funções ainda não ligadas',()=>{
  const s=sql('20261201153000_commerce_consolidado_sem_amazon_v1.sql');
  for(const f of ['commerce_dashboard_overview_v1','commerce_dashboard_v1','commerce_platform_diagnosis_v1'])assert.match(s,new RegExp(f));
  assert.match(s,/v\.platform_code<>''AMAZON''/);
  assert.match(s,/platform_code<>''AMAZON'' group by 1/);
});
