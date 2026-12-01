import React,{useEffect,useMemo,useState} from 'react';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import {STRATEGIC_PLATFORMS_ALL,STRATEGIC_DAYS} from './commerce-strategic-logic.js';
import {scopeKey,isCurrentScope,matchesPlatform} from './commerce-platform-scope-logic.js';
import {slowPeriodNote,headline,movers,qualitySeal,brDate} from './commerce-strategic-headline-logic.js';
import {LineChart,BarChart} from './commerce-strategic-chart.jsx';
import './commerce-strategic-view.css'; // regras dos gráficos reaproveitados (nsv-chart…); sai daqui quando os gráficos ganharem CSS próprio
import './commerce-strategic-new.css';

// GA-016 — Visão estratégica, novo layout (padrão; ?layout=antigo mostra a antiga). Só apresentação: mesma resposta da tela antiga, mesmas regras.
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
const BASIS={ANUNCIOS_VINCULADOS:'vendas dos anúncios vinculados',POR_ANUNCIO:'vendas por anúncio',TOTAL_POR_SKU:'total por SKU (inclui SKU sem vínculo)'};
const COV_TEXT={OK:'comprovada',COMPROVADA:'comprovada',SEM_INFORMACAO:'sem informação',COM_LACUNA:'com dias sem informação',NAO_VERIFICADO:'não verificada',NAO_VERIFICADA:'não verificada'};
const COV_REASON={NAO_COMPROVADA:'cobertura incompleta',INDISPONIVEL:'consulta indisponível',SEM_INFORMACAO:'sem informação de vendas'};
const pct=v=>v==null?'—':(v>0?'+':v<0?'−':'')+String(Math.abs(v)).replace('.',',')+'%';
const varPct=(cur,prev)=>cur==null||prev==null||!(prev>0)?null:Math.round((cur-prev)/prev*1000)/10;
const monthBr=m=>m?String(m).slice(5)+'/'+String(m).slice(0,4):'—';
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
        <span className="nsn-ft">{nf(r.from)} → {nf(r.to)}</span>
          <span className={'nsn-bar'+(r.diff<0?' is-down':r.diff>0?' is-up':'')} aria-hidden="true"><i style={{width:(r.bar??0)+'%'}}/></span><strong className={'nsn-diff'+(r.diff<0?' is-down':r.diff>0?' is-up':'')}>{diffText(r.diff)}</strong></li>)}</ul>}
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

