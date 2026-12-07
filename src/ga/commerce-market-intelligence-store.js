import {commerceRpc,commerceDataScope} from './commerce-rpc.js';
import {commerceDataQuality} from './commerce-supabase-store.js';
import {coverageProven,coverageUnprovenCause} from './commerce-platform-scope-logic.js';
import {normalizeMarketRegions,normalizeMarketDetails} from './commerce-market-intelligence-logic.js';

// Nesta versão as RPCs de mercado existem apenas no live. Nunca consultar GA-018 live a partir do preview.
function requireMarketLive(env){
  if(commerceDataScope(env)!=='live')throw new Error('Inteligência de Mercado ainda não disponível no sandbox comercial.');
}

export async function marketRead(env,year){
  requireMarketLive(env);
  const [data,years]=await Promise.all([
    commerceRpc(env,'commerce_market_read_sinasc_v1',{p_year:year},{timeoutMs:15000}),
    commerceRpc(env,'commerce_market_years_v1',{},{timeoutMs:15000})
  ]);
  return {...data,years:Array.isArray(years)?years.map(String):[]};
}
export async function marketImport(env,{year,rows,filename,actor}){
  requireMarketLive(env);
  return commerceRpc(env,'commerce_market_import_sinasc_v1',{p_year:year,p_rows:rows,p_filename:filename,p_actor:actor},{timeoutMs:25000});
}
export const MARKET_PLATFORMS=['ALL','SHOPEE','ML_NOVO','ML_ANTIGO','AMAZON'];
export async function marketSales(env,{period,sex,platform='SHOPEE'}){
  requireMarketLive(env);
  if(!MARKET_PLATFORMS.includes(platform))throw new Error('Plataforma inválida.');
  if(platform==='SHOPEE')return marketShopeeSales(env,{period,sex});
  // Mercado Livre e Amazon: total do Brasil por mês. Estado só onde o GA o guarda (Shopee e Mercado Livre reimportado).
  const targets=platform==='ALL'?MARKET_PLATFORMS.slice(1):[platform];
  const wantMl=targets.some(p=>p.startsWith('ML_')),wantAmazon=targets.includes('AMAZON'),wantShopee=platform==='ALL';
  const [rows,mlStates,amazonStates,shopee,...dqs]=await Promise.all([
    commerceRpc(env,'commerce_market_platform_sales_v1',{p_start:period.start,p_end:period.end,p_sex:sex},{timeoutMs:15000}),
    wantMl?commerceRpc(env,'commerce_market_ml_states_v1',{p_start:period.start,p_end:period.end,p_sex:sex},{timeoutMs:15000}):[],
    wantAmazon?commerceRpc(env,'commerce_market_amazon_states_v1',{p_start:period.start,p_end:period.end,p_sex:sex},{timeoutMs:15000}):[],
    wantShopee?commerceRpc(env,'commerce_market_shopee_regions_v1',{p_start:period.start,p_end:period.end,p_sex:sex},{timeoutMs:15000}):null,
    ...targets.map(p=>commerceDataQuality(env,{platform:p,...period,detail:false}))
  ]);
  const extra=[];
  if(shopee){const r=normalizeMarketRegions(shopee);if(r)extra.push(r.states);}
  extra.push(...mlStateMaps(mlStates,targets),...mlStateMaps(amazonStates,targets));
  return normalizeMarketPlatformSales(rows,{period,sex,platform,targets,dqs,stateMaps:extra});
}
// Estados do Mercado Livre e da Amazon por mês: só plataformas pedidas; código IBGE de 2 dígitos, unidades inteiras.
export function mlStateMaps(rows,targets){
  if(!Array.isArray(rows))return [];
  return rows.filter(r=>targets.includes(r?.platform)&&r.states&&typeof r.states==='object').map(r=>r.states);
}
export function normalizeMarketPlatformSales(rows,{period,sex,platform,targets,dqs,stateMaps=[]}){
  if(!Array.isArray(rows))throw new Error('Vendas por plataforma inválidas.');
  const monthly=new Map(),by=new Map(targets.map(p=>[p,0]));
  for(const r of rows){
    if(!targets.includes(r?.platform)||!Number.isSafeInteger(r.units)||r.units<0||typeof r.month!=='string')throw new Error('Vendas por plataforma inválidas.');
    const m=Number(r.month.slice(5,7));
    monthly.set(m,(monthly.get(m)||0)+r.units);by.set(r.platform,by.get(r.platform)+r.units);
  }
  const by_platform=targets.map((p,i)=>({platform:p,units:by.get(p),coverage_complete:coverageProven(dqs[i],p,period),coverage_reason:coverageUnprovenCause(dqs[i],p,period)}));
  const national=[...by.values()].reduce((a,b)=>a+b,0);
  return {details:null,period,sex,platform,units:national,monthly:[...monthly].map(([month,units])=>({month,units})).sort((a,b)=>a.month-b.month),by_platform,
    regions:regionsFromStates(national,stateMaps),
    coverage_complete:by_platform.every(p=>p.coverage_complete),coverage_reason:by_platform.find(p=>!p.coverage_complete)?.coverage_reason||null};
}
const UF_CODES=new Set('11 12 13 14 15 16 17 21 22 23 24 25 26 27 28 29 31 32 33 35 41 42 43 50 51 52 53'.split(' '));
export function regionsFromStates(national,stateMaps=[]){
  const states={};
  for(const m of stateMaps)for(const [code,v] of Object.entries(m||{})){
    if(!UF_CODES.has(code)||!Number.isSafeInteger(v)||v<0)continue;
    states[code]=(states[code]||0)+v;
  }
  let identified=Object.values(states).reduce((a,b)=>a+b,0);
  // Estados somando mais que o total nacional não conciliam: descarta tudo e mostra como sem UF (nunca inventar).
  if(identified>national)return {national,identified:0,unidentified:national,states:{},complete:false,coverage:0};
  return {national,identified,unidentified:national-identified,states,complete:national>0&&identified===national,coverage:national>0?100*identified/national:0};
}
async function marketShopeeSales(env,{period,sex}){
  const [sales,dq]=await Promise.all([
    commerceRpc(env,'commerce_market_shopee_regions_v1',{p_start:period.start,p_end:period.end,p_sex:sex},{timeoutMs:15000}),
    commerceDataQuality(env,{platform:'SHOPEE',...period,detail:false})
  ]);
  const regions=normalizeMarketRegions(sales);
  if(!regions)throw new Error('Vendas por UF não conciliadas com o total nacional.');
  const details=normalizeMarketDetails(sales.details,regions,sex,period);
  return {details,period,sex,platform:'SHOPEE',units:regions.national,regions,coverage_complete:coverageProven(dq,'SHOPEE',period),coverage_reason:coverageUnprovenCause(dq,'SHOPEE',period)};
}
