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

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('Dashboard da Amazon: só 4 rotas aceitam AMAZON; ABC, cohorts, qualidade e relatório não',()=>{
  const r=read('src/ga/commerce-admin-router.js');
  for(const p of ["/sales-dashboard/series'","/sales-dashboard/overview'","/sales-dashboard/monthly'","/sales-dashboard')"]){
    const k=r.indexOf('pathname===BASE_PATH+'+"'"+p.replace(/^\//,'/'));
    assert.ok(k>0,p);
    assert.match(r.slice(k,k+500),/'ML_NOVO','AMAZON'\]/,p);
  }
  for(const p of ["/sales-dashboard/abc'","/sales-dashboard/cohorts'","/sales-dashboard/report-no-sales'","/sales-dashboard/month-series'"]){
    const k=r.indexOf('pathname===BASE_PATH+'+"'"+p);
    assert.ok(k>0,p);
    assert.doesNotMatch(r.slice(k,k+500),/AMAZON/,p);
  }
});
test('Dashboard da Amazon: migração aceita AMAZON sem mudar as outras plataformas',()=>{
  const s=sql('20261201170000_commerce_dashboard_plataforma_amazon_v1.sql');
  for(const f of ['commerce_dashboard_v1','commerce_dashboard_monthly_v1','commerce_dashboard_series_v2','commerce_dashboard_overview_v1'])assert.match(s,new RegExp(f));
  assert.match(s,/''AMAZON''\)'/);
  assert.match(s,/else ''\{\}''::jsonb/);
});
test('tela: Consolidado esconde a Amazon e a Amazon não chama consultas sem suporte',()=>{
  const c=read('src/ga/commerce-dashboard-charts.jsx'),d=read('src/ga/commerce-dashboard.jsx');
  assert.match(c,/platform==='TODAS'\?code!=='AMAZON'/);
  assert.match(d,/const isAz=platform==='AMAZON'/);
  assert.match(d,/!showCreated\|\|isAz/);
  assert.match(d,/!abcFrom\|\|!abcTo\|\|isAz/);
  assert.match(d,/usePlatformQuality\(\{platform,period:qPeriod,ready:Boolean\(data\)\}\)/);
});

test('Visão estratégica da Amazon: cobertura própria, aba só na tela nova, categorias e desempenho fora',()=>{
  const m=sql('20261201190000_commerce_amazon_data_quality_v1.sql');
  assert.match(m,/commerce_amazon_data_quality_v1/);assert.match(m,/'missing_ranges'/);assert.match(m,/pd\.last_imp > d\.d/);
  assert.match(m,/revoke all on function public\.commerce_amazon_data_quality_v1/);
  const st=read('src/ga/commerce-supabase-store.js');
  assert.match(st,/'commerce_amazon_data_quality_v1'/);
  assert.match(st,/platform==='AMAZON'\?Promise\.resolve\(null\):part\('categories'/);
  const l=read('src/ga/commerce-strategic-logic.js');
  assert.match(l,/STRATEGIC_PLATFORMS_ALL/);
  assert.match(read('src/ga/commerce-strategic-new.jsx'),/STRATEGIC_PLATFORMS_ALL\.map/);
});

test('Central de decisões da Amazon: só unidades, sem relatório de desempenho; ID SEM-ANUNCIO não vira anúncio',()=>{
  const m=sql('20261201210000_commerce_amazon_central_decisoes_v1.sql');
  assert.match(m,/commerce_decision_units_v1/);assert.match(m,/commerce_sales_daily_source_v2/);
  assert.match(m,/''ML_NOVO'', ''AMAZON''\)/);assert.match(m,/m\.code = ''AMAZON''/);assert.match(m,/''SEM-ANUNCIO''/);
  assert.match(m,/p_platform not in \(''SHOPEE'', ''AMAZON''\) and b\.platform_code = p_platform/);
  assert.match(m,/commerce_amazon_daily_v1 a/);
  assert.match(m,/trecho % esperado 1x/);
  assert.match(read('src/ga/commerce-decision-logic.js'),/DECISION_PLATFORMS=STRATEGIC_PLATFORMS_ALL/);
  assert.match(read('src/ga/commerce-supabase-store.js'),/if\(!isStrategicViewPlatform\(platform\)\|\|!isDecisionDays\(days\)\)/);
  assert.match(read('src/ga/commerce-admin-router.js'),/'ML_NOVO','AMAZON'\]\.includes\(platform\)\|\|!\[7,30\]\.includes\(days\)/);
});
