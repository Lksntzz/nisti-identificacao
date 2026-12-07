// GA-033 — Quadro "Importações": regras puras (sem tela, sem banco). A função SQL só informa datas; a cor da célula sai daqui.
export const PLATFORM_ROWS=Object.freeze([['SHOPEE','Shopee'],['ML_ANTIGO','ML Antigo'],['ML_NOVO','ML Novo'],['AMAZON','Amazon']]);
export const KIND_COLS=Object.freeze([['sales','Vendas'],['performance','Desempenho'],['ads','Shopee Ads'],['aftercare','Pós-venda'],['catalog','Catálogo']]);
// Combinações que não existem hoje: a plataforma não tem esse tipo de arquivo no sistema.
const NOT_APPLICABLE={ML_ANTIGO:['ads','aftercare'],ML_NOVO:['ads','aftercare'],AMAZON:['ads','aftercare']};
// [dias até "atenção", dias até "atrasado"]. Vendas mudam todo dia; catálogo quase nunca.
export const LIMITS=Object.freeze({sales:[2,7],performance:[14,35],ads:[14,35],aftercare:[14,35],catalog:[30,90]});
export const isApplicable=(platform,kind)=>!(NOT_APPLICABLE[platform]||[]).includes(kind);

// Data civil de São Paulo (AAAA-MM-DD) de um instante ISO. Nunca usa o fuso do navegador.
export function spDay(value){
  if(!value)return null;
  const text=String(value);
  if(/^\d{4}-\d{2}-\d{2}$/.test(text))return text;
  const d=new Date(text);
  if(Number.isNaN(d.getTime()))return null;
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
}
export function daysBetween(fromDay,toDay){
  if(!fromDay||!toDay)return null;
  return Math.round((Date.parse(toDay)-Date.parse(fromDay))/86400000);
}

// Situação de uma célula plataforma × tipo.
//  na    = a plataforma não tem esse tipo      never = nunca importado      ok / warn / late = idade da referência
// A referência é o último dia dos dados (vendas, ou fim do período digitado) e, se não houver, o dia da importação.
export function cellState(cell,platform,kind,today){
  if(!isApplicable(platform,kind))return {state:'na',ref:null,age:null,pending:0};
  const pending=Number(cell?.pending||0);
  if(!cell||!Number(cell.count)||!cell.last_at)return {state:'never',ref:null,age:null,pending};
  const ref=spDay(cell.period_end)||spDay(cell.last_at);
  const age=daysBetween(ref,today);
  const [okMax,warnMax]=LIMITS[kind]||[14,35];
  const state=age==null?'never':age<=okMax?'ok':age<=warnMax?'warn':'late';
  return {state,ref,age,pending};
}
// Que janela abrir ao clicar em "Importar" na célula. Só o que a janela atual sabe pré-selecionar.
export const importTarget=(platform,kind)=>isApplicable(platform,kind)?{mode:kind,platform}:null;

export function indexCells(data){
  const map=new Map();
  for(const c of Array.isArray(data?.cells)?data.cells:[])if(c&&c.platform&&c.kind)map.set(c.platform+'|'+c.kind,c);
  return map;
}
// Resumo para a faixa do topo: última importação de qualquer tipo e quantas células pedem atenção.
export function summarize(data,today){
  const cells=indexCells(data);let last=null,warn=0,late=0,never=0;
  for(const [platform] of PLATFORM_ROWS)for(const [kind] of KIND_COLS){
    const s=cellState(cells.get(platform+'|'+kind),platform,kind,today);
    if(s.state==='warn')warn++;else if(s.state==='late')late++;else if(s.state==='never')never++;
  }
  for(const c of cells.values())if(c.last_at&&(!last||c.last_at>last))last=c.last_at;
  return {last,warn,late,never};
}
