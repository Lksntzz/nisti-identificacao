import {marketRead,marketImport,marketSales} from './commerce-market-intelligence-store.js';
import {marketPeriod,validateSinascYear} from './commerce-market-intelligence-logic.js';
import { snapshotPayload, buildChanges, cardBlocks } from './commerce-ads-changes-logic.js';
import { cachedRead, isCacheableReadPath, isCacheableViewPath, isHealthyViewBody } from './commerce-read-cache.js';
import { SupabaseReadError } from '../core/supabase-read-store.js';
import { hashOrderRefs, orderKeySecret, OrderKeySecretError, ORDER_REF_MAX_BATCH } from './commerce-order-keys.js';
import {
  commerceAppendImportRows,
  commerceApproveNewRows,
  commerceApproveProbableRows,
  commerceCommitImportBatch,
  commerceSyncImportListingStates,
  commerceCreateImportBatch,
  commerceDeleteImportBatch,
  commerceDashboard,
  commerceDatabaseHealth,
  commerceDecideImportRow,
  commerceFinalizeImportBatch,
  commerceImportBatch,
  commerceImportBatches,
  commerceImportRows,
  commerceListings,
  commerceActiveProductCatalog,
  commerceSkuListingGroups,
  commerceSaveListingSales,
  commerceListingHistory,
  commerceManagement,
  commerceScannerPendingActive,
  commerceLinkActiveAdScanner,
  commerceManagementProducts,
  commerceManagementProductSummary,
  commerceManagementDetail,
  commerceManagementLinkCandidates,
  commerceResolveManagementLink,
  commerceManagementFilterOptions,
  commerceManagementSummary,
  commerceProducts,
  commerceProductDetail,
  commerceShopeeSnapshot,
  commerceSalesAbcAds,
  commerceListingManager,
  commerceVariationReview,
  commerceListingPriceSignal,
  commerceListingSalesBreakdown,
  commerceListingSalesMonths,
  commerceAnnualCompare, commerceAnnualCoverage, commerceCategories, commerceCategoriesTimeline, commerceCategoriesSub, commerceCategoriesCol,
  commerceProductFamilyCatalog,commerceProductFamilySave,commerceProductFamilyMemberSet,commerceAnnualFamilyReport,
  commerceImportShopeePerformance,
  commerceImportMlPerformance,
  commerceMlPerformanceLatest,
  commerceImportAmazonPerformance,
  commerceAmazonPerformanceLatest,
  commerceShopeePerformanceLatest,
  commerceListingPerformanceDiagnosis,
  commerceSalesImportHistory,
  commerceImportStatus,
  commerceDataQuality,
  commerceStrategicViewV1,
  commerceDecisionCenterV1,
  commerceSalesDashboardV1,
  commerceDashboardAbcV2,commerceDashboardShippingSplitV1,commerceAppendShopeeFullDailyV1,commerceAppendShopeeOrderExtrasV1,commerceAppendMlUfV1,
  commerceSalesDashboardSeriesV1,
  commerceSalesDashboardSegmentSeriesV1,
  commerceSalesDashboardOverviewV1,
  commerceSalesReportNoSalesV1,
  commerceShopeeWhyStopped,
  commerceProblemGroups,
  commerceAdsActions,
  commerceChangeSnapshot,
  commerceChangeSeen,
  commerceMlListingFunnel,
  commerceShopeeVariationMonths,
  commerceProblemPlatforms,
  commerceSalesDashboardMonthlyV1,
  commerceSalesDashboardMonthSeriesV1,
  commerceListingCohortsV1,
  commerceListingCohortDetailV1,
  commerceListingTrafficWindow,
  commerceImportShopeeAdsReport,
  commerceImportShopeeAftercare,
  commerceShopeeAftercareListing,
  commerceShopeeAdsListing,
  commerceShopeeAdsCoverage,
  commerceSaveListingTraffic,
  commerceShopeeUnlinkedSales,
  commerceShopeeSkuReconciliationQueue,
  commerceShopeeSkuCandidates,
  commerceShopeeSkuConfirm,
  commerceShopeeSkuRevoke,
  commerceShopeeReviewUnlinkedHistory,
  commerceShopeeReopenUnlinkedHistory,
  commerceListingManagerMonthly,
  commerceListingManagerMonths,
  commerceOrderMetrics,
  commerceImportedSalesTotals,
  commerceSalesVelocity,
  commerceSalesAbcWindow,
  commerceSalesAbcAdsWindow,
  commerceSalesAbc,
  commerceSalesDashboard,
  commerceSalesProductPerformance,
  commerceProductSalesPlanning,
  nistiProductsSalesPlanning,
  commerceSalesImportBatches,
  commerceCreateSalesImport,
  commerceAppendSalesListingDaily,
  commerceAppendSalesImportOrders,
  commerceSetSalesImportMeta,
  commerceAppendShopeeDailySku,
  commerceAppendShopeeFinanceDaily,
  commerceAppendShopeeFinanceMonth,
  commerceShopeeListingFinance,commerceShopeeListingSheet,
  commerceShopeeFinanceBackfillSource,
  commerceShopeeFinanceBackfillActivate,
  commerceAppendSalesImportRows,
  commerceAppendSalesImportSummary,
  commerceCommitSalesImport,
  commerceReconciliationQueue,
  commerceReconcileImportBatch,
  commerceCatalogYearTargets,
  commerceCatalogYearDecision,
  commerceResolveReconciliationListing
} from './commerce-supabase-store.js';
import { commerceAbcEvolutionV1, commerceAbcHistoryV1 } from './commerce-abc-store.js';
import { parseAbcHistoryRequest, MAX_BODY_CHARS, abcJsonResponse } from './commerce-abc-http.js';
import { commerceAmazonSalesDashboard, commerceAmazonImportStart, commerceAmazonImportLines, commerceAmazonImportFinish } from './commerce-amazon-store.js';

const BASE_PATH = '/api/admin/commerce';
const MONTH_RE=/^20[0-9]{2}-(0[1-9]|1[0-2])$/;
// Dashboard aceita também o ano inteiro (YYYY) como período.
const PERIOD_RE=/^20[0-9]{2}(-(0[1-9]|1[0-2]))?$/;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
  });
}

function query(url, name) {
  const value = url.searchParams.get(name);
  return value == null ? null : value;
}

async function bodyJson(request) {
  try {
    const data = await request.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    return data;
  } catch {
    return null;
  }
}

function operatorName(request) {
  const raw = String(request.headers.get('x-operator-name') || '').trim();
  if (!raw) return 'Administrador';
  try {
    return decodeURIComponent(raw).trim().slice(0, 120) || 'Administrador';
  } catch {
    return raw.slice(0, 120) || 'Administrador';
  }
}

