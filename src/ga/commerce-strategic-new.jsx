import React,{useEffect,useState} from 'react';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import {STRATEGIC_PLATFORMS,STRATEGIC_DAYS} from './commerce-strategic-logic.js';
import {scopeKey,isCurrentScope,matchesPlatform} from './commerce-platform-scope-logic.js';
import {headline,movers,brDate} from './commerce-strategic-headline-logic.js';
import './commerce-strategic-new.css';

// GA-016 — Visão estratégica, novo layout (?layout=novo). Só apresentação: mesma resposta da tela antiga, mesmas regras.
// Só unidades. Dado não comprovado aparece como "—" ou "não calculado", com o motivo; nunca como zero.
// GA-012: a resposta fica guardada com a chave conta|período e é descartada se conta OU dias não forem os escolhidos agora.
const nf=v=>v==null?'—':Number(v).toLocaleString('pt-BR');
const PART_PT={dashboard:'Dashboard',overview:'resumo de anúncios',monthly:'evolução mensal',series:'evolução diária',categories:'categorias',split:'divisão por SKU',quality:'cobertura',performance:'visitas e impressões'};
const ESSENTIAL=new Set(['SEM_INFORMACAO','PERIODO_ATUAL_NAO_COMPROVADO','PERIODO_ANTERIOR_NAO_COMPROVADO','BASE_UNIDADES_DIVERGENTE']);
const LABEL={CRESCIMENTO:'Crescimento',QUEDA:'Queda',ESTAVEL:'Estável',POUCO_VOLUME:'Pouco volume',PAROU:'Parou',
  SEM_VENDA_HISTORICO_IMPORTADO:'Sem venda no histórico importado',
  SEM_VENDAS_HISTORICO_NAO_VERIFICADO:'Sem venda nos dados importados (histórico não verificado)',
  SEM_VENDA_NO_PERIODO:'Sem venda no período',SEM_CLASSIFICACAO:'Não classificado'};
const REASON={PERIODO_ATUAL_NAO_COMPROVADO:'cobertura do período atual não comprovada',PERIODO_ANTERIOR_NAO_COMPROVADO:'cobertura do período anterior não comprovada',
  HISTORICO_NAO_COMPROVADO:'histórico não verificado'};
const GROUPS=[
  {id:'growth',short:['Crescimento','Possível crescimento'],prev:true,part:'overview'},
  {id:'drops',short:['Queda','Possível queda'],prev:true,part:'dashboard'},
  {id:'stopped',short:['Parados','Possíveis parados'],prev:false,part:'overview'},
  {id:'never',short:['Nunca venderam (histórico importado)','Nunca venderam (histórico importado)'],prev:false,part:'overview'}
];
const signed=p=>p==null?'—':(p>0?'+':p<0?'−':'')+String(Math.abs(p)).replace('.',',')+'%';
const arrow=p=>p==null||p===0?'':p>0?'▲ ':'▼ ';

const diffText=d=>d==null?'—':d>0?'▲ +'+nf(d)+' un.':d<0?'▼ −'+nf(Math.abs(d))+' un.':'0 un.';
const Unavailable=({part})=><p className="nsn-error" role="status">Consulta indisponível no momento ({PART_PT[part]||part}): isto não significa que não existam anúncios.</p>;

