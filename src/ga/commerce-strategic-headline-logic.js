// GA-016 — regras puras de apresentação da Visão estratégica nova. Só apresenta o que o servidor já entregou:
// nunca calcula variação, nunca decide cobertura (isso é do servidor / coverageProven).
export const STABLE_PCT=1;

// A tela nova é a padrão; ?layout=antigo mostra a tela antiga.
export const isNewLayout=search=>new URLSearchParams(search||'').get('layout')!=='antigo';

export function brDate(iso){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso??''));
  return m?m[3]+'/'+m[2]+'/'+m[1]:'—';
}

// Valor absoluto em pt-BR (o sinal e a seta ficam por conta de quem exibe).
export const pctText=n=>n==null||!Number.isFinite(Number(n))?'—':String(Math.abs(Number(n))).replace('.',',');

const nf=v=>Number(v).toLocaleString('pt-BR');
const ESSENTIAL=new Set(['SEM_INFORMACAO','PERIODO_ATUAL_NAO_COMPROVADO','PERIODO_ANTERIOR_NAO_COMPROVADO','BASE_UNIDADES_DIVERGENTE']);

export function headline(v){
  const u=v?.units||{};
  const base={current:u.current??null,previous:u.previous??null,current_verified:u.verified?.current===true,previous_verified:u.verified?.previous===true,diff:null,change_pct:null};
  if(v?.status==='SEM_INFORMACAO')return {...base,state:'SEM_INFORMACAO',title:'Sem informação de vendas',detail:'Esta conta não tem vendas importadas.'};
  const p=u.change_pct;
  if(p==null||!Number.isFinite(Number(p))){
    const verified=u.verified||{};
    const detail=verified.current===false?'A cobertura do período atual não está comprovada.'
      :verified.previous===false?'A cobertura do período anterior não está comprovada.'
      :'Os dois períodos precisam estar comprovados e o anterior precisa ter vendas.';
    return {...base,state:'NAO_CALCULADA',title:'Variação não calculada',detail};
  }
  const diff=Number(u.current)-Number(u.previous);
  const out={...base,diff,change_pct:Number(p)};
  if(Math.abs(p)<STABLE_PCT)return {...out,state:'ESTAVEL',title:'Vendas estáveis',detail:'Variação de '+pctText(p)+'% contra o período anterior.'};
  if(p>0)return {...out,state:'ALTA',title:'Vendas em alta de '+pctText(p)+'%',detail:nf(Math.abs(diff))+' unidades a mais que no período anterior.'};
  return {...out,state:'QUEDA',title:'Vendas em queda de '+pctText(p)+'%',detail:nf(Math.abs(diff))+' unidades a menos que no período anterior.'};
}

export function movers(group,limit=5){
  if(!group||!group.available)return {available:false,candidate:false,total:null,items:[],note:null};
  const items=(group.items||[]).slice(0,limit).map(r=>{
    const from=r.units_previous??null,to=r.units??null;
    return {key:String(r.listing_id??r.external_id??r.title),title:r.title||r.external_id||'Anúncio',external_id:r.external_id??null,
      from,to,diff:from!=null&&to!=null?to-from:null};
  });
  // Barra em unidades, relativa à maior diferença exibida na própria lista (a ordem continua a do servidor).
  const max=Math.max(0,...items.map(i=>i.diff==null?0:Math.abs(i.diff)));
  for(const i of items)i.bar=i.diff==null?null:max>0?Math.round(Math.abs(i.diff)/max*100):0;
  return {available:true,candidate:group.kind==='CANDIDATO',total:group.total??null,items,note:group.ordering_note??null};
}

export function qualitySeal(v){
  const down=Object.values(v?.parts||{}).some(s=>s==='INDISPONIVEL'||s==='RESPOSTA_INVALIDA');
  if(down)return {tone:'bad',text:'Há partes indisponíveis: o restante da tela continua válido.'};
  const proven=Boolean(v?.coverage?.current?.proven&&v?.coverage?.previous?.proven);
  if(!proven)return {tone:'warn',text:'Há período com cobertura não comprovada.'};
  if((v?.notices||[]).some(n=>ESSENTIAL.has(n.kind)))return {tone:'warn',text:'Há avisos a conferir.'};
  return {tone:'ok',text:'Cobertura comprovada nos dois períodos.'};
}

// Aviso honesto (GA-P03): medido em 26/11/2026, a Shopee com 30 dias ou mais leva de 16 a 19 s e o banco corta partes por tempo (limite de 8 s).
// Remover quando as migrações de cobertura (PRs de rascunho da GA-P02A/D) forem aplicadas e a medição mostrar que não é mais verdade.
export const slowPeriodNote=(platform,days)=>platform==='SHOPEE'&&Number(days)>=30
  ?'Na Shopee, períodos de 30 dias ou mais podem demorar (até cerca de 20 s) e vir incompletos; as partes que não chegarem aparecem como indisponíveis.'
  :null;
