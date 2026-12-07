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
  // Mercado Livre e Amazon: total do Brasil por mês. Sem UF: o GA não guarda a região dessas vendas.
  const targets=platform==='ALL'?MARKET_PLATFORMS.slice(1):[platform];
  const [rows,...dqs]=await Promise.all([
    commerceRpc(env,'commerce_market_platform_sales_v1',{p_start:period.start,p_end:period.end,p_sex:sex},{timeoutMs:15000}),
    ...targets.map(p=>commerceDataQuality(env,{platform:p,...period,detail:false}))
  ]);
  return normalizeMarketPlatformSales(rows,{period,sex,platform,targets,dqs});
}
export function normalizeMarketPlatformSales(rows,{period,sex,platform,targets,dqs}){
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
    regions:{national,identified:0,unidentified:national,states:{},complete:false,coverage:0},
    coverage_complete:by_platform.every(p=>p.coverage_complete),coverage_reason:by_platform.find(p=>!p.coverage_complete)?.coverage_reason||null};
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
