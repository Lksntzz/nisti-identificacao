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
test('Dashboard da Amazon: rotas que aceitam AMAZON (inclui cohorts, só para a coluna Criado em); e relatório sem vendas; só o mês a mês fica sem a Amazon',()=>{
  const r=read('src/ga/commerce-admin-router.js');
  for(const p of ["/sales-dashboard/series'","/sales-dashboard/overview'","/sales-dashboard/monthly'","/sales-dashboard')","/sales-dashboard/abc'"]){
    const k=r.indexOf('pathname===BASE_PATH+'+"'"+p.replace(/^\//,'/'));
    assert.ok(k>0,p);
    assert.match(r.slice(k,k+500),/'ML_NOVO','AMAZON'\]/,p);
  }
  {
    const k=r.indexOf("pathname===BASE_PATH+'/sales-dashboard/cohorts')");
    assert.ok(k>0,'cohorts');
    assert.match(r.slice(k,k+500),/'ML_NOVO','AMAZON'\]/,'cohorts');
  }
  {
    const k=r.indexOf("pathname===BASE_PATH+'/sales-dashboard/report-no-sales'");
    assert.ok(k>0,'report-no-sales');
    assert.match(r.slice(k,k+500),/'ML_NOVO','AMAZON'\]/,'report-no-sales');
  }
  {
    const k=r.indexOf("pathname===BASE_PATH+'/sales-dashboard/month-series'");
    assert.ok(k>0,'month-series');
    assert.doesNotMatch(r.slice(k,k+500),/AMAZON/,'month-series');
  }
});
test('Dashboard da Amazon: migração aceita AMAZON sem mudar as outras plataformas',()=>{
  const s=sql('20261201170000_commerce_dashboard_plataforma_amazon_v1.sql');
  for(const f of ['commerce_dashboard_v1','commerce_dashboard_monthly_v1','commerce_dashboard_series_v2','commerce_dashboard_overview_v1'])assert.match(s,new RegExp(f));
  assert.match(s,/''AMAZON''\)'/);
  assert.match(s,/else ''\{\}''::jsonb/);
});
test('tela: Consolidado inclui a Amazon e a Amazon não chama consultas sem suporte',()=>{
  const c=read('src/ga/commerce-dashboard-charts.jsx'),d=read('src/ga/commerce-dashboard.jsx');
  assert.match(c,/platform==='TODAS'\|\|platform===code/);
  assert.doesNotMatch(c,/code!=='AMAZON'/);
  assert.match(d,/data-notice="CONSOLIDADO_AMAZON"/);
  assert.match(d,/const isAz=platform==='AMAZON'/);
  assert.doesNotMatch(d,/!showCreated\|\|isAz/);
  assert.match(d,/if\(tab!=='best'\|\|!showCreated\)return;/);
  assert.match(d,/!abcFrom\|\|!abcTo\)return undefined/);
  assert.match(d,/t\[0\]!=='cohorts'/);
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

test('Curva ABC da Amazon: Consolidado segue sem Amazon, aceita AMAZON nas 3 funções e nas rotas',()=>{
  const m=sql('20261201230000_commerce_amazon_curva_abc_v1.sql');
  for(const f of ['commerce_dashboard_abc_v2','commerce_abc_units_monthly_v1','commerce_abc_names_v1'])assert.match(m,new RegExp(f));
  assert.match(m,/prm\.plat=''TODAS'' and v\.platform_code<>''AMAZON''/);
  assert.match(m,/trecho % esperado 1x/);
  const r=read('src/ga/commerce-admin-router.js');
  assert.match(r,/'ML_NOVO','AMAZON'\]\.includes\(platform\)\|\|!dateOk\(start\)/);
  assert.match(r,/'ML_NOVO','AMAZON'\]\.includes\(platform\)\|\|!\['7d','30d','mensal','anual'\]/);
  assert.match(read('src/ga/commerce-abc-logic.js'),/ABC_PLATFORMS=Object\.freeze\(\['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'\]\)/);
  assert.match(read('src/ga/commerce-abc-evolution.jsx'),/id:'AMAZON',label:'Amazon'/);
});
