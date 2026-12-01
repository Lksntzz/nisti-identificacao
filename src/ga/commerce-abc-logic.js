// GA-015 — Evolução da Curva ABC por produto/SKU: regras puras (sem rede, sem React, sem banco). SOMENTE UNIDADES.
// Não calcula valor em dinheiro, não altera a Curva ABC do Dashboard, não mexe na Central de decisões nem na Visão estratégica.
// A classificação é feita sobre a POPULAÇÃO COMPLETA do período (todos os SKUs com venda positiva); só depois as listas são limitadas.
export const ABC_PLATFORMS=Object.freeze(['SHOPEE','ML_ANTIGO','ML_NOVO','AMAZON']);
export const ABC_MODES=Object.freeze(['7d','30d','mensal','anual']);
// Cortes pelo acumulado ANTERIOR ao grupo de empatados: A enquanto o acumulado antes do grupo for < 80% do total, B < 95%, senão C.
export const ABC_CUTS=Object.freeze({A:80,B:95});
// Volume mínimo da CONTA no período: indicador de relevância comercial, nunca impedimento para calcular a classe.
export const RELEVANCE_MIN_UNITS=100;
export const HISTORY_MONTHS=12;
export const LIST_LIMIT=200;
// Limiares fixados depois da simulação com dados reais (semanas comprovadas 27/10 a 23/11/2026; ver docs/MAPA-GA.md):
// minUnitDelta/minRankMove: variação mínima de unidades e de posições para uma mudança de classe ser "relevante";
// unitBand/ppBand: faixa de estabilidade (unidades e pontos percentuais) para diferenciar crescimento de unidades e de participação.
export const ABC_THRESHOLDS=Object.freeze({
  '7d':Object.freeze({minUnitDelta:5,minRankMove:3,unitBand:2,ppBand:0.25}),
  '30d':Object.freeze({minUnitDelta:10,minRankMove:3,unitBand:3,ppBand:0.25}),
  mensal:Object.freeze({minUnitDelta:10,minRankMove:3,unitBand:3,ppBand:0.25}),
  anual:Object.freeze({minUnitDelta:10,minRankMove:3,unitBand:3,ppBand:0.25})
});
export const isAbcPlatform=p=>ABC_PLATFORMS.includes(p);
export const isAbcMode=m=>ABC_MODES.includes(m);

const DAY=/^\d{4}-\d{2}-\d{2}$/;
const isoDay=v=>typeof v==='string'&&DAY.test(v)&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v?v:null;
const ms=d=>Date.parse(d+'T00:00:00Z');
export const dayAdd=(d,n)=>new Date(ms(d)+n*86400000).toISOString().slice(0,10);
export const daysBetween=(a,b)=>Math.round((ms(b)-ms(a))/86400000)+1;
const monthOf=d=>d.slice(0,7);
const monthStart=k=>k+'-01';
const monthEnd=k=>{const [y,m]=k.split('-').map(Number);return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);};
const monthAdd=(k,n)=>{const [y,m]=k.split('-').map(Number);const t=y*12+(m-1)+n;return String(Math.floor(t/12)).padStart(4,'0')+'-'+String(t%12+1).padStart(2,'0');};
const isInt=v=>typeof v==='number'&&Number.isInteger(v);
const pc=(a,b)=>b>0?Math.round(a/b*1000)/10:null;
const pp=v=>Math.round(v*100)/100;

