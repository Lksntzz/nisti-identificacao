// Vendas da Amazon (fonte: pedidos do Bling). Regras puras, sem tela e sem rede.
// 1) Leitura do CSV do Bling no navegador (só data, SKU, quantidade, valor e número do pedido sobem; CPF, endereço e e-mail ficam no computador).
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

const COLS={order:['numero pedido','numero do pedido','pedido'],date:['data','data do pedido'],sku:['sku','codigo (sku)','codigo'],qty:['quantidade','qtd'],total:['valor total']};
function findCols(header){
  const h=header.map(norm);const out={};const missing=[];
  for(const [k,names] of Object.entries(COLS)){
    const i=h.findIndex(x=>names.includes(x));
    if(i<0)missing.push(k);else out[k]=i;
  }
  return {cols:out,missing};
}
const COL_LABEL={order:'Número pedido',date:'Data',sku:'SKU',qty:'Quantidade',total:'Valor Total'};
const num=s=>{const t=clean(s).replace(/\./g,'').replace(',','.');return t===''?NaN:Number(t);};
function isoDate(s){
  const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(clean(s));
  if(!m)return null;
  const d=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));
  if(d.getUTCFullYear()!==+m[3]||d.getUTCMonth()!==+m[2]-1||d.getUTCDate()!==+m[1])return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

// Devolve {lines,summary,errors}. Qualquer linha inválida entra em errors e o envio deve ser bloqueado (nunca se estima).
// Uma linha por (pedido, SKU): linhas repetidas do mesmo pedido e SKU são somadas.
export function parseBlingSales(text){
  const rows=parseCsv(text);
  if(rows.length<2)return {lines:[],summary:null,errors:['Arquivo vazio ou sem linhas de venda.']};
  const {cols,missing}=findCols(rows[0]);
  if(missing.length)return {lines:[],summary:null,errors:['Faltam colunas no arquivo do Bling: '+missing.map(k=>COL_LABEL[k]).join(', ')+'.']};
  const errors=[];const map=new Map();let skipped=0;
  for(let n=1;n<rows.length;n++){
    const r=rows[n];
    const order=clean(r[cols.order]);
    if(!order&&!clean(r[cols.date])&&!clean(r[cols.qty])){skipped++;continue;}
    const d=isoDate(r[cols.date]);const q=num(r[cols.qty]);const v=num(r[cols.total]);
    const why=!order?'sem número de pedido':!d?'data inválida':!(q>0)||!Number.isInteger(q)||q>10000?'quantidade inválida':!(v>=0)||v>1000000?'valor inválido':order.length>40?'número de pedido longo demais':clean(r[cols.sku]).length>80?'SKU longo demais':null;
    if(why){if(errors.length<5)errors.push(`Linha ${n+1}: ${why}.`);else if(errors.length===5)errors.push('Há mais linhas com problema.');continue;}
    const sku=clean(r[cols.sku]);
    const key=order+'\u0000'+sku;
    const cur=map.get(key);
    if(cur){cur.u+=q;cur.r=Math.round((cur.r+v)*100)/100;}
    else map.set(key,{o:order,s:sku,d,u:q,r:Math.round(v*100)/100});
  }
  const lines=[...map.values()];
  if(errors.length)return {lines:[],summary:null,errors};
  const dates=lines.map(l=>l.d).sort();
  return {lines,errors:[],summary:{
    lines:lines.length,units:lines.reduce((s,l)=>s+l.u,0),orders:new Set(lines.map(l=>l.o)).size,
    first:dates[0]||null,last:dates[dates.length-1]||null,
    withoutSku:lines.filter(l=>!l.s).reduce((s,l)=>s+l.u,0),skipped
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
