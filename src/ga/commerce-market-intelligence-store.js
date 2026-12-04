import {commerceRpc} from './commerce-rpc.js';
import {commerceDataQuality} from './commerce-supabase-store.js';
import {coverageProven,coverageUnprovenCause} from './commerce-platform-scope-logic.js';

export async function marketRead(env,year){
  return commerceRpc(env,'commerce_market_read_sinasc_v1',{p_year:year},{timeoutMs:15000});
}
export async function marketImport(env,{year,rows,filename,actor}){
  return commerceRpc(env,'commerce_market_import_sinasc_v1',{p_year:year,p_rows:rows,p_filename:filename,p_actor:actor},{timeoutMs:25000});
}
export async function marketSales(env,{period,sex}){
  const [sales,dq]=await Promise.all([
    commerceRpc(env,'commerce_market_shopee_sales_v1',{p_start:period.start,p_end:period.end,p_sex:sex},{timeoutMs:15000}),
    commerceDataQuality(env,{platform:'SHOPEE',...period,detail:false})
  ]);
  return {period,sex,platform:'SHOPEE',units:sales?.units==null?null:Number(sales.units),records:Number(sales?.records||0),coverage_complete:coverageProven(dq,'SHOPEE',period),coverage_reason:coverageUnprovenCause(dq,'SHOPEE',period)};
}