// ---------- 1. Classificação de UM período ----------
// products: [{sku,units}] da população completa. Posição competitiva (1,2,2,4); empatados ficam na MESMA posição e na MESMA classe.
// A classe do grupo vem do acumulado ANTERIOR ao grupo. boundary_tie = o grupo cruza um corte (a classe poderia ser outra se fosse desempatado).
export function classifyPeriod(products,key){
  const rows0=(Array.isArray(products)?products:[]).filter(p=>p&&typeof p.sku==='string'&&p.sku&&isInt(p.units)&&p.units>0).slice().sort((a,b)=>b.units-a.units||(a.sku<b.sku?-1:a.sku>b.sku?1:0));
  const total=rows0.reduce((s,p)=>s+p.units,0);
  const clsAt=prec=>prec*100<ABC_CUTS.A*total?'A':prec*100<ABC_CUTS.B*total?'B':'C';
  const rows=[];let prec=0;
  for(let i=0;i<rows0.length;){
    let j=i;while(j<rows0.length&&rows0[j].units===rows0[i].units)j++;
    const size=j-i,u=rows0[i].units,cls=clsAt(prec),boundary=size>1&&clsAt(prec+(size-1)*u)!==cls;
    for(let k=i;k<j;k++){
      const before=prec+(k-i)*u;
      rows.push({sku:rows0[k].sku,units:u,rank:i+1,share_pct:pc(u,total),cum_pct:pc(before+u,total),class:cls,tie_size:size,boundary_tie:boundary});
    }
    prec+=size*u;i=j;
  }
  const counts={A:0,B:0,C:0},classUnits={A:0,B:0,C:0};
  for(const r of rows){counts[r.class]++;classUnits[r.class]+=r.units;}
  // Soma das N maiores quantidades: não depende de como os empatados forem ordenados.
  const top=n=>total>0?pc(rows.slice(0,n).reduce((s,r)=>s+r.units,0),total):null;
  return {key,ranked_units:total,products:rows.length,rows,class_counts:counts,class_units:classUnits,
    concentration:{top1:top(1),top3:top(3),top5:top(5),top10:top(10)},
    top10_members:rows.filter(r=>r.rank<=10).length};
}

// Soma, nas MESMAS datas do período, a fonte diária da GA-019. Linha fora do formato, data repetida ou unidade negativa: não vira total.
export function sumDailyRange(rows,start,end){
  if(!Array.isArray(rows)||!isoDay(start)||!isoDay(end)||end<start)return null;
  const seen=new Set();let sum=0;
  for(const r of rows){
    const d=r&&isoDay(r.sale_date);
    if(!d||!isInt(r.units)||r.units<0||seen.has(d))return null;
    seen.add(d);if(d>=start&&d<=end)sum+=r.units;
  }
  return sum;
}

// ---------- 2. Conciliação de UM período (GA-019 e GA-021) ----------
// fp = período devolvido pela função SQL; products = lista da função; ga019 = soma da fonte diária GA-019 nas MESMAS datas;
// split = GA-021 (só Shopee) nas mesmas datas. Resíduo precisa ser o NÚMERO 0 (nulo, ausente, texto ou NaN nunca valem).
export function reconcilePeriod({platform,period:fp,products,ga019,split,range=null,listOk=true,skipped=false}){
  const out=(status,reason,extra={})=>({status,reason,...extra});
  if(skipped)return out('INDISPONIVEL','NAO_VERIFICADO');
  if(!fp||!isInt(fp.total_units)||!isInt(fp.sku_units)||!isInt(fp.no_sku_units)||!isInt(fp.ranked_units))return out('INDISPONIVEL','FUNCAO_SEM_TOTAIS');
  const sum=(Array.isArray(products)?products:[]).reduce((s,p)=>s+(isInt(p.units)&&p.units>0?p.units:0),0);
  if(listOk===false)return out('DIVERGENTE','LISTA_INCOMPLETA',{total_units:fp.total_units});
  const count=(Array.isArray(products)?products:[]).filter(p=>isInt(p.units)&&p.units>0).length;
  if(fp.sku_units+fp.no_sku_units!==fp.total_units||sum!==fp.ranked_units||count!==fp.products)return out('DIVERGENTE','TOTAIS_INTERNOS',{total_units:fp.total_units});
  if(!isInt(ga019))return out('INDISPONIVEL','GA019_INDISPONIVEL',{total_units:fp.total_units});
  if(ga019!==fp.total_units)return out('DIVERGENTE','GA019_DIFERENTE',{total_units:fp.total_units,ga019_units:ga019,difference:fp.total_units-ga019});
  if(platform==='SHOPEE'){
    if(!split||typeof split!=='object')return out('INDISPONIVEL','GA021_INDISPONIVEL',{total_units:fp.total_units,ga019_units:ga019});
    if(range&&(split.start!==range.start||split.end!==range.end))return out('INDISPONIVEL','GA021_OUTRAS_DATAS',{total_units:fp.total_units,ga019_units:ga019});
    const st=split.reconciliation?.status,resid=split.difference?.residual_units;
    if(st==='INDISPONIVEL'||st==='SEM_INFORMACAO'||st==null)return out('INDISPONIVEL','GA021_INDISPONIVEL',{total_units:fp.total_units,ga019_units:ga019});
    if(st!=='EXPLICADA'||split.total_units!==fp.total_units||resid!==0||split.reconciliation?.source_units_match!==true||split.reconciliation?.identity_ok!==true)
      return out('DIVERGENTE','GA021_NAO_EXPLICA',{total_units:fp.total_units,ga019_units:ga019});
    return out('CONCILIADO',null,{total_units:fp.total_units,ga019_units:ga019,explained_by:'GA-021',unlinked_units:isInt(split.unlinked_units)?split.unlinked_units:null});
  }
  return out('CONCILIADO',null,{total_units:fp.total_units,ga019_units:ga019});
}

