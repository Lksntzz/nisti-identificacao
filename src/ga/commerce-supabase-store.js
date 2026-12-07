import { commerceRpc as supabaseRpc } from './commerce-rpc.js';
import { supabaseRpc as directSupabaseRpc } from '../core/supabase-read-store.js';
import { makeLimiter, MAX_PARALLEL_DB } from './commerce-concurrency.js';
import { coverageProven, coverageUnprovenCause } from './commerce-platform-scope-logic.js';
import { isStrategicViewPlatform, STRATEGIC_DAYS, strategicPeriods, buildStrategicView } from './commerce-strategic-logic.js';
import { isDecisionDays, buildDecisionCenter, analysisWindow, sumDailySource, PROBE_MAX_DAYS } from './commerce-decision-logic.js';

function cleanText(value) {
  const text = String(value ?? '').trim();
  return text || null;
}

function cleanId(value) {
  const number = Number(value || 0);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function cleanPageSize(value, fallback = 50) {
  const number = Number(value || fallback);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(1, Math.min(100, Math.trunc(number)));
}

function cleanOffset(value) {
  const number = Number(value || 0);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.trunc(number));
}



// Resultados pesados ficam guardados no banco (commerce_read_cache_v1) e só são refeitos quando há importação nova,
// mudança de dia ou depois de 6 h. Se a função de cache não existir (404), usa a consulta direta de sempre.
async function cachedRpc(env,fn,args,options){
  try{return await supabaseRpc(env,'commerce_cached_read_v1',{p_fn:fn,p_args:args},options);}
  catch(error){
    if(error&&error.status===404)return supabaseRpc(env,fn,args,options);
    throw error;
  }
}

