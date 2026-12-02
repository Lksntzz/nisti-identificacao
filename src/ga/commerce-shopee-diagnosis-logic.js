// Regras puras do "Diagnóstico Shopee": lê o funil por anúncio de UM relatório de desempenho já importado
// (commerce_shopee_performance_overview_v1, só anúncios ATIVOS). Sem rede, sem React, sem estimativa de dinheiro.
// Taxas são sempre recalculadas somando contagens (nunca média de taxas). Dado ausente nunca vira zero.
const n=v=>(v==null||v===''||!Number.isFinite(Number(v)))?null:Number(v);
const days=(a,b)=>{const x=Date.parse(String(a||'').slice(0,10)),y=Date.parse(String(b||'').slice(0,10));return Number.isFinite(x)&&Number.isFinite(y)?Math.round((y-x)/86400000)+1:null;};

export const TOP=15;
export const CONV_LOW_FACTOR=0.5; // "converte mal" = menos da metade da taxa da loja
const scale=(base,span)=>Math.max(1,Math.round(base*(span>0?span:30)/30));

export function reportSpan(overview){
  const r=(overview?.reports||[]).find(x=>Number(x.id)===Number(overview?.selected_id));
  return r?{id:r.id,filename:r.filename,start:r.start,end:r.end,days:days(r.start,r.end)}:null;
}

export function median(values){
  const a=values.filter(v=>v!=null).sort((x,y)=>x-y);
  if(!a.length)return null;
  const m=Math.floor(a.length/2);
  return a.length%2?a[m]:(a[m-1]+a[m])/2;
}

export function buildDiagnosis(overview){
  const rep=reportSpan(overview);
  const span=rep?.days||30;
  const items=(Array.isArray(overview?.items)?overview.items:[]).map(i=>({
    item_id:i.item_id,listing_id:i.listing_id,title:i.title||'(sem título)',
    impressions:n(i.impressions),clicks:n(i.clicks),visitors:n(i.visitors),add_cart:n(i.add_cart),
    orders:n(i.orders),units:n(i.units),revenue:n(i.revenue_paid)
  }));
  const sum=k=>items.reduce((a,i)=>a+(i[k]||0),0);
  const totals={items:items.length,impressions:sum('impressions'),visitors:sum('visitors'),orders:sum('orders'),revenue:sum('revenue')};
  const storeConv=totals.visitors>0?totals.orders/totals.visitors:null;
  const withConv=i=>i.visitors>0&&i.orders!=null?i.orders/i.visitors:null;

  const minVisitors=scale(100,span),minOrders=Math.max(3,scale(5,span));
  // Mediana entre anúncios que já vendem o mínimo: comparar com todos os ativos deixaria a lista sempre vazia (quem vende muito já aparece muito).
  const impMedian=median(items.filter(i=>i.orders>=minOrders&&i.impressions>0).map(i=>i.impressions));

  // 1) Tráfego sem conversão: muita visita, converte menos da metade da loja. Ranking por "pedidos a menos que a média da loja".
  const noConv=storeConv==null?[]:items
    .filter(i=>i.visitors>=minVisitors&&i.orders!=null&&withConv(i)<storeConv*CONV_LOW_FACTOR)
    .map(i=>({...i,conv:withConv(i),gap:Math.max(0,i.visitors*storeConv-i.orders)}))
    .sort((a,b)=>b.gap-a.gap||b.visitors-a.visitors);

  // 2) Potencial de visibilidade: converte igual ou melhor que a loja (com volume mínimo) mas aparece menos que o anúncio mediano entre os que já vendem.
  const potential=(storeConv==null||impMedian==null)?[]:items
    .filter(i=>i.orders>=minOrders&&i.impressions!=null&&i.impressions<impMedian&&withConv(i)>=storeConv)
    .map(i=>({...i,conv:withConv(i),impressions_median:impMedian}))
    .sort((a,b)=>b.conv-a.conv||b.orders-a.orders);

  // 3) Concentração: quanto do faturamento pago vem de poucos anúncios.
  const rev=items.filter(i=>i.revenue>0).sort((a,b)=>b.revenue-a.revenue);
  const total=rev.reduce((a,i)=>a+i.revenue,0);
  let acc=0,to80=0;
  for(const i of rev){acc+=i.revenue;to80++;if(acc>=total*0.8)break;}
  const top10=rev.slice(0,10).reduce((a,i)=>a+i.revenue,0);
  const concentration={
    selling:rev.length,total_revenue:total,top10_share:total>0?top10/total:null,
    items_for_80:total>0?to80:null,top:rev.slice(0,10)
  };

  // 4) Ativos sem pedido E sem tráfego suficiente (os que têm tráfego e não vendem já aparecem na lista 1).
  const idle=items.filter(i=>i.orders===0&&!(i.visitors>=minVisitors))
    .sort((a,b)=>(a.impressions??-1)-(b.impressions??-1));

  return {report:rep,span,totals,storeConv,minVisitors,minOrders,impMedian,
    noConv:{count:noConv.length,list:noConv.slice(0,TOP)},
    potential:{count:potential.length,list:potential.slice(0,TOP)},
    concentration,
    idle:{count:idle.length,no_impressions:idle.filter(i=>!(i.impressions>0)).length,list:idle.slice(0,TOP)}};
}