// ---------- 3. Planejamento dos períodos ----------
// last = último dia completo comprovado (GA-018) da conta; firstDay = primeira data importada da conta.
// Devolve o histórico mensal (até 12 meses, o mês corrente fica "incompleto" e é cortado no último dia completo)
// e o par atual x anterior da comparação pedida, sempre com o MESMO número de dias.
export function planPeriods({mode,last,firstDay,month}){
  if(!isAbcMode(mode))return {error:'MODO_INVALIDO'};
  if(!isoDay(last))return {error:'SEM_ULTIMO_DIA_COMPLETO'};
  const first=isoDay(firstDay)?firstDay:null;
  const lastMonth=monthOf(last);
  const history=[];
  for(let i=HISTORY_MONTHS-1;i>=0;i--){
    const k=monthAdd(lastMonth,-i),s=monthStart(k),e=monthEnd(k);
    if(first&&e<first)continue;
    const incomplete=e>last;
    history.push({key:k,start:s,end:incomplete?last:e,month_end:e,incomplete,kind:'MES'});
  }
  let cur,prev=null,equivalent=true,note=null;
  if(mode==='7d'||mode==='30d'){
    const n=mode==='7d'?7:30;
    cur={key:'j'+n+'_atual',start:dayAdd(last,-n+1),end:last,incomplete:false,kind:'JANELA'};
    prev={key:'j'+n+'_ant',start:dayAdd(last,-2*n+1),end:dayAdd(last,-n),incomplete:false,kind:'JANELA'};
  }else{
    const m=month==null?lastMonth:month;
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m))return {error:'MES_INVALIDO'};
    if(m>lastMonth||monthStart(m)>last)return {error:'MES_SEM_DADOS_COMPLETOS'};
    const s=monthStart(m),e=monthEnd(m),incomplete=e>last,end=incomplete?last:e,n=daysBetween(s,end);
    cur={key:'m_atual',start:s,end,month_end:e,incomplete,kind:'MES_ATE_AQUI'};
    if(mode==='mensal'){
      const pm=monthAdd(m,-1),ps=monthStart(pm),pe=monthEnd(pm);
      const pl=daysBetween(ps,pe);
      if(!incomplete){ // mês fechado contra mês fechado: equivalentes; o número de dias pode diferir e isso é informado
        prev={key:'m_ant',start:ps,end:pe,month_end:pe,incomplete:false,kind:'MES'};
        if(pl!==n)note='Os meses têm número de dias diferente ('+n+' e '+pl+'): unidades não são diretamente comparáveis; classe e participação são por período.';
      }else if(n<=pl)prev={key:'m_ant',start:ps,end:dayAdd(ps,n-1),month_end:pe,incomplete:false,kind:'MES_ATE_AQUI'};
      else{prev={key:'m_ant',start:ps,end:pe,month_end:pe,incomplete:false,kind:'MES_ATE_AQUI'};equivalent=false;note='O mês anterior tem menos dias que o período atual.';}
    }else{
      const sy=String(Number(s.slice(0,4))-1)+s.slice(4);
      let ey=String(Number(end.slice(0,4))-1)+end.slice(4);
      if(!isoDay(ey))ey=dayAdd(String(Number(end.slice(0,4))-1)+'-03-01',-1); // 29/02 sem ano bissexto vira 28/02
      prev={key:'a_ant',start:sy,end:ey,incomplete:false,kind:'MES_ATE_AQUI'};
      if(daysBetween(sy,ey)!==n){equivalent=false;note='O mesmo período do ano anterior tem tamanho diferente.';}
      if(first&&sy<first){prev=null;note='Não há histórico importado do ano anterior nesta conta.';}
    }
  }
  return {mode,history,current:cur,previous:prev,equivalent,note};
}