function Traffic({t}){
  if(!t||(t.visits==null&&t.impressions==null&&t.conversion_pct==null))return <span className="nsn-muted">—</span>;
  return <span className="nsn-traffic">{t.visits!=null&&<>Visitas {nf(t.visits)}</>}{t.impressions!=null&&<> · Impr. {nf(t.impressions)}</>}
    {t.conversion_pct!=null&&<> · Conv. {String(t.conversion_pct).replace('.',',')}%</>}
    {t.period&&<small className="nsn-traffic-period" data-testid="traffic-period">relatório de {brDate(t.period.start)} a {brDate(t.period.end)}</small>}</span>;
}
function Tag({r}){
  if(!r.label)return null;
  return <em className={'nsn-tag is-'+r.label.toLowerCase()} title={REASON[r.reason]||''}>{LABEL[r.label]||r.label}</em>;
}
function MoverList({title,g,m,testid,part,onAll}){
  return <section className="nsn-card nsn-movers" data-testid={testid} aria-label={title}>
    <header><h3>{title}</h3>{m.available&&m.total!=null&&<span>{nf(m.total)} no total</span>}</header>
    {!m.available?<Unavailable part={part}/>
      :m.items.length===0?<p className="nsn-empty">Nenhum anúncio nesta lista.</p>
      :<ul className="nsn-mlist">{m.items.map(r=><li key={r.key}><div><b>{r.title}</b>{r.external_id&&<small>{r.external_id}</small>}</div>
        <span className="nsn-ft">{nf(r.from)} → {nf(r.to)}</span><strong className={'nsn-diff'+(r.diff<0?' is-down':r.diff>0?' is-up':'')}>{diffText(r.diff)}</strong></li>)}</ul>}
    {m.available&&m.note&&<p className="nsn-note">{m.note}</p>}
    {m.available&&g.limit_note&&<p className="nsn-note">{g.limit_note}</p>}
    {m.available&&m.candidate&&<p className="nsn-note">Candidatos pelos dados importados: a cobertura de vendas não comprova o período, então ainda não é uma classificação confirmada.</p>}
    <button type="button" className="nsn-link" onClick={onAll}>Ver todos</button>
  </section>;
}
function AllTable({g,showPrev,query,part}){
  const [all,setAll]=useState(false);
  if(!g.available)return <Unavailable part={part}/>;
  const q=query.trim().toLowerCase();
  const rows=q?g.items.filter(r=>(r.title||'').toLowerCase().includes(q)||String(r.external_id||'').toLowerCase().includes(q)):g.items;
  if(g.items.length===0)return <p className="nsn-empty">Nenhum anúncio nesta lista.</p>;
  if(rows.length===0)return <p className="nsn-empty">Nenhum anúncio corresponde à busca (entre os {g.items.length} carregados).</p>;
  const shown=all?rows:rows.slice(0,12);
  return <>
    <div className="nsn-scroll"><table className="nsn-table"><thead><tr><th>Anúncio</th><th className="num">Un.</th>{showPrev&&<th className="num">Anterior</th>}
      {!showPrev&&<th>Última venda importada</th>}<th>Situação</th><th>Tráfego</th></tr></thead>
      <tbody>{shown.map(r=><tr key={r.listing_id||r.external_id}><td><b>{r.title||r.external_id||'Anúncio'}</b>{r.external_id&&<small>{r.external_id}</small>}</td>
        <td className="num">{nf(r.units)}</td>{showPrev&&<td className="num">{nf(r.units_previous)}</td>}
        {!showPrev&&<td>{r.last_sale?brDate(r.last_sale)+(r.last_sale_verified===false?' (não verificada)':''):'—'}</td>}
        <td><Tag r={r}/></td><td><Traffic t={r.traffic}/></td></tr>)}</tbody></table></div>
    {rows.length>12&&<button type="button" className="nsn-link" onClick={()=>setAll(x=>!x)}>{all?'Mostrar menos':'Mostrar todos os '+rows.length+' carregados'}</button>}
  </>;
}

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
  const [group,setGroup]=useState('drops');
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const key=scopeKey({platform,days});
  useEffect(()=>{
    setEntry(null);setError('');setLoading(true);setQuery('');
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
  const mv=v?.movements;
  const active=GROUPS.find(x=>x.id===group)||GROUPS[1];
  const ag=mv?mv[active.id]:null;
  const showAll=id=>{setGroup(id);setOpen(true);setTimeout(()=>document.getElementById('nsn-all')?.scrollIntoView({behavior:'smooth',block:'start'}),0);};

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
      {v.status!=='SEM_INFORMACAO'&&mv&&<>
        <section className="nsn-card" data-testid="nsn-situation" aria-label="Situação dos anúncios">
          <h3 className="nsn-h3">Situação dos anúncios</h3>
          <div className="nsn-chips" role="tablist" aria-label="Grupo de anúncios">
            {GROUPS.map(gr=>{const g=mv[gr.id];const cand=g.kind==='CANDIDATO';
              return <button key={gr.id} type="button" role="tab" aria-selected={open&&group===gr.id} data-group={gr.id}
                className={'nsn-chip'+(open&&group===gr.id?' is-active':'')+(cand?' is-cand':'')} onClick={()=>showAll(gr.id)}>
                <span>{gr.short[cand?1:0]}</span>
                <strong>{g.available?nf(g.total??g.shown):'—'}{g.available&&g.total==null&&g.shown>=g.limit?'+':''}</strong>
                <small>{!g.available?'indisponível':g.total==null?'maiores ganhos exibidos':cand?'não confirmado':'total'}</small></button>;})}
          </div>
        </section>
        <div className="nsn-two">
          <MoverList title={movers(mv.drops).candidate?'Possíveis quedas':'Maiores quedas'} g={mv.drops} m={movers(mv.drops)} testid="nsn-movers-drops" part="dashboard" onAll={()=>showAll('drops')}/>
          <MoverList title={movers(mv.growth).candidate?'Possíveis crescimentos':'Maiores crescimentos'} g={mv.growth} m={movers(mv.growth)} testid="nsn-movers-growth" part="overview" onAll={()=>showAll('growth')}/>
        </div>
        {open&&ag&&<section className="nsn-card" id="nsn-all" data-testid="nsn-all-table" aria-label="Todos os anúncios do grupo">
          <header className="nsn-allhead"><h3>{ag.title}</h3><button type="button" className="nsn-link" onClick={()=>setOpen(false)}>Fechar</button></header>
          <div className="nsn-filterbar">
            <label>Buscar anúncio<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="título ou código"/></label>
            <div className="nsn-gnotes" data-testid="group-notes">
              {ag.count_label&&<span>{ag.count_label}</span>}
              {ag.kind==='CANDIDATO'&&<span>Candidatos pelos dados importados: a cobertura de vendas não comprova o período, então ainda não é uma classificação confirmada.</span>}
              {ag.ordering_note&&<span>{ag.ordering_note}</span>}{ag.note&&<span>{ag.note}</span>}{ag.limit_note&&<span>{ag.limit_note}</span>}</div>
          </div>
          <AllTable g={ag} showPrev={active.prev} query={query} part={active.part} key={active.id+key}/>
        </section>}
      </>}
    </>}
  </section>;
}
