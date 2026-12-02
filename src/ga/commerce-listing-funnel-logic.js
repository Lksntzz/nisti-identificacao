// Funil Shopee por anúncio na Lista de anúncios: lê o relatório de desempenho mais recente (rota /shopee/performance/latest).
// Sem rede e sem React. Taxa da loja = soma de pedidos ÷ soma de visitas (nunca média de taxas). Dado ausente nunca vira zero.
export const LOW_CONV_FACTOR=0.5;
const n=v=>(v==null||v===''||!Number.isFinite(Number(v)))?null:Number(v);
const spanDays=(a,b)=>{const x=Date.parse(String(a||'').slice(0,10)),y=Date.parse(String(b||'').slice(0,10));return Number.isFinite(x)&&Number.isFinite(y)?Math.round((y-x)/86400000)+1:30;};

export function storeConversion(perf){
  let visits=0,orders=0;
  for(const it of Object.values(perf?.items||{})){
    const v=n(it?.visits),o=n(it?.orders);
    if(v==null||o==null)continue;
    visits+=v;orders+=o;
  }
  return visits>0?orders/visits:null;
}

export function funnelFor(perfItem,storeConv){
  if(!perfItem)return null;
  const visits=n(perfItem.visits),impressions=n(perfItem.impressions),clicks=n(perfItem.clicks),orders=n(perfItem.orders);
  const conv=visits>0&&orders!=null?orders/visits:null;
  const ctr=impressions>0&&clicks!=null?clicks/impressions:null;
  const minVisits=Math.max(1,Math.round(100*spanDays(perfItem.start,perfItem.end)/30));
  const flag=storeConv!=null&&conv!=null&&visits>=minVisits&&conv<storeConv*LOW_CONV_FACTOR?'MUITA_VISITA_POUCA_COMPRA':null;
  return {visits,impressions,clicks,orders,conv,ctr,start:perfItem.start,end:perfItem.end,minVisits,flag};
}