// ---------- 4. Comparação entre dois períodos ----------
function dir(v,band){return Math.abs(v)<band?0:v>0?1:-1;}
const GROWTH={'1,1':'UNIDADES_E_PARTICIPACAO_SOBEM','1,-1':'UNIDADES_SOBEM_PARTICIPACAO_CAI','1,0':'UNIDADES_SOBEM_PARTICIPACAO_ESTAVEL',
  '-1,1':'UNIDADES_CAEM_PARTICIPACAO_SOBE','-1,-1':'UNIDADES_E_PARTICIPACAO_CAEM','-1,0':'UNIDADES_CAEM_PARTICIPACAO_ESTAVEL',
  '0,1':'UNIDADES_ESTAVEIS_PARTICIPACAO_SOBE','0,-1':'UNIDADES_ESTAVEIS_PARTICIPACAO_CAI','0,0':'ESTAVEL'};
const ORDER={A:0,B:1,C:2};
// Candidatos a troca de código SEM vínculo comprovado: um SKU que só existe num período e outro que só existe no outro, com prefixo comum longo.
// É só um alerta para revisão humana. A AUSÊNCIA de alerta NÃO prova que a identidade do SKU permaneceu estável.
// Entrada/saída descrevem só a venda do código ("entrou/saiu da curva"), nunca produto novo ou perdido.
const commonPrefix=(a,b)=>{let i=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;return i;};
export const similarCode=(a,b)=>{if(a===b)return false;const n=commonPrefix(a,b),m=Math.max(a.length,b.length);return n>=5&&n/m>=0.7;};
// prev/cur = resultados de classifyPeriod.
// known = {prev,cur}: o período tem cobertura E conciliação comprovadas; só nesse caso um produto ausente vale ZERO vendas. Ausente em período
//   não comprovado é SEM_INFORMACAO (unidades nulas): não gera entrada, saída nem variação.
// confirmed=false: só unidades (sem posição, participação, classe nem migração).
// partial=true: algum dos períodos é mês incompleto/parcial: as mudanças de classe ficam em partial_changes, nunca como migração confirmada.
// linked = {sku:[códigos antigos]}: vínculo de identidade comprovado (apelido revisado) devolvido pela função SQL.
// days = {prev,cur}: duração dos períodos. Se forem diferentes (meses fechados de 28, 30 e 31 dias), classe e participação continuam comparáveis,
//   mas relevância e crescimento em unidades usam o RITMO por dia (unidades por janela de referência: 7 dias no modo 7d, 30 nos demais),
//   nunca a diferença absoluta de unidades.
export function comparePeriods(prev,cur,{mode='7d',confirmed=true,known=null,partial=false,linked=null,days=null}={}){
  const th=ABC_THRESHOLDS[mode]||ABC_THRESHOLDS['7d'];
  const kn=known||{prev:confirmed,cur:confirmed};
  const lk=linked||{};
  const ref=mode==='7d'?7:30,diff=Boolean(days&&days.prev>0&&days.cur>0&&days.prev!==days.cur);
  const eq=(u,d)=>Math.round(u/d*ref*100)/100; // unidades por janela de referência
  const pm=new Map(prev.rows.map(r=>[r.sku,r])),cm=new Map(cur.rows.map(r=>[r.sku,r]));
  const accountRelevant=prev.ranked_units>=RELEVANCE_MIN_UNITS&&cur.ranked_units>=RELEVANCE_MIN_UNITS;
  const skus=[...new Set([...pm.keys(),...cm.keys()])];
  const entries=skus.map(sku=>{
    const p=pm.get(sku)||null,c=cm.get(sku)||null;
    const both=kn.prev&&kn.cur,pu=p?p.units:both?0:null,cu=c?c.units:both?0:null;
    const e={sku,previous_units:pu,current_units:cu,delta_units:pu!=null&&cu!=null?cu-pu:null,
      delta_units_pct:pu!=null&&cu!=null&&(diff?eq(pu,days.prev):pu)>=th.unitBand?Math.round(((diff?eq(cu,days.cur)/eq(pu,days.prev):cu/pu)-1)*1000)/10:null,
      kind:p&&c?'PERMANECE':!both?'SEM_INFORMACAO':c?'ENTRADA':'SAIDA'};
    // Entrada e saída só existem quando AS DUAS pontas têm cobertura e conciliação: senão, ausência é falta de informação (nunca zero).
    if(diff&&pu!=null&&cu!=null){e.duration_adjusted=true;e.delta_units_equiv=Math.round((cu/days.cur-pu/days.prev)*ref*100)/100;}
    if(e.kind==='SEM_INFORMACAO')e.unknown_side=c?'ANTERIOR':'ATUAL';
    if(lk[sku]&&lk[sku].length)e.linked_from=lk[sku];
    if(!confirmed)return e;
    e.previous=p&&{rank:p.rank,share_pct:p.share_pct,class:p.class,boundary_tie:p.boundary_tie};
    e.current=c&&{rank:c.rank,share_pct:c.share_pct,class:c.class,boundary_tie:c.boundary_tie};
    if(p&&c){
      const dpp=pp(c.share_pct-p.share_pct),du=diff?e.delta_units_equiv:cu-pu; // du = variação comparável (ritmo por janela quando as durações diferem)
      e.delta_share_pp=dpp;e.delta_rank=p.rank-c.rank; // positivo = subiu na lista
      e.growth=GROWTH[dir(du,th.unitBand)+','+dir(dpp,th.ppBand)];
      if(p.class!==c.class){
        const tie=Boolean(p.boundary_tie||c.boundary_tie);
        e.kind=partial?'MUDANCA_PARCIAL':'MIGRACAO';e.class_change=p.class+'>'+c.class;e.direction=ORDER[c.class]<ORDER[p.class]?'SUBIU':'DESCEU';
        // comprovada = mesmo SKU canônico nos dois períodos, ambos conciliados e com cobertura; NUNCA em mês incompleto.
        // afetada por empate na fronteira: a classe depende de como o grupo empatado é cortado; nunca conta como relevante confirmada.
        e.proven=!partial;e.tie_affected=tie;
        e.relevant=!partial&&!tie&&accountRelevant&&Math.abs(du)>=th.minUnitDelta&&Math.abs(e.delta_rank)>=th.minRankMove;
      }
    }
    return e;
  });
  // Identidade: entrada/saída só valem como comerciais quando não há SKU parecido do outro lado (possível troca de código sem vínculo).
  if(confirmed||(kn.prev&&kn.cur)){
    const ins=entries.filter(e=>e.kind==='ENTRADA'),outs=entries.filter(e=>e.kind==='SAIDA');
    for(const e of ins){const c=outs.filter(o=>similarCode(o.sku,e.sku)).map(o=>o.sku);if(c.length){e.kind='IDENTIDADE_INCERTA';e.was='ENTRADA';e.identity_candidates=c.slice(0,3);}}
    for(const e of outs){const c=ins.filter(o=>similarCode(o.sku,e.sku)).map(o=>o.sku);if(c.length){e.kind='IDENTIDADE_INCERTA';e.was='SAIDA';e.identity_candidates=c.slice(0,3);}}
  }
  const sorter=(a,b)=>Math.abs(b.delta_units??-1)-Math.abs(a.delta_units??-1)||Math.max(b.previous_units??0,b.current_units??0)-Math.max(a.previous_units??0,a.current_units??0)||(a.sku<b.sku?-1:1);
  const mig=entries.filter(e=>e.kind==='MIGRACAO').sort(sorter);
  const part=entries.filter(e=>e.kind==='MUDANCA_PARCIAL').sort(sorter);
  const uncertain=new Set(entries.filter(e=>e.kind==='IDENTIDADE_INCERTA').map(e=>e.sku));
  const top10=r=>r&&r.rank<=10;
  // Top 10 = posição competitiva <= 10: empatados na 10ª posição entram todos (pode haver mais de 10 produtos); tie_at_cut avisa disso.
  const tieAtTop10=r=>r.rank+r.tie_size-1>10;
  const flag=(e,tieFlag)=>({sku:e.sku,from_outside_curve:!e.previous,identity_uncertain:uncertain.has(e.sku),tie_at_cut:tieFlag,partial,
    relevant:!partial&&!tieFlag&&!uncertain.has(e.sku)&&accountRelevant&&(diff?eq(e.current_units,days.cur):e.current_units)>=th.minUnitDelta});
  const rowOf=(sku)=>cm.get(sku);
  const newTop10=confirmed?entries.filter(e=>top10(e.current)&&!top10(e.previous)).map(e=>({...flag(e,tieAtTop10(rowOf(e.sku))),previous_rank:e.previous?e.previous.rank:null,rank:e.current.rank,units:e.current_units})).sort((a,b)=>a.rank-b.rank||(a.sku<b.sku?-1:1)):[];
  const newClassA=confirmed?entries.filter(e=>e.current?.class==='A'&&e.previous?.class!=='A').map(e=>({...flag(e,Boolean(e.current.boundary_tie)),previous_class:e.previous?e.previous.class:null,rank:e.current.rank,units:e.current_units})).sort((a,b)=>a.rank-b.rank||(a.sku<b.sku?-1:1)):[];
  const counts=list=>({total:list.length,relevant:list.filter(m=>m.relevant).length,up:list.filter(m=>m.direction==='SUBIU').length,down:list.filter(m=>m.direction==='DESCEU').length,tie_affected:list.filter(m=>m.tie_affected).length});
  const exact=k=>entries.filter(e=>e.kind===k).length;
  return {confirmed,partial,thresholds:th,known:kn,duration_adjusted:diff,reference_days:diff?ref:null,
    relevance:{min_units:RELEVANCE_MIN_UNITS,previous_units:prev.ranked_units,current_units:cur.ranked_units,relevant:accountRelevant},
    entries:entries.sort(sorter),migrations:confirmed&&!partial?mig:[],migration_counts:confirmed&&!partial?counts(mig):null,
    partial_changes:confirmed&&partial?part:[],partial_counts:confirmed&&partial?counts(part):null,
    new_top10:newTop10,new_class_a:newClassA,
    entered:kn.prev&&kn.cur?exact('ENTRADA'):null,left:kn.prev&&kn.cur?exact('SAIDA'):null,
    identity_uncertain:kn.prev&&kn.cur?uncertain.size:null,no_information:entries.filter(e=>e.kind==='SEM_INFORMACAO').length};
}

