// Vendas da Amazon (fonte: pedidos do Bling). Leitura do painel e importação em partes. Detalhes em docs/MAPA-GA.md.
import { commerceRpc as supabaseRpc } from './commerce-rpc.js';

export async function commerceAmazonSalesDashboard(env){
  const data=await supabaseRpc(env,'commerce_amazon_sales_dashboard_v1',{},{timeoutMs:20000});
  return data&&typeof data==='object'&&!Array.isArray(data)?data:{months:[],skus:[],days:[]};
}

export async function commerceAmazonImportStart(env,{filename,createdBy}={}){
  const id=await supabaseRpc(env,'commerce_amazon_sales_import_start_v1',{p_filename:String(filename||''),p_created_by:String(createdBy||'')},{timeoutMs:10000});
  return Number(id);
}

export async function commerceAmazonImportLines(env,importId,lines){
  const data=await supabaseRpc(env,'commerce_amazon_sales_import_lines_v2',{p_import_id:importId,p_lines:lines},{timeoutMs:25000});
  return data&&typeof data==='object'?data:{inserted:0,updated:0};
}

export async function commerceAmazonImportFinish(env,importId){
  const data=await supabaseRpc(env,'commerce_amazon_sales_import_finish_v1',{p_import_id:importId},{timeoutMs:15000});
  return data&&typeof data==='object'?data:{};
}
