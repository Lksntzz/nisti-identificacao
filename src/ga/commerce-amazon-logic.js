// Vendas da Amazon (fonte: relatório de pedidos da própria Amazon). Regras puras, sem tela e sem rede.
// 1) Leitura do relatório no navegador (só data, SKU, quantidade, valor e número do pedido sobem; CPF, endereço e CEP ficam no computador).
// 2) Cálculos da tela: comparação com o mesmo período do ano anterior e situação de cada produto.

export const AMAZON_CHUNK=500;
const clean=s=>String(s??'').replace(/^﻿/,'').trim();
const norm=s=>clean(s).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();

// CSV com ';' e aspas ("" = aspas literal), aceita quebra de linha dentro de campo entre aspas.
export function parseCsv(text,sep=';'){
  const rows=[];let row=[],cur='',q=false;
  const src=String(text??'');
  for(let i=0;i<src.length;i++){
    const c=src[i];
    if(q){
      if(c==='"'){if(src[i+1]==='"'){cur+='"';i++;}else q=false;}else cur+=c;
    }else if(c==='"')q=true;
    else if(c===sep){row.push(cur);cur='';}
    else if(c==='\n'||c==='\r'){
      if(c==='\r'&&src[i+1]==='\n')i++;
      row.push(cur);cur='';
      if(row.length>1||row[0]!=='')rows.push(row);
      row=[];
    }else cur+=c;
  }
  if(cur!==''||row.length){row.push(cur);if(row.length>1||row[0]!=='')rows.push(row);}
  return rows;
}

// Relatório "Todos os pedidos" da Amazon (Seller Central): texto separado por TAB, uma linha por item, SEM aspas.
// Só estes campos sobem: pedido, data (convertida para o dia de São Paulo), SKU, unidades e valor do produto. CPF, endereço e CEP ficam no computador.
const HEAD={order:'amazon-order-id',date:'purchase-date',status:'item-status',sku:'sku',qty:'quantity',price:'item-price',discount:'item-promotion-discount',currency:'currency'};
const REQUIRED=['order','date','status','sku','qty','price'];
const COL_LABEL={order:'amazon-order-id',date:'purchase-date',status:'item-status',sku:'sku',qty:'quantity',price:'item-price'};
const money=s=>{const t=clean(s);if(t==='')return 0;const v=Number(t.replace(',','.'));return Number.isFinite(v)?v:NaN;};
const spDay=s=>{
  const t=clean(s);if(!/^\d{4}-\d{2}-\d{2}T/.test(t))return null;
  const d=new Date(t);if(Number.isNaN(d.getTime()))return null;
  return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
};