// Um período é parcial quando é mês incompleto ou uma janela de mês até o momento (menor que o mês inteiro).
export const isPartialPeriod=pd=>Boolean(pd&&(pd.incomplete||(pd.month_end&&pd.end<pd.month_end)));

// ---------- 5. Evolução completa de uma conta ----------
// data = resposta da função SQL (periods/products); ga019 = {chave:unidades}; coverage = {chave:'COMPLETA'|...}; splits = {chave:split GA-021};
// skipped = chaves de períodos que NÃO foram verificados nesta consulta (limite de consultas): ficam bloqueados como "não verificado".
// plan = planPeriods(...). Períodos sem prova de cobertura ficam "não comprovados": mostram unidades, nunca classe confirmada nem migração.
const STATE_CODES=Object.freeze(['CLASSIFICADO','SEM_VENDA','NAO_CONFIRMADO','SEM_INFORMACAO','BLOQUEADO']);
// Montagem de UM período (conciliação, cobertura, classe). Usada pelo cálculo dos indicadores e pelo do histórico mensal,
// para que as duas respostas apliquem exatamente as mesmas regras.
function periodBuilder({platform,data,ga019,coverage,splits,skipped=[]}){
  const skipSet=new Set(skipped);
  const plist=data&&Array.isArray(data.products)?data.products:[];
  // A lista tem de ser completa e sem SKU repetido: contagem declarada = tamanho da lista = SKUs distintos.
  const listOk=Boolean(data)&&isInt(data.product_count)&&data.product_count===plist.length&&plist.every(p=>p&&typeof p.sku==='string'&&p.sku&&p.units&&typeof p.units==='object')&&new Set(plist.map(p=>p.sku)).size===plist.length;
  const linked={};for(const p of plist)if(p&&Array.isArray(p.linked_from)&&p.linked_from.length)linked[p.sku]=p.linked_from.filter(x=>typeof x==='string').slice(0,5);
  const fper=new Map((data&&Array.isArray(data.periods)?data.periods:[]).map(p=>[p.key,p]));
  const skuUnits=key=>plist.filter(p=>p&&p.units&&isInt(p.units[key])&&p.units[key]>0).map(p=>({sku:p.sku,units:p.units[key]}));
  const info=pd=>{
    // a resposta da função só vale se for desta conta e das MESMAS datas pedidas
    const raw=fper.get(pd.key),fp=raw&&data.platform===platform&&raw.start===pd.start&&raw.end===pd.end?raw:null,products=fp?skuUnits(pd.key):[];
    const rec=reconcilePeriod({platform,period:fp,products,ga019:ga019?ga019[pd.key]:null,split:splits?splits[pd.key]:null,range:{start:pd.start,end:pd.end},listOk,skipped:skipSet.has(pd.key)});
    const cov=coverage&&coverage[pd.key]?coverage[pd.key]:'INDISPONIVEL';
    const blocked=rec.status!=='CONCILIADO';
    const status=blocked?(rec.status==='DIVERGENTE'?'BLOQUEADO_DIVERGENTE':'BLOQUEADO_INDISPONIVEL'):cov==='COMPLETA'?'CONFIRMADO':'NAO_COMPROVADO';
    const cls=blocked?null:classifyPeriod(products,pd.key);
    return {pd,fp,products,rec,cov,status,cls};
  };
  const view=i=>{
    const {pd,fp,rec,cov,status,cls}=i;
    const base=fp?{kind:'UNIDADES_COM_SKU',ranked_units:fp.ranked_units,total_units:fp.total_units,no_sku_units:fp.no_sku_units,no_sku_pct:pc(fp.no_sku_units,fp.total_units),nonpositive_units:fp.nonpositive_units}:null;
    return {key:pd.key,kind:pd.kind,start:pd.start,end:pd.end,month_end:pd.month_end||null,days:daysBetween(pd.start,pd.end),incomplete:pd.incomplete,partial:isPartialPeriod(pd),
      status,coverage:cov,reconciliation:rec,base,
      products:cls?cls.products:null,class_counts:cls?cls.class_counts:null,class_units:cls?cls.class_units:null,
      concentration:cls&&status==='CONFIRMADO'?cls.concentration:null,concentration_provisional:cls&&status!=='CONFIRMADO'?cls.concentration:null,
      top10_members:cls?cls.top10_members:null,classes_confirmed:status==='CONFIRMADO'};
  };
  return {info,view,linked};
}

