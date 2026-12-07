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
export async function marketSales(env,{period,sex}){
  requireMarketLive(env);
  const [sales,dq]=await Promise.all([
    commerceRpc(env,'commerce_market_shopee_regions_v1',{p_start:period.start,p_end:period.end,p_sex:sex},{timeoutMs:15000}),
    commerceDataQuality(env,{platform:'SHOPEE',...period,detail:false})
  ]);
  const regions=normalizeMarketRegions(sales);
  if(!regions)throw new Error('Vendas por UF não conciliadas com o total nacional.');
  const details=normalizeMarketDetails(sales.details,regions,sex,period);
  return {details,period,sex,platform:'SHOPEE',units:regions.national,regions,coverage_complete:coverageProven(dq,'SHOPEE',period),coverage_reason:coverageUnprovenCause(dq,'SHOPEE',period)};
}