// Devolve {lines,summary,errors}. Linha com problema bloqueia o envio (nunca se estima).
// Uma linha por (pedido, SKU): repetidas são somadas. Item cancelado (quantidade 0) vira linha com u=0: remove o que já foi gravado antes (pedido que estava pendente e depois cancelou).
export function parseAmazonOrders(text){
  const lines0=String(text??'').replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>l.trim()!=='');
  if(lines0.length<2)return {lines:[],summary:null,errors:['Arquivo vazio ou sem linhas de pedido.']};
  const header=lines0[0].split('\t').map(h=>clean(h).toLowerCase());
  const cols={};const missing=[];
  for(const [k,name] of Object.entries(HEAD)){const idx=header.indexOf(name);if(idx>=0)cols[k]=idx;else if(REQUIRED.includes(k))missing.push(COL_LABEL[k]);}
  if(missing.length)return {lines:[],summary:null,errors:['Este não parece o relatório "Todos os pedidos" da Amazon (separado por tabulação). Faltam colunas: '+missing.join(', ')+'.']};
  const errors=[];const map=new Map();let cancelledLines=0;
  for(let n=1;n<lines0.length;n++){
    const r=lines0[n].split('\t');
    const order=clean(r[cols.order]);const d=spDay(r[cols.date]);
    const status=clean(r[cols.status]).toLowerCase();const q=clean(r[cols.qty])===''?0:Number(clean(r[cols.qty]));
    const price=money(r[cols.price]);const disc=cols.discount==null?0:money(r[cols.discount]);
    const cur=cols.currency==null?'':clean(r[cols.currency]).toUpperCase();
    const v=Math.round((price-(Math.abs(disc)||0))*100)/100;
    const why=!order?'sem número de pedido':order.length>40?'número de pedido longo demais':!d?'data inválida':!Number.isInteger(q)||q<0||q>10000?'quantidade inválida'
      :!Number.isFinite(price)||!Number.isFinite(disc)||!(v>=0)||v>1000000?'valor inválido':cur&&cur!=='BRL'?'moeda diferente de BRL ('+cur+')':null;
    if(why){if(errors.length<5)errors.push(`Linha ${n+1}: ${why}.`);else if(errors.length===5)errors.push('Há mais linhas com problema.');continue;}
    const cancelled=status==='cancelled'||q===0;
    if(cancelled)cancelledLines++;
    const sku=clean(r[cols.sku]);
    const key=order+'\u0000'+sku;
    const add=cancelled?0:q,addV=cancelled?0:v;
    const c=map.get(key);
    if(c){c.u+=add;c.r=Math.round((c.r+addV)*100)/100;if(d<c.d)c.d=d;}
    else map.set(key,{o:order,s:sku,d,u:add,r:Math.round(addV*100)/100});
  }
  if(errors.length)return {lines:[],summary:null,errors};
  const all=[...map.values()];
  const lines=all;
  const kept=all.filter(l=>l.u>0);
  const dates=kept.map(l=>l.d).sort();
  return {lines,errors:[],summary:{
    lines:kept.length,units:kept.reduce((s,l)=>s+l.u,0),orders:new Set(kept.map(l=>l.o)).size,
    first:dates[0]||null,last:dates[dates.length-1]||null,
    withoutSku:kept.filter(l=>!l.s).reduce((s,l)=>s+l.u,0),cancelled:all.filter(l=>l.u===0).length,cancelledLines
  }};
}

export const chunkLines=(lines,size=AMAZON_CHUNK)=>{const out=[];for(let i=0;i<lines.length;i+=size)out.push(lines.slice(i,i+size));return out;};

// ---- Tela ----
const pad=n=>String(n).padStart(2,'0');
export const ymAdd=(ym,delta)=>{const [y,m]=ym.split('-').map(Number);const t=y*12+(m-1)+delta;return `${Math.floor(t/12)}-${pad(t%12+1)}`;};
const daysIn=ym=>{const [y,m]=ym.split('-').map(Number);return new Date(Date.UTC(y,m,0)).getUTCDate();};
export const MONTH_NAMES=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
export const ymLabel=ym=>{const [y,m]=ym.split('-').map(Number);return `${MONTH_NAMES[m-1]}/${y}`;};
export const pct=(cur,base)=>base>0?Math.round((cur-base)/base*1000)/10:null;

// Último mês FECHADO: o mês da última data só vale se a última data é o último dia do mês; senão é "em andamento".
export function lastClosedMonth(lastDate){
  if(!lastDate)return null;
  const ym=String(lastDate).slice(0,7);const day=Number(String(lastDate).slice(8,10));
  return {closed:day>=daysIn(ym)?ym:ymAdd(ym,-1),partial:day>=daysIn(ym)?null:ym};
}
const sumMonths=(byMonth,months)=>months.reduce((s,m)=>s+(Number(byMonth?.[m])||0),0);
const monthsBack=(end,n)=>Array.from({length:n},(_,i)=>ymAdd(end,-(n-1-i)));

export function classify(cur,base){
  if(base<10&&cur<10)return 'pouco';
  if(base===0&&cur>0)return 'novo';
  if(cur===0)return 'parou';
  const p=pct(cur,base);
  if(p<=-60)return 'caiu_muito';
  if(p<=-20)return 'caiu';
  if(p>=20)return 'subiu';
  return 'estavel';
}
export const STATUS_LABEL={parou:'Parou',caiu_muito:'Caiu muito',caiu:'Caiu',estavel:'Estável',subiu:'Subiu',novo:'Novo',pouco:'Pouco volume'};