// Histórico individual por SKU (só dos SKUs pedidos): um item por mês do histórico, na ordem de history.
// [estado, unidades, participação %, posição, classe]. Ausente em mês comprovado = SEM_VENDA (0); em mês não comprovado = SEM_INFORMACAO (nulo).
function skuHistoryOf(histInfos,skus){
  const rows={};
  if(!histInfos.length)return rows;
  const rowMaps=histInfos.map(i=>({i,m:i.cls?new Map(i.cls.rows.map(r=>[r.sku,r])):null,u:new Map(i.products.map(x=>[x.sku,x.units]))}));
  for(const sku of skus)rows[sku]=rowMaps.map(({i,m,u})=>{
    if(i.status.startsWith('BLOQUEADO'))return ['BLOQUEADO',null,null,null,null];
    const r=m.get(sku);
    if(i.status==='CONFIRMADO')return r?['CLASSIFICADO',r.units,r.share_pct,r.rank,r.class]:['SEM_VENDA',0,null,null,null];
    return u.has(sku)?['NAO_CONFIRMADO',u.get(sku),null,null,null]:['SEM_INFORMACAO',null,null,null,null];
  });
  return rows;
}

// Meses do histórico (chave e se é incompleto), sem nenhuma consulta: serve ao seletor de mês enquanto o histórico não foi carregado.
export const historyMonthsOf=plan=>plan&&Array.isArray(plan.history)?plan.history.map(h=>({key:h.key,incomplete:Boolean(h.incomplete)})):[];