function positiveId(value) {
  const id = Number(value || 0);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function commercePreviewSandbox(env) {
  return String(env?.APP_ENV || '').trim().toLowerCase() === 'preview'
    && String(env?.COMMERCE_DATA_SCOPE || '').trim().toLowerCase() === 'preview';
}

function commerceCommitEnabled(env) {
  return String(env?.COMMERCE_COMMIT_ENABLED || '').trim() === '1';
}

// Falhas esperadas da importação de vendas (commit v2). Mensagem clara para o operador; nada foi alterado.
const SALES_IMPORT_ERRORS = {
  sales_import_toship_blocked: { status: 409, message: 'Arquivos "Order.toship" (pedidos para enviar) não podem ser importados como vendas. Use o relatório de pedidos concluídos (Order.all). Nenhuma venda foi alterada.' },
  sales_import_orders_unresolved: { status: 409, message: 'Não dá para contar os pedidos únicos desse mês com exatidão porque ele tem dias antigos sem identificador de pedido. Reexporte o mês inteiro dessa plataforma e importe de novo. Nenhuma venda foi alterada.' },
  sales_import_month_not_rebuildable: { status: 409, message: 'Esse mês tem vendas salvas que não existem no detalhe por dia. Reexporte o mês inteiro dessa plataforma e importe de novo. Nenhuma venda foi alterada.' },
  sales_import_orders_required: { status: 409, message: 'Faltam os identificadores de pedido desse arquivo. Atualize a página (Ctrl+F5) e importe de novo. Nenhuma venda foi alterada.' },
  sales_import_day_level_required: { status: 409, message: 'O arquivo foi preparado no formato antigo (mensal). Atualize a página (Ctrl+F5) e importe de novo. Nenhuma venda foi alterada.' },
  sales_import_orders_mismatch: { status: 409, message: 'Os dias dos pedidos não batem com os dias das vendas do arquivo. Importe o arquivo de novo. Nenhuma venda foi alterada.' },
  sales_import_daily_mismatch: { status: 409, message: 'Os totais por dia do arquivo não batem com as linhas importadas. Importe o arquivo de novo. Nenhuma venda foi alterada.' },
  sales_import_platform_mismatch: { status: 409, message: 'A plataforma dos pedidos não é a plataforma desse lote de importação. Nada foi gravado. Atualize a página (Ctrl+F5) e importe o arquivo de novo.' },
  sales_import_generated_at_required: { status: 409, message: 'Faltou a data de geração do arquivo. Atualize a página (Ctrl+F5) e importe de novo. Nenhuma venda foi alterada.' },
  sales_import_reconciliation_failed: { status: 409, message: 'A conferência entre as vendas por dia e o resumo do mês não bateu, então nada foi salvo. Importe o arquivo de novo; se repetir, avise o suporte. Nenhuma venda foi alterada.' },
  sales_import_delete_blocked_v2: { status: 409, message: 'Essa importação já alimentou os resumos de vendas e não pode ser excluída por aqui, porque os resumos ficariam inconsistentes. Para desfazer, use a reversão documentada. Nenhum dado foi alterado.' }
};

function salesImportErrorCode(error) {
  const text = String(error?.message || '');
  return Object.keys(SALES_IMPORT_ERRORS).find(code => text.includes(code)) || null;
}

function errorResponse(error) {
  if (error instanceof OrderKeySecretError) {
    console.error('[Commerce] order key secret missing');
    return json({
      error: 'A chave de identificação de pedidos não está configurada no servidor. Nada foi importado. Peça ao responsável para cadastrar o segredo COMMERCE_ORDER_KEY_SECRET na Cloudflare.',
      technical_error: error.technicalCode,
      retryable: false
    }, 503);
  }
  if (error instanceof SupabaseReadError) {
    console.error(`[Commerce] Supabase RPC failed: ${error.code}`, error.message);
    const importCode = salesImportErrorCode(error);
    if (importCode) {
      return json({
        error: SALES_IMPORT_ERRORS[importCode].message,
        technical_error: importCode,
        retryable: false
      }, SALES_IMPORT_ERRORS[importCode].status);
    }
    const clientError = error.status >= 400 && error.status < 500 && !error.fallbackEligible;
    const periodRegression = String(error.message || '').includes('sales_import_period_regression');
    return json({
      error: periodRegression
        ? 'Esse arquivo termina antes do período de vendas que já está salvo para esse mês. Para substituir um mês parcial, importe o arquivo mais completo do mesmo mês.'
        : clientError
          ? 'Dados inválidos para a operação do Catálogo Comercial.'
          : 'Não foi possível acessar o Catálogo Comercial.',
      technical_error: periodRegression ? 'sales_import_period_regression' : error.code,
      // Só nome da função e mensagem curta do banco, para o admin saber o que falhou (rota exige login do GA).
      technical_detail: periodRegression ? undefined : String(error.message || '').slice(0, 200),
      retryable: Boolean(error.fallbackEligible)
    }, periodRegression ? 409 : (clientError ? 400 : (error.status >= 400 && error.status < 600 ? error.status : 502)));
  }

  console.error('[Commerce] unexpected error', error);
  return json({
    error: 'Erro interno no Catálogo Comercial.',
    technical_error: 'commerce_internal_error',
    retryable: false
  }, 500);
}

function paginationPayload(result) {
  const items = Array.isArray(result?.items) ? result.items : [];
  const total = items.length ? Number(items[0]?.total_count || 0) : 0;
  const cleaned = items.map(({ total_count: _totalCount, ...item }) => item);
  return {
    items: cleaned,
    pagination: {
      limit: Number(result?.limit || 50),
      offset: Number(result?.offset || 0),
      total
    }
  };
}

export async function handleCommerceAdminRequest(request, env) {
  const url = new URL(request.url);
  if (isCacheableReadPath(request.method, url.pathname, BASE_PATH)) {
    return cachedRead(request, () => handleCommerceAdminRequestUncached(request, env));
  }
  // Visão estratégica, Central de decisões e Evolução ABC: mesmo cache de 5 min (zerado por qualquer gravação, ?fresh=1 ignora),
  // mas só guarda resposta completa (sem falha parcial nem parte indisponível).
  if (isCacheableViewPath(request.method, url.pathname, BASE_PATH)) {
    return cachedRead(request, () => handleCommerceAdminRequestUncached(request, env), { shouldStore: isHealthyViewBody });
  }
  return handleCommerceAdminRequestUncached(request, env);
}

async function handleCommerceAdminRequestUncached(request, env) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = String(request.method || 'GET').toUpperCase();
  if (pathname !== BASE_PATH && !pathname.startsWith(`${BASE_PATH}/`)) return null;

  try {
    // Inteligência de Mercado: rotas autenticadas pelo router administrativo; sem cache.
    if(method==='GET'&&pathname===BASE_PATH+'/market-intelligence/births'){
      const year=query(url,'year');
      if(year!==null&&!/^20\d{2}$/.test(year))return json({error:'Ano inválido.'},400);
      return json(await marketRead(env,year===null?null:Number(year)));
    }
    if(method==='POST'&&pathname===BASE_PATH+'/market-intelligence/births'){
      if(!commerceCommitEnabled(env))return json({error:'Alterações comerciais desabilitadas.'},409);
      const raw=await request.text();
      if(raw.length>200000)return json({error:'Envie apenas os totais anuais de Brasil e UFs.'},400);
      let body;try{body=JSON.parse(raw);}catch{return json({error:'Arquivo inválido.'},400);}
      if(!validateSinascYear(body)||typeof body.filename!=='string'||!body.filename.trim())return json({error:'Informe uma base anual completa, sem duplicidades e com totais conciliados.'},400);
      return json(await marketImport(env,{year:body.year,rows:body.rows,filename:body.filename.trim().slice(0,200),actor:operatorName(request)}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/market-intelligence/sales'){
      const sex=query(url,'sex');
      const period=marketPeriod(query(url,'year'),query(url,'month')||'',query(url,'through')||'');
      if(!period||!['F','M'].includes(sex))return json({error:'Recorte inválido.'},400);
      const platform=query(url,'platform')||'SHOPEE';
      if(!['ALL','SHOPEE','ML_NOVO','ML_ANTIGO','AMAZON'].includes(platform))return json({error:'Plataforma inválida.'},400);
      return json(await marketSales(env,{period,sex,platform}));
    }

    if (method === 'GET' && (pathname === BASE_PATH || pathname === `${BASE_PATH}/dashboard`)) {
      return json(await commerceDashboard(env));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/health`) {
      const database = await commerceDatabaseHealth(env);
      return json({
        ok: database.ok === true,
        error: database.error || null,
        backend: 'supabase',
        commit_enabled: commerceCommitEnabled(env)
      });
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/management/products`) {
      const result = await commerceManagementProducts(env, {
        search: query(url, 'search'),
        category: query(url, 'category'),
        year: query(url, 'year'),
        presence: query(url, 'presence') || 'LINKED',
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      });
      return json(paginationPayload(result));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/management/product-summary`) {
      return json(await commerceManagementProductSummary(env));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/catalog/active-products`) {
      return json(await commerceActiveProductCatalog(env, {
        search: query(url, 'search'),
        marketplace: query(url, 'marketplace'),
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      }));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/scanner-pending`) {
      return json(await commerceScannerPendingActive(env,{
        search:query(url,'search'),
        limit:query(url,'limit'),
        offset:query(url,'offset')
      }));
    }
    if (method === 'POST' && pathname === `${BASE_PATH}/scanner-pending/link`) {
      const body = await bodyJson(request);
      if (!positiveId(body?.listing_id) || !positiveId(body?.scanner_product_id)
        || typeof body?.sku!=='string' || !body.sku.trim() || body.sku.length>120) {
        return json({error:'Selecione anúncio, produto Scanner e SKU válidos.'},400);
      }
      return json(await commerceLinkActiveAdScanner(env,{
        listingId:body.listing_id,scannerProductId:body.scanner_product_id,sku:body.sku
      }));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/sku-listings`) {
      return json(await commerceSkuListingGroups(env, {
        search: query(url,'search'),
        marketplace: query(url,'marketplace'),
        periodMonth: query(url,'month'),
        limit: query(url,'limit'),
        offset: query(url,'offset')
      }));
    }

    if (method === 'POST' && pathname === `${BASE_PATH}/sales/manual-listing`) {
      const body = await bodyJson(request);
      if (!body || !positiveId(body.listing_id) || !positiveId(body.product_id)
        || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(body.month || ''))
        || !Number.isSafeInteger(body.units) || body.units < 0 || body.units > 100000000) {
        return json({error:'Informe anúncio, produto, mês e unidades válidos.'},400);
      }
      return json(await commerceSaveListingSales(env, {
        listingId:body.listing_id,
        productId:body.product_id,
        periodMonth:body.month,
        units:body.units
      },operatorName(request)));
    }


    if (method === 'GET' && pathname === `${BASE_PATH}/sales/abc/window`) {
      const days=Number(query(url,'days')||30);
      const basis=query(url,'basis')||'REVENUE';
      const month=query(url,'month')||'';
      if(![7,30,60,90].includes(days)||!['REVENUE','UNITS'].includes(basis)
        ||(month&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)))
        return json({error:'Filtro de vendas inválido.'},400);
      return json(await commerceSalesAbcWindow(env,{
        days,basis,month,platform:query(url,'platform')||'TODAS'
      }));
    }
    if (method === 'GET' && pathname === `${BASE_PATH}/sales/abc/advertisements/window`) {
      const days=Number(query(url,'days')||30);
      const basis=query(url,'basis')||'REVENUE';
      const curve=query(url,'curve')||'A';
      const month=query(url,'month')||'';
      if(![7,30,60,90].includes(days)||!['REVENUE','UNITS'].includes(basis)
        ||!['A','B','C'].includes(curve)
        ||(month&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)))
        return json({error:'Filtro da Curva ABC inválido.'},400);
      return json(await commerceSalesAbcAdsWindow(env,{
        days,basis,curve,month,platform:query(url,'platform')||'TODAS',
        limit:query(url,'limit'),offset:query(url,'offset')
      }));
    }

    // Read-only sales without a confirmed active listing. Admin gateway required.
    if (method === 'GET' && pathname === `${BASE_PATH}/listings/manager/shopee/unlinked-sales`) {
      const days=Number(query(url,'days')??30);
      const month=query(url,'month')||'';
      const search=String(query(url,'search')||'');
      if(![0,7,30,60,90].includes(days)
        ||(days===0&&!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))
        ||(days!==0&&Boolean(month))||search.length>120)
        return json({error:'Período ou pesquisa das vendas sem vínculo inválidos.'},400);
      return json(await commerceShopeeUnlinkedSales(env,{
        days,month,search,limit:query(url,'limit'),offset:query(url,'offset')
      }));
    }
    // All routes remain behind the existing administrator gateway.
    if (method === 'GET' && pathname === `${BASE_PATH}/listings/manager/shopee/reconciliation`) {
      const state=String(query(url,'state')||'PENDING').toUpperCase();
      if (!['PENDING','APPROVED','REVIEWED'].includes(state)
        || String(query(url,'search')||'').length>120)
        return json({error:'Filtros de conciliação inválidos.'},400);
      return json(await commerceShopeeSkuReconciliationQueue(env,{
        state,search:query(url,'search'),limit:query(url,'limit'),offset:query(url,'offset')
      }));
    }
    if (method === 'POST' && pathname === `${BASE_PATH}/listings/manager/shopee/reconciliation/history/approve`) {
      const body=await bodyJson(request);
      const evidence=String(body?.evidence||'').trim();
      if (body?.confirmed!==true||evidence.length<8||evidence.length>500)
        return json({error:'Confirme a revisão do histórico sem anunciar vendas indevidas.'},400);
      return json(await commerceShopeeReviewUnlinkedHistory(env,{
        evidence,confirmed:true
      },operatorName(request)));
    }
    if (method === 'POST' && pathname === `${BASE_PATH}/listings/manager/shopee/reconciliation/history/reopen`) {
      const body=await bodyJson(request);
      const sku=String(body?.sku||'').trim();
      if (!sku||sku.length>160||body?.confirmed!==true)
        return json({error:'Confirme o SKU a reabrir para revisão.'},400);
      return json(await commerceShopeeReopenUnlinkedHistory(env,sku,operatorName(request)));
    }
    if (method === 'GET' && pathname === `${BASE_PATH}/listings/manager/shopee/reconciliation/candidates`) {
      const search=String(query(url,'search')||'').trim();
      if (search.length<2 || search.length>120)
        return json({error:'Informe pelo menos dois caracteres de busca.'},400);
      return json(await commerceShopeeSkuCandidates(env,search));
    }
    if (method === 'POST' && pathname === `${BASE_PATH}/listings/manager/shopee/reconciliation/approve`) {
      const body=await bodyJson(request);
      const variationId=positiveId(body?.variation_id);
      const sku=String(body?.sku||'').trim();
      const evidence=String(body?.evidence||'').trim();
      if (!variationId || !sku || sku.length>160 || evidence.length<8
        || evidence.length>500 || body?.confirmed!==true)
        return json({error:'Informe SKU, variação, justificativa e confirmação.'},400);
      return json(await commerceShopeeSkuConfirm(env,{
        sku,variation_id:variationId,evidence,confirmed:true
      },operatorName(request)));
    }
    if (method === 'POST' && pathname === `${BASE_PATH}/listings/manager/shopee/reconciliation/revoke`) {
      const body=await bodyJson(request);
      const sku=String(body?.sku||'').trim();
      if (!sku || sku.length>160 || body?.confirmed!==true)
        return json({error:'Confirme o SKU cujo vínculo será revogado.'},400);
      return json(await commerceShopeeSkuRevoke(env,sku,operatorName(request)));
    }

    const financeDetailMatch=pathname.match(/^\/api\/admin\/commerce\/listings\/manager\/(\d+)\/finance$/);
    if(method==='GET'&&financeDetailMatch){
      const listingId=positiveId(financeDetailMatch[1]);
      const days=Number(query(url,'days')??30);
      const month=query(url,'month')||'';
      if(!listingId||![0,7,30,60,90].includes(days)||
        (days===0&&!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))||
        (days!==0&&Boolean(month)))
        return json({error:'Filtros financeiros inválidos.'},400);
      return json(await commerceShopeeListingFinance(env,listingId,{days,month}));
    }
    // Shopee return/refund events only; no sales-import side effects.
    if(method==='POST'&&pathname===BASE_PATH+'/shopee/aftercare/reports'){
      if(Number(request.headers.get('content-length')||0)>1800000)
        return json({error:'Arquivo de pós-venda excede 1,8 MB.'},413);
      const input=await bodyJson(request);
      if(!input||!Array.isArray(input.requests)||input.requests.length<1||
          input.requests.length>3000)
        return json({error:'Relatório de pós-venda inválido.'},400);
      return json(await commerceImportShopeeAftercare(env,input));
    }
    const aftercareListing=pathname.match(/^\/api\/admin\/commerce\/listings\/manager\/([0-9]+)\/aftercare$/);
    if(method==='GET'&&aftercareListing)
      return json(await commerceShopeeAftercareListing(env,aftercareListing[1]));
    // Marketing attribution remains separate from imported order sales.
    if(method==='POST'&&pathname===BASE_PATH+'/shopee-ads/reports') {
      if(Number(request.headers.get('content-length')||0)>700000)
        return json({error:'Arquivo processado grande demais (limite 700 KB).'},413);
      const body=await bodyJson(request);
      const report=body?.report,rows=body?.rows;
      if(!report||!Array.isArray(rows)||rows.length<1||rows.length>1000)
        return json({error:'Relatório Shopee Ads inválido.'},400);
      const allowed=['GENERAL','TARGETING'].includes(report.kind)
        &&/^[0-9]{3,24}$/.test(String(report.shop_id||''))
        &&/^[a-f0-9]{64}$/.test(String(report.sha256||''));
      if(!allowed)return json({error:'Origem Shopee Ads inválida.'},400);
      return json(await commerceImportShopeeAdsReport(env,body));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/listings/manager/shopee-ads/coverage'){
      const raw=String(query(url,'ids')||'');
      if(!/^[1-9]\d*(?:,[1-9]\d*){0,49}$/.test(raw) || raw.length>800)
        return json({error:'Lista de anúncios Shopee Ads inválida.'},400);
      const ids=raw.split(',').map(Number);
      if(ids.some(id=>!Number.isSafeInteger(id))||new Set(ids).size!==ids.length)
        return json({error:'IDs de anúncios repetidos ou inválidos.'},400);
      return json(await commerceShopeeAdsCoverage(env,ids));
    }
    const sheetListing=pathname.match(/^\/api\/admin\/commerce\/listings\/manager\/([0-9]+)\/sheet$/);
    if(method==='GET'&&sheetListing){
      const listingId=positiveId(sheetListing[1]);
      const weeks=Number(query(url,'weeks')??26);
      if(!listingId||!Number.isInteger(weeks)||weeks<4||weeks>52)
        return json({error:'Filtros da ficha do anúncio inválidos.'},400);
      const sheet=await commerceShopeeListingSheet(env,listingId,{weeks});
      return sheet?json(sheet):json({error:'Anúncio não encontrado.'},404);
    }
    const adsListing=pathname.match(/^\/api\/admin\/commerce\/listings\/manager\/([0-9]+)\/shopee-ads$/);
    if(method==='GET'&&adsListing)
      return json(await commerceShopeeAdsListing(env,adsListing[1]));
    // Protegido pela mesma autenticação administrativa do router comercial.
    const listingTrafficPath=pathname.match(/^\/api\/admin\/commerce\/listings\/manager\/([0-9]+)\/traffic$/);
    if(listingTrafficPath&&method==='GET'){
      const start=String(query(url,'start')||''),end=String(query(url,'end')||'');
      if(!/^20\d{2}-\d{2}-\d{2}$/.test(start)||!/^20\d{2}-\d{2}-\d{2}$/.test(end))
        return json({error:'Informe o período exato do relatório.'},400);
      return json(await commerceListingTrafficWindow(env,listingTrafficPath[1],{start,end}));
    }
    if(listingTrafficPath&&method==='POST'){
      if(Number(request.headers.get('content-length')||0)>4096)
        return json({error:'Relatório de tráfego excede o tamanho permitido.'},413);
      const input=await bodyJson(request);
      if(!input)return json({error:'Relatório JSON inválido.'},400);
      const dateOk=s=>/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)
        &&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
      const start=String(input.start||''),end=String(input.end||'');
      const days=dateOk(start)&&dateOk(end)?(Date.parse(end)-Date.parse(start))/86400000+1:NaN;
      const numOk=value=>value==null||value===''||
        (typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=1e12);
      if(!Number.isInteger(days)||days<1||days>91||
        !['ALL','ORGANIC','PAID'].includes(input.scope)||
        String(input.source||'').trim().length<8||String(input.source||'').trim().length>200||
        !['visits','impressions','clicks','orders'].every(key=>numOk(input[key]))||
        ['visits','impressions','clicks','orders'].every(key=>input[key]==null||input[key]==='')||
        (input.clicks!=null&&input.impressions!=null&&Number(input.clicks)>Number(input.impressions)))
        return json({error:'Métricas ou período inválidos. Confira os campos do relatório.'},400);
      return json(await commerceSaveListingTraffic(env,listingTrafficPath[1],input,'Administrador'));
    }
    if (method === 'GET' && pathname === `${BASE_PATH}/listings/manager`) {
      const days = Number(query(url,'days') ?? 30);
      const status = String(query(url,'status') || 'ALL').toUpperCase();
      const platform = String(query(url,'platform') || 'TODAS').toUpperCase();
      const curve = String(query(url,'curve') || 'ALL').toUpperCase();
      const basis = String(query(url,'basis') || 'REVENUE').toUpperCase();
      const month = query(url,'month') || '';
      if (![0,7,30,60,90].includes(days)
        || !['ALL','SOLD','ZERO','VAR_ZERO','UNLINKED','LOW','RISING','FALLING','PENDING'].includes(status)
        || !['TODAS','MERCADO_LIVRE','ML_ANTIGO','ML_NOVO','SHOPEE','AMAZON','TIKTOK'].includes(platform)
        || !['ALL','A','B','C'].includes(curve)
        || !['REVENUE','UNITS'].includes(basis)
        || (days===0 && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
         || (days!==0 && Boolean(month))
        || String(query(url,'search')||'').length>150) {
        return json({error:'Filtros do Gestor de Anúncios inválidos.'},400);
      }
      return json(await commerceListingManager(env,{
        days,status,platform,curve,basis,month,search:query(url,'search'),
        limit:query(url,'limit'),offset:query(url,'offset')
      }));
    }
    if(method==='POST'&&pathname===BASE_PATH+'/shopee/performance/reports'){
      if(Number(request.headers.get('content-length')||0)>1800000)
        return json({error:'Arquivo de desempenho excede 1,8 MB.'},413);
      const input=await bodyJson(request);
      if(!input||!Array.isArray(input.rows)||input.rows.length<1||input.rows.length>3000)
        return json({error:'Relatório de desempenho inválido.'},400);
      return json(await commerceImportShopeePerformance(env,input));
    }
    if(method==='POST'&&pathname===BASE_PATH+'/ml/performance/reports'){
      if(Number(request.headers.get('content-length')||0)>2500000)
        return json({error:'Arquivo de desempenho excede 2,5 MB.'},413);
      const input=await bodyJson(request);
      if(!input||!Array.isArray(input.rows)||input.rows.length<1||input.rows.length>5000)
        return json({error:'Relatório de desempenho inválido.'},400);
      return json(await commerceImportMlPerformance(env,input));
    }
    if(method==='POST'&&pathname===BASE_PATH+'/amazon/performance/reports'){
      if(Number(request.headers.get('content-length')||0)>2500000)
        return json({error:'Arquivo de desempenho excede 2,5 MB.'},413);
      const input=await bodyJson(request);
      if(!input||!Array.isArray(input.rows)||input.rows.length<1||input.rows.length>5000)
        return json({error:'Relatório de desempenho inválido.'},400);
      return json(await commerceImportAmazonPerformance(env,input));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/shopee/why-stopped'){
      const days=Number(query(url,'days')||14);
      if(![7,14,30].includes(days))return json({error:'Filtro inválido. Escolha 7, 14 ou 30 dias.'},400);
      return json(await commerceShopeeWhyStopped(env,{days}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/ads-actions/ml-funnel'){
      const id=String(query(url,'id')||'').replace(/\D/g,'');
      if(!/^\d{6,14}$/.test(id))return json({error:'Anúncio inválido.'},400);
      return json(await commerceMlListingFunnel(env,{id}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/ads-actions/variation-months'){
      const id=String(query(url,'id')||'').replace(/\D/g,'');
      if(!/^\d{6,20}$/.test(id))return json({error:'Anúncio inválido.'},400);
      return json(await commerceShopeeVariationMonths(env,{id}));
    }
    if(method==='POST'&&pathname===BASE_PATH+'/ads-actions/changes-seen')return json(await commerceChangeSeen(env));
    if(method==='GET'&&pathname===BASE_PATH+'/ads-actions'){
      const days=Number(query(url,'days')||30);
      if(![30,60,90].includes(days))return json({error:'Filtro inválido. Escolha 30, 60 ou 90 dias.'},400);
      const adsData=await commerceAdsActions(env,{days});
      // GA-031: "o que mudou desde a última importação". Falha aqui nunca derruba o Diagnóstico.
      let changes=null;
      try{
        if(Array.isArray(adsData?.listings)&&adsData.listings.length){
          const current=snapshotPayload(adsData);
          changes=buildChanges(current,await commerceChangeSnapshot(env,{days,payload:current}));
        }
      }catch{changes=null;}
      // view=card: só o que o card Atenção do painel precisa (evita levar a lista inteira de anúncios para a tela inicial).
      if(query(url,'view')==='card')return json({days,window:adsData?.window||null,...cardBlocks(adsData,changes)});
      return json({...adsData,changes});
    }
    if(method==='GET'&&(pathname===BASE_PATH+'/problems/groups'||pathname===BASE_PATH+'/problems/platforms')){
      const days=Number(query(url,'days')||30);
      if(![30,60,90].includes(days))return json({error:'Filtro inválido. Escolha 30, 60 ou 90 dias.'},400);
      return json(pathname.endsWith('/groups')?await commerceProblemGroups(env,{days}):await commerceProblemPlatforms(env,{days}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/shopee/performance/latest')
      return json(await commerceShopeePerformanceLatest(env));
    if(method==='GET'&&pathname===BASE_PATH+'/ml/performance/latest')
      return json(await commerceMlPerformanceLatest(env));
    if(method==='GET'&&pathname===BASE_PATH+'/amazon/performance/latest')
      return json(await commerceAmazonPerformanceLatest(env,{report:query(url,'report')}));
    if(method==='GET'&&pathname===BASE_PATH+'/listings/manager/performance-diagnosis'){
      const ids=String(query(url,'ids')||'').split(',').filter(Boolean);
      if(ids.length>200||ids.some(id=>!/^[0-9]+$/.test(id)))
        return json({error:'Filtro de diagnóstico inválido.'},400);
      return json(await commerceListingPerformanceDiagnosis(env,{ids}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/listings/manager/sales-breakdown'){
      const ids=String(query(url,'ids')||'').split(',').filter(Boolean);
      if(ids.length>200||ids.some(id=>!/^[0-9]+$/.test(id)))
        return json({error:'Filtro de vendas por dia e semana inválido.'},400);
      const anchor=query(url,'anchor')==='last_sale'?'last_sale':'last_day';
      return json(await commerceListingSalesBreakdown(env,{ids,anchor}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/listings/manager/sales-months'){
      const ids=String(query(url,'ids')||'').split(',').filter(Boolean);
      if(ids.length>200||ids.some(id=>!/^[0-9]+$/.test(id)))
        return json({error:'Filtro de vendas por mês inválido.'},400);
      return json(await commerceListingSalesMonths(env,{ids,daily:query(url,'daily')==='1'}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-compare/families/catalog'){
      const search=String(query(url,'search')||'');
      if(search.length>120)return json({error:'Busca de produto muito longa.'},400);
      return json(await commerceProductFamilyCatalog(env,search));
    }
    if(method==='POST'&&pathname===BASE_PATH+'/sales-compare/families'){
      const input=await bodyJson(request);
      const name=String(input?.name||'').trim(),model=String(input?.model||'').trim();
      const format=String(input?.format||'').trim();
      const category=positiveId(input?.category_id);
      const familyId=input?.family_id==null?null:positiveId(input.family_id);
      if(!input||name.length<3||name.length>120||model.length<2||model.length>120
        ||!format||format.length>60||!category||(input.family_id!=null&&!familyId))
        return json({error:'Preencha nome, modelo, formato e categoria válidos.'},400);
      return json(await commerceProductFamilySave(env,{family_id:familyId,name,model,format,category_id:category},operatorName(request)));
    }
    if(method==='POST'&&pathname===BASE_PATH+'/sales-compare/families/member'){
      const input=await bodyJson(request);
      if(!positiveId(input?.family_id)||!positiveId(input?.product_id)
        ||typeof input?.assign!=='boolean'||input?.confirmed!==true
        ||String(input?.evidence||'').trim().length<8||String(input?.evidence||'').trim().length>500)
        return json({error:'Confirme o vínculo e informe uma justificativa de 8 a 500 caracteres.'},400);
      return json(await commerceProductFamilyMemberSet(env,input,operatorName(request)));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-compare/families/report'){
      const platform=String(query(url,'platform')||'SHOPEE').toUpperCase();
      const year=Number(query(url,'year')),base=Number(query(url,'base'));
      const familyId=query(url,'family_id')==null?null:positiveId(query(url,'family_id'));
      if(!['SHOPEE','ML_ANTIGO','ML_NOVO','MERCADO_LIVRE','TODAS'].includes(platform)
        ||!Number.isInteger(year)||year<2021||year>2100||base!==year-1
        ||(query(url,'family_id')!=null&&!familyId))
        return json({error:'Filtros de famílias inválidos.'},400);
      return json(await commerceAnnualFamilyReport(env,{platform,year,base,familyId}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-compare/categories-timeline'){
      const platform=String(query(url,'platform')||'SHOPEE').toUpperCase();
      const year=Number(query(url,'year')),month=Number(query(url,'month'));
      const cat=String(query(url,'cat')||''),sub=String(query(url,'sub')||'');
      const weekRaw=query(url,'week'),week=weekRaw?Number(weekRaw):null;
      if(!['SHOPEE','ML_ANTIGO','ML_NOVO','TODAS'].includes(platform)
        ||!Number.isInteger(year)||year<2021||year>2100
        ||!Number.isInteger(month)||month<1||month>12
        ||!cat.trim()||cat.length>120||sub.length>120
        ||(week!=null&&(!Number.isInteger(week)||week<1||week>5)))
        return json({error:'Filtro temporal de categorias inválido.'},400);
      return json(await commerceCategoriesTimeline(env,{platform,year,month,cat,sub,week}));
    }
    if(method==='GET'&&(pathname===BASE_PATH+'/sales-compare/categories'||pathname===BASE_PATH+'/sales-compare/categories-sub'||pathname===BASE_PATH+'/sales-compare/categories-col')){
      const platform=String(query(url,'platform')||'SHOPEE').toUpperCase();
      const mode=String(query(url,'mode')||'ytd');
      const yearRaw=query(url,'year'),year=yearRaw?Number(yearRaw):null;
      const month=Number(query(url,'month')||0),days=Number(query(url,'days')||0);
      const sub=pathname.endsWith('categories-sub')||pathname.endsWith('categories-col');
      const cat=String(query(url,'cat')||''),subName=String(query(url,pathname.endsWith('categories-col')?'col':'sub')||'');
      if(!['SHOPEE','ML_ANTIGO','ML_NOVO','TODAS'].includes(platform)||!['ytd','month','days'].includes(mode)||
         (yearRaw&&(!Number.isInteger(year)||year<2020||year>2100))||
         (mode==='month'&&!(Number.isInteger(month)&&month>=1&&month<=12))||
         (mode==='days'&&!(Number.isInteger(days)&&days>=1&&days<=99))||
         (sub&&(!cat||!subName||cat.length>120||subName.length>120)))
        return json({error:'Filtro de categorias inválido.'},400);
      const opts={platform,year,mode,month,days};
      if(pathname.endsWith('categories-col'))return json(await commerceCategoriesCol(env,{...opts,cat,col:subName}));
      return json(sub?await commerceCategoriesSub(env,{...opts,cat,sub:subName}):await commerceCategories(env,opts));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-compare/annual-coverage'){
      return json(await commerceAnnualCoverage(env));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-compare/annual'){
      const platform=String(query(url,'platform')||'SHOPEE').toUpperCase();
      const gran=String(query(url,'gran')||'month');
      if(!['SHOPEE','ML_ANTIGO','ML_NOVO','TODAS'].includes(platform)||!['day','week','month'].includes(gran))
        return json({error:'Filtro do comparativo anual inválido.'},400);
      const year=query(url,'year')?Number(query(url,'year')):null;
      const base=query(url,'base')?Number(query(url,'base')):null;
      return json(await commerceAnnualCompare(env,{platform,gran,year,base}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/listings/manager/price-signal'){
      const ids=String(query(url,'ids')||'').split(',').filter(Boolean);
      const days=Number(query(url,'days')||30);
      if(ids.length>200||ids.some(id=>!/^[0-9]+$/.test(id))||![7,30,60,90].includes(days))
        return json({error:'Filtro de preço e vendas inválido.'},400);
      return json(await commerceListingPriceSignal(env,{ids,days}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard/series'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      const days=Number(query(url,'days')||30);
      const month=String(query(url,'month')||'');
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)||![7,30,60,90].includes(days)||(month&&!PERIOD_RE.test(month)))
        return json({error:'Filtro do dashboard inválido.'},400);
      return json(await commerceSalesDashboardSeriesV1(env,{platform,days,month}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard/segment-series'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      const days=Number(query(url,'days')||30);
      const segment=String(query(url,'segment')||'').toLowerCase();
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO'].includes(platform)||![7,30,60,90].includes(days)||!['drops','stopped','best','a','b','c'].includes(segment))
        return json({error:'Filtro do dashboard inválido.'},400);
      return json(await commerceSalesDashboardSegmentSeriesV1(env,{platform,days,segment}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard/overview'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      const days=Number(query(url,'days')||30);
      const month=String(query(url,'month')||'');
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)||![0,7,30,60,90].includes(days)||(month&&!PERIOD_RE.test(month)))
        return json({error:'Filtro do dashboard inválido.'},400);
      return json(await commerceSalesDashboardOverviewV1(env,{platform,days,month}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard/report-no-sales'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      const days=Number(query(url,'days')||90);
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)||![7,30,60,90].includes(days))
        return json({error:'Filtro do relatório inválido. Escolha 7, 30, 60 ou 90 dias.'},400);
      return json(await commerceSalesReportNoSalesV1(env,{platform,days}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard/month-series'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      const month=String(query(url,'month')||'');
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO'].includes(platform)||!MONTH_RE.test(month))
        return json({error:'Filtro do dashboard inválido.'},400);
      return json(await commerceSalesDashboardMonthSeriesV1(env,{platform,month}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard/monthly'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform))
        return json({error:'Filtro do dashboard inválido.'},400);
      return json(await commerceSalesDashboardMonthlyV1(env,{platform}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard/cohorts/detail'){
      const platform=String(query(url,'platform')||'').toUpperCase();
      const listing=String(query(url,'listing')||'').trim();
      if(!['SHOPEE','ML'].includes(platform)||!/^[A-Za-z0-9._|-]{1,60}$/.test(listing))
        return json({error:'Filtro do detalhe inválido.'},400);
      return json(await commerceListingCohortDetailV1(env,{platform,listing}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard/cohorts'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform))
        return json({error:'Filtro do dashboard inválido.'},400);
      // ML Antigo e ML Novo são contas diferentes: o filtro vai por conta, nunca juntas.
      return json(await commerceListingCohortsV1(env,{platform:platform.startsWith('ML_')?'ML':platform,account:platform==='ML_ANTIGO'?'ANTIGO':platform==='ML_NOVO'?'NOVO':null}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard/shipping'){
      const start=String(query(url,'start')||''),end=String(query(url,'end')||'');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end))return json({error:'Período inválido.'},400);
      return json(await commerceDashboardShippingSplitV1(env,{start,end}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard/abc'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      const start=String(query(url,'start')||''),end=String(query(url,'end')||'');
      const dateOk=v=>!v||/^\d{4}-\d{2}-\d{2}$/.test(v);
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)||!dateOk(start)||!dateOk(end))
        return json({error:'Filtro da Curva ABC inválido.'},400);
      return json(await commerceDashboardAbcV2(env,{platform,start,end}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/sales-dashboard'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      const days=Number(query(url,'days')||30);
      const month=String(query(url,'month')||'');
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)||![0,7,30,60,90].includes(days)||(month&&!PERIOD_RE.test(month)))
        return json({error:'Filtro do dashboard inválido.'},400);
      return json(await commerceSalesDashboardV1(env,{platform,days,month}));
    }
    // GA-013 — Visão estratégica por conta (somente leitura). Cache de borda de 5 min só para resposta completa (isCacheableViewPath).
    if(method==='GET'&&pathname===BASE_PATH+'/strategic-view'){
      const platform=String(query(url,'platform')||'').toUpperCase();
      const days=Number(query(url,'days')||7);
      if(!['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)||![7,30,60,90].includes(days))
        return json({error:'Filtro da Visão estratégica inválido.'},400);
      return abcJsonResponse(await commerceStrategicViewV1(env,{platform,days}),'strategic','ga_strategic'); // GA-P02: métricas + volume; no-store
    }
    // GA-014 — Central de decisões comerciais (somente leitura; só GET). Cache de borda de 5 min só para resposta completa (isCacheableViewPath).
    if(method==='GET'&&pathname===BASE_PATH+'/decision-center'){
      const platform=String(query(url,'platform')||'').toUpperCase();
      const days=Number(query(url,'days')||7);
      if(!['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)||![7,30].includes(days))
        return json({error:'Filtro da Central de decisões inválido.'},400);
      return json(await commerceDecisionCenterV1(env,{platform,days}));
    }
    // GA-015 — Evolução da Curva ABC por produto (somente leitura, só unidades). Cache de borda de 5 min só para resposta completa (isCacheableViewPath).
    if(method==='GET'&&pathname===BASE_PATH+'/abc-evolution'){
      const platform=String(query(url,'platform')||'').toUpperCase();
      const mode=String(query(url,'mode')||'7d');
      const month=query(url,'month')||null;
      if(!['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform)||!['7d','30d','mensal','anual'].includes(mode)||(month!=null&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)))
        return json({error:'Filtro da Evolução ABC inválido.'},400);
      return abcJsonResponse(await commerceAbcEvolutionV1(env,{platform,mode,month}),'indicators');
    }
    // GA-P01 — histórico mensal e individual da Evolução ABC, pedido pela tela só quando precisa. POST SOMENTE DE LEITURA: a lista de SKUs vai no
    // corpo (URL de 200 SKUs passaria do limite e apareceria em logs). Nada é gravado; o edge-router não invalida o cache por esta rota.
    if(method==='POST'&&pathname===BASE_PATH+'/abc-evolution/history'){
      const text=await request.text();
      if(text.length>MAX_BODY_CHARS)return json({error:'Lista de SKUs inválida.'},400);
      let body=null;try{body=JSON.parse(text);}catch{return json({error:'Lista de SKUs inválida.'},400);}
      const parsed=parseAbcHistoryRequest(url,body);
      if(parsed.error)return json({error:parsed.error},400);
      return abcJsonResponse(await commerceAbcHistoryV1(env,parsed.value),'history');
    }
    // Vendas da Amazon (pedidos do Bling). Tabela própria; não altera nenhuma tela de vendas das outras plataformas.
    if(method==='GET'&&pathname===BASE_PATH+'/amazon/sales')return json(await commerceAmazonSalesDashboard(env));
    if(method==='POST'&&pathname===BASE_PATH+'/amazon/sales/imports'){
      const body=await bodyJson(request);
      const filename=String(body?.filename||'').trim().slice(0,200);
      if(!filename)return json({error:'filename é obrigatório.'},400);
      return json({import_id:await commerceAmazonImportStart(env,{filename,createdBy:operatorName(request)})},201);
    }
    const amazonImportMatch=pathname.match(/^\/api\/admin\/commerce\/amazon\/sales\/imports\/(\d+)\/(lines|finish)$/);
    if(method==='POST'&&amazonImportMatch){
      const importId=positiveId(amazonImportMatch[1]);
      if(!importId)return json({error:'import_id inválido.'},400);
      if(amazonImportMatch[2]==='finish')return json(await commerceAmazonImportFinish(env,importId));
      const body=await bodyJson(request);
      const lines=body?.lines;
      const okLine=l=>l&&typeof l.o==='string'&&typeof l.s==='string'&&typeof l.d==='string'&&Number.isInteger(l.u)&&l.u>=0&&typeof l.r==='number'&&(l.f==null||(typeof l.f==='string'&&/^\d{2}$/.test(l.f)));
      if(!Array.isArray(lines)||lines.length<1||lines.length>1000||!lines.every(okLine))return json({error:'lines deve conter entre 1 e 1000 linhas válidas.'},400);
      return json(await commerceAmazonImportLines(env,importId,lines));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/data-quality'){
      const platform=String(query(url,'platform')||'').toUpperCase();
      if(!['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON'].includes(platform))
        return json({error:'Plataforma da qualidade dos dados inválida.'},400);
      const start=String(query(url,'start')||'');
      const end=String(query(url,'end')||'');
      const isoDay=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v));
      if((start&&!isoDay(start))||(end&&!isoDay(end)))return json({error:'Período inválido: use AAAA-MM-DD.'},400);
      if(start&&end&&(start>end||(Date.parse(end)-Date.parse(start))/86400000>1100))
        return json({error:'Período inválido: início depois do fim ou maior que 1100 dias.'},400);
      const detail=String(query(url,'detail')||'0')==='1';
      return json(await commerceDataQuality(env,{platform,start:start||null,end:end||null,detail}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/imports/status')return json(await commerceImportStatus(env));
    if(method==='GET'&&pathname===BASE_PATH+'/sales/import-history'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO'].includes(platform))
        return json({error:'Plataforma do histórico de importações inválida.'},400);
      return json(await commerceSalesImportHistory(env,{platform,limit:query(url,'limit'),offset:query(url,'offset')}));
    }
    if(method==='GET'&&pathname===BASE_PATH+'/listings/manager/variation-review'){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      const days=Number(query(url,'days')??30);
      const search=String(query(url,'search')||'');
      const onlyZero=String(query(url,'only_zero')||'0');
      if(!['TODAS','SHOPEE','MERCADO_LIVRE','ML_ANTIGO','ML_NOVO'].includes(platform)
        ||![30,60,90].includes(days)||search.length>120
        ||!['0','1'].includes(onlyZero))
        return json({error:'Filtro inválido para revisão de variações.'},400);
      return json(await commerceVariationReview(env,{
        platform,days,search,onlyZero:onlyZero==='1',
        limit:query(url,'limit'),offset:query(url,'offset')
      }));
    }
    if (method === 'GET' && pathname === `${BASE_PATH}/listings/manager/monthly`) {
      const platform = String(query(url,'platform') || 'TODAS').toUpperCase();
      if (!['TODAS','MERCADO_LIVRE','ML_ANTIGO','ML_NOVO','SHOPEE','AMAZON','TIKTOK'].includes(platform)) {
        return json({error:'Plataforma inválida.'},400);
      }
      return json(await commerceListingManagerMonthly(env,platform));
    }
    // Source-complete sales totals (all imported SKUs and listing IDs).
    if(method==='GET'&&pathname===`${BASE_PATH}/listings/manager/imported-totals`){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      const start=String(query(url,'start')||'');
      const end=String(query(url,'end')||'');
      const monthly=String(query(url,'monthly')||'0')==='1';
      const validDate=s=>/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)
        &&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
      const diff=validDate(start)&&validDate(end)
        ?(Date.parse(end)-Date.parse(start))/86400000:NaN;
      if(!['TODAS','SHOPEE','MERCADO_LIVRE','ML_ANTIGO','ML_NOVO','AMAZON','TIKTOK'].includes(platform)
        ||!Number.isFinite(diff)||diff<0||diff>90
        ||(monthly&&(start.slice(0,7)!==end.slice(0,7)||!start.endsWith('-01'))))
        return json({error:'Período de vendas importadas inválido.'},400);
      return json(await commerceImportedSalesTotals(env,{platform,start,end,monthly}));
    }
    const orderMetricsPath=pathname.match(/^\/api\/admin\/commerce\/listings\/manager(?:\/([0-9]+))?\/orders$/);
    if(method==='GET'&&orderMetricsPath){
      const platform=String(query(url,'platform')||'TODAS').toUpperCase();
      const days=Number(query(url,'days')??30);
      const month=String(query(url,'month')||'');
      if(!['TODAS','SHOPEE','ML_ANTIGO','ML_NOVO','MERCADO_LIVRE','AMAZON','TIKTOK'].includes(platform)
        ||![0,7,30,60,90].includes(days)
        ||(days===0&&!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))
        ||(days!==0&&Boolean(month)))
        return json({error:'Filtro inválido para pedidos e ticket médio.'},400);
      return json(await commerceOrderMetrics(env,{
        platform,days,month,listingId:orderMetricsPath[1]||null
      }));
    }
    const listingMonths = pathname.match(/^\/api\/admin\/commerce\/listings\/manager\/([0-9]+)\/months$/);
    if (method === 'GET' && listingMonths) {
      return json(await commerceListingManagerMonths(env, listingMonths[1]));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/sales/velocity`) {
      const days = Number(query(url,'days') || 30);
      const status = String(query(url,'status') || 'ALL').toUpperCase();
      const platform = String(query(url,'platform') || 'TODAS').toUpperCase();
      const month = query(url,'month') || '';
      if (![7,30,60,90].includes(days) ||
        !['ALL','SOLD','ZERO','LOW','RISING'].includes(status) ||
        !['TODAS','MERCADO_LIVRE','SHOPEE','AMAZON','ML_NOVO','ML_ANTIGO'].includes(platform) ||
        (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) {
        return json({error:'Filtros de desempenho inválidos.'},400);
      }
      return json(await commerceSalesVelocity(env,{
        days,status,platform,month,
        limit:query(url,'limit'),
        offset:query(url,'offset')
      }));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/sales/abc/advertisements`) {
      const curve = String(query(url, 'curve') || 'A').toUpperCase();
      const basis = String(query(url, 'basis') || 'REVENUE').toUpperCase();
      if (!['A','B','C'].includes(curve) || !['REVENUE','UNITS'].includes(basis)) {
        return json({error:'Curva ou métrica ABC inválida.'},400);
      }
      return json(await commerceSalesAbcAds(env, {
        platform: query(url,'platform') || 'TODAS',
        periodStart: query(url,'period_start'),
        periodEnd: query(url,'period_end'),
        basis,curve,
        limit: query(url,'limit'),
        offset: query(url,'offset')
      }));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/sales/abc`) {
      const basis = query(url, 'basis') || 'REVENUE';
      if (!['REVENUE','UNITS'].includes(basis)) {
        return json({ error: 'Métrica ABC inválida.' }, 400);
      }
      return json(await commerceSalesAbc(env, {
        platform: query(url, 'platform') || 'TODAS',
        periodStart: query(url, 'period_start'),
        periodEnd: query(url, 'period_end'),
        basis
      }));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/sales/dashboard`) {
      return json(await commerceSalesDashboard(env, {
        platform: query(url, 'platform') || 'TODAS',
        periodStart: query(url, 'period_start'),
        periodEnd: query(url, 'period_end'),
        sku: query(url, 'sku'),
        status: query(url, 'status') || 'TODOS',
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      }));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/sales/product-performance`) {
      return json(await commerceSalesProductPerformance(env, {
        platform: query(url, 'platform') || 'TODAS',
        periodStart: query(url, 'period_start'),
        periodEnd: query(url, 'period_end'),
        situation: query(url, 'situation') || 'TODOS',
        search: query(url, 'search'),
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      }));
    }

    if(method==='POST'&&pathname===`${BASE_PATH}/sales/finance/source`){
      const body=await bodyJson(request);
      if(!body?.filename||!body?.sha256)return json({error:'Identificação do XLSX é obrigatória.'},400);
      return json(await commerceShopeeFinanceBackfillSource(env,{
        filename:body.filename,sha256:body.sha256
      }));
    }
    if(method==='POST'&&pathname===`${BASE_PATH}/sales/finance/activate`){
      const body=await bodyJson(request);
      if(!positiveId(body?.batch_id)||!body?.sha256)
        return json({error:'Confirme o lote e o hash do arquivo de origem.'},400);
      return json(await commerceShopeeFinanceBackfillActivate(env,{
        batchId:body.batch_id,sha256:body.sha256
      }));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/sales/imports`) {
      const result = await commerceSalesImportBatches(env, {
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      });
      return json(paginationPayload(result));
    }

    if (method === 'POST' && pathname === `${BASE_PATH}/sales/imports`) {
      const body = await bodyJson(request);
      const platform = String(body?.platform || '').trim().toUpperCase();
      const filename = String(body?.filename || '').trim();
      const sha256 = String(body?.sha256 || '').trim() || null;
      if (!['SHOPEE','ML_NOVO','ML_ANTIGO'].includes(platform)) {
        return json({ error: 'Plataforma de vendas inválida.' }, 400);
      }
      if (!filename) return json({ error: 'filename é obrigatório.' }, 400);
      if (/order[.]toship/i.test(filename)) {
        return json({
          error: SALES_IMPORT_ERRORS.sales_import_toship_blocked.message,
          technical_error: 'sales_import_toship_blocked',
          retryable: false
        }, 409);
      }
      if (sha256 && !/^[0-9a-f]{64}$/i.test(sha256)) {
        return json({ error: 'sha256 inválido.' }, 400);
      }
      const batchId = await commerceCreateSalesImport(env, {
        platform,
        filename,
        sha256,
        createdBy: operatorName(request)
      });
      return json({ batch_id: batchId }, 201);
    }

    const salesImportRowsMatch = pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/rows$/);
    if (method === 'POST' && salesImportRowsMatch) {
      const batchId = positiveId(salesImportRowsMatch[1]);
      const body = await bodyJson(request);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      if (!Array.isArray(body?.rows) || body.rows.length < 1 || body.rows.length > 100) {
        return json({ error: 'rows deve conter entre 1 e 100 linhas.' }, 400);
      }
      const accepted = await commerceAppendSalesImportRows(env, batchId, body.rows);
      return json({ batch_id: batchId, accepted_rows: accepted });
    }

    const salesImportOrdersMatch = pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/orders$/);
    if (method === 'POST' && salesImportOrdersMatch) {
      const batchId = positiveId(salesImportOrdersMatch[1]);
      const body = await bodyJson(request);
      const platform = String(body?.platform || '');
      const refs = body?.rows;
      if (!batchId || !['SHOPEE', 'ML_NOVO', 'ML_ANTIGO'].includes(platform)
        || !Array.isArray(refs) || refs.length < 1 || refs.length > ORDER_REF_MAX_BATCH) {
        return json({ error: `Lote de pedidos inválido (1 a ${ORDER_REF_MAX_BATCH} referências e plataforma válida).` }, 400);
      }
      // O número real do pedido só existe aqui, em memória: vira HMAC com o segredo do servidor e só a chave segue para o banco.
      const secret = orderKeySecret(env);
      let keys;
      try {
        keys = hashOrderRefs(secret, platform, refs);
      } catch {
        return json({ error: 'Referência de pedido inválida (data ou número).' }, 400);
      }
      const saved = await commerceAppendSalesImportOrders(env, batchId, platform, keys);
      return json({ batch_id: batchId, accepted_orders: saved });
    }

    const salesImportMetaMatch = pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/meta$/);
    if (method === 'POST' && salesImportMetaMatch) {
      const batchId = positiveId(salesImportMetaMatch[1]);
      const body = await bodyJson(request);
      const raw = body?.generated_at;
      const time = typeof raw === 'string' ? Date.parse(raw) : NaN;
      if (!batchId || !Number.isFinite(time) || time < Date.parse('2020-01-01T00:00:00Z')) {
        return json({ error: 'Data de geração do arquivo inválida.' }, 400);
      }
      await commerceSetSalesImportMeta(env, batchId, new Date(time).toISOString());
      return json({ batch_id: batchId, generated_at: new Date(time).toISOString() });
    }

    const sellerDailyMatch = pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/listing-daily$/);
    if (method === 'POST' && sellerDailyMatch) {
      const batchId = positiveId(sellerDailyMatch[1]);
      const body = await bodyJson(request);
      if (!batchId || !Array.isArray(body?.rows) || body.rows.length < 1 || body.rows.length > 100) {
        return json({error:'Lote de vendas por anúncio inválido.'},400);
      }
      const saved = await commerceAppendSalesListingDaily(env,batchId,body.rows);
      return json({batch_id:batchId,accepted_rows:saved});
    }

    const shopeeSkuDailyMatch = pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/sku-daily$/);
    if (method === 'POST' && shopeeSkuDailyMatch) {
      const batchId = positiveId(shopeeSkuDailyMatch[1]);
      const body = await bodyJson(request);
      if (!batchId || !Array.isArray(body?.rows) || body.rows.length < 1 || body.rows.length > 100)
        return json({error:'Lote diário Shopee inválido.'},400);
      const saved = await commerceAppendShopeeDailySku(env,batchId,body.rows);
      return json({batch_id:batchId,accepted_rows:saved});
    }

    const financeDailyMatch=pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/finance-daily$/);
    if(method==='POST'&&financeDailyMatch){
      const id=positiveId(financeDailyMatch[1]);
      const body=await bodyJson(request);
      if(!id||!Array.isArray(body?.rows)||body.rows.length<1||body.rows.length>100)
        return json({error:'Lote financeiro diário Shopee inválido.'},400);
      return json({accepted_rows:await commerceAppendShopeeFinanceDaily(env,id,body.rows,body.sha256)});
    }
    const shopeeFullMatch=pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/shopee-full$/);
    if(method==='POST'&&shopeeFullMatch){
      const id=positiveId(shopeeFullMatch[1]);
      const body=await bodyJson(request);
      if(!id||!Array.isArray(body?.rows)||body.rows.length<1||body.rows.length>100)
        return json({error:'Lote Full Shopee inválido.'},400);
      return json({accepted_rows:await commerceAppendShopeeFullDailyV1(env,id,body.rows)});
    }
    const shopeeExtrasMatch=pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/shopee-extras$/);
    if(method==='POST'&&shopeeExtrasMatch){
      const id=positiveId(shopeeExtrasMatch[1]);
      const body=await bodyJson(request);
      if(!id||!Array.isArray(body?.rows)||body.rows.length<1||body.rows.length>100)
        return json({error:'Lote de extras de pedidos Shopee inválido.'},400);
      return json({accepted_rows:await commerceAppendShopeeOrderExtrasV1(env,id,body.rows)});
    }
    const mlUfMatch=pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/ml-uf$/);
    if(method==='POST'&&mlUfMatch){
      const id=positiveId(mlUfMatch[1]);
      const body=await bodyJson(request);
      if(!id||!Array.isArray(body?.rows)||body.rows.length<1||body.rows.length>100)
        return json({error:'Lote de estados das vendas Mercado Livre inválido.'},400);
      return json({accepted_rows:await commerceAppendMlUfV1(env,id,body.rows)});
    }
    const financeMonthMatch=pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/finance-month$/);
    if(method==='POST'&&financeMonthMatch){
      const id=positiveId(financeMonthMatch[1]);
      const body=await bodyJson(request);
      if(!id||!Array.isArray(body?.rows)||body.rows.length<1||body.rows.length>100)
        return json({error:'Lote financeiro mensal Shopee inválido.'},400);
      return json({accepted_rows:await commerceAppendShopeeFinanceMonth(env,id,body.rows,body.sha256)});
    }
    const salesImportSummaryMatch = pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/summary$/);
    if (method === 'POST' && salesImportSummaryMatch) {
      const batchId = positiveId(salesImportSummaryMatch[1]);
      const body = await bodyJson(request);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      if (!Array.isArray(body?.rows) || body.rows.length < 1 || body.rows.length > 100) {
        return json({ error: 'rows deve conter entre 1 e 100 períodos.' }, 400);
      }
      const accepted = await commerceAppendSalesImportSummary(env, batchId, body.rows);
      return json({ batch_id: batchId, accepted_summaries: accepted });
    }

    const salesImportCommitMatch = pathname.match(/^\/api\/admin\/commerce\/sales\/imports\/(\d+)\/commit$/);
    if (method === 'POST' && salesImportCommitMatch) {
      const batchId = positiveId(salesImportCommitMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      return json(await commerceCommitSalesImport(env, batchId));
    }

    const managementLinkReviewMatch = pathname.match(/^\/api\/admin\/commerce\/management\/link-review\/(\d+)$/);
    if (method === 'GET' && managementLinkReviewMatch) {
      const sourceRowId = positiveId(managementLinkReviewMatch[1]);
      if (!sourceRowId) return json({ error: 'source_row_id inválido.' }, 400);
      return json(await commerceManagementLinkCandidates(env, sourceRowId));
    }

    const managementLinkResolveMatch = pathname.match(/^\/api\/admin\/commerce\/management\/link-review\/(\d+)\/resolve$/);
    if (method === 'POST' && managementLinkResolveMatch) {
      if (!commercePreviewSandbox(env)) {
        return json({
          error: 'A decisão de vínculo está habilitada somente no preview de homologação.',
          technical_error: 'commerce_preview_only',
          retryable: false
        }, 409);
      }
      const sourceRowId = positiveId(managementLinkResolveMatch[1]);
      const body = await bodyJson(request);
      const productId = positiveId(body?.product_id);
      if (!sourceRowId) return json({ error: 'source_row_id inválido.' }, 400);
      if (!productId) return json({ error: 'product_id é obrigatório.' }, 400);
      return json(await commerceResolveManagementLink(env, sourceRowId, productId, operatorName(request)));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/management`) {
      const result = await commerceManagement(env, {
        source: query(url, 'source') || 'AMAZON',
        search: query(url, 'search'),
        category: query(url, 'category'),
        updateStatus: query(url, 'update_status'),
        videoStatus: query(url, 'video_status'),
        listingStatus: query(url, 'listing_status'),
        imageStatus: query(url, 'image_status'),
        relationStatus: query(url, 'relation_status'),
        year: query(url, 'year'),
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      });
      return json(paginationPayload(result));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/management/options`) {
      return json(await commerceManagementFilterOptions(env, query(url, 'source') || 'AMAZON'));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/management/summary`) {
      return json(await commerceManagementSummary(env, query(url, 'source') || 'AMAZON'));
    }

    const managementDetailMatch = pathname.match(/^\/api\/admin\/commerce\/management\/(\d+)\/details$/);
    if (method === 'GET' && managementDetailMatch) {
      const sourceRowId = positiveId(managementDetailMatch[1]);
      if (!sourceRowId) return json({ error: 'source_row_id inválido.' }, 400);
      return json(await commerceManagementDetail(env, sourceRowId));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/products`) {
      const result = await commerceProducts(env, {
        search: query(url, 'search'),
        marketplace: query(url, 'marketplace'),
        presence: query(url, 'presence'),
        categoryId: query(url, 'category_id'),
        status: query(url, 'status'),
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      });
      return json(paginationPayload(result));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/products/nisti-sales-planning`) {
      const ids = String(query(url,'ids') || '').split(',').map(positiveId).filter(Boolean);
      if (!ids.length || ids.length > 100) return json({error:'Informe até 100 produtos válidos.'},400);
      return json(await nistiProductsSalesPlanning(env,{
        productIds:ids,platform:query(url,'platform'),months:query(url,'months')
      }));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/products/sales-planning`) {
      const ids = String(query(url,'ids') || '').split(',').map(positiveId).filter(Boolean);
      if (!ids.length || ids.length > 100) return json({ error:'Informe até 100 produtos válidos.' },400);
      return json(await commerceProductSalesPlanning(env,{
        productIds:ids,
        platform:query(url,'platform'),
        months:query(url,'months')
      }));
    }

    const productDetailMatch = pathname.match(/^\/api\/admin\/commerce\/products\/(\d+)\/details$/);
    if (method === 'GET' && productDetailMatch) {
      const productId = positiveId(productDetailMatch[1]);
      if (!productId) return json({ error: 'product_id inválido.' }, 400);
      return json(await commerceProductDetail(env, productId));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/listings/history`) {
      return json(await commerceListingHistory(env, {
        group: query(url, 'group') || 'ALL',
        accountCode: query(url, 'account_code') || 'ALL',
        limit: query(url, 'limit') || '30',
        offset: query(url, 'offset') || '0'
      }));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/listings`) {
      const result = await commerceListings(env, {
        search: query(url, 'search'),
        marketplace: query(url, 'marketplace'),
        status: query(url, 'status'),
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      });
      return json(paginationPayload(result));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/shopee-snapshot`) {
      const result = await commerceShopeeSnapshot(env, {
        search: query(url, 'search'),
        status: query(url, 'status'),
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      });
      return json(paginationPayload(result));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/reconciliation`) {
      const result = await commerceReconciliationQueue(env, {
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      });
      return json(paginationPayload(result));
    }

    const reconciliationResolveMatch = pathname.match(/^\/api\/admin\/commerce\/reconciliation\/(\d+)\/resolve$/);
    if (method === 'POST' && reconciliationResolveMatch) {
      const listingId = positiveId(reconciliationResolveMatch[1]);
      const body = await bodyJson(request);
      const action = String(body?.action || '').trim().toUpperCase();
      const productId = body?.product_id == null ? null : positiveId(body.product_id);
      const categoryId = body?.category_id == null ? null : positiveId(body.category_id);
      const productName = String(body?.product_name || '').trim() || null;
      const platformSkus = Array.isArray(body?.platform_skus)
        ? body.platform_skus.map(value => String(value || '').trim()).filter(Boolean).slice(0, 100)
        : null;

      if (!listingId) return json({ error: 'listing_id inválido.' }, 400);
      if (!['LINK_EXISTING', 'CREATE_NEW', 'MARK_RESOLVED'].includes(action)) {
        return json({ error: 'action inválida.' }, 400);
      }
      if (action === 'LINK_EXISTING' && !productId) {
        return json({ error: 'product_id é obrigatório para LINK_EXISTING.' }, 400);
      }
      if (action === 'CREATE_NEW' && !productName) {
        return json({ error: 'product_name é obrigatório para CREATE_NEW.' }, 400);
      }

      return json(await commerceResolveReconciliationListing(env, listingId, {
        action,
        productId,
        productName,
        categoryId,
        platformSkus,
        applyFamily: body?.apply_family === true,
        resolve: body?.resolve !== false,
        operator: operatorName(request)
      }));
    }

    if (method === 'GET' && pathname === `${BASE_PATH}/imports`) {
      const result = await commerceImportBatches(env, {
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      });
      return json(paginationPayload(result));
    }

    if (method === 'POST' && pathname === `${BASE_PATH}/imports`) {
      const body = await bodyJson(request);
      const marketplace = String(body?.marketplace || '').trim();
      const filename = String(body?.filename || '').trim();
      const sha256 = String(body?.sha256 || '').trim() || null;
      if (!marketplace || !filename) {
        return json({ error: 'marketplace e filename são obrigatórios.' }, 400);
      }
      if (sha256 && !/^[0-9a-f]{64}$/i.test(sha256)) {
        return json({ error: 'sha256 inválido.' }, 400);
      }
      if (marketplace.toUpperCase() === 'MERCADO_LIVRE' && !['ANTIGO','NOVO'].includes(String(body?.account_code || '').toUpperCase())) {
        return json({ error: 'Selecione Conta Antiga ou Conta Nova para o Mercado Livre.' }, 400);
      }
      const batchId = await commerceCreateImportBatch(env, {
        marketplace,
        filename,
        sha256,
        accountCode: body?.account_code,
        createdBy: operatorName(request)
      });
      return json({ batch_id: batchId }, 201);
    }

    const yearTargetsMatch = pathname.match(/^\/api\/admin\/commerce\/imports\/(\d+)\/year-targets$/);
    if (method === 'GET' && yearTargetsMatch) {
      const batchId = positiveId(yearTargetsMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      return json(await commerceCatalogYearTargets(env, batchId));
    }

    const yearDecisionMatch = pathname.match(/^\/api\/admin\/commerce\/import-rows\/(\d+)\/year-decision$/);
    if (method === 'POST' && yearDecisionMatch) {
      const rowId = positiveId(yearDecisionMatch[1]);
      const body = await bodyJson(request);
      if (!rowId || !['REGISTER_PENDING','CONFIRM_PLATFORM'].includes(body?.action)) {
        return json({ error: 'Ação de atualização PB27 inválida.' }, 400);
      }
      return json(await commerceCatalogYearDecision(env, rowId, body.action, operatorName(request)));
    }

    const importBatchMatch = pathname.match(/^\/api\/admin\/commerce\/imports\/(\d+)$/);
    if (method === 'DELETE' && importBatchMatch) {
      const batchId = positiveId(importBatchMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      if (!commerceCommitEnabled(env)) return json({ error: 'Alterações comerciais desabilitadas.' }, 409);
      const batch = await commerceImportBatch(env, batchId);
      if (!batch) return json({ error: 'Importação não encontrada.' }, 404);
      if (batch.status === 'COMMITTED') {
        return json({ error: 'Importação já confirmada. O histórico não pode ser apagado por esta ação.' }, 409);
      }
      return json(await commerceDeleteImportBatch(env, batchId));
    }
    if (method === 'GET' && importBatchMatch) {
      const batchId = positiveId(importBatchMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      const batch = await commerceImportBatch(env, batchId);
      return batch ? json(batch) : json({ error: 'Importação não encontrada.' }, 404);
    }

    const importRowsMatch = pathname.match(/^\/api\/admin\/commerce\/imports\/(\d+)\/rows$/);
    if (method === 'POST' && importRowsMatch) {
      const batchId = positiveId(importRowsMatch[1]);
      const body = await bodyJson(request);
      const rows = body?.rows;
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
        return json({ error: 'rows deve conter entre 1 e 100 linhas.' }, 400);
      }
      const inserted = await commerceAppendImportRows(env, batchId, rows);
      return json({ batch_id: batchId, accepted_rows: inserted });
    }

    if (method === 'GET' && importRowsMatch) {
      const batchId = positiveId(importRowsMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      const result = await commerceImportRows(env, batchId, {
        status: query(url, 'status'),
        limit: query(url, 'limit'),
        offset: query(url, 'offset')
      });
      return json(paginationPayload(result));
    }

    const importFinalizeMatch = pathname.match(/^\/api\/admin\/commerce\/imports\/(\d+)\/finalize$/);
    if (method === 'POST' && importFinalizeMatch) {
      const batchId = positiveId(importFinalizeMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      return json(await commerceFinalizeImportBatch(env, batchId));
    }

    const importReconcileMatch = pathname.match(/^\/api\/admin\/commerce\/imports\/(\d+)\/reconcile$/);
    if (method === 'POST' && importReconcileMatch) {
      const batchId = positiveId(importReconcileMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      return json(await commerceReconcileImportBatch(env, batchId));
    }

    const importApproveNewMatch = pathname.match(/^\/api\/admin\/commerce\/imports\/(\d+)\/approve-new$/);
    if (method === 'POST' && importApproveNewMatch) {
      const batchId = positiveId(importApproveNewMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      const approved = await commerceApproveNewRows(env, batchId);
      return json({ batch_id: batchId, approved_new_rows: approved });
    }

    const importApproveProbableMatch = pathname.match(/^\/api\/admin\/commerce\/imports\/(\d+)\/approve-probable$/);
    if (method === 'POST' && importApproveProbableMatch) {
      const batchId = positiveId(importApproveProbableMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      return json(await commerceApproveProbableRows(env, batchId));
    }

    const importStatesMatch = pathname.match(/^\/api\/admin\/commerce\/imports\/(\d+)\/sync-listing-statuses$/);
    if (method === 'POST' && importStatesMatch) {
      const batchId = positiveId(importStatesMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      if (!commerceCommitEnabled(env)) return json({ error: 'Atualizações comerciais desabilitadas.' }, 409);
      return json(await commerceSyncImportListingStates(env, batchId));
    }

    const importCommitMatch = pathname.match(/^\/api\/admin\/commerce\/imports\/(\d+)\/commit$/);
    if (method === 'POST' && importCommitMatch) {
      const batchId = positiveId(importCommitMatch[1]);
      if (!batchId) return json({ error: 'batch_id inválido.' }, 400);
      if (!commerceCommitEnabled(env)) {
        return json({
          error: 'Commit do Catálogo Comercial desabilitado neste ambiente.',
          technical_error: 'commerce_commit_disabled',
          retryable: false
        }, 409);
      }
      return json(await commerceCommitImportBatch(env, batchId));
    }

    const importDecisionMatch = pathname.match(/^\/api\/admin\/commerce\/import-rows\/(\d+)\/decision$/);
    if (method === 'POST' && importDecisionMatch) {
      const rowId = positiveId(importDecisionMatch[1]);
      const body = await bodyJson(request);
      const action = String(body?.action || '').trim().toUpperCase();
      const productId = body?.product_id == null ? null : positiveId(body.product_id);
      if (!rowId) return json({ error: 'row_id inválido.' }, 400);
      if (!['CONFIRM_PRODUCT', 'CREATE_NEW', 'IGNORE'].includes(action)) {
        return json({ error: 'action inválida.' }, 400);
      }
      if (action === 'CONFIRM_PRODUCT' && !productId) {
        return json({ error: 'product_id é obrigatório para CONFIRM_PRODUCT.' }, 400);
      }
      return json(await commerceDecideImportRow(env, rowId, action, productId));
    }

    if (!['GET', 'POST'].includes(method)) {
      return json({ error: 'Método não permitido.' }, 405);
    }

    return json({ error: 'Rota do Catálogo Comercial não encontrada.' }, 404);
  } catch (error) {
    return errorResponse(error);
  }
}
