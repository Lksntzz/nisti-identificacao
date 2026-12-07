// GA-031 — "o que mudou desde a última importação": regras puras (sem rede, sem React, sem banco).
// A foto guarda, por anúncio, [unidades da janela, grupo]. Comparamos a foto atual com a da importação anterior.
export const CHANGE_MIN_UNITS=3;     // variação mínima, em unidades, para aparecer seta
export const CHANGE_MIN_PCT=0.10;    // e pelo menos 10% do valor anterior
const key=l=>String(l.platform)+'|'+String(l.listing_id);
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0;};

export function snapshotPayload(data){
  const items={};
  for(const l of Array.isArray(data?.listings)?data.listings:[]){
    if(l?.platform==null||l?.listing_id==null)continue;
    items[key(l)]=[num(l.units_cur),String(l.group||'OK')];
  }
  const w=data?.window||{};
  return {v:1,window:{start:w.start||null,end:w.end||null},items};
}

// Variação relevante: mexeu pelo menos CHANGE_MIN_UNITS e CHANGE_MIN_PCT do valor anterior.
export const relevantDelta=(prev,cur)=>{
  const d=cur-prev;
  return Math.abs(d)>=Math.max(CHANGE_MIN_UNITS,Math.abs(prev)*CHANGE_MIN_PCT)?d:0;
};

// kind: stopped (parou), resumed (voltou a vender), fell (entrou em queda), recovered (saiu da queda), up/down (só unidades).
export function diffSnapshots(prev,cur){
  if(!prev?.items||!cur?.items)return null;
  const by={},sum={stopped:0,resumed:0,fell:0,recovered:0,up:0,down:0,compared:0};
  for(const [k,[uc,gc]] of Object.entries(cur.items)){
    const p=prev.items[k];
    if(!p)continue;
    const [up,gp]=p;
    sum.compared+=1;
    let kind=null;
    if(gc==='PAROU'&&gp!=='PAROU')kind='stopped';
    else if(gp==='PAROU'&&gc!=='PAROU')kind='resumed';
    else if(gc==='QUEDA'&&gp!=='QUEDA'&&gp!=='PAROU')kind='fell';
    else if(gp==='QUEDA'&&gc!=='QUEDA'&&gc!=='PAROU')kind='recovered';
    const d=relevantDelta(up,uc);
    if(!kind&&d!==0)kind=d>0?'up':'down';
    if(!kind)continue;
    sum[kind]+=1;
    by[k]={kind,units_prev:up,delta:uc-up,group_prev:gp};
  }
  return {summary:sum,by_listing:by};
}

// Monta o bloco "changes" que a resposta do Diagnóstico leva. Sem foto anterior: since=null (a comparação começa na próxima importação).
export function buildChanges(current,saved){
  const prev=saved?.previous;
  const base={import_at:saved?.import_at||null,first:!prev};
  if(!prev)return {...base,since:null,summary:null,by_listing:{}};
  const d=diffSnapshots(prev.payload,current);
  if(!d)return {...base,since:{import_at:prev.import_at||null,taken_at:prev.taken_at||null},summary:null,by_listing:{}};
  return {...base,since:{import_at:prev.import_at||null,taken_at:prev.taken_at||null,window_end:prev.payload?.window?.end||null},...d};
}
const n1=(n,s,p)=>n+' '+(n===1?s:p);
// Frase única do topo; vazia quando nada mudou de forma relevante.
export function changesLine(summary){
  if(!summary)return '';
  const parts=[];
  if(summary.stopped)parts.push(n1(summary.stopped,'anúncio parou','anúncios pararam'));
  if(summary.resumed)parts.push(n1(summary.resumed,'voltou a vender','voltaram a vender'));
  if(summary.fell)parts.push(n1(summary.fell,'entrou em queda','entraram em queda'));
  if(summary.recovered)parts.push(n1(summary.recovered,'saiu da queda','saíram da queda'));
  if(summary.up||summary.down)parts.push(n1(summary.up,'subiu','subiram')+' e '+n1(summary.down,'caiu','caíram')+' nas unidades');
  return parts.join(' · ');
}