// Histórico mensal e individual calculado À PARTE dos indicadores, com as mesmas regras de conciliação/cobertura.
// history = plano dos meses; data/ga019/coverage/splits/skipped como em buildAbcEvolution; skus = SKUs exibidos nos indicadores.
export function buildAbcHistory({platform,history,data,ga019,coverage,splits,skipped=[],skus=[]}){
  const b=periodBuilder({platform,data,ga019,coverage,splits,skipped});
  const infos=(Array.isArray(history)?history:[]).map(b.info);
  return {history:infos.map(b.view),
    sku_history:{columns:['state','units','share_pct','rank','class'],states:STATE_CODES,months:infos.map(i=>i.pd.key),rows:skuHistoryOf(infos,[...new Set(skus)])}};
}

export function buildAbcEvolution({platform,mode,today,last,plan,data,ga019,coverage,splits,skipped=[],limit=LIST_LIMIT}){
  if(!isAbcPlatform(platform))return {status:'INVALIDO',reason:'PLATAFORMA'};
  if(!plan||plan.error)return {status:'INDISPONIVEL',reason:plan?plan.error:'SEM_PLANO',platform,mode,today:today||null,last_complete_day:last||null};
  const b=periodBuilder({platform,data,ga019,coverage,splits,skipped});
  const linked=b.linked;
  const all=[...plan.history,plan.current,...(plan.previous?[plan.previous]:[])];
  const info=new Map();
  for(const pd of all)info.set(pd.key,b.info(pd));
  const view=b.view;
  const cur=info.get(plan.current.key),prv=plan.previous?info.get(plan.previous.key):null;
  let comparison;
  if(!prv)comparison={state:'SEM_PERIODO_ANTERIOR',reason:plan.note||'SEM_HISTORICO'};
  else if(cur.status.startsWith('BLOQUEADO')||prv.status.startsWith('BLOQUEADO')){
    const div=[cur,prv].some(x=>x.status==='BLOQUEADO_DIVERGENTE');
    comparison={state:div?'BLOQUEADA_DIVERGENTE':'BLOQUEADA_INDISPONIVEL',reason:'CONCILIACAO',entries:[],
      note:'As unidades não passaram na conciliação: classes e migrações ficam bloqueadas.',migrations:[],partial_changes:[],new_top10:[],new_class_a:[]};
  }else if(!plan.equivalent)comparison={state:'PERIODOS_DIFERENTES',reason:plan.note};
  else{
    const ok=cur.status==='CONFIRMADO'&&prv.status==='CONFIRMADO';
    const partial=isPartialPeriod(plan.current)||isPartialPeriod(plan.previous);
    const cmp=comparePeriods(prv.cls,cur.cls,{mode,confirmed:ok,known:{prev:prv.status==='CONFIRMADO',cur:cur.status==='CONFIRMADO'},partial,linked,days:{prev:daysBetween(plan.previous.start,plan.previous.end),cur:daysBetween(plan.current.start,plan.current.end)}});
    // Mês incompleto: comparação equivalente "até o momento" mostrada à parte, sem migração confirmada.
    comparison={state:ok?(partial?'MES_ATE_AQUI':'CONFIRMADA'):'NAO_COMPROVADA',reason:ok?(partial?'MES_INCOMPLETO':null):'COBERTURA_NAO_COMPROVADA',...cmp};
  }
  if(comparison.entries){
    comparison.entries_total=comparison.entries.length;
    // listas limitadas só na exibição; classificação e contagens já usaram a população completa
    comparison.entries=comparison.entries.slice(0,limit);comparison.entries_truncated=comparison.entries_total>comparison.entries.length;
    delete comparison.thresholds;comparison.thresholds=ABC_THRESHOLDS[mode];
  }
  const skuHistory=comparison.entries&&comparison.entries.length?skuHistoryOf(plan.history.map(h=>info.get(h.key)),comparison.entries.map(e=>e.sku)):{};
  return {status:'OK',platform,mode,basis:'UNIDADES',today:today||null,last_complete_day:last,
    equivalent:plan.equivalent,note:plan.note||null,
    current:view(cur),previous:prv?view(prv):null,history:plan.history.map(h=>view(info.get(h.key))),comparison,
    sku_history:{columns:['state','units','share_pct','rank','class'],states:STATE_CODES,months:plan.history.map(h=>h.key),rows:skuHistory}};
}

// SKUs exibidos (para pedir nomes): entradas da lista e as listas de novos, até o máximo da função de nomes.
export function displayedSkus(out,max=300){
  const c=out&&out.comparison;if(!c)return [];
  const seen=new Set();
  for(const l of [c.entries,c.new_top10,c.new_class_a,c.migrations,c.partial_changes])for(const e of l||[]){if(seen.size>=max)break;if(e&&typeof e.sku==='string')seen.add(e.sku);}
  return [...seen];
}
// Nomes só com vínculo confiável (função commerce_abc_names_v1): sem vínculo, o código fica sozinho. Nada é inventado.
export function attachNames(out,names){
  if(!out||!out.comparison||!Array.isArray(names))return out;
  const m=new Map();for(const n of names)if(n&&typeof n.sku==='string'&&typeof n.name==='string'&&n.name.trim()&&['CADASTRO','VENDA'].includes(n.source))m.set(n.sku,{name:n.name.trim().slice(0,160),name_source:n.source});
  const c=out.comparison;
  for(const l of [c.entries,c.new_top10,c.new_class_a,c.migrations,c.partial_changes])for(const e of l||[]){const v=m.get(e.sku);if(v){e.name=v.name;e.name_source=v.name_source;}}
  return out;
}