export function buildAmazonView(data){
  if(!data||!Array.isArray(data.months)||data.months.length===0)return null;
  const lc=lastClosedMonth(data.last_date);
  const byM=Object.fromEntries(data.months.map(m=>[m.m,m]));
  const unitsOf=m=>Number(byM[m]?.units)||0;
  const end=lc.closed;
  const win=n=>{const cur=monthsBack(end,n);const prev=cur.map(m=>ymAdd(m,-12));
    const have=prev.every(m=>byM[m]);
    const c=cur.reduce((s,m)=>s+unitsOf(m),0),b=prev.reduce((s,m)=>s+unitsOf(m),0);
    return {cur,prev,units:c,base:b,change:have?pct(c,b):null,covered:have};};
  const [ey,em]=end.split('-').map(Number);
  const ytd=monthsBack(end,em);const ytdPrev=ytd.map(m=>ymAdd(m,-12));
  const ytdHave=ytdPrev.every(m=>byM[m]);
  const ytdCur=ytd.reduce((s,m)=>s+unitsOf(m),0),ytdBase=ytdPrev.reduce((s,m)=>s+unitsOf(m),0);
  const cards={
    month:{label:ymLabel(end),...win(1)},
    quarter:{label:`${ymLabel(monthsBack(end,3)[0])} a ${ymLabel(end)}`,...win(3)},
    year:{label:`jan a ${MONTH_NAMES[em-1]}/${ey}`,units:ytdCur,base:ytdBase,change:ytdHave?pct(ytdCur,ytdBase):null,covered:ytdHave}
  };
  // tabela mês a mês: dois anos mais recentes com dado
  const years=[...new Set(data.months.map(m=>m.m.slice(0,4)))].sort();
  const cmpYears=years.slice(-2);
  const table=Array.from({length:12},(_,i)=>{
    const mm=pad(i+1);const row={label:MONTH_NAMES[i],cells:cmpYears.map(y=>{const m=byM[`${y}-${mm}`];return {ym:`${y}-${mm}`,units:m?Number(m.units):null,orders:m?Number(m.orders):null,revenue:m?Number(m.revenue):null,partial:lc.partial===`${y}-${mm}`};})};
    const [a,b]=row.cells;row.change=a&&b&&a.units!=null&&b.units!=null&&!b.partial?pct(b.units,a.units):null;return row;
  });
  const max=Math.max(1,...table.flatMap(r=>r.cells.map(c=>c.units||0)));
  const win3=monthsBack(end,3),prev3=win3.map(m=>ymAdd(m,-12));
  const skus=(data.skus||[]).map(s=>{
    const cur=sumMonths(s.by_month,win3),base=sumMonths(s.by_month,prev3);
    return {...s,cur,base,change:pct(cur,base),status:classify(cur,base),delta:cur-base};
  });
  return {lastDate:data.last_date,firstDate:data.first_date,partialMonth:lc.partial,closedMonth:end,cards,cmpYears,table,max,skus,win3,prev3,
    withoutSku:(data.skus||[]).filter(s=>s.sku==='(sem SKU)').reduce((a,s)=>a+s.total,0),
    notInCatalog:(data.skus||[]).filter(s=>!s.in_catalog&&s.sku!=='(sem SKU)').length};
}

export const SKU_FILTERS=[['todos','Todos'],['parou','Parou'],['caiu','Caíram'],['subiu','Subiram ou novos']];
export function filterSkus(skus,filter,search){
  const q=norm(search||'');
  return skus.filter(s=>{
    if(filter==='parou'&&s.status!=='parou')return false;
    if(filter==='caiu'&&!['caiu','caiu_muito','parou'].includes(s.status))return false;
    if(filter==='subiu'&&!['subiu','novo'].includes(s.status))return false;
    if(q&&!norm(`${s.sku} ${s.name||''} ${s.asin||''}`).includes(q))return false;
    return true;
  }).sort((a,b)=>a.delta-b.delta||b.total-a.total);
}
