import React,{useEffect,useState} from 'react';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import {STRATEGIC_PLATFORMS,STRATEGIC_DAYS} from './commerce-strategic-logic.js';
import {scopeKey,isCurrentScope,matchesPlatform} from './commerce-platform-scope-logic.js';
import {headline,brDate} from './commerce-strategic-headline-logic.js';
import './commerce-strategic-new.css';

// GA-016 — Visão estratégica, novo layout (?layout=novo). Só apresentação: mesma resposta da tela antiga, mesmas regras.
// Só unidades. Dado não comprovado aparece como "—" ou "não calculado", com o motivo; nunca como zero.
// GA-012: a resposta fica guardada com a chave conta|período e é descartada se conta OU dias não forem os escolhidos agora.
const nf=v=>v==null?'—':Number(v).toLocaleString('pt-BR');
const PART_PT={dashboard:'Dashboard',overview:'resumo de anúncios',monthly:'evolução mensal',series:'evolução diária',categories:'categorias',split:'divisão por SKU',quality:'cobertura',performance:'visitas e impressões'};
const ESSENTIAL=new Set(['SEM_INFORMACAO','PERIODO_ATUAL_NAO_COMPROVADO','PERIODO_ANTERIOR_NAO_COMPROVADO','BASE_UNIDADES_DIVERGENTE']);
const signed=p=>p==null?'—':(p>0?'+':p<0?'−':'')+String(Math.abs(p)).replace('.',',')+'%';
const arrow=p=>p==null||p===0?'':p>0?'▲ ':'▼ ';

function Stat({label,value,testid,tone}){
  return <div className={'nsn-stat'+(tone?' is-'+tone:'')}><span>{label}</span><strong data-testid={testid}>{value}</strong></div>;
}

export default function CommerceStrategicNew(){
  const [platform,setPlatform]=useState('SHOPEE');
  const [days,setDays]=useState(7);
  const [entry,setEntry]=useState(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [tick,setTick]=useState(0);
  const [qOpen,setQOpen]=useState(false);
  const key=scopeKey({platform,days});
  useEffect(()=>{
    setEntry(null);setError('');setLoading(true);
    const c=new AbortController();
    fetchCommercialManager('/api/admin/commerce/strategic-view?platform='+platform+'&days='+days,{signal:c.signal})
      .then(d=>{if(!c.signal.aborted)setEntry({key,data:d});})
      .catch(e=>{if(!c.signal.aborted)setError(e.message||'Não foi possível carregar a visão estratégica.');})
      .finally(()=>{if(!c.signal.aborted)setLoading(false);});
    return()=>c.abort();
  },[key,tick]);
  const current=isCurrentScope(entry,key)?entry.data:null;
  // Conta E período devolvidos precisam ser os escolhidos agora; qualquer outra resposta é descartada.
  const v=current&&matchesPlatform(current,platform)&&Number(current.days)===days?current:null;
  const wrong=Boolean(current)&&!v;
  const bad=v?Object.entries(v.parts).filter(([,s])=>s==='INDISPONIVEL'||s==='RESPOSTA_INVALIDA'):[];
  const essential=v?v.notices.filter(n=>ESSENTIAL.has(n.kind)):[];
  const h=v?headline(v):null;

  return <section className="nsn-root" data-testid="nsn-root" aria-label="Visão estratégica">
    <div className="nsn-toolbar" data-testid="nsn-toolbar">
      <div className="nsn-seg" role="radiogroup" aria-label="Conta">
        {STRATEGIC_PLATFORMS.map(p=><button key={p.id} type="button" role="radio" aria-checked={platform===p.id} className={platform===p.id?'is-active':''}
          style={{'--c':p.color}} onClick={()=>setPlatform(p.id)}><i/>{p.label}</button>)}
      </div>
      <div className="nsn-seg" role="radiogroup" aria-label="Período">
        {STRATEGIC_DAYS.map(d=><button key={d} type="button" role="radio" aria-checked={days===d} className={days===d?'is-active':''} onClick={()=>setDays(d)}>{d} dias</button>)}
      </div>
      <button type="button" className="nsn-refresh" onClick={()=>setTick(t=>t+1)}>Atualizar</button>
      {v?.periods&&<span className="nsn-periods" data-testid="nsn-periods">Atual: {brDate(v.periods.current.start)} a {brDate(v.periods.current.end)} · anterior: {brDate(v.periods.previous.start)} a {brDate(v.periods.previous.end)}</span>}
    </div>
    {error&&<p className="nsn-error" role="alert">{error}</p>}
    {wrong&&<p className="nsn-error" role="alert">A resposta recebida não corresponde à conta ou ao período escolhidos e foi descartada.</p>}
    {loading&&<p className="nsn-note" role="status">Carregando…</p>}
    {v&&<>
      {(essential.length>0||bad.length>0)&&<div className="nsn-alerts" data-testid="nsn-alerts">
        {essential.map(n=><p key={n.kind} className="nsn-warn" role="status" data-notice={n.kind}>{n.text}</p>)}
        {bad.length>0&&<p className="nsn-warn" role="status" data-testid="parts-down">Partes indisponíveis ou descartadas: {bad.map(([k,s])=>(PART_PT[k]||k)+(s==='RESPOSTA_INVALIDA'?' (resposta inválida)':'')).join(', ')}. O restante da tela continua válido.</p>}
        <button type="button" className="nsn-link" onClick={()=>{setQOpen(true);document.getElementById('nsn-quality')?.scrollIntoView({behavior:'smooth',block:'start'});}}>Ver detalhes de qualidade</button>
      </div>}
      <section className={'nsn-card nsn-headline is-'+h.state.toLowerCase()} data-testid="nsn-headline" data-state={h.state} aria-label="Resumo">
        <div className="nsn-head-text"><h2>{h.title}</h2><p>{h.detail}</p></div>
        {h.state!=='SEM_INFORMACAO'&&<div className="nsn-stats">
          <Stat label="Unidades atuais" value={nf(h.current)} testid="nsn-units-current"/>
          <Stat label="Unidades anteriores" value={nf(h.previous)} testid="nsn-units-previous"/>
          <Stat label="Variação" value={arrow(h.change_pct)+signed(h.change_pct)} testid="nsn-change" tone={h.state==='QUEDA'?'down':h.state==='ALTA'?'up':null}/>
        </div>}
      </section>
    </>}
  </section>;
}