function Stat({label,value,testid,tone,sub}){
  return <div className={'nsn-stat'+(tone?' is-'+tone:'')}><span>{label}</span><strong data-testid={testid}>{value}</strong>{sub&&<small className="nsn-stat-sub">{sub}</small>}</div>;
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
  const [evo,setEvo]=useState('daily');
  const [perf,setPerf]=useState('categories');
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
  const bothProven=Boolean(v&&v.coverage.current.proven&&v.coverage.previous.proven);
  const catVerified=v?.categories?.verified.current&&v?.categories?.verified.base;
  const seal=v?qualitySeal(v):null;
  const dailyPoints=useMemo(()=>v?v.evolution.daily.map(d=>({label:d.day.slice(5).split('-').reverse().join('/'),full:d.day,units:d.units,previous:d.units_previous,state:d.state,previous_state:d.previous_state,previous_day:d.previous_day})):[],[v]);
  const monthPoints=useMemo(()=>v?v.evolution.months.map(m=>({label:m.month.slice(5)+'/'+m.month.slice(2,4)+(m.incomplete?'*':''),full:m.month,units:m.units,previous:m.previous.units,previousInfo:m.previous,state:m.coverage,
    incomplete:m.incomplete,incomplete_until:m.incomplete_until,incomplete_from:m.incomplete_from})):[],[v]);
  const collections=useMemo(()=>v?.categories?v.categories.items.flatMap(c=>c.collections.map(x=>({...x,category:c.name}))):[],[v]);
  const active=GROUPS.find(x=>x.id===group)||GROUPS[1];
  const ag=mv?mv[active.id]:null;
  const showAll=id=>{setGroup(id);setOpen(true);setTimeout(()=>document.getElementById('nsn-all')?.scrollIntoView({behavior:'smooth',block:'start'}),0);};

  return <section className="nsn-root" data-testid="nsn-root" aria-label="Visão estratégica">
    <div className="nsn-toolbar" data-testid="nsn-toolbar">
      <div className="nsn-seg" role="radiogroup" aria-label="Conta">
        {STRATEGIC_PLATFORMS_ALL.map(p=><button key={p.id} type="button" role="radio" aria-checked={platform===p.id} className={platform===p.id?'is-active':''}
          style={{'--c':p.color}} onClick={()=>setPlatform(p.id)}><i/>{p.label}</button>)}
      </div>
      <div className="nsn-seg" role="radiogroup" aria-label="Período">
        {STRATEGIC_DAYS.map(d=><button key={d} type="button" role="radio" aria-checked={days===d} className={days===d?'is-active':''} onClick={()=>setDays(d)}>{d} dias</button>)}
      </div>
      <button type="button" className="nsn-refresh" onClick={()=>setTick(t=>t+1)}>Atualizar</button>
      {v?.periods&&<span className="nsn-periods" data-testid="nsn-periods">Atual: {brDate(v.periods.current.start)} a {brDate(v.periods.current.end)} · anterior: {brDate(v.periods.previous.start)} a {brDate(v.periods.previous.end)}</span>}
    </div>
    {slowPeriodNote(platform,days)&&<p className="nsn-note nsn-slow-note" data-testid="nsn-slow-note" role="note">{slowPeriodNote(platform,days)}</p>}
    {error&&<p className="nsn-error" role="alert">{error}</p>}
    {wrong&&<p className="nsn-error" role="alert">A resposta recebida não corresponde à conta ou ao período escolhidos e foi descartada.</p>}
    {loading&&<p className="nsn-note" role="status">Carregando…</p>}
    {v&&<>
      {(essential.length>0||bad.length>0)&&<div className="nsn-alerts" data-testid="nsn-alerts">
        {essential.map(n=><p key={n.kind} className="nsn-warn" role="status" data-notice={n.kind}>{n.text}</p>)}
        {bad.length>0&&<p className="nsn-warn" role="status" data-testid="parts-down">Partes indisponíveis ou descartadas: {bad.map(([k,s])=>(PART_PT[k]||k)+(s==='RESPOSTA_INVALIDA'?' (resposta inválida)':'')).join(', ')}. O restante da tela continua válido.</p>}
        <button type="button" className="nsn-link" onClick={()=>{setQOpen(true);document.getElementById('nsn-quality')?.scrollIntoView({behavior:'smooth',block:'start'});}}>Ver detalhes de qualidade</button>
      </div>}
      <div className="nsn-top">
      <section className={'nsn-card nsn-headline is-'+h.state.toLowerCase()} data-testid="nsn-headline" data-state={h.state} aria-label="Resumo">
        <span className={'nsn-ico is-'+h.state.toLowerCase()} aria-hidden="true">{h.state==='QUEDA'?'↘':h.state==='ALTA'?'↗':h.state==='ESTAVEL'?'→':'?'}</span>
        <div className="nsn-head-text"><h2>{h.title}</h2><p>{h.detail}</p></div>
        {h.state!=='SEM_INFORMACAO'&&<div className="nsn-stats">
          <Stat label="Unidades atuais" value={nf(h.current)} testid="nsn-units-current" tone={h.current_verified?null:'warn'} sub={h.current_verified?null:'não verificado'}/>
          <Stat label="Unidades anteriores" value={nf(h.previous)} testid="nsn-units-previous" tone={h.previous_verified?null:'warn'} sub={h.previous_verified?null:'não verificado'}/>
          <Stat label="Variação" value={arrow(h.change_pct)+signed(h.change_pct)} testid="nsn-change" tone={h.state==='QUEDA'?'down':h.state==='ALTA'?'up':null}/>
        </div>}
      </section>
      {v.status!=='SEM_INFORMACAO'&&mv&&<>
        <section className="nsn-card" data-testid="nsn-situation" aria-label="Situação dos anúncios">
          <h3 className="nsn-h3">Situação dos anúncios</h3>
          <div className="nsn-chips" role="tablist" aria-label="Grupo de anúncios">
            {GROUPS.map(gr=>{const g=mv[gr.id];const cand=g.kind==='CANDIDATO';
              return <button key={gr.id} type="button" role="tab" aria-selected={open&&group===gr.id} data-group={gr.id}
                className={'nsn-chip is-g-'+gr.id+(open&&group===gr.id?' is-active':'')+(cand?' is-cand':'')} onClick={()=>showAll(gr.id)}>
                <span>{gr.short[cand?1:0]}</span>
                <strong>{g.available?nf(g.total??g.shown):'—'}{g.available&&g.total==null&&g.shown>=g.limit?'+':''}</strong>
                <small>{!g.available?'indisponível':g.total==null?'maiores ganhos exibidos':cand?'não confirmado':'total'}</small></button>;})}
          </div>
        </section>
      </>}
      </div>
      {v.status!=='SEM_INFORMACAO'&&mv&&<>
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
        <div className="nsn-two nsn-two-top">
        <section className="nsn-card" data-testid="nsn-evolution" aria-label="Evolução das vendas">
          <header className="nsn-allhead"><h3>Evolução das vendas (unidades)</h3>
            <div className="nsn-tabs" role="tablist" aria-label="Visão do gráfico">{[['daily','Diária'],['monthly','Mensal']].map(([id,label])=><button key={id} type="button" role="tab" aria-selected={evo===id} className={evo===id?'is-active':''} onClick={()=>setEvo(id)}>{label}</button>)}</div></header>
          <p className="nsn-note">Unidades · {BASIS[v.evolution.basis]}</p>
          {!v.evolution.available.months&&!v.evolution.available.daily?<p className="nsn-error" role="status">Evolução indisponível no momento.</p>
            :evo==='daily'?(v.evolution.daily.length===0?<p className="nsn-empty">Sem dados diários.</p>:<>
              {!v.evolution.verified.daily&&<p className="nsn-note" data-testid="daily-note">Cobertura do período atual não comprovada: dias marcados (círculo vazado) não provam ausência de vendas.</p>}
              {!v.evolution.verified.daily_previous&&<p className="nsn-note">Valores do período anterior não verificados.</p>}
              <LineChart points={dailyPoints} currentLabel="Período atual" previousLabel="Período anterior"/></>)
            :(v.evolution.months.length===0?<p className="nsn-empty">Sem dados mensais.</p>:<>
              {!v.evolution.verified.months&&<p className="nsn-note" data-testid="months-note">Soma dos dias importados: meses hachurados têm dias sem informação ou sem verificação; um valor baixo ali não prova ausência de vendas.</p>}
              <p className="nsn-note">Cada mês é comparado com o mês de calendário imediatamente anterior; mês ausente da série aparece como "ausente", nunca como zero. * = mês incompleto (em andamento ou com dados só a partir de uma data).</p>
              <BarChart points={monthPoints} currentLabel="Mês" previousLabel="Mês anterior"/></>)}
          <details className="nsn-details"><summary>Ver tabela dos valores</summary>
            <div className="nsn-scroll">{evo==='daily'
              ?<table className="nsn-table" data-testid="evo-table-daily"><thead><tr><th>Dia</th><th className="num">Un.</th><th>Cobertura</th><th>Dia correspondente anterior</th><th className="num">Un. anterior</th><th>Cobertura do anterior</th></tr></thead>
                <tbody>{dailyPoints.map(p=><tr key={p.full}><td>{brDate(p.full)}</td><td className="num">{p.units!=null?nf(p.units):p.state==='SEM_INFORMACAO'?'sem informação':'—'}</td><td>{COV_TEXT[p.state]}</td>
                  <td>{p.previous_day?brDate(p.previous_day):'—'}</td><td className="num">{p.previous!=null?nf(p.previous):p.previous_state==='SEM_INFORMACAO'?'sem informação':'—'}</td><td>{COV_TEXT[p.previous_state]}</td></tr>)}</tbody></table>
              :<table className="nsn-table" data-testid="evo-table-monthly"><thead><tr><th>Mês</th><th className="num">Un.</th><th>Situação do mês</th><th>Mês anterior</th><th className="num">Un. anterior</th><th>Situação do anterior</th></tr></thead>
                <tbody>{monthPoints.map(p=><tr key={p.full}><td>{monthBr(p.full)}</td><td className="num">{nf(p.units)}</td>
                  <td>{p.incomplete?'incompleto'+(p.incomplete_until?' (até '+brDate(p.incomplete_until)+')':'')+(p.incomplete_from?' (desde '+brDate(p.incomplete_from)+')':'')+' · ':''}{COV_TEXT[p.state]}</td>
                  <td>{monthBr(p.previousInfo.month)}</td><td className="num">{p.previousInfo.absent?'ausente da série':nf(p.previous)}</td>
                  <td>{p.previousInfo.absent?'—':(p.previousInfo.incomplete?'incompleto · ':'')+COV_TEXT[p.previousInfo.coverage]}</td></tr>)}</tbody></table>}</div>
          </details>
        </section>
        <section className="nsn-card" data-testid="nsn-categories" aria-label="Categorias, coleções e anúncios mais vendidos">
          <header className="nsn-allhead"><h3>Categorias, coleções e anúncios mais vendidos</h3>
            <div className="nsn-tabs" role="tablist" aria-label="Tabela">{[['categories','Categorias'],['collections','Coleções'],['listings','Anúncios']].map(([id,label])=><button key={id} type="button" role="tab" aria-selected={perf===id} className={perf===id?'is-active':''} onClick={()=>setPerf(id)}>{label}</button>)}</div></header>
          {perf==='listings'?<>
            <p className="nsn-note">{v.champions_limit?'Até '+v.champions_limit+' anúncios, por unidades vendidas no período atual.':''} {v.champions_note}</p>
            {!v.champions_available?<p className="nsn-error" role="status">Consulta indisponível no momento.</p>:v.champions.length===0?<p className="nsn-empty">Sem dados.</p>
              :<div className="nsn-scroll"><table className="nsn-table"><thead><tr><th>Anúncio</th><th className="num">Un.</th><th className="num">Anterior</th><th className="num">Variação</th><th>Tráfego</th></tr></thead>
                <tbody>{v.champions.map(r=><tr key={r.listing_id||r.external_id}><td><b>{r.title||r.external_id}</b>{r.external_id&&<small>{r.external_id}</small>}</td>
                  <td className="num">{nf(r.units)}</td><td className="num">{nf(r.units_previous)}</td>
                  <td className="num">{bothProven?pct(varPct(r.units,r.units_previous)):'—'}</td><td><Traffic t={r.traffic}/></td></tr>)}</tbody></table></div>}
            {!v.traffic_available&&<p className="nsn-note">Visitas, impressões e conversão: sem relatório importado desta conta.</p>}</>
          :!v.categories?<p className={v.parts.categories==='SEM_DADOS'?'nsn-empty':'nsn-error'} role="status">{v.parts.categories==='SEM_DADOS'?'Sem dados.':'Categorias indisponíveis no momento.'}</p>
          :<>
            <p className="nsn-note" data-testid="cat-note">Unidades · {BASIS[v.categories.basis]}. Comparação anual: {brDate(v.categories.period.current.start)} a {brDate(v.categories.period.current.end)} contra o mesmo período do ano anterior ({brDate(v.categories.period.base.start)} a {brDate(v.categories.period.base.end)}).
              {!v.categories.aligned&&' Este período não é o mesmo das demais seções.'}{!catVerified&&' Valores não verificados (cobertura não comprovada): variação não calculada.'}
              {perf==='collections'&&' Até 8 coleções por categoria.'}</p>
            {(perf==='categories'?v.categories.items:collections).length===0?<p className="nsn-empty">Sem dados.</p>
            :<div className="nsn-scroll"><table className="nsn-table"><thead><tr><th>{perf==='categories'?'Categoria':'Coleção'}</th>{perf==='collections'&&<th>Categoria</th>}<th className="num">Un.</th><th className="num">Ano anterior</th><th className="num">Variação</th></tr></thead>
              <tbody>{(perf==='categories'?v.categories.items:collections).map((c,i)=><tr key={c.name+i}><td><b>{c.name}</b></td>{perf==='collections'&&<td>{c.category}</td>}
                <td className="num">{nf(c.units)}</td><td className="num">{nf(c.base)}</td><td className="num">{catVerified?pct(varPct(c.units,c.base)):'—'}</td></tr>)}</tbody></table></div>}
          </>}
        </section>
        </div>
      </>}
      <section className="nsn-card nsn-quality" id="nsn-quality" aria-label="Qualidade e conciliação">
        <details open={qOpen} onToggle={e=>setQOpen(e.currentTarget.open)}>
          <summary><span className={'nsn-seal is-'+seal.tone} data-testid="nsn-seal" data-tone={seal.tone}>{seal.tone==='ok'?'✔':seal.tone==='warn'?'!':'✖'}</span><h3>Qualidade e conciliação</h3><em>{seal.text}</em></summary>
          <div className="nsn-qbody" data-testid="quality-body">
            <h4>Cobertura de vendas (GA-018)</h4>
            <dl className="nsn-dl">{[['Período atual','current'],['Período anterior','previous'],['Histórico importado','history']].map(([l,k])=>
              <div key={k}><dt>{l}{v.periods&&' ('+brDate(v.periods[k].start)+' a '+brDate(v.periods[k].end)+')'}</dt><dd>{v.coverage[k].proven?'comprovada':'não comprovada'+(COV_REASON[v.coverage[k].reason]?' · '+COV_REASON[v.coverage[k].reason]:'')}</dd></div>)}</dl>
            <h4>Avisos</h4>
            <ul className="nsn-ul">{v.notices.length===0?<li>Nenhum aviso.</li>:v.notices.map(n=><li key={n.kind} data-notice={n.kind}>{n.text}</li>)}</ul>
            {v.sales_split&&<><h4>Vendas sem vínculo e resíduo</h4>
              {v.sales_split.kind==='SHOPEE'
                ?(v.sales_split.total==null?<p className={v.sales_split.status==='INDISPONIVEL'||v.sales_split.status==='RESPOSTA_INVALIDA'?'nsn-error':'nsn-empty'} role="status">{v.sales_split.status==='SEM_INFORMACAO'?'Sem informação para este período.':'Consulta indisponível no momento.'}</p>
                  :<dl className="nsn-dl"><div><dt>Total por SKU</dt><dd>{nf(v.sales_split.total)}</dd></div><div><dt>Com vínculo a anúncio</dt><dd>{nf(v.sales_split.linked)}</dd></div>
                    <div><dt>Sem vínculo</dt><dd>{nf(v.sales_split.unlinked)}</dd></div><div><dt>Outras causas explicadas</dt><dd>{nf(v.sales_split.other_explained)}</dd></div>
                    <div><dt>Resíduo não explicado</dt><dd>{nf(v.sales_split.residual)}</dd></div></dl>)
                :<p>{nf(v.sales_split.unlinked_listings)} anúncio(s) vendendo sem SKU vinculado.</p>}
              {v.sales_split.status==='INCONSISTENTE'&&<p className="nsn-warn">Os números não fecham entre si: conferir antes de usar.</p>}</>}
            <h4>Conferência das respostas</h4>
            <ul className="nsn-ul">{Object.entries(v.parts).map(([k,st])=><li key={k}>{PART_PT[k]||k}: {st==='OK'?'ok'+(v.validation.levels[k]==='NAO_CONFIRMAVEL'?' (sem conferência independente)':''):st.toLowerCase().replace(/_/g,' ')}</li>)}</ul>
            {v.validation.limitations.length>0&&<p className="nsn-note" data-testid="limitations">Conferência de origem limitada: {v.validation.limitations.join(' ')}</p>}
            <h4>Origem dos dados</h4>
            <p className="nsn-note" data-testid="sources">{v.sources.note}{v.sources.elapsed_ms!=null&&' Montada em '+nf(v.sources.elapsed_ms)+' ms.'}</p>
          </div>
        </details>
      </section>
    </>}
  </section>;
}