export async function commerceSalesDashboard(env, filters = {}) {
  const limit = Math.max(1, Math.min(250, Number(filters.limit || 100) || 100));
  const offset = cleanOffset(filters.offset);
  const result = await supabaseRpc(env, 'commerce_sales_dashboard_v1', {
    p_platform: cleanText(filters.platform) || 'TODAS',
    p_period_start: cleanText(filters.periodStart),
    p_period_end: cleanText(filters.periodEnd),
    p_sku: cleanText(filters.sku),
    p_status: cleanText(filters.status) || 'TODOS',
    p_limit: limit,
    p_offset: offset
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

// Ranking ABC uses imported sales only; does not attribute SKU-level sales to individual ads.
// Time-window sales insights require daily coverage. Missing data is never shown as zero sales.
// Shopee SKU aliases remain auditable and reversible. Only the 26->27
// year swap for PB/PLAN/AGMT with identical remaining SKU is automatic.
// Neither path modifies product or Scanner SKUs or raw sale rows.
async function refreshShopeeYearAliases(env) {
  try {
    return await supabaseRpc(env,'commerce_shopee_auto_link_year26_v1',{},
      {timeoutMs:15000});
  } catch (error) {
    // A completed import must never be reported as failed by a later,
    // independently repeatable sales-SKU reconciliation step.
    console.error('[Commerce] Não foi possível atualizar os vínculos anuais Shopee.',
      String(error?.message||error));
    return null;
  }
}
// Relatório somente de leitura: vendeu na Shopee, mas o SKU da venda
// não possui anúncio/variação ativa exclusivamente comprovados.
export async function commerceShopeeUnlinkedSales(env, filters = {}) {
  const days=[0,7,30,60,90].includes(Number(filters.days))?Number(filters.days):30;
  const data=await supabaseRpc(env,'commerce_shopee_unlinked_sales_v1',{
    p_days:days,p_month:days===0?cleanText(filters.month):null,
    p_search:cleanText(filters.search),
    p_limit:cleanPageSize(filters.limit,20),
    p_offset:cleanOffset(filters.offset)
  },{timeoutMs:9000});
  return data && typeof data==='object' && !Array.isArray(data)
    ?data:{items:[],total:0,units:0,revenue:0};
}

export async function commerceShopeeSkuReconciliationQueue(env, filters = {}) {
  const value = await supabaseRpc(env,'commerce_shopee_sku_reconciliation_queue_v1',{
    p_search:cleanText(filters.search),
    p_state:['PENDING','APPROVED','REVIEWED'].includes(filters.state)?filters.state:'PENDING',
    p_limit:cleanPageSize(filters.limit,20),
    p_offset:cleanOffset(filters.offset)
  });
  return value && typeof value==='object' && !Array.isArray(value)
    ?value:{items:[],total:0};
}

// Historical review accepts real sales without inventing a listing/variation owner.
export async function commerceShopeeReviewUnlinkedHistory(env,input={},actor='Administrador') {
  const evidence=cleanText(input.evidence);
  if (input.confirmed!==true||!evidence||evidence.length<8||evidence.length>500)
    throw new Error('Confirme a validação do histórico sem vínculo e sua justificativa.');
  return await supabaseRpc(env,'commerce_shopee_review_unlinked_history_v1',{
    p_actor:String(actor||'Administrador').slice(0,120),
    p_evidence:evidence,p_confirmed:true
  },{timeoutMs:15000});
}

export async function commerceShopeeReopenUnlinkedHistory(env,sku,actor='Administrador') {
  const source=cleanText(sku);
  if(!source||source.length>160)throw new Error('SKU inválido.');
  return await supabaseRpc(env,'commerce_shopee_reopen_unlinked_history_v1',{
    p_source_sku:source,
    p_actor:String(actor||'Administrador').slice(0,120)
  });
}

export async function commerceShopeeSkuCandidates(env, search) {
  const q=cleanText(search);
  if (!q || q.length<2 || q.length>120)
    throw new Error('Informe pelo menos dois caracteres para buscar uma variação.');
  const value=await supabaseRpc(env,'commerce_shopee_sku_candidate_search_v1',{
    p_search:q,p_limit:20
  });
  return {items:Array.isArray(value)?value:[]};
}

export async function commerceShopeeSkuConfirm(env,input={},actor='Administrador') {
  const sku=cleanText(input.sku);
  const variationId=cleanId(input.variation_id);
  const evidence=cleanText(input.evidence);
  if (!sku || sku.length>160 || !variationId || !evidence
    || evidence.length<8 || evidence.length>500 || input.confirmed!==true)
    throw new Error('Confirme o SKU, a variação e uma justificativa verificável.');
  return await supabaseRpc(env,'commerce_shopee_confirm_sku_alias_v1',{
    p_source_sku:sku,p_listing_product_id:variationId,
    p_evidence:evidence,p_actor:String(actor||'Administrador').slice(0,120),
    p_confirmed:true
  });
}

export async function commerceShopeeSkuRevoke(env,sku,actor='Administrador') {
  const source=cleanText(sku);
  if (!source || source.length>160)throw new Error('SKU Shopee inválido.');
  return await supabaseRpc(env,'commerce_shopee_revoke_sku_alias_v1',{
    p_source_sku:source,p_actor:String(actor||'Administrador').slice(0,120)
  });
}

export async function commerceListingManager(env, filters = {}) {
  if (Number(filters.days)===0 && cleanText(filters.month) && cleanText(filters.platform)==='SHOPEE') {
    const monthData=await supabaseRpc(env,'commerce_listing_manager_month_sku_v2',{
      p_platform:'SHOPEE',
      p_month:cleanText(filters.month),
      p_search:cleanText(filters.search),
      p_status:cleanText(filters.status)||'ALL',
      p_curve:cleanText(filters.curve)||'ALL',
      p_limit:cleanPageSize(filters.limit,20),
      p_offset:cleanOffset(filters.offset),
      p_basis:cleanText(filters.basis)==='UNITS'?'UNITS':'REVENUE'
    }, {timeoutMs:9000});
    return monthData && typeof monthData==='object' && !Array.isArray(monthData)
      ?monthData:{items:[],total:0,kpis:{}};
  }
  const data = await supabaseRpc(env, 'commerce_listing_manager_v1', {
    p_platform: cleanText(filters.platform) || 'TODAS',
    p_days: [0,7,30,60,90].includes(Number(filters.days)) ? Number(filters.days) : 30,
    p_reference_month: Number(filters.days)===0 ? cleanText(filters.month) : null,
    p_search: cleanText(filters.search),
    p_status: cleanText(filters.status) || 'ALL',
    p_curve: cleanText(filters.curve) || 'ALL',
    p_basis: cleanText(filters.basis) || 'REVENUE',
    p_limit: cleanPageSize(filters.limit, 20),
    p_offset: cleanOffset(filters.offset)
  }, {timeoutMs:9000});
  return data && typeof data === 'object' && !Array.isArray(data)
    ? data : { items: [], total: 0, kpis: {} };
}

// Desempenho Shopee (impressoes/cliques/pedidos): dados isolados, nunca alteram vendas nem SKUs.
export async function commerceImportShopeePerformance(env,input={}) {
  const report=input?.report,rows=input?.rows;
  if(!report||!Array.isArray(rows)||rows.length<1||rows.length>3000
    ||!/^[a-f0-9]{64}$/.test(String(report.sha256||''))
    ||!validReportDate(report.start)||!validReportDate(report.end)
    ||(Date.parse(report.end)-Date.parse(report.start))/86400000<0
    ||(Date.parse(report.end)-Date.parse(report.start))/86400000>92)
    throw new Error('Relatório de desempenho da Shopee inválido.');
  return await supabaseRpc(env,'commerce_shopee_performance_import_v1',{
    p_report:report,p_rows:rows
  },{timeoutMs:30000});
}
// Desempenho Mercado Livre (visitas/vendas/conversao/qualidade): dados isolados, nunca alteram vendas nem SKUs.
export async function commerceImportMlPerformance(env,input={}) {
  const report=input?.report,rows=input?.rows;
  const days=report?(Date.parse(report.end)-Date.parse(report.start))/86400000:-1;
  if(!report||!Array.isArray(rows)||rows.length<1||rows.length>5000
    ||!/^[a-f0-9]{64}$/.test(String(report.sha256||''))
    ||!['ANTIGO','NOVO'].includes(String(report.account||''))
    ||!validReportDate(report.start)||!validReportDate(report.end)
    ||!(days>=0&&days<=400))
    throw new Error('Relatório de desempenho do Mercado Livre inválido.');
  return await supabaseRpc(env,'commerce_ml_performance_import_v1',{
    p_report:report,p_rows:rows
  },{timeoutMs:30000});
}
export async function commerceMlPerformanceLatest(env) {
  const data=await supabaseRpc(env,'commerce_ml_performance_latest_v1',{},{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{reports:[],items:{}};
}
export async function commerceImportAmazonPerformance(env,input={}) {
  const report=input?.report,rows=input?.rows;
  const days=report?(Date.parse(report.end)-Date.parse(report.start))/86400000:-1;
  if(!report||!Array.isArray(rows)||rows.length<1||rows.length>5000
    ||!/^[a-f0-9]{64}$/.test(String(report.sha256||''))
    ||!validReportDate(report.start)||!validReportDate(report.end)
    ||!(days>=0&&days<=400))
    throw new Error('Relatório de desempenho da Amazon inválido.');
  return await supabaseRpc(env,'commerce_amazon_performance_import_v1',{
    p_report:report,p_rows:rows
  },{timeoutMs:30000});
}
export async function commerceAmazonPerformanceLatest(env,{report=null}={}) {
  const id=Number(report);
  const data=await supabaseRpc(env,'commerce_amazon_performance_latest_v1',{
    p_report_id:Number.isInteger(id)&&id>0?id:null
  },{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{reports:[],selected:null,items:{},pending:[]};
}
export async function commerceShopeePerformanceLatest(env) {
  const data=await supabaseRpc(env,'commerce_shopee_performance_latest_v1',{},{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{reports:[],items:{}};
}
// Painel "Por que parou" (Shopee): anuncios ativos que pararam ou cairam e o motivo provavel pelo funil. Somente leitura.
export async function commerceShopeeWhyStopped(env,{days=14}={}) {
  const d=[7,14,30].includes(Number(days))?Number(days):14;
  const data=await supabaseRpc(env,'commerce_shopee_why_stopped_v1',{p_days:d},{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{items:[],kpis:{}};
}
// Painel "Anuncios com problema": grupos Parou/Em queda/Pior performance/Nunca vendeu e diagnostico por plataforma. Somente leitura.
const problemDays=days=>[30,60,90].includes(Number(days))?Number(days):30;
export async function commerceProblemGroups(env,{days=30}={}) {
  const data=await supabaseRpc(env,'commerce_problem_groups_v1',{p_days:problemDays(days)},{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{items:[],counts:{}};
}
// Tela "Anúncios: o que fazer" (GA-017): uma linha por anúncio+variação com grupo, queda e dinheiro em jogo. Somente leitura.
export async function commerceAdsActions(env,{days=30}={}) {
  const data=await supabaseRpc(env,'commerce_ads_actions_v1',{p_days:problemDays(days)},{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{rows:[]};
}
// GA-031 — grava a foto da importação atual (uma vez) e devolve a anterior. Só escreve em commerce_change_snapshots_v1.
export async function commerceChangeSnapshot(env,{days,payload}) {
  const d=[30,60,90].includes(Number(days))?Number(days):30;
  const data=await supabaseRpc(env,'commerce_change_snapshot_v1',{p_scope:'ads_actions',p_days:d,p_payload:payload},{timeoutMs:8000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:null;
}
// GA-035 — marca como vista a importação de vendas atual (some o chip "Atualização"). Só escreve seen_at.
export async function commerceChangeSeen(env) {
  const data=await supabaseRpc(env,'commerce_change_seen_v1',{},{timeoutMs:8000});
  return data&&typeof data==='object'?data:{marked:0};
}
// Quadro "Importações" (GA-033): última importação por plataforma × tipo. Somente leitura.
export async function commerceImportStatus(env) {
  const data=await supabaseRpc(env,'commerce_import_status_v1',{},{timeoutMs:8000});
  return data&&typeof data==='object'&&!Array.isArray(data)&&Array.isArray(data.cells)?data:{cells:[],generated_at:null};
}
export async function commerceProblemPlatforms(env,{days=30}={}) {
  const data=await supabaseRpc(env,'commerce_platform_diagnosis_v1',{p_days:problemDays(days)},{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{platforms:[]};
}
export async function commerceListingPerformanceDiagnosis(env,{ids=[]}={}) {
  const listingIds=[...new Set((Array.isArray(ids)?ids:[]).map(cleanId).filter(Boolean))].slice(0,200);
  if(!listingIds.length)return {diagnosis:{}};
  const data=await supabaseRpc(env,'commerce_listing_performance_diagnosis_v1',{
    p_listing_ids:listingIds.map(Number)
  },{timeoutMs:10000});
  return {diagnosis:data&&typeof data==='object'&&!Array.isArray(data)?data:{}};
}

export async function commerceListingPriceSignal(env,{ids=[],days=30}={}) {
  const listingIds=[...new Set((Array.isArray(ids)?ids:[]).map(cleanId).filter(Boolean))].slice(0,200);
  if(!listingIds.length)return {signals:{}};
  const data=await supabaseRpc(env,'commerce_listing_price_signal_v1',{
    p_listing_ids:listingIds.map(Number),
    p_days:[7,30,60,90].includes(Number(days))?Number(days):30
  },{timeoutMs:10000});
  return {signals:data&&typeof data==='object'&&!Array.isArray(data)?data:{}};
}

export async function commerceListingSalesBreakdown(env,{ids=[],anchor='last_day'}={}) {
  const listingIds=[...new Set((Array.isArray(ids)?ids:[]).map(cleanId).filter(Boolean))].slice(0,200);
  if(!listingIds.length)return {breakdown:{}};
  const data=await supabaseRpc(env,'commerce_listing_sales_breakdown_v2',{
    p_listing_ids:listingIds.map(Number),
    p_anchor:anchor==='last_sale'?'last_sale':'last_day'
  },{timeoutMs:10000});
  return {breakdown:data&&typeof data==='object'&&!Array.isArray(data)?data:{}};
}

export async function commerceListingSalesMonths(env,{ids=[],daily=false}={}) {
  const listingIds=[...new Set((Array.isArray(ids)?ids:[]).map(cleanId).filter(Boolean))].slice(0,200);
  if(!listingIds.length)return {months:{}};
  const data=await supabaseRpc(env,'commerce_listing_sales_months_v1',{
    p_listing_ids:listingIds.map(Number),
    p_include_daily:Boolean(daily)&&listingIds.length===1
  },{timeoutMs:12000});
  return {months:data&&typeof data==='object'&&!Array.isArray(data)?data:{}};
}

export async function commerceMlListingFunnel(env,{id=''}={}) {
  const digits=String(id||'').replace(/\D/g,'');
  if(!/^\d{6,14}$/.test(digits))throw Object.assign(new Error('Anúncio inválido.'),{status:400});
  const data=await supabaseRpc(env,'commerce_ml_listing_funnel_v1',{p_external_listing_id:'MLB'+digits},{timeoutMs:8000});
  return {reports:Array.isArray(data)?data:[]};
}

export async function commerceShopeeVariationMonths(env,{id=''}={}) {
  const digits=String(id||'').replace(/\D/g,'');
  if(!/^\d{6,20}$/.test(digits))throw Object.assign(new Error('Anúncio inválido.'),{status:400});
  const data=await supabaseRpc(env,'commerce_shopee_variation_months_v1',{p_external_listing_id:digits},{timeoutMs:8000});
  return {variations:data?.variations&&typeof data.variations==='object'?data.variations:{},listing:Array.isArray(data?.listing)?data.listing:[]};
}

export async function commerceAnnualCoverage(env) {
  const coverage=await supabaseRpc(env,'commerce_annual_compare_coverage_v1',{},{timeoutMs:10000});
  return {coverage:Array.isArray(coverage)?coverage:[]};
}

export async function commerceAnnualCompare(env,{platform='SHOPEE',gran='month',year=null,base=null}={}) {
  const plat=['SHOPEE','ML_ANTIGO','ML_NOVO','TODAS'].includes(String(platform).toUpperCase())?String(platform).toUpperCase():'SHOPEE';
  const g=['day','week','month'].includes(String(gran))?String(gran):'month';
  const y=Number.isInteger(Number(year))&&Number(year)>=2020&&Number(year)<=2100?Number(year):null;
  const b=Number.isInteger(Number(base))&&Number(base)>=2020&&Number(base)<=2100?Number(base):null;
  const [data,coverage]=await Promise.all([
    supabaseRpc(env,'commerce_annual_compare_v1',{p_platform:plat,p_gran:g,p_year:y,p_base:b},{timeoutMs:20000}),
    supabaseRpc(env,'commerce_annual_compare_coverage_v1',{},{timeoutMs:10000}).catch(()=>[])
  ]);
  const out=data&&typeof data==='object'&&!Array.isArray(data)?data:{categories:[],periods:[],kpi:null};
  return {...out,coverage:Array.isArray(coverage)?coverage:[]};
}

// GA-018 — Qualidade dos dados. Leitura direta, SEM cache: o cache de leitura não muda quando entram Ads/desempenho,
// então reutilizá-lo mostraria status velho. Mede o tempo da função central (response_ms).
export async function commerceDataQuality(env,filters={}) {
  const t0=Date.now();
  // Amazon: cobertura própria (pedidos do Bling), no mesmo formato da parte "sales" da GA-018.
  if(String(filters.platform||'').toUpperCase()==='AMAZON'){
    const a=await supabaseRpc(env,'commerce_amazon_data_quality_v1',{p_start:filters.start||null,p_end:filters.end||null},{timeoutMs:15000});
    return {...(a&&typeof a==='object'&&!Array.isArray(a)?a:{}),response_ms:Date.now()-t0};
  }
  const data=await supabaseRpc(env,'commerce_data_quality_v1',{
    p_platform:cleanText(filters.platform),
    p_start:filters.start||null,
    p_end:filters.end||null,
    p_detail:filters.detail===true
  },{timeoutMs:25000});
  const out=data&&typeof data==='object'&&!Array.isArray(data)?data:{};
  return {...out,response_ms:Date.now()-t0};
}

// GA-018 leve (02/12/2026): SÓ a cobertura de vendas (dias completos/parciais/sem informação, último dia, atualização). É o que a Visão estratégica,
// a Central de decisões e a Evolução ABC leem; não calcula conciliação, relatórios, catálogo nem preço/estoque (a tela Qualidade dos dados e o Dashboard
// seguem na GA-018 completa). Mesma resposta nos campos de "sales" e "period" (comparado em 30 casos). Amazon: cobertura própria, como na GA-018.
export async function commerceCoverage(env,filters={}) {
  const t0=Date.now();
  if(String(filters.platform||'').toUpperCase()==='AMAZON')return commerceDataQuality(env,filters);
  const data=await supabaseRpc(env,'commerce_data_quality_cover_v1',{
    p_platform:cleanText(filters.platform),
    p_start:filters.start||null,
    p_end:filters.end||null
  },{timeoutMs:25000});
  const out=data&&typeof data==='object'&&!Array.isArray(data)?data:{};
  return {...out,response_ms:Date.now()-t0};
}

export async function commerceSalesImportHistory(env,filters={}) {
  const platform=cleanText(filters.platform)||'TODAS';
  const data=await supabaseRpc(env,'commerce_sales_import_history_v1',{
    p_platform:platform,
    p_limit:cleanPageSize(filters.limit),
    p_offset:cleanOffset(filters.offset)
  },{timeoutMs:10000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{total:0,items:[],coverage:[]};
}

export async function commerceSalesDashboardV1(env,filters={}) {
  const platform=String(cleanText(filters.platform)||'TODAS').toUpperCase();
  const days=Number(filters.days);
  const data=await cachedRpc(env,'commerce_dashboard_v1',{
    p_platform:['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)?platform:'TODAS',
    p_days:[0,7,30,60,90].includes(days)?days:30,
    p_month:cleanPeriod(filters.month)
  },{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{};
}

const cleanPeriod=v=>/^20[0-9]{2}(-(0[1-9]|1[0-2]))?$/.test(String(v||''))?String(v):null;
const cleanMonth=v=>/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(String(v||''))?String(v):null;

export async function commerceSalesDashboardMonthSeriesV1(env,filters={}) {
  const platform=String(cleanText(filters.platform)||'TODAS').toUpperCase();
  const data=await supabaseRpc(env,'commerce_dashboard_month_series_v1',{
    p_platform:['SHOPEE','ML_ANTIGO','ML_NOVO'].includes(platform)?platform:'TODAS',
    p_month:cleanMonth(filters.month)
  },{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{daily:[]};
}

export async function commerceSalesDashboardSeriesV1(env,filters={}) {
  const platform=String(cleanText(filters.platform)||'TODAS').toUpperCase();
  const days=Number(filters.days);
  const data=await cachedRpc(env,'commerce_dashboard_series_v2',{
    p_platform:['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)?platform:'TODAS',
    p_days:[7,30,60,90].includes(days)?days:30,
    p_month:cleanPeriod(filters.month)
  },{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{daily:[]};
}

export async function commerceSalesDashboardSegmentSeriesV1(env,filters={}) {
  const platform=String(cleanText(filters.platform)||'TODAS').toUpperCase();
  const days=Number(filters.days);
  const segment=String(cleanText(filters.segment)||'drops').toLowerCase();
  const data=await supabaseRpc(env,'commerce_dashboard_segment_series_v1',{
    p_platform:['SHOPEE','ML_ANTIGO','ML_NOVO'].includes(platform)?platform:'TODAS',
    p_days:[7,30,60,90].includes(days)?days:30,
    p_segment:['drops','stopped','best','a','b','c'].includes(segment)?segment:'drops'
  },{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{daily:[]};
}

export async function commerceSalesDashboardOverviewV1(env,filters={}) {
  const platform=String(cleanText(filters.platform)||'TODAS').toUpperCase();
  const days=Number(filters.days);
  const data=await cachedRpc(env,'commerce_dashboard_overview_v1',{
    p_platform:['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)?platform:'TODAS',
    p_days:[0,7,30,60,90].includes(days)?days:30,
    p_month:cleanPeriod(filters.month)
  },{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{};
}

export async function commerceSalesReportNoSalesV1(env,filters={}) {
  const platform=String(cleanText(filters.platform)||'TODAS').toUpperCase();
  const days=Number(filters.days);
  const data=await supabaseRpc(env,'commerce_sales_report_no_sales_v1',{
    p_platform:['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)?platform:'TODAS',
    p_days:[7,30,60,90].includes(days)?days:90,
    p_month:null
  },{timeoutMs:20000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{rows:[],counts:{rows:0,by:[]}};
}

export async function commerceSalesDashboardMonthlyV1(env,filters={}) {
  const platform=String(cleanText(filters.platform)||'TODAS').toUpperCase();
  const data=await cachedRpc(env,'commerce_dashboard_monthly_v1',{
    p_platform:['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)?platform:'TODAS'
  },{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{months:[]};
}

export async function commerceListingCohortsV1(env,filters={}) {
  const platform=String(cleanText(filters.platform)||'TODAS').toUpperCase();
  const data=await supabaseRpc(env,'commerce_listing_cohorts_v5',{
    p_platform:['SHOPEE','ML','AMAZON'].includes(platform)?platform:'TODAS',
    p_account:['ANTIGO','NOVO'].includes(String(filters.account||'').toUpperCase())?String(filters.account).toUpperCase():null
  },{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{months:[]};
}

export async function commerceListingCohortDetailV1(env,filters={}) {
  const platform=String(cleanText(filters.platform)||'SHOPEE').toUpperCase()==='ML'?'ML':'SHOPEE';
  const listing=String(cleanText(filters.listing)||'');
  const data=await supabaseRpc(env,'commerce_listing_cohort_detail_v7',{p_platform:platform,p_key:listing},{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{variations:[],listings:[],months:[]};
}

export async function commerceVariationReview(env,filters={}) {
  const platform=cleanText(filters.platform)||'TODAS';
  const days=Number(filters.days);
  const search=cleanText(filters.search)||null;
  const onlyZero=filters.onlyZero===true;
  if(!['TODAS','SHOPEE','MERCADO_LIVRE','ML_ANTIGO','ML_NOVO'].includes(platform)
    ||![30,60,90].includes(days)||search&&search.length>120)
    throw new Error('Filtros de variações inválidos.');
  const data=await supabaseRpc(env,'commerce_variation_review_v1',{
    p_platform:platform,p_days:days,p_search:search,p_only_zero:onlyZero,
    p_limit:cleanPageSize(filters.limit,20),p_offset:cleanOffset(filters.offset)
  },{timeoutMs:15000});
  return data&&typeof data==='object'&&!Array.isArray(data)
    ?data:{items:[],total:0,kpis:{},coverage:[]};
}

export async function commerceListingManagerMonthly(env, platform='TODAS') {
  if (cleanText(platform)==='SHOPEE') {
    const linked=await supabaseRpc(env,'commerce_listing_manager_monthly_sku_v1',{
      p_platform:'SHOPEE'
    });
    return linked && typeof linked==='object' && !Array.isArray(linked)
      ?linked:{months:[]};
  }
  const data = await supabaseRpc(env,'commerce_listing_manager_monthly_v1',{
    p_platform:cleanText(platform)||'TODAS'
  });
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {months:[]};
}

// Summary of distinct imported orders by platform / monthly period; detailed
// advertisement-level order incidence is NOT a distinct order count.
// Source-of-truth totals for ALL imported sales: include SKU/unlisted orders.
// Scope matches the manager's displayed date range; no SKU alias is required.
// Métricas externas por anúncio, janela exata e origem de tráfego.
const validReportDate = value => {
  const s=String(value||'');
  return /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)
    && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
};
function validateTrafficBounds(start,end) {
  if(!validReportDate(start)||!validReportDate(end))throw new Error('Datas de tráfego inválidas.');
  const days=(Date.parse(end)-Date.parse(start))/86400000+1;
  if(days<1||days>91)throw new Error('Intervalo de tráfego deve ter de 1 a 91 dias.');
}
function nullableMetric(value) {
  if(value==null||value==='')return null;
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0||value>1e12)
    throw new Error('Métrica de tráfego inválida.');
  return value;
}
// Shopee Ads are campaign attribution metrics; never write them to order or SKU sales tables.
export async function commerceImportShopeeAdsReport(env,input={}) {
  const report=input.report,rows=input.rows;
  if(!report||!Array.isArray(rows)||rows.length<1||rows.length>1000)
    throw new Error('Relatório de publicidade inválido.');
  if(!['GENERAL','TARGETING'].includes(report.kind)
     || !/^\d{3,24}$/.test(String(report.shop_id||''))
     || !/^[a-f0-9]{64}$/.test(String(report.sha256||'')))
    throw new Error('Identificação de origem inválida.');
  if(!validReportDate(report.start)||!validReportDate(report.end)||
    (Date.parse(report.end)-Date.parse(report.start))/86400000<0||
    (Date.parse(report.end)-Date.parse(report.start))/86400000>366)
    throw new Error('Período acumulado de Shopee Ads inválido.');
  return await supabaseRpc(env,'commerce_shopee_ads_import_v1',{
    p_report:report,p_rows:rows
  },{timeoutMs:20000});
}
// Return/refund events are separate records; never mutate sales totals.
export async function commerceImportShopeeAftercare(env,input={}) {
  const report=input?.report,requests=input?.requests;
  if(!report||!Array.isArray(requests)||requests.length<1||requests.length>3000
    ||!/^[a-f0-9]{64}$/.test(String(report.sha256||''))
    ||!validReportDate(report.start)||!validReportDate(report.end))
    throw new Error('Planilha de pós-venda inválida.');
  return await supabaseRpc(env,'commerce_shopee_aftercare_import_v1',{
    p_report:report,p_requests:requests
  },{timeoutMs:30000});
}
export async function commerceShopeeAftercareListing(env,listingId) {
  const id=cleanId(listingId);
  if(!id)throw new Error('Anúncio inválido.');
  const data=await supabaseRpc(env,'commerce_shopee_aftercare_listing_v1',{
    p_listing_id:id
  },{timeoutMs:10000});
  return data && typeof data==='object'&&!Array.isArray(data)?data:{counts:null,items:[]};
}

export async function commerceShopeeAdsCoverage(env,ids=[]) {
  if(!Array.isArray(ids)||ids.length<1||ids.length>50||
    ids.some(id=>!Number.isSafeInteger(Number(id))||Number(id)<1)) {
    throw new Error('IDs de anúncios inválidos para consulta Shopee Ads.');
  }
  const result=await supabaseRpc(env,'commerce_shopee_ads_coverage_v1',{
    p_listing_ids:ids.map(Number)
  },{timeoutMs:9000});
  return {listing_ids:Array.isArray(result)?result.map(Number):[]};
}

export async function commerceShopeeAdsListing(env,listingId) {
  const id=cleanId(listingId);
  if(!id)throw new Error('ID do anúncio inválido.');
  const rows=await supabaseRpc(env,'commerce_shopee_ads_listing_v1',{
    p_listing_id:id
  },{timeoutMs:9000});
  return {items:Array.isArray(rows)?rows:[]};
}

export async function commerceListingTrafficWindow(env,listingId,filters={}) {
  const id=cleanId(listingId);
  if(!id)throw new Error('Anúncio inválido.');
  validateTrafficBounds(filters.start,filters.end);
  return await supabaseRpc(env,'commerce_listing_traffic_window_v1',{
    p_listing_id:id,p_period_start:filters.start,p_period_end:filters.end
  },{timeoutMs:9000});
}
export async function commerceSaveListingTraffic(env,listingId,input={},actor='Administrador') {
  const id=cleanId(listingId);
  if(!id)throw new Error('Anúncio inválido.');
  validateTrafficBounds(input.start,input.end);
  const scope=String(input.scope||'').toUpperCase();
  const label=String(input.source||'').trim();
  if(!['ALL','ORGANIC','PAID'].includes(scope)||label.length<8||label.length>200)
    throw new Error('Informe o tipo de tráfego e a referência do relatório.');
  const visits=nullableMetric(input.visits),impressions=nullableMetric(input.impressions);
  const clicks=nullableMetric(input.clicks),orders=nullableMetric(input.orders);
  if([visits,impressions,clicks,orders].every(x=>x===null)
    || (impressions!==null&&clicks!==null&&clicks>impressions))
    throw new Error('Informe métricas válidas; cliques não podem superar impressões.');
  return await supabaseRpc(env,'commerce_save_listing_traffic_v1',{
    p_listing_id:id,p_period_start:input.start,p_period_end:input.end,
    p_scope:scope,p_visits:visits,p_impressions:impressions,p_clicks:clicks,p_orders:orders,
    p_source_label:label,p_actor:String(actor||'Administrador').slice(0,120)
  },{timeoutMs:9000});
}

export async function commerceImportedSalesTotals(env,filters={}) {
  const platform=cleanText(filters.platform)||'TODAS';
  const start=cleanText(filters.start),end=cleanText(filters.end);
  if(!['TODAS','SHOPEE','MERCADO_LIVRE','ML_ANTIGO','ML_NOVO','AMAZON','TIKTOK'].includes(platform)
    ||!/^20\d{2}-\d{2}-\d{2}$/.test(start||'')
    ||!/^20\d{2}-\d{2}-\d{2}$/.test(end||'')
    ||start>end)
    throw new Error('Plataforma ou intervalo de vendas inválido.');
  const result=await supabaseRpc(env,'commerce_imported_sales_totals_v1',{
    p_platform:platform,p_start:start,p_end:end,p_monthly:Boolean(filters.monthly)
  },{timeoutMs:12000});
  return result&&typeof result==='object'&&!Array.isArray(result)
    ?result:{available:false,sources:[],units:null,revenue:null};
}

export async function commerceOrderMetrics(env,filters={}) {
  const days=Number(filters.days);
  const platform=cleanText(filters.platform)||'TODAS';
  const month=cleanText(filters.month)||null;
  const listingId=filters.listingId==null?null:Number(filters.listingId);
  if(![0,7,30,60,90].includes(days)
    ||(days===0&&!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||''))
    ||(days!==0&&month)
    ||(listingId!==null&&(!Number.isSafeInteger(listingId)||listingId<=0)))
    throw new Error('Período ou anúncio inválido.');
  const result=await supabaseRpc(env,'commerce_order_metrics_v1',{
    p_platform:platform,p_days:days,p_month:month,p_listing_id:listingId
  },{timeoutMs:12000});
  return result&&typeof result==='object'&&!Array.isArray(result)?result:{};
}

export async function commerceListingManagerMonths(env, listingId) {
  const id = Number(listingId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('ID do anúncio inválido.');
  const data = await supabaseRpc(env, 'commerce_listing_manager_months_v1', {p_listing_id:id});
  // Additional READ-ONLY model-level history: the original and updated
  // SKUs remain separate, and no order is assigned to an invented ad ID.
  const model = await supabaseRpc(env,'commerce_shopee_model_sales_history_v1',{
    p_listing_id:id
  }).catch(()=>null);
  const result=data && typeof data==='object' && !Array.isArray(data)
    ?data:{listing_id:id,months:[]};
  return {...result,model_history:model?.months?.length?model:null};
}

export async function commerceSalesVelocity(env, filters = {}) {
  const value = await supabaseRpc(env, 'commerce_sales_velocity_v2', {
    p_days: Number(filters.days) || 30,
    p_platform: cleanText(filters.platform) || 'TODAS',
    p_reference_month: cleanText(filters.month),
    p_status: cleanText(filters.status) || 'ALL',
    p_limit: cleanPageSize(filters.limit, 15),
    p_offset: cleanOffset(filters.offset)
  });
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value : {items:[],status:'NO_IMPORT',metrics:{sold:null,zero:null,low:null,rising:null}};
}


export async function commerceSalesAbcWindow(env, filters = {}) {
  return await supabaseRpc(env,'commerce_sales_abc_window_v1',{
    p_platform:cleanText(filters.platform)||'TODAS',
    p_days:Number(filters.days)||30,
    p_reference_month:cleanText(filters.month),
    p_basis:cleanText(filters.basis)||'REVENUE'
  });
}

export async function commerceSalesAbcAdsWindow(env, filters = {}) {
  return await supabaseRpc(env,'commerce_sales_abc_ads_window_v1',{
    p_platform:cleanText(filters.platform)||'TODAS',
    p_days:Number(filters.days)||30,
    p_reference_month:cleanText(filters.month),
    p_basis:cleanText(filters.basis)||'REVENUE',
    p_class:cleanText(filters.curve)||'A',
    p_limit:cleanPageSize(filters.limit,15),
    p_offset:cleanOffset(filters.offset)
  });
}

export async function commerceSalesAbc(env, filters = {}) {
  const value = await supabaseRpc(env, 'commerce_sales_abc_v1', {
    p_platform: cleanText(filters.platform) || 'TODAS',
    p_period_start: cleanText(filters.periodStart),
    p_period_end: cleanText(filters.periodEnd),
    p_basis: cleanText(filters.basis) || 'REVENUE'
  });
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

// Paginated ABC drilldown: SKU totals plus its actual active marketplace advertisements.
export async function commerceSalesAbcAds(env, filters = {}) {
  const result = await supabaseRpc(env, 'commerce_sales_abc_ads_v1', {
    p_platform: cleanText(filters.platform) || 'TODAS',
    p_period_start: cleanText(filters.periodStart),
    p_period_end: cleanText(filters.periodEnd),
    p_basis: cleanText(filters.basis) || 'REVENUE',
    p_class: cleanText(filters.curve) || 'A',
    p_limit: cleanPageSize(filters.limit, 15),
    p_offset: cleanOffset(filters.offset)
  });
  return result && typeof result === 'object' && !Array.isArray(result)
    ? result : {items:[],total:0,has_sales:false};
}

export async function commerceSalesProductPerformance(env, filters = {}) {
  const limit = Math.max(1, Math.min(250, Number(filters.limit || 100) || 100));
  const offset = cleanOffset(filters.offset);
  const result = await supabaseRpc(env, 'commerce_sales_product_performance_v1', {
    p_platform: cleanText(filters.platform) || 'TODAS',
    p_period_start: cleanText(filters.periodStart),
    p_period_end: cleanText(filters.periodEnd),
    p_situation: cleanText(filters.situation) || 'TODOS',
    p_search: cleanText(filters.search),
    p_limit: limit,
    p_offset: offset
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

// Verificação leve da conexão com o banco (indicador do topo do GA): uma leitura curta, sem varrer vendas.
export async function commerceDatabaseHealth(env) {
  try {
    // Função genérica de saúde (não começa com commerce_), por isso usa a chamada direta e não a comercial.
    const result = await directSupabaseRpc(env, 'nisti_system_health_core_v1', {}, { timeoutMs: 5000 });
    return { ok: Boolean(result) };
  } catch (error) {
    // Nunca derruba o indicador com erro 500: devolve o motivo para aparecer ao passar o mouse.
    return { ok: false, error: String(error?.code || error?.message || 'erro desconhecido').slice(0, 120) };
  }
}

export async function commerceDashboard(env) {
  // Parâmetros explícitos: existem duas versões da função (sem parâmetros e com plataforma/dias) e uma chamada vazia fica ambígua.
  const result = await cachedRpc(env,'commerce_dashboard_v1', { p_platform: 'TODAS', p_days: 30 });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

export async function nistiProductsSalesPlanning(env, filters = {}) {
  const ids = [...new Set((Array.isArray(filters.productIds) ? filters.productIds : [])
    .map(cleanId).filter(Boolean))].slice(0,100);
  if (!ids.length) return { items: [] };
  return await directSupabaseRpc(env,'nisti_products_sales_planning_v1',{
    p_nisti_ids:ids,
    p_platform:cleanText(filters.platform)||'TODAS',
    p_months:Math.max(1,Math.min(12,Number(filters.months)||3))
  });
}

export async function commerceProductSalesPlanning(env, filters = {}) {
  const ids = [...new Set((Array.isArray(filters.productIds) ? filters.productIds : [])
    .map(cleanId).filter(Boolean))].slice(0,100);
  if (!ids.length) return { items: [] };
  const result = await supabaseRpc(env,'commerce_product_sales_planning_v1',{
    p_product_ids:ids,
    p_platform:cleanText(filters.platform)||'TODAS',
    p_months:Math.max(1,Math.min(12,Number(filters.months)||3))
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {items:[]};
}

export async function commerceProducts(env, filters = {}) {
  const limit = cleanPageSize(filters.limit);
  const offset = cleanOffset(filters.offset);
  const rows = await supabaseRpc(env, filters.presence && filters.presence !== 'ALL'
    ? 'commerce_list_products_planning_cards_v1' : 'commerce_list_products_v3', {
    p_search: cleanText(filters.search),
    p_marketplace_code: cleanText(filters.marketplace),
    p_category_id: cleanId(filters.categoryId),
    p_internal_status: cleanText(filters.status),
    p_limit: limit,
    p_offset: offset,
    ...(filters.presence && filters.presence !== 'ALL' ? {p_presence:filters.presence} : {})
  });

  return {
    items: Array.isArray(rows) ? rows : [],
    limit,
    offset
  };
}

export async function commerceProductDetail(env, productId) {
  const id = cleanId(productId);
  if (!id) throw new Error('product_id inválido.');
  const result = await supabaseRpc(env, 'commerce_product_platform_detail_v2', {
    p_product_id: id
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

export async function commerceListingHistory(env, { group = 'ALL', accountCode = 'ALL', limit = 30, offset = 0 } = {}) {
  const normalizedGroup = String(group || 'ALL').toUpperCase();
  if (!['ALL', 'ACTIVE', 'DEACTIVATED', 'UNKNOWN'].includes(normalizedGroup)) throw new Error('Filtro de anúncios inválido.');
  const normalizedAccount = String(accountCode || 'ALL').toUpperCase();
  if (!['ALL', 'ANTIGO', 'NOVO', 'UNASSIGNED'].includes(normalizedAccount)) throw new Error('Conta de anúncios inválida.');
  const result = await supabaseRpc(env, 'commerce_listing_history_account_v1', {
    p_group: normalizedGroup,
    p_account_code: normalizedAccount,
    p_limit: cleanPageSize(limit, 30),
    p_offset: cleanOffset(offset)
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

// One NISTI SKU per Catalog row. Marketplace listings remain separate child records.
// The Catalog is based on ACTIVE seller advertisements, regardless of Scanner synchronization.
export async function commerceActiveProductCatalog(env, filters = {}) {
  const data = await supabaseRpc(env, 'commerce_active_product_catalog_v1', {
    p_search: cleanText(filters.search),
    p_marketplace_code: cleanText(filters.marketplace),
    p_limit: cleanPageSize(filters.limit, 25),
    p_offset: cleanOffset(filters.offset)
  });
  return data && typeof data === 'object' && !Array.isArray(data)
    ? data : { items: [], total: 0, active_ads: 0 };
}

export async function commerceSkuListingGroups(env, filters = {}) {
  const data = await supabaseRpc(env, 'commerce_sku_listing_groups_v1', {
    p_search: cleanText(filters.search),
    p_marketplace_code: cleanText(filters.marketplace),
    p_period_month: cleanText(filters.periodMonth) ? cleanText(filters.periodMonth) + '-01' : null,
    p_limit: cleanPageSize(filters.limit, 25),
    p_offset: cleanOffset(filters.offset)
  });
  return data && typeof data === 'object' && !Array.isArray(data)
    ? data : { items: [], total: 0 };
}

export async function commerceSaveListingSales(env, input = {}, operator = 'Administrador') {
  const listingId = cleanId(input.listingId);
  const productId = cleanId(input.productId);
  const units = Number(input.units);
  const month = String(input.periodMonth || '').trim();
  if (!listingId || !productId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    || !Number.isSafeInteger(units) || units < 0 || units > 100000000) {
    throw new Error('Dados de vendas por anúncio inválidos.');
  }
  return await supabaseRpc(env, 'commerce_save_listing_sales_v1', {
    p_listing_id: listingId,
    p_nisti_product_id: productId,
    p_period_month: month + '-01',
    p_units: units,
    p_actor: String(operator || 'Administrador').slice(0,120)
  });
}

export async function commerceListings(env, filters = {}) {
  const limit = cleanPageSize(filters.limit);
  const offset = cleanOffset(filters.offset);
  const rows = await supabaseRpc(env, 'commerce_list_listings_v4', {
    p_search: cleanText(filters.search),
    p_marketplace_code: cleanText(filters.marketplace),
    p_listing_status: cleanText(filters.status),
    p_limit: limit,
    p_offset: offset
  });

  const items = Array.isArray(rows) ? rows : [];
  // The active Catalog is listing-centric. Fetch child variants by the
  // marketplace variation ID, including items not linked to a Scanner SKU yet.
  if (cleanText(filters.status) === 'ACTIVE' && items.length) {
    const listingIds = items
      .map(item => cleanId(item.listing_id))
      .filter(Boolean);
    const sourceVariations = listingIds.length
      ? await supabaseRpc(env, 'commerce_catalog_listing_variations_v1', {
          p_listing_ids: listingIds
        })
      : [];
    const byListingId = new Map(
      (Array.isArray(sourceVariations) ? sourceVariations : [])
        .map(row => [Number(row.listing_id), Array.isArray(row.variations) ? row.variations : []])
    );
    return {
      items: items.map(item => ({
        ...item,
        catalog_variations: byListingId.get(Number(item.listing_id))
          || (Array.isArray(item.variation_options) ? item.variation_options : [])
      })),
      limit,
      offset
    };
  }

  return { items, limit, offset };
}

// All active advertisements missing a confirmed Scanner link; independent of Commerce master counts.
export async function commerceScannerPendingActive(env, filters = {}) {
  const result = await supabaseRpc(env,'commerce_scanner_pending_active_v1',{
    p_search:cleanText(filters.search),
    p_limit:cleanPageSize(filters.limit,15),
    p_offset:cleanOffset(filters.offset)
  });
  return result && typeof result==='object' && !Array.isArray(result)
    ? result : {items:[],total:0,limit:15,offset:0};
}

export async function commerceLinkActiveAdScanner(env, input = {}) {
  const listingId=cleanId(input.listingId);
  const scannerId=cleanId(input.scannerProductId);
  const sku=cleanText(input.sku);
  if(!listingId || !scannerId || !sku || sku.length>120){
    throw new Error('Informe anúncio, produto Scanner e SKU válidos.');
  }
  return await supabaseRpc(env,'commerce_link_active_ad_scanner_v1',{
    p_listing_id:listingId,
    p_nisti_product_id:scannerId,
    p_sku:sku
  });
}

export async function commerceManagementProducts(env, filters = {}) {
  const limit = cleanPageSize(filters.limit, 24);
  const offset = cleanOffset(filters.offset);
  const year = Number(filters.year || 0);
  const presence = cleanText(filters.presence) || 'LINKED';
  const rpcName = presence === 'LINKED'
    ? 'commerce_management_products_fast_v1'
    : 'commerce_management_products_v3';
  const params = rpcName === 'commerce_management_products_fast_v1'
    ? {
        p_search: cleanText(filters.search),
        p_category: cleanText(filters.category),
        p_year: Number.isInteger(year) && year > 0 ? year : null,
        p_limit: limit,
        p_offset: offset
      }
    : {
        p_search: cleanText(filters.search),
        p_category: cleanText(filters.category),
        p_year: Number.isInteger(year) && year > 0 ? year : null,
        p_presence: cleanText(filters.presence) || 'LINKED',
        p_limit: limit,
        p_offset: offset
      };
  const rows = await supabaseRpc(env, rpcName, params);

  return {
    items: Array.isArray(rows) ? rows : [],
    limit,
    offset
  };
}

export async function commerceManagementLinkCandidates(env, sourceRowId) {
  const id = cleanId(sourceRowId);
  if (!id) throw new Error('source_row_id inválido.');
  const result = await supabaseRpc(env, 'commerce_management_link_candidates_v2', {
    p_source_row_id: id
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

export async function commerceResolveManagementLink(env, sourceRowId, productId, operator = null) {
  const rowId = cleanId(sourceRowId);
  const linkedProductId = cleanId(productId);
  if (!rowId) throw new Error('source_row_id inválido.');
  if (!linkedProductId) throw new Error('product_id inválido.');
  const result = await supabaseRpc(env, 'commerce_management_resolve_link_v1', {
    p_source_row_id: rowId,
    p_product_id: linkedProductId,
    p_operator: cleanText(operator)
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

export async function commerceManagementProductSummary(env) {
  const result = await supabaseRpc(env, 'commerce_management_product_summary_v2');
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

export async function commerceManagement(env, filters = {}) {
  const limit = cleanPageSize(filters.limit);
  const offset = cleanOffset(filters.offset);
  const year = Number(filters.year || 0);
  const rows = await supabaseRpc(env, 'commerce_management_rows_v1', {
    p_source_code: cleanText(filters.source) || 'AMAZON',
    p_search: cleanText(filters.search),
    p_category: cleanText(filters.category),
    p_update_status: cleanText(filters.updateStatus),
    p_video_status: cleanText(filters.videoStatus),
    p_listing_status: cleanText(filters.listingStatus),
    p_image_status: cleanText(filters.imageStatus),
    p_relation_status: cleanText(filters.relationStatus),
    p_year: Number.isInteger(year) && year > 0 ? year : null,
    p_limit: limit,
    p_offset: offset
  });

  return {
    items: Array.isArray(rows) ? rows : [],
    limit,
    offset
  };
}

export async function commerceManagementFilterOptions(env, sourceCode = 'AMAZON') {
  const result = await supabaseRpc(env, 'commerce_management_filter_options_v1', {
    p_source_code: cleanText(sourceCode) || 'AMAZON'
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

export async function commerceManagementSummary(env, sourceCode = 'AMAZON') {
  const result = await supabaseRpc(env, 'commerce_management_summary_v1', {
    p_source_code: cleanText(sourceCode) || 'AMAZON'
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

export async function commerceManagementDetail(env, sourceRowId) {
  const id = cleanId(sourceRowId);
  if (!id) throw new Error('source_row_id inválido.');
  const result = await supabaseRpc(env, 'commerce_management_detail_v1', {
    p_source_row_id: id
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

export async function commerceImportBatches(env, filters = {}) {
  const limit = cleanPageSize(filters.limit, 30);
  const offset = cleanOffset(filters.offset);
  const rows = await supabaseRpc(env, 'commerce_list_import_batches_v1', {
    p_limit: limit,
    p_offset: offset
  });
  return {
    items: Array.isArray(rows) ? rows : [],
    limit,
    offset
  };
}

export async function commerceCreateImportBatch(env, input = {}) {
  const batchId = await supabaseRpc(env, 'commerce_create_import_batch_v2', {
    p_marketplace_code: cleanText(input.marketplace),
    p_source_filename: cleanText(input.filename),
    p_source_sha256: cleanText(input.sha256),
    p_created_by: cleanText(input.createdBy),
    p_account_code: cleanText(input.accountCode)
  });
  const id = Number(batchId || 0);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Supabase não retornou um batch_id válido.');
  return id;
}

export async function commerceDeleteImportBatch(env, batchId) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  return await supabaseRpc(env, 'commerce_delete_import_batch_v1', { p_batch_id: id });
}

export async function commerceAppendImportRows(env, batchId, rows = []) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) {
    throw new Error('Cada lote deve conter entre 1 e 100 linhas.');
  }
  const inserted = await supabaseRpc(env, 'commerce_append_import_rows_v1', {
    p_batch_id: id,
    p_rows: rows
  });
  return Number(inserted || 0);
}

export async function commerceFinalizeImportBatch(env, batchId) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  return await supabaseRpc(env, 'commerce_finalize_import_batch_v1', { p_batch_id: id });
}

export async function commerceImportBatch(env, batchId) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  return await supabaseRpc(env, 'commerce_import_batch_account_v1', { p_batch_id: id });
}

export async function commerceReconcileImportBatch(env, batchId) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  return await supabaseRpc(env, 'commerce_reconcile_import_batch_id_first_v1', { p_batch_id: id }, { timeoutMs: 30000 });
}

export async function commerceImportRows(env, batchId, filters = {}) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  const limit = cleanPageSize(filters.limit);
  const offset = cleanOffset(filters.offset);
  const rows = await supabaseRpc(env, 'commerce_list_import_rows_v1', {
    p_batch_id: id,
    p_status: cleanText(filters.status),
    p_limit: limit,
    p_offset: offset
  });
  return {
    items: Array.isArray(rows) ? rows : [],
    limit,
    offset
  };
}

export async function commerceDecideImportRow(env, rowId, action, productId = null) {
  const id = cleanId(rowId);
  if (!id) throw new Error('import_row_id inválido.');
  const product = productId == null ? null : cleanId(productId);
  return await supabaseRpc(env, 'commerce_decide_import_row_v1', {
    p_import_row_id: id,
    p_action: cleanText(action),
    p_product_id: product
  });
}

export async function commerceApproveNewRows(env, batchId) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  const count = await supabaseRpc(env, 'commerce_approve_new_rows_v2', { p_batch_id: id });
  return Number(count || 0);
}

export async function commerceApproveProbableRows(env, batchId) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  const result = await supabaseRpc(env, 'commerce_approve_probable_rows_v1', { p_batch_id: id });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

export async function commerceSyncImportListingStates(env, batchId) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  return await supabaseRpc(env, 'commerce_sync_import_listing_states_account_v1', { p_batch_id: id });
}

export async function commerceCommitImportBatch(env, batchId) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  const result=await supabaseRpc(env, 'commerce_commit_import_batch_account_v5', { p_batch_id: id });
  // New active SKU owners can become available when the catalogue is imported.
  await refreshShopeeYearAliases(env);
  return result;
}


export async function commerceReconciliationQueue(env, filters = {}) {
  const limit = cleanPageSize(filters.limit, 50);
  const offset = cleanOffset(filters.offset);
  const rows = await supabaseRpc(env, 'commerce_list_reconciliation_queue_v1', {
    p_limit: limit,
    p_offset: offset
  });
  return { items: Array.isArray(rows) ? rows : [], limit, offset };
}

export async function commerceResolveReconciliationListing(env, listingId, input = {}) {
  const id = cleanId(listingId);
  if (!id) throw new Error('listing_id inválido.');
  const productId = input.productId == null ? null : cleanId(input.productId);
  const categoryId = input.categoryId == null ? null : cleanId(input.categoryId);
  const platformSkus = Array.isArray(input.platformSkus)
    ? input.platformSkus.map(cleanText).filter(Boolean).slice(0, 100)
    : null;
  return await supabaseRpc(env, 'commerce_resolve_reconciliation_listing_v1', {
    p_listing_id: id,
    p_action: cleanText(input.action),
    p_product_id: productId,
    p_product_name: cleanText(input.productName),
    p_category_id: categoryId,
    p_platform_skus: platformSkus,
    p_apply_family: Boolean(input.applyFamily),
    p_resolve: input.resolve !== false,
    p_operator: cleanText(input.operator)
  });
}


export async function commerceShopeeSnapshot(env, filters = {}) {
  const limit = cleanPageSize(filters.limit, 40);
  const offset = cleanOffset(filters.offset);
  const rows = await supabaseRpc(env, 'commerce_list_shopee_snapshot_v1', {
    p_search: cleanText(filters.search),
    p_match_status: cleanText(filters.status),
    p_limit: limit,
    p_offset: offset
  });
  return {
    items: Array.isArray(rows) ? rows : [],
    limit,
    offset
  };
}


export async function commerceSalesImportBatches(env, filters = {}) {
  const limit = cleanPageSize(filters.limit, 30);
  const offset = cleanOffset(filters.offset);
  const rows = await supabaseRpc(env, 'commerce_list_sales_imports_v1', {
    p_limit: limit,
    p_offset: offset
  });
  return {
    items: Array.isArray(rows) ? rows : [],
    limit,
    offset
  };
}

export async function commerceCreateSalesImport(env, input = {}) {
  const batchId = await supabaseRpc(env, 'commerce_create_sales_import_v1', {
    p_platform_code: cleanText(input.platform),
    p_source_filename: cleanText(input.filename),
    p_source_sha256: cleanText(input.sha256),
    p_created_by: cleanText(input.createdBy)
  });
  const id = Number(batchId || 0);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Supabase não retornou um batch_id de vendas válido.');
  return id;
}

export async function commerceAppendSalesImportRows(env, batchId, rows = []) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id de vendas inválido.');
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) {
    throw new Error('Cada lote de vendas deve conter entre 1 e 100 linhas.');
  }
  return Number(await supabaseRpc(env, 'commerce_append_sales_import_rows_v1', {
    p_batch_id: id,
    p_rows: rows
  }, { timeoutMs: 8000 }) || 0);
}

// Chaves (hash) dos pedidos por dia. O número real do pedido nunca chega ao servidor.
// rows: [{ d: 'YYYY-MM-DD', k: chave HMAC de 32 hex }] — já embaralhadas pelo servidor (commerce-order-keys.js).
// platform: a MESMA plataforma usada no HMAC; o banco confere com a plataforma cadastrada no lote (sales_import_platform_mismatch).
export async function commerceAppendSalesImportOrders(env, batchId, platform, rows = []) {
  const id = cleanId(batchId);
  if (!id || !platform || !Array.isArray(rows) || !rows.length || rows.length > 1000) {
    throw new Error('Lote de pedidos de vendas inválido.');
  }
  return Number(await supabaseRpc(env, 'commerce_append_sales_import_orders_v2', {
    p_batch_id: id,
    p_platform: platform,
    p_rows: rows
  }, { timeoutMs: 8000 }) || 0);
}

// Data de geração do arquivo (ISO). O banco limita ao momento do envio; sem ela o commit v2 recusa.
export async function commerceSetSalesImportMeta(env, batchId, generatedAt) {
  const id = cleanId(batchId);
  if (!id || !generatedAt) throw new Error('Data de geração do arquivo inválida.');
  return Boolean(await supabaseRpc(env, 'commerce_set_sales_import_meta_v2', {
    p_batch_id: id,
    p_generated_at: generatedAt
  }, { timeoutMs: 8000 }));
}

export async function commerceAppendSalesListingDaily(env, batchId, rows = []) {
  const id = cleanId(batchId);
  if (!id || !Array.isArray(rows) || !rows.length || rows.length > 100) {
    throw new Error('Lote de vendas por anúncio inválido.');
  }
  return Number(await supabaseRpc(env, 'commerce_append_sales_listing_daily_v1', {
    p_batch_id:id,
    p_rows:rows
  }, { timeoutMs:8000 }) || 0);
}

export async function commerceAppendShopeeDailySku(env, batchId, rows = []) {
  const id = cleanId(batchId);
  if (!id || !Array.isArray(rows) || !rows.length || rows.length > 100)
    throw new Error('Lote diário Shopee inválido.');
  return Number(await supabaseRpc(env, 'commerce_append_shopee_sku_daily_v1', {
    p_batch_id:id, p_rows:rows
  }, { timeoutMs: 8000 }) || 0);
}

export async function commerceAppendShopeeFinanceDaily(env,batchId,rows=[],sourceSha='') {
  const id=cleanId(batchId);
  if(!id||!Array.isArray(rows)||rows.length<1||rows.length>100)
    throw new Error('Envie de 1 a 100 registros financeiros Shopee por lote.');
  return Number(await supabaseRpc(env,'commerce_append_shopee_finance_daily_v1',{
    p_batch_id:id,p_rows:rows,p_source_sha256:cleanText(sourceSha)||null
  },{timeoutMs:10000})||0);
}

export async function commerceAppendShopeeFinanceMonth(env,batchId,rows=[],sourceSha='') {
  const id=cleanId(batchId);
  if(!id||!Array.isArray(rows)||rows.length<1||rows.length>100)
    throw new Error('Envie de 1 a 100 meses financeiros Shopee por lote.');
  return Number(await supabaseRpc(env,'commerce_append_shopee_finance_month_v1',{
    p_batch_id:id,p_rows:rows,p_source_sha256:cleanText(sourceSha)||null
  },{timeoutMs:10000})||0);
}

export async function commerceShopeeFinanceBackfillSource(env,{filename,sha256}={}) {
  const name=cleanText(filename),sha=cleanText(sha256);
  if(!name||name.length>255||!/^[0-9a-f]{64}$/i.test(sha))
    throw new Error('Nome e SHA-256 do arquivo financeiro são obrigatórios.');
  return await supabaseRpc(env,'commerce_shopee_finance_backfill_source_v1',{
    p_filename:name,p_sha256:sha
  });
}

export async function commerceShopeeFinanceBackfillActivate(env,{batchId,sha256}={}) {
  const id=cleanId(batchId),sha=cleanText(sha256);
  if(!id||!/^[0-9a-f]{64}$/i.test(sha))
    throw new Error('Lote e SHA-256 do arquivo financeiro inválidos.');
  return await supabaseRpc(env,'commerce_shopee_finance_backfill_activate_v1',{
    p_batch_id:id,p_source_sha256:sha
  },{timeoutMs:18000});
}

export async function commerceShopeeListingFinance(env,listingId,{days=30,month=null}={}) {
  const id=cleanId(listingId);
  if(!id)throw new Error('ID do anúncio inválido.');
  const period=String(month||'').trim();
  if(period&&!/^20\d{2}-(0[1-9]|1[0-2])$/.test(period))
    throw new Error('Mês de análise inválido.');
  return await supabaseRpc(env,'commerce_shopee_listing_finance_v1',{
    p_listing_id:id,p_days:[7,30,60,90].includes(Number(days))?Number(days):30,
    p_month:period||null
  },{timeoutMs:10000});
}

// Ficha do anúncio (Shopee): histórico semanal, preço praticado, funil e Ads. Só leitura.
export async function commerceShopeeListingSheet(env,listingId,{weeks=26}={}) {
  const id=cleanId(listingId);
  if(!id)throw new Error('ID do anúncio inválido.');
  const n=Number(weeks);
  if(!Number.isInteger(n)||n<4||n>52)throw new Error('Número de semanas inválido.');
  const result=await supabaseRpc(env,'commerce_shopee_listing_sheet_v1',{p_listing_id:id,p_weeks:n},{timeoutMs:10000});
  return result&&typeof result==='object'&&!Array.isArray(result)?result:null;
}

export async function commerceAppendSalesImportSummary(env, batchId, rows = []) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id de vendas inválido.');
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) {
    throw new Error('O resumo de vendas deve conter entre 1 e 100 períodos.');
  }
  return Number(await supabaseRpc(env, 'commerce_append_sales_import_summary_v1', {
    p_batch_id: id,
    p_rows: rows
  }, { timeoutMs: 8000 }) || 0);
}

// Refaz o cache das vendas diárias (migração 20261202210000). Segurança: o banco só usa o cache quando ele bate com os dados;
// se esta chamada falhar, as telas continuam corretas (calculam ao vivo, só mais devagar). Nunca derruba a importação.
export async function commerceRefreshSalesDailyCache(env) {
  try {
    return await supabaseRpc(env, 'commerce_sales_daily_cache_refresh_v1', {}, { timeoutMs: 15000 });
  } catch (error) {
    console.error('[Commerce] Cache de vendas diárias não atualizado:', String(error?.message || error));
    return null;
  }
}

export async function commerceCommitSalesImport(env, batchId) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id de vendas inválido.');
  // v2 (GA-019): commit por dia. A v1 continua instalada no banco só para reversão (ver docs/cerebro/importacao.md).
  const result = await supabaseRpc(env, 'commerce_commit_sales_import_v2', {
    p_batch_id: id
  }, { timeoutMs: 20000 });
  if (String(result?.status||'').toUpperCase()==='COMMITTED') {
    await refreshShopeeYearAliases(env);
    await commerceRefreshSalesDailyCache(env);
    try {
      const finance=await supabaseRpc(env,'commerce_activate_shopee_finance_v2',{
        p_batch_id:id
      },{timeoutMs:15000});
      result.finance_status=finance?.status||'UNKNOWN';
      result.finance_months=Number(finance?.finance_months||0);
    } catch(error) {
      // Sales were already committed. Do not retry the sales transaction or
      // report a false sales import failure if only the optional fees failed.
      console.error('[Commerce] Financial Shopee activation pending:',
        String(error?.message||error));
      result.finance_status='NEEDS_REVIEW';
    }
  }
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
}

export async function commerceCatalogYearTargets(env, batchId) {
  const id = cleanId(batchId);
  if (!id) throw new Error('batch_id inválido.');
  const rows = await supabaseRpc(env, 'commerce_catalog_year_targets_v1', { p_batch_id: id });
  return { items: Array.isArray(rows) ? rows : [] };
}

export async function commerceCatalogYearDecision(env, rowId, action, actor) {
  const id = cleanId(rowId);
  if (!id || !['REGISTER_PENDING','CONFIRM_PLATFORM'].includes(action)) throw new Error('Decisão PB27 inválida.');
  return supabaseRpc(env, 'commerce_catalog_year_decision_v1', {
    p_import_row_id: id,
    p_action: action,
    p_actor: cleanText(actor)
  });
}

// Comparação por anúncio proprietário e suas variações, sem distribuição estimada
// de vendas de SKUs compartilhados. Consulta paginada e estritamente read-only.
// Familias comerciais confirmadas. Nunca inferir equivalencia pela capa ou SKU.
export async function commerceProductFamilyCatalog(env, search='') {
  const data=await supabaseRpc(env,'commerce_product_family_catalog_v1',{
    p_search:cleanText(search)?.slice(0,120)||null
  },{timeoutMs:12000});
  return data&&typeof data==='object'&&!Array.isArray(data)
    ?data:{families:[],categories:[],members:[],candidates:[]};
}

export async function commerceProductFamilySave(env, input={}, actor='Administrador') {
  return await supabaseRpc(env,'commerce_product_family_save_v1',{
    p_family_id:cleanId(input.family_id),
    p_name:cleanText(input.name),p_model:cleanText(input.model),
    p_format:cleanText(input.format),p_category_id:cleanId(input.category_id),
    p_actor:String(actor||'Administrador').slice(0,120)
  },{timeoutMs:12000});
}

export async function commerceProductFamilyMemberSet(env,input={},actor='Administrador') {
  return await supabaseRpc(env,'commerce_product_family_member_set_v1',{
    p_family_id:cleanId(input.family_id),p_product_id:cleanId(input.product_id),
    p_assign:input.assign===true,p_confirmed:input.confirmed===true,
    p_evidence:cleanText(input.evidence),p_actor:String(actor||'Administrador').slice(0,120)
  },{timeoutMs:12000});
}

export async function commerceAnnualFamilyReport(env,{platform='SHOPEE',year=null,base=null,familyId=null}={}) {
  const data=await supabaseRpc(env,'commerce_annual_family_report_v1',{
    p_platform:platform,p_year:year,p_base:base,p_family_id:cleanId(familyId)
  },{timeoutMs:30000});
  return data&&typeof data==='object'&&!Array.isArray(data)
    ?data:{families:[],months:[],details:[],base_available:false,current_available:false};
}

const CAT_PLATFORMS=['SHOPEE','ML_ANTIGO','ML_NOVO','TODAS'];
function categoriesArgs({platform='SHOPEE',year=null,mode='ytd',month=null,days=null}={}) {
  const plat=CAT_PLATFORMS.includes(String(platform).toUpperCase())?String(platform).toUpperCase():'SHOPEE';
  const m=['ytd','month','days'].includes(mode)?mode:'ytd';
  return {p_platform:plat,p_year:year||null,p_mode:m,p_month:m==='month'?Number(month):null,p_days:m==='days'?Number(days):null};
}

export async function commerceCategories(env,opts={}) {
  const data=await cachedRpc(env,'commerce_categories_v2',categoriesArgs(opts),{timeoutMs:20000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{categories:[],total:{cur:0,base:0}};
}

export async function commerceCategoriesTimeline(env,opts={}) {
  const platform=String(opts.platform||'SHOPEE').toUpperCase();
  if(!CAT_PLATFORMS.includes(platform))throw new Error('Plataforma de categorias inválida.');
  const data=await cachedRpc(env,'commerce_categories_timeline_v1',{
    p_platform:platform,p_year:Number(opts.year),
    p_cat:String(opts.cat||''),
    p_month:Number(opts.month),
    p_sub:opts.sub?String(opts.sub):null,
    p_week:opts.week?Number(opts.week):null
  },{timeoutMs:25000});
  return data&&typeof data==='object'&&!Array.isArray(data)
    ?data:{category_months:[],subcategory_months:[],weekly_subcategories:[],products:[],subcategories:[],category_images:[]};
}

export async function commerceCategoriesSub(env,opts={}) {
  const data=await supabaseRpc(env,'commerce_categories_sub_v2',{...categoriesArgs(opts),p_cat:String(opts.cat||''),p_sub:String(opts.sub||'')},{timeoutMs:20000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{up:[],down:[]};
}

export async function commerceCategoriesCol(env,opts={}) {
  const data=await supabaseRpc(env,'commerce_categories_col_v2',{...categoriesArgs(opts),p_cat:String(opts.cat||''),p_col:String(opts.col||'')},{timeoutMs:20000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{items:[]};
}


// Curva ABC do Painel Comercial: por SKU, no período escolhido, por plataforma ou global (TODAS).
export async function commerceDashboardAbcV2(env, filters = {}) {
  const result = await cachedRpc(env,'commerce_dashboard_abc_v2', {
    p_platform: cleanText(filters.platform) || 'TODAS',
    p_start: cleanText(filters.start),
    p_end: cleanText(filters.end)
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {classes:[],items:[]};
}

export async function commerceDashboardShippingSplitV1(env, filters = {}) {
  const result = await cachedRpc(env,'commerce_dashboard_shipping_split_v1', {
    p_start: cleanText(filters.start),
    p_end: cleanText(filters.end)
  });
  return result && typeof result === 'object' && !Array.isArray(result) ? result : {months:[]};
}

export async function commerceAppendShopeeOrderExtrasV1(env, batchId, rows = []) {
  const id = cleanId(batchId);
  if (!id || !Array.isArray(rows) || rows.length < 1 || rows.length > 100)
    throw new Error('Envie de 1 a 100 registros de extras de pedidos Shopee por lote.');
  return Number(await supabaseRpc(env, 'commerce_append_shopee_order_extras_v1', {
    p_batch_id: id, p_rows: rows
  }, { timeoutMs: 10000 }) || 0);
}

export async function commerceAppendMlUfV1(env, batchId, rows = []) {
  const id = cleanId(batchId);
  if (!id || !Array.isArray(rows) || rows.length < 1 || rows.length > 100)
    throw new Error('Envie de 1 a 100 registros de estado das vendas Mercado Livre por lote.');
  return Number(await supabaseRpc(env, 'commerce_append_ml_uf_v1', {
    p_batch_id: id, p_rows: rows
  }, { timeoutMs: 10000 }) || 0);
}

export async function commerceAppendShopeeFullDailyV1(env, batchId, rows = []) {
  const id = cleanId(batchId);
  if (!id || !Array.isArray(rows) || rows.length < 1 || rows.length > 100)
    throw new Error('Envie de 1 a 100 registros Full da Shopee por lote.');
  return Number(await supabaseRpc(env, 'commerce_append_shopee_full_daily_v1', {
    p_batch_id: id, p_rows: rows
  }, { timeoutMs: 10000 }) || 0);
}

// GA-013 — Visão estratégica por conta. Somente leitura, SEM cache de borda (a cobertura da GA-018 nunca é cacheada).
// Reúne funções que já existem; as regras de cobertura ficam em commerce-strategic-logic.js. Parte que falhar vira
// "indisponível" na resposta (sem detalhe interno) e não derruba o resto.
export async function commerceShopeeSalesLinkSplit(env,{start,end}={}) {
  const data=await supabaseRpc(env,'commerce_shopee_sales_link_split_v1',{p_start:start,p_end:end},{timeoutMs:25000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:null;
}
const STRATEGIC_MAX_HISTORY_DAYS=1099;
// GA-P02A — consultas simultâneas SÓ da Visão estratégica (1 a MAX_PARALLEL_DB). Vem de GA_STRATEGIC_PARALLEL (variável de configuração, nunca da URL);
// ausente ou inválida = MAX_PARALLEL_DB (comportamento da GA-P02). Não altera MAX_PARALLEL_DB nem a Evolução ABC.
export function strategicParallel(env,override){
  const raw=override!=null?override:env?.GA_STRATEGIC_PARALLEL;
  const n=Number(typeof raw==='string'?raw.trim():raw);
  return Number.isInteger(n)&&n>=1&&n<=MAX_PARALLEL_DB?n:MAX_PARALLEL_DB;
}
export async function commerceStrategicViewV1(env,{platform,days,parallel}={},deps=null) {
  if(!isStrategicViewPlatform(platform)||!STRATEGIC_DAYS.includes(Number(days)))throw new Error('Filtro da Visão estratégica inválido.');
  const d=deps||{
    dashboard:commerceSalesDashboardV1,overview:commerceSalesDashboardOverviewV1,monthly:commerceSalesDashboardMonthlyV1,
    series:commerceSalesDashboardSeriesV1,categories:commerceCategories,shopeePerf:commerceShopeePerformanceLatest,
    mlPerf:commerceMlPerformanceLatest,quality:commerceCoverage,split:commerceShopeeSalesLinkSplit
  };
  // GA-P02 — toda consulta ao banco desta operação passa por um limitador (no máximo 3 ao mesmo tempo, fila em ordem) e é contada.
  // Ordem: o Dashboard (períodos) sai primeiro junto com overview e série; assim que ele responde, entram na fila as consultas lentas que
  // dependem dos períodos (cobertura GA-018 e divisão GA-021), antes das partes que o cache do banco costuma entregar rápido.
  // Consultas idênticas (mesma conta, início e fim) são feitas uma vez só.
  const t0=Date.now();
  const n=Number(days),failed=[],meter={used:0,shared:0},phases={},width=strategicParallel(env,parallel),run=makeLimiter(width);
  const parts={};const clock=deps&&typeof deps.now==='function'?deps.now:Date.now;
  const settle=async(name,fn)=>{try{return await fn();}catch{if(!failed.includes(name))failed.push(name);return null;}};
  // Espera na fila (do pedido até a chamada começar) e tempo da chamada ao Supabase (da chamada até terminar) ficam separados por parte.
  const part=(name,fn)=>settle(name,async()=>{
    const s0=clock();let started=null;const rec=parts[name]||(parts[name]={n:0,wait_ms:0,call_ms:0});
    try{meter.used++;rec.n++;return await run(async()=>{started=clock();try{return await fn();}finally{rec.call_ms+=clock()-started;}});}
    finally{rec.wait_ms+=(started==null?clock():started)-s0;phases[name]=Math.max(phases[name]||0,clock()-s0);}
  });
  // GA-P02D: uma entrada por janela de qualidade (datas, fila, chamada, falha). Só nomes fixos e números; nunca texto de erro.
  const qWin={};
  const qErr=e=>{const m=String(e?.message||''),st=Number(e?.status);
    if(/57014|statement timeout/i.test(m))return 'TIMEOUT_BANCO';
    if(e?.name==='AbortError'||/supabase-read-timeout|timeout|abort/i.test(m))return 'TIMEOUT_WORKER';
    return Number.isInteger(st)&&st>0?'HTTP_'+st:'ERRO';};
  const qMemo=new Map();
  const q=(label,period)=>{
    if(!period)return Promise.resolve(null);
    const k=platform+'|'+period.start+'|'+period.end;
    const w=qWin[label]={start:period.start,end:period.end};
    if(qMemo.has(k)){meter.shared++;const hit=qMemo.get(k);w.shared_with=hit.label;
      // herda falha e código do erro da consulta reutilizada, SEM copiar fila/chamada (já contados na janela de origem)
      return hit.p.then(r=>{const o=qWin[hit.label];w.failed=o?.failed===true;if(o?.error)w.error=o.error;return r;});}
    const s0=clock();let st=null,en=null,err=null;
    const pr=part('quality',async()=>{st=clock();try{return await d.quality(env,{platform,start:period.start,end:period.end});}catch(e){err=qErr(e);throw e;}finally{en=clock();}});
    const p=pr.then(r=>{w.wait_ms=(st==null?clock():st)-s0;w.call_ms=st==null?0:(en==null?clock():en)-st;w.failed=err!=null;if(err)w.error=err;return r;});
    qMemo.set(k,{label,p});return p;
  };
  const dashP=part('dashboard',()=>d.dashboard(env,{platform,days:n}));
  const overviewP=part('overview',()=>d.overview(env,{platform,days:n}));
  const seriesP=part('series',()=>d.series(env,{platform,days:n}));
  const dash=await dashP;
  const periods=strategicPeriods(dash);
  const iso=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v:null;
  const sameRange=(a,b)=>Boolean(a&&b&&a.start===b.start&&a.end===b.end);
  // Categorias ainda não existem para a Amazon (a função trataria AMAZON como Consolidado): fica fora, sem inventar.
  const categoriesP=platform==='AMAZON'?Promise.resolve(null):part('categories',()=>d.categories(env,{platform,mode:'days',days:n}));
  const spanDays=periods?(Date.parse(periods.history.end)-Date.parse(periods.history.start))/86400000+1:0;
  const dqCurrentP=periods?q('current',periods.current):Promise.resolve(null);
  const dqPreviousP=periods?q('previous',periods.previous):Promise.resolve(null);
  const splitP=periods&&platform==='SHOPEE'?part('split',()=>d.split(env,{start:periods.current.start,end:periods.current.end})):Promise.resolve(null);
  const dqHistoryP=periods&&spanDays<=STRATEGIC_MAX_HISTORY_DAYS?q('history',periods.history):Promise.resolve(null);
  const monthlyP=part('monthly',()=>d.monthly(env,{platform}));
  const shopeePerfP=platform==='SHOPEE'?part('performance',()=>d.shopeePerf(env)):Promise.resolve(null);
  const mlPerfP=platform!=='SHOPEE'&&platform!=='AMAZON'?part('performance',()=>d.mlPerf(env)):Promise.resolve(null);
  // Categorias usam as próprias datas (até a última venda do ano; base = mesmo período do ano anterior): a cobertura delas entra assim que se sabe quais são.
  const categories=await categoriesP;
  const catCur=iso(categories?.cur_from)&&iso(categories?.cur_to)?{start:categories.cur_from,end:categories.cur_to}:null;
  const catBase=iso(categories?.base_from)&&iso(categories?.base_to)?{start:categories.base_from,end:categories.base_to}:null;
  const dqCatCurrentP=periods&&catCur&&!sameRange(catCur,periods.current)?q('category_current',catCur):Promise.resolve(null);
  const dqCatBaseP=periods?q('category_base',catBase):Promise.resolve(null);
  const [overview,series,monthly,shopeePerf,mlPerf,dqCurrent,dqPrevious,dqHistory,split,dqCatCurrent,dqCatBase]=await Promise.all([
    overviewP,seriesP,monthlyP,shopeePerfP,mlPerfP,dqCurrentP,dqPreviousP,dqHistoryP,splitP,dqCatCurrentP,dqCatBaseP]);
  const view=buildStrategicView({platform,days:n,dash,overview,monthly,series,categories,split,dqCurrent,dqPrevious,dqHistory,dqCatCurrent,dqCatBase,
    perf:{shopee:shopeePerf,ml:mlPerf},failed,periods,elapsed_ms:Date.now()-t0});
  // Métricas da operação (tempo, consultas feitas, repetidas evitadas, falhas, fases mais lentas). Sem dados de venda.
  const waitTotal=Object.values(parts).reduce((a,x)=>a+x.wait_ms,0),callTotal=Object.values(parts).reduce((a,x)=>a+x.call_ms,0);
  // GA-P02D: estado e motivo de cada janela (só leitura do que já veio; não altera a visão).
  const platP={current:periods?.current,previous:periods?.previous,history:periods?.history,category_current:catCur,category_base:catBase?.start?catBase:null};
  const dqBy={current:dqCurrent,previous:dqPrevious,history:dqHistory,category_current:dqCatCurrent,category_base:dqCatBase};
  const skip={history:periods&&!(spanDays<=STRATEGIC_MAX_HISTORY_DAYS)?'JANELA_MAIOR_QUE_LIMITE':null,
    category_current:periods&&catCur&&sameRange(catCur,periods.current)?'IGUAL_AO_ATUAL':(!catCur?'SEM_DATAS_DAS_CATEGORIAS':null),
    category_base:periods&&!catBase?'SEM_DATAS_DAS_CATEGORIAS':null};
  const quality_windows={};
  for(const name of ['current','previous','history','category_current','category_base']){
    const w=qWin[name];
    // category_current igual ao atual não faz consulta própria: usa a cobertura da janela atual (estado e motivo avaliados sobre as datas das categorias)
    const reuse=!w&&periods&&skip[name]==='IGUAL_AO_ATUAL'&&qWin.current;
    if(!w&&!reuse){const why=!periods?'SEM_PERIODOS':skip[name];if(why){quality_windows[name]={skipped:why};}continue;}
    const base=reuse?{start:catCur.start,end:catCur.end,skipped:'IGUAL_AO_ATUAL',shared_with:'current',failed:qWin.current.failed===true,...(qWin.current.error?{error:qWin.current.error}:{})}:w;
    const dqx=reuse?dqCurrent:dqBy[name],per=platP[name],sl=dqx?.sales;
    const proven=coverageProven(dqx,platform,per);
    const cnt=v=>{const n=Number(v);return v==null||v===''||!Number.isFinite(n)?null:n;};
    quality_windows[name]={...base,
      state:proven?'COMPROVADA':!dqx?'INDISPONIVEL':(dqx.platform===platform&&sl?.status==='SEM_INFORMACAO')?'SEM_INFORMACAO':'NAO_COMPROVADA',
      reason:coverageUnprovenCause(dqx,platform,per),
      detail:sl?{status:typeof sl.status==='string'?sl.status.slice(0,24):null,requested_days:cnt(sl.requested_days),complete_days:cnt(sl.complete_days),partial_days:cnt(sl.partial_days),
        days_without_information:cnt(sl.days_without_information),days_with_records_unverified:cnt(sl.days_with_records_unverified),
        missing_ranges:Array.isArray(sl.missing_ranges)?sl.missing_ranges.length:null}:null};
  }
  const failed_windows=Object.keys(quality_windows).filter(k=>quality_windows[k].failed===true);
  return {...view,metrics:{elapsed_ms:Date.now()-t0,queries:meter.used,shared_queries:meter.shared,max_parallel:width,failed:failed.slice(),failed_count:failed.length,phases_ms:{...phases},
    queue_wait_ms:waitTotal,call_ms:callTotal,quality_windows,failed_windows,parts:Object.fromEntries(Object.entries(parts).map(([k,x])=>[k,{...x}]))}};
}

// GA-014 — Central de decisões comerciais (somente leitura, só unidades). A função SQL commerce_decision_units_v1 traz as unidades por anúncio;
// o Dashboard dá os períodos e o total para conciliar; a GA-018 dá a cobertura; a divisão por SKU (GA-021) dá a venda sem vínculo (Shopee).
// Parte que falhar vira INDISPONIVEL e nada é classificado sem a lista de anúncios. As regras ficam em commerce-decision-logic.js.
export async function commerceDecisionUnits(env,{platform,current,previous}={}) {
  const data=await supabaseRpc(env,'commerce_decision_units_v1',{p_platform:platform,p_cur_start:current.start,p_cur_end:current.end,
    p_prev_start:previous.start,p_prev_end:previous.end},{timeoutMs:25000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:null;
}
// Fonte diária de vendas da GA-019 (a mesma do Dashboard), lida com datas livres. Só unidades: a receita nem sai da função.
export async function commerceSalesDailySource(env,{platform,start,end}={}) {
  const data=await supabaseRpc(env,'commerce_sales_daily_source_v2',{p_platform:platform,p_from:start,p_to:end},{timeoutMs:15000});
  if(!Array.isArray(data))throw new Error('resposta inesperada da fonte diária de vendas');
  return data.map(r=>({sale_date:r?.sale_date,units:r?.units}));
}

export const saoPauloToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dayAdd=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);

// Último dia COMPLETO comprovado pela GA-018 desta conta. A GA-018 só devolve contagens, então cada dia é consultado sozinho, de ontem para
// trás, até achar um completo (ou esgotar PROBE_MAX_DAYS). Dia parcial, só com registros ou sem informação não conta como completo.
export async function findLastCompleteDay(env,{platform,today,quality,concurrency=1}) {
  const skipped=[];let lastImportDay=null,lastImportAt=null,probes=0;
  // concurrency>1 (só a Evolução ABC pede): consulta alguns dias seguidos ao mesmo tempo, mas LÊ OS RESULTADOS NA MESMA ORDEM de ontem para trás;
  // o resultado é idêntico ao da busca em série. "probes" conta as consultas feitas de verdade.
  const width=Number.isInteger(concurrency)&&concurrency>=1?concurrency:1;
  for(let i=1;i<=PROBE_MAX_DAYS;){
    const batch=[];for(let k=i;k<i+width&&k<=PROBE_MAX_DAYS;k++)batch.push(k);
    const settled=await Promise.allSettled(batch.map(n=>quality(env,{platform,start:dayAdd(today,-n),end:dayAdd(today,-n)})));
    probes+=batch.length;
    for(let b=0;b<batch.length;b++){
      const day=dayAdd(today,-batch[b]);
      if(settled[b].status==='rejected')throw settled[b].reason; // o erro só vale se esse dia seria lido (nunca esconde um dia completo mais novo)
      const q=settled[b].value;
      const sales=q&&q.platform===platform?q.sales:null;
      if(!sales||Number(sales.requested_days)!==1)throw new Error('resposta de cobertura inválida');
      // As datas devolvidas têm de ser exatamente as pedidas (este dia, e o "hoje" que a GA-018 usou para decidir o que é completo).
      if(q.period?.start!==day||q.period?.end!==day||q.period?.today!==today)throw new Error('a cobertura respondeu para outras datas');
      if(batch[b]===1){lastImportDay=typeof sales.last_sale_day==='string'?sales.last_sale_day.slice(0,10):null;lastImportAt=sales.last_import_at??null;}
      if(Number(sales.complete_days)===1)return {today,last_import_day:lastImportDay,last_import_at:lastImportAt,last_complete_day:day,skipped,probes};
      skipped.push({day,state:Number(sales.partial_days)===1?'PARCIAL':Number(sales.days_with_records_unverified)===1?'COM_REGISTROS':'SEM_INFORMACAO'});
      if(lastImportDay==null)return {today,last_import_day:lastImportDay,last_import_at:lastImportAt,last_complete_day:null,skipped,probes}; // conta sem nenhuma venda importada: não há o que procurar
    }
    i+=batch.length;
  }
  return {today,last_import_day:lastImportDay,last_import_at:lastImportAt,last_complete_day:null,skipped,probes};
}

// Versão dos dados comerciais (última importação confirmada + dia + vínculos): a mesma que invalida o cache do banco. Função global, sem prefixo de sandbox.
export async function commerceDataVersion(env) {
  const v=await directSupabaseRpc(env,'commerce_data_version_v1',{},{timeoutMs:8000});
  if(typeof v!=='string'||!v||v.length>200)throw new Error('versão dos dados inválida');
  return v;
}

export async function commerceDecisionCenterV1(env,{platform,days}={},deps=null) {
  if(!isStrategicViewPlatform(platform)||!isDecisionDays(days))throw new Error('Filtro da Central de decisões inválido.');
  const d=deps||{units:commerceDecisionUnits,quality:commerceCoverage,split:commerceShopeeSalesLinkSplit,source:commerceSalesDailySource,today:saoPauloToday};
  const t0=Date.now();
  const n=Number(days),failed=[];
  const settle=async(name,fn)=>{try{return await fn();}catch{if(!failed.includes(name))failed.push(name);return null;}};
  // 1) Janela POR CONTA: termina no último dia completo (hoje conta pela data de São Paulo). Nada mais é consultado sem janela válida.
  const facts=await settle('window',()=>findLastCompleteDay(env,{platform,today:d.today(),quality:d.quality}));
  const aw=facts?analysisWindow(facts,n):null;
  if(facts&&aw&&!aw.ok&&aw.reason!=='SEM_DADOS')failed.push('window');
  const window=aw&&aw.ok?aw.window:null;
  let units=null,dqCurrent=null,dqPrevious=null,split=null,source=null;
  if(window){
    const q=period=>settle('quality',()=>d.quality(env,{platform,start:period.start,end:period.end}));
    let rows=null;
    [units,dqCurrent,dqPrevious,rows,split]=await Promise.all([
      settle('units',()=>d.units(env,{platform,current:window.current,previous:window.previous})),
      q(window.current),q(window.previous),
      settle('source',()=>d.source(env,{platform,start:window.previous.start,end:window.current.end})),
      platform==='SHOPEE'?Promise.all([
        settle('split',()=>d.split(env,{start:window.current.start,end:window.current.end})),
        settle('split',()=>d.split(env,{start:window.previous.start,end:window.previous.end}))
      ]).then(([current,previous])=>({current,previous})):Promise.resolve(null)
    ]);
    if(rows){source=sumDailySource(rows,window);if(!source)failed.push('source');}
  }
  return buildDecisionCenter({platform,days:n,window,source,units,dqCurrent,dqPrevious,split,failed,elapsed_ms:Date.now()-t0});
}
