// Regras puras da tela "Anúncios: o que fazer" (GA-017). Sem rede e sem React.
export const CHIPS=[['ACAO','Precisa de ação'],['PAROU','Parou'],['QUEDA','Em queda'],['PIOR','Converte mal'],['NUNCA','Nunca vendeu'],['SOBE','Subindo'],['TODOS','Todos']];
const ACAO=['PAROU','QUEDA','PIOR','NUNCA'];
const SEVERITY=['PAROU','QUEDA','PIOR','NUNCA','SOBE','OK','INATIVO'];
const pt=(v,d=1)=>Number(v).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
const lastSale=d=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(d||''));return m?m[3]+'/'+m[2]+'/'+m[1]:null;};

export function actionFor(r,storeConv){
  switch(r?.group){
    case 'PAROU':{const d=lastSale(r.last_sale);return {label:'Checar urgente',tone:'red',reason:'Vendia e parou'+(d?' (última venda em '+d+')':'')+'. Conferir se está ativo, estoque e preço.'};}
    case 'QUEDA':return {label:'Melhorar anúncio',tone:'amber',reason:'Vendas '+pt(Math.abs(Number(r.delta_pct)||0),0)+'% abaixo da média dos 3 meses anteriores. Conferir preço, foto e concorrentes.'};
    case 'PIOR':return {label:'Melhorar anúncio',tone:'amber',reason:'Converte '+pt(r.conv_pct)+'%; a loja converte '+pt(storeConv)+'%. Conferir preço, fotos e frete.'};
    case 'NUNCA':return {label:'Desativar?',tone:'gray',reason:'Nunca vendeu e já tem mais de 90 dias. O GA só sugere; confira na plataforma.'};
    case 'SOBE':return {label:'Escalar',tone:'green',reason:'Vendas subindo forte. Garantir estoque e testar anúncios pagos.'};
    case 'INATIVO':return {label:'Inativo',tone:'gray',reason:'Anúncio inativo que ainda tem vendas no período.'};
    default:return {label:'Manter',tone:'gray',reason:'Sem sinal de problema.'};
  }
}

export function chipCounts(rows){
  const c={ACAO:0,PAROU:0,QUEDA:0,PIOR:0,NUNCA:0,SOBE:0,TODOS:0};
  for(const r of rows||[]){c.TODOS++;if(ACAO.includes(r.group))c.ACAO++;if(r.group in c)c[r.group]++;}
  return c;
}

const norm=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
export function filterRows(rows,{chip='ACAO',search='',platform='TODAS'}={}){
  const q=norm(search).trim();
  return (rows||[]).filter(r=>{
    if(platform&&platform!=='TODAS'&&r.platform!==platform)return false;
    if(chip==='ACAO'&&!ACAO.includes(r.group))return false;
    if(chip!=='ACAO'&&chip!=='TODOS'&&r.group!==chip)return false;
    if(!q)return true;
    return norm([r.title,r.sku,r.external_listing_id,r.variation_name].join(' ')).includes(q);
  });
}

const KEYS={lost:r=>r.lost_revenue,units:r=>r.units_cur,delta:r=>r.delta_pct,revenue:r=>r.revenue_cur,visits:r=>r.visitors,conv:r=>r.conv_pct};
export function sortRows(rows,key='lost'){
  const f=KEYS[key]||KEYS.lost,asc=key==='delta';
  return [...(rows||[])].sort((a,b)=>{
    const x=f(a),y=f(b),nx=x==null,ny=y==null;
    if(nx||ny)return nx&&ny?0:nx?1:-1;
    return asc?x-y:y-x;
  });
}

export function groupByListing(rows){
  const map=new Map();
  for(const r of rows||[]){
    const k=r.platform+'|'+r.external_listing_id;
    let g=map.get(k);
    if(!g){g={platform:r.platform,external_listing_id:r.external_listing_id,title:r.title,group:r.group,units_cur:0,revenue_cur:0,lost_revenue:0,visitors:r.visitors,conv_pct:r.conv_pct,children:[]};map.set(k,g);}
    g.children.push(r);g.units_cur+=Number(r.units_cur)||0;g.revenue_cur+=Number(r.revenue_cur)||0;g.lost_revenue+=Number(r.lost_revenue)||0;
    if(SEVERITY.indexOf(r.group)<SEVERITY.indexOf(g.group))g.group=r.group;
  }
  return [...map.values()];
}

export function summarize(rows){
  const acao=(rows||[]).filter(r=>ACAO.includes(r.group));
  return {lost:acao.reduce((a,r)=>a+(Number(r.lost_revenue)||0),0),acao:acao.length,listings:new Set(acao.map(r=>r.platform+'|'+r.external_listing_id)).size};
}

const cell=v=>{const s=String(v??'');return /[;"\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
const dec=(v,d=2)=>v==null||v===''?'':Number(v).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d,useGrouping:false});
export function toCsv(rows,storeConv){
  const head=['Plataforma','Anúncio','Código','Variação','SKU','Vendas na janela','Vendas na base','Variação %','Faturamento','Dinheiro em jogo','Visitas','Conversão %','Ação','Motivo'];
  const lines=(rows||[]).map(r=>{const a=actionFor(r,storeConv);
    return [r.platform,r.title,r.external_listing_id,r.variation_name,r.sku,r.units_cur,dec(r.units_base,1),dec(r.delta_pct,1),dec(r.revenue_cur),dec(r.lost_revenue),r.visitors,dec(r.conv_pct),a.label,a.reason].map(cell).join(';');});
  return [head.join(';'),...lines].join('\n');
}

export function variationRows(data,row){
  return (data?.rows||[]).filter(r=>r.platform===row.platform&&r.external_listing_id===row.external_listing_id&&r.variation_name!=null);
}

// Matriz: uma linha por variação, uma coluna por mês (unidades). "Sem variação identificada" = anúncio menos as variações.
export function monthMatrix(sib,months){
  const mv=months?.variations||{},listing=Array.isArray(months?.listing)?months.listing:[];
  const yms=[...new Set([...listing.map(x=>x.month),...Object.values(mv).flat().map(x=>x.month)])].sort().slice(-12);
  const cell=(arr,ym)=>Number((arr||[]).find(x=>x.month===ym)?.units||0);
  const lines=sib.filter(r=>r.variation_id).map(r=>({key:r.variation_id,name:r.variation_name,vals:yms.map(ym=>cell(mv[r.variation_id],ym))}));
  const total=yms.map(ym=>cell(listing,ym));
  const resid=yms.map((ym,i)=>Math.max(0,total[i]-lines.reduce((a,l)=>a+l.vals[i],0)));
  return {yms,lines,total,resid:resid.some(v=>v>0)?resid:null};
}

