import React,{useMemo,useState,useRef,useEffect} from 'react';
import {summarizeMarket,marketPeriod,marketRatio,marketRegionUnits,aggregateMarketDetails,marketProducts,marketBirthMonths,rankRegions,smoothMonthly,coverageWarning} from './commerce-market-intelligence-logic.js';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import ScreenBar from './commerce-screen-bar.jsx';
import {Icon,Panel,InfoIcon} from './commerce-dashboard.jsx';
const API='/api/admin/commerce/market-intelligence';
import './commerce-dashboard.css';
import './commerce-market-intelligence.css';

const fmt=new Intl.NumberFormat('pt-BR');
const UF_NAMES={11:'Rondônia',12:'Acre',13:'Amazonas',14:'Roraima',15:'Pará',16:'Amapá',17:'Tocantins',21:'Maranhão',22:'Piauí',23:'Ceará',24:'Rio Grande do Norte',25:'Paraíba',26:'Pernambuco',27:'Alagoas',28:'Sergipe',29:'Bahia',31:'Minas Gerais',32:'Espírito Santo',33:'Rio de Janeiro',35:'São Paulo',41:'Paraná',42:'Santa Catarina',43:'Rio Grande do Sul',50:'Mato Grosso do Sul',51:'Mato Grosso',52:'Goiás',53:'Distrito Federal'};
const PLATFORMS=[['ALL','Todas as plataformas'],['SHOPEE','Shopee'],['ML_NOVO','ML Novo'],['ML_ANTIGO','ML Antigo'],['AMAZON','Amazon']];
const MONTHS=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

export default function CommerceMarketIntelligence({onOpenImports}){
  const [dataset,setDataset]=useState(null),[busy,setBusy]=useState(false);
  const [year,setYear]=useState(''),[month,setMonth]=useState(''),[sex,setSex]=useState('F'),[uf,setUf]=useState('');
  const [sku,setSku]=useState(''),[sourcesOpen,setSourcesOpen]=useState(false),[platform,setPlatform]=useState('ALL');
  const byUfOnly=platform==='SHOPEE';           // caderneta (produto): só Shopee
  const platformName=PLATFORMS.find(p=>p[0]===platform)?.[1]||'Shopee';
  const revision=useRef(0);
  const [section,setSection]=useState('market-overview');
  useEffect(()=>{
    if(typeof IntersectionObserver==='undefined')return;
    const els=['market-overview','market-products','market-regions'].map(id=>document.getElementById(id)).filter(Boolean);
    if(!els.length)return;
    const io=new IntersectionObserver(es=>{const v=es.filter(e=>e.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top)[0];if(v)setSection(v.target.id);},{rootMargin:'-15% 0px -65% 0px'});
    els.forEach(e=>io.observe(e));
    return ()=>io.disconnect();
  },[dataset]);
  const [serverNote,setServerNote]=useState(''),[savedYear,setSavedYear]=useState(''),[savedYears,setSavedYears]=useState([]);
  const [salesResult,setSalesResult]=useState(null),[salesError,setSalesError]=useState('');
  const birthMonths=useMemo(()=>marketBirthMonths(dataset?.rows,year),[dataset,year]);
  // Ano parcial do SINASC: o recorte anual compara só janeiro até o último mês com nascimentos.
  const through=birthMonths.length&&birthMonths.length<12?birthMonths.at(-1):null;
  const salesKey=[year,month,sex,platform,through].join('|');
  function acceptSaved(result){
    if(!Array.isArray(result?.rows)||!result.rows.length)return false;
    setDataset({name:result.filename,rows:result.rows,persisted:true});
    if(Array.isArray(result.years))setSavedYears(result.years);
    setYear(String(result.year));setMonth('');setUf('');setSku('');
    setServerNote('Base ativa do banco · '+String(result.imported_at||'').slice(0,10));
    return true;
  }
  async function loadSaved(requestedYear='',signal){
    const id=++revision.current;
    setBusy(true);
    try{
      const result=await fetchCommercialManager(API+'/births'+(requestedYear?'?year='+encodeURIComponent(requestedYear):''),{signal});
      if(id!==revision.current||signal?.aborted)return;
      if(!acceptSaved(result)){setDataset(null);setYear('');setServerNote('Ainda não há base salva para o ano consultado.');}
    }catch(err){if(id===revision.current&&!signal?.aborted)setServerNote('Banco de indicadores indisponível.');}
    finally{if(id===revision.current&&!signal?.aborted)setBusy(false);}
  }
  useEffect(()=>{
    const controller=new AbortController();
    loadSaved('',controller.signal);
    return ()=>{revision.current++;controller.abort();};
  },[]);
  useEffect(()=>{
    setSalesResult(null);setSalesError('');
    if(!marketPeriod(year,month,month?'':through))return;
    const controller=new AbortController();
    const params=new URLSearchParams({year,sex,platform});
    if(month)params.set('month',month);else if(through)params.set('through',String(through));
    fetchCommercialManager(API+'/sales?'+params,{signal:controller.signal}).then(data=>{
      const period=marketPeriod(year,month,month?'':through);
      if(data?.platform!==platform||data?.sex!==sex||(data.period&&(data.period.start!==period.start||data.period.end!==period.end)))throw Error('Recorte diferente.');
      if(!controller.signal.aborted)setSalesResult({key:salesKey,data});
    }).catch(err=>{if(!controller.signal.aborted)setSalesError('Consulta de vendas indisponível.');});
    return ()=>controller.abort();
  },[year,month,sex,platform,through]);
  const years=useMemo(()=>[...new Set([...savedYears,...(dataset?.rows||[]).map(r=>r.period.slice(0,4))])].sort(),[dataset,savedYears]);
  const summary=useMemo(()=>{
    if(!dataset)return null;
    const filter={year,month:month||null,sex,through};
    const byUf=Object.entries(UF_NAMES).map(([code,name])=>({code,name,...summarizeMarket(dataset.rows,{...filter,level:'uf',uf:code})})).sort((a,b)=>(b.value??-1)-(a.value??-1));
    const scope={year,sex,level:uf?'uf':'brasil',uf,through};
    const selected=summarizeMarket(dataset.rows,{...scope,month:month||null});
    const monthly=MONTHS.map((label,i)=>({label,...summarizeMarket(dataset.rows,{...scope,month:i+1,through:null})}));
    return {selected,byUf,monthly};
  },[dataset,year,month,sex,uf,through]);
  const show=v=>v===null||v===undefined?'—':fmt.format(v);
  const pct=v=>v===null||v===undefined?'—':v.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
  // O índice vem em % (vendas ÷ nascimentos). Mostramos "por mil nascimentos": mais fácil de ler que 1,769%.
  const mil=v=>v===null||v===undefined?'—':(v*10).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1});
  const currentSales=salesResult?.key===salesKey?salesResult.data:null;
  const complete=currentSales?.coverage_complete===true;
  const details=Array.isArray(currentSales?.details)?currentSales.details:null;
  const categoryRegions=currentSales?.regions;
  const products=marketProducts(details,uf,complete);
  const product=sku?products.find(p=>p.sku===sku):null;
  const regions=sku?product?.regions:categoryRegions;
  const units=marketRegionUnits(regions,uf,complete);
  const categoryUnits=marketRegionUnits(categoryRegions,uf,complete);
  const ratio=marketRatio(units,summary?.selected.value,units!==null);
  const verified=ratio!==null&&complete&&(!uf||regions?.complete===true);
  const share=marketRatio(units,categoryUnits,units!==null&&(!uf||(regions?.complete&&categoryRegions?.complete)));
  const leader=products.find(p=>p.units>0),manyModels=products.filter(p=>p.units>0).length>=3;
  const concentration=marketRatio(leader?.units,categoryUnits,!uf||categoryRegions?.complete===true);
  const scopedDetails=sku?product?.rows:details;
  const platMonthly=currentSales?.monthly?new Map(currentSales.monthly.map(m=>[m.month,m.units])):null;
  const monthly=(summary?.monthly||[]).map((r,i)=>{
    if(month&&Number(month)!==i+1)return null;
    if(!month&&through&&i+1>through)return null;
    const group=scopedDetails?.filter(d=>d.month===i+1);
    const mr=aggregateMarketDetails(group);
    const value=platMonthly&&!uf?(platMonthly.has(i+1)?platMonthly.get(i+1):complete?0:null):marketRegionUnits(mr,uf,complete);
    return {...r,month:i+1,units:value,index:marketRatio(value,r.value,value!==null)};
  }).filter(Boolean);
  const peak=monthly.filter(r=>r.units!==null).sort((a,b)=>b.units-a.units)[0];
  const last=monthly.filter(r=>r.units!==null).at(-1);
  const change=peak&&last&&peak.month!==last.month&&peak.units>0?100*(last.units/peak.units-1):null;
  const birthsChange=change!==null&&peak.value>0&&last.value!==null?100*(last.value/peak.value-1):null;
  const regionRows=(summary?.byUf||[]).map(r=>{
    const u=marketRegionUnits(regions,r.code,complete);
    return {...r,units:u,index:marketRatio(u,r.value,u!==null)};
  });
  const rankedRegions=rankRegions(regionRows,30);
  const smooth=smoothMonthly(monthly);
  const covWarn=summary?coverageWarning(complete,uf?regions:null):null;
  const rel=v=>v===null||v===undefined?'—':v.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'×';
  const lowRegion=ratio!==null&&!uf&&regions?.complete&&regionRows.filter(r=>r.index!==null&&r.value>0&&r.index<ratio).sort((a,b)=>b.value-a.value)[0];
  const title=sku?(product?product.name+' · '+(share===null?'participação indisponível':pct(share)+' das vendas registradas da categoria'):'Produto sem dados neste recorte'):concentration!==null&&concentration>=70&&manyModels?'Vendas concentradas em '+leader.name:ratio!==null?'Alcance de '+mil(ratio)+' vendas por mil nascimentos':'Dados insuficientes para diagnosticar o mercado';
  const detail=sku?'Compare o modelo com a categoria, considerando o período e a exposição de cada anúncio.':concentration!==null&&concentration>=70&&manyModels?'O modelo líder representa '+pct(concentration)+' das unidades registradas. Investigue dependência comercial e diversificação.':'Compare os nascimentos e as vendas para identificar diferenças de alcance e levantar hipóteses.';
  const qualityNote=(complete?'Cobertura temporal comprovada na base importada.':'Histórico não verificado: não há prova de que todos os dias do período foram importados.')+(summary?.selected.status==='preliminar'?' SINASC preliminar.':'')+' O índice mede vendas registradas por nascimento; não é participação de mercado nem mães atendidas.'+(uf&&regions&&!regions.complete?' Destinos parcialmente identificados: índices estaduais são referências parciais.':'');
  const scrollTo=id=>document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'});
  return <section className="ndb-root nis-page ga-market">
    {summary?<><ScreenBar periodText={platformName+' · '+(month?MONTHS[Number(month)-1]+' de '+year:through?'Janeiro a '+MONTHS[through-1]+' de '+year+' (parcial)':year)+' · '+(uf?UF_NAMES[uf]:'Brasil')} dataInfo={qualityNote} dataWarn={!complete}
      controls={[
        {label:'Plataforma',value:platform,options:PLATFORMS,onChange:v=>{setPlatform(v);setSku('');if(v!=='SHOPEE')setUf('');}},
        {label:'Categoria',value:sex,options:[['F','Vacinação menina'],['M','Vacinação menino']],onChange:v=>{setSex(v);setSku('');}},
        {label:'Ano',value:year,options:years.map(y=>[y,y]),onChange:v=>{setSku('');if(v!==year)loadSaved(v);}},
        {label:'Período',value:month,options:[['','Ano inteiro'],...MONTHS.map((m,i)=>[String(i+1),m])],onChange:v=>{setMonth(v);setSku('');}},
        {label:'Produto',value:sku,options:[['','Todas as cadernetas'],...(byUfOnly&&details?products.map(p=>[p.sku,p.name+' · '+p.sku]):[])],onChange:setSku},
        {label:'Região',value:uf,options:[['','Brasil'],...Object.entries(UF_NAMES)],onChange:setUf}]}/>
    <nav className="ndb-tabs gm-tabs" aria-label="Áreas de inteligência">{[['market-overview','Visão estratégica'],['market-products','Produtos'],['market-regions','Regiões']].map(([id,l])=><button key={id} type="button" className={section===id?'is-active':''} aria-current={section===id?'true':undefined} onClick={()=>{setSection(id);scrollTo(id);}}>{l}</button>)}<button type="button" className={sourcesOpen?'is-active':''} aria-pressed={sourcesOpen} onClick={()=>{setSourcesOpen(!sourcesOpen);if(!sourcesOpen)requestAnimationFrame(()=>scrollTo('market-sources'));}}>Fontes e qualidade</button></nav>
    {covWarn&&<p role="status" className="ndb-note gm-covwarn" data-testid="gm-covwarn">⚠ {covWarn}</p>}<section className="ndb-panel gm-hero" id="market-overview"><div><h3>{title}</h3><p className="gm-sub">{detail}</p></div><div className="gm-hero-side"><small>Vendas por mil nascimentos<InfoIcon link={false} label="Vendas por mil nascimentos" text="Vendas registradas na plataforma escolhida divididas pelos nascimentos do mesmo recorte, vezes mil. Não é participação de mercado nem mães atendidas."/></small><strong>{mil(ratio)}</strong><span>{ratio===null?'Sem recorte comparável':verified?'Cobertura comprovada':'Referência histórica'}</span></div></section>
    <div className="ndb-kpis">
      <article className="ndb-kpi"><span className="ndb-kpi-ico"><Icon name="pie"/></span><div className="ndb-kpi-body"><span className="ndb-kpi-label">Público potencial<InfoIcon link={false} label="Público potencial" text="Nascidos vivos do sexo, ano e região escolhidos (SINASC, por residência da mãe)."/></span><div className="ndb-kpi-row"><strong>{show(summary.selected.value)}</strong></div><small>{sex==='F'?'Meninas nascidas':'Meninos nascidos'} · {uf?UF_NAMES[uf]:'Brasil'}</small></div></article>
      <article className="ndb-kpi"><span className="ndb-kpi-ico"><Icon name="cart"/></span><div className="ndb-kpi-body"><span className="ndb-kpi-label">Vendas registradas<InfoIcon link={false} label="Vendas registradas" text="Unidades registradas no GA, na plataforma escolhida, neste recorte. Ausência de registro não equivale a zero."/></span><div className="ndb-kpi-row"><strong>{show(units)}</strong></div><small>{currentSales?platformName+' · '+(uf?UF_NAMES[uf]:'Brasil'):salesError||'Consultando vendas…'}</small></div></article>
      <article className="ndb-kpi"><span className="ndb-kpi-ico"><Icon name="box"/></span><div className="ndb-kpi-body"><span className="ndb-kpi-label">{sku?'Participação na categoria':'Modelos com venda'}</span><div className="ndb-kpi-row"><strong>{sku?pct(share):show(products.filter(p=>p.units>0).length)}</strong></div><small>{sku?'Dentro das vendas registradas':'Cadernetas com ao menos 1 venda'}</small></div></article>
      <article className="ndb-kpi"><span className="ndb-kpi-ico"><Icon name="trophy"/></span><div className="ndb-kpi-body"><span className="ndb-kpi-label">Melhor mês observado</span><div className="ndb-kpi-row"><strong>{peak?.label||'—'}</strong></div><small>{peak?show(peak.units)+' unidades':'Sem histórico detalhado'}</small></div></article>
    </div>
    <div className="gm-layout">
      <Panel title="Vendas por mil nascimentos" icon="chart" infoLink={false} source="Uma escala só: vendas registradas ÷ nascimentos de cada mês, vezes mil. Mês sem registro aparece como “—”, nunca como zero. A linha é a média dos últimos 3 meses (só aparece quando os 3 têm dado); o acumulado soma janeiro até o mês."><MarketChart rows={smooth}/><div className="ndb-scroll"><table className="ndb-table"><thead><tr><th>Mês</th><th className="num">Nascimentos</th><th className="num">Vendas</th><th className="num">Vendas por mil nasc.</th><th className="num">Média 3 meses</th><th className="num">Acumulado no ano</th></tr></thead><tbody>{smooth.map(r=><tr key={r.month}><td>{r.label}</td><td className="num">{show(r.value)}</td><td className="num">{show(r.units)}</td><td className="num">{mil(r.index)}</td><td className="num">{mil(r.mov)}</td><td className="num">{mil(r.acc)}</td></tr>)}</tbody></table></div></Panel>
      <Panel title="O que os dados indicam" icon="alert" className="gm-diagnostics" infoLink={false} source="Leituras automáticas do recorte escolhido. São comparações observadas, não causas.">
        <article><small className="gm-eyebrow">Fato observado</small><strong>{sku?'Participação do modelo':'Concentração do portfólio'}</strong><p>{sku?(share===null?'Participação indisponível.':pct(share)+' das vendas registradas da categoria.'):leader&&concentration!==null?leader.name+' · '+pct(concentration)+' das vendas registradas.':'Detalhamento indisponível.'}</p></article>
        <article><small className="gm-eyebrow">Histórico</small><strong>Evolução das vendas e do mercado</strong><p>{change===null?'Não há dois meses registrados para comparar.':peak.label+' a '+last.label+': vendas registradas '+change.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%; '+(birthsChange===null?'natalidade indisponível.':'nascimentos '+birthsChange.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%.')+' Compara só o pico e o último mês; pode ser sazonalidade, não causa.'}</p></article>
        <article><small className="gm-eyebrow">Investigar</small><strong>{lowRegion?'Potencial regional a investigar':'Exposição e conversão'}</strong><p>{lowRegion?lowRegion.name+' reúne '+show(lowRegion.value)+' nascimentos, com índice observado abaixo do nacional. ':''}Conferir visitas, conversão, preço, estoque e cobertura dos relatórios antes de definir ações.</p></article>
      </Panel>
    </div>
    <Panel id="market-products" title="Inteligência por caderneta" icon="box" infoLink={false} source="Clique num modelo para ver só ele. Participação é dentro da categoria; vendas por mil nascimentos usam os nascimentos do sexo correspondente." aside={<button type="button" className="ndb-link" onClick={()=>setSku('')}>Ver categoria inteira</button>}>{!byUfOnly?<p className="ndb-note">O detalhamento por caderneta só existe para a Shopee. Escolha Shopee em Plataforma.</p>:details===null?<p className="ndb-note">Detalhamento de produtos indisponível ou ainda não conciliado.</p>:!products.length?<p className="ndb-note">Nenhum SKU com registros neste recorte.</p>:<div className="ndb-scroll"><table className="ndb-table"><thead><tr><th>Modelo / SKU</th><th className="num">Unidades</th><th className="num">Participação</th><th className="num">Vendas por mil nasc.</th><th>Melhor mês</th></tr></thead><tbody>{products.map(p=>{const ps=marketRatio(p.units,categoryUnits,p.units!==null&&(!uf||(p.regions?.complete&&categoryRegions?.complete)));const pm=p.rows.map(r=>({month:r.month,units:marketRegionUnits(r,uf,complete)})).filter(r=>r.units!==null).sort((a,b)=>b.units-a.units)[0];return <tr key={p.sku} className={sku===p.sku?'gm-selected':''}><td><button className="ndb-link gm-product-link" onClick={()=>{setSku(p.sku);scrollTo('market-overview');}}>{p.name}<small>{p.sku}</small></button></td><td className="num">{show(p.units)}</td><td className="num">{pct(ps)}{ps!==null&&<div className="gm-bar"><i style={{width:Math.min(ps,100)+'%'}}/></div>}</td><td className="num">{mil(marketRatio(p.units,summary.selected.value,p.units!==null))}</td><td>{pm?MONTHS[pm.month-1]:'—'}</td></tr>;})}</tbody></table></div>}</Panel>
    <Panel id="market-regions" title="Inteligência geográfica" icon="pie" infoLink={false} source="Mostra o alcance observado nos 27 estados do produto ou da categoria, não a demanda comprovada."><><p className="gm-sub">{regions?.national==null?'Sem total nacional conciliado.':show(regions.identified)+' de '+show(regions.national)+' unidades com UF identificada · '+pct(regions.coverage)}.</p><div className="ndb-scroll"><table className="ndb-table"><thead><tr><th>Estado</th><th className="num">Nascimentos</th><th className="num">Vendas identificadas</th><th className="num">Vendas por mil nasc.</th><th className="num">Vs. média dos estados</th></tr></thead><tbody>{rankedRegions.map(r=><tr key={r.code} className={(uf===r.code?'gm-selected ':'')+(r.low?'gm-lowbase':'')}><td><button className="ndb-link" onClick={()=>setUf(r.code)}>{r.name}</button></td><td className="num">{show(r.value)}</td><td className="num">{show(r.units)}</td><td className="num">{mil(r.index)}</td><td className="num">{r.low?<span title="Menos de 30 vendas: número instável">base pequena</span>:rel(r.rel)}</td></tr>)}</tbody></table></div><p className="gm-sub">Vs. média: 1,0× é a média dos estados com venda identificada; 1,4× vende 40% acima. Estados com menos de 30 vendas ficam no fim, sem comparação.</p></></Panel>
    </>:<div className="ndb-panel"><h3>Comece pela fonte oficial</h3><p>Acesse Importações → Indicadores de mercado para habilitar o cruzamento estratégico.</p>{onOpenImports&&<button type="button" className="ndb-link" onClick={onOpenImports}>Ir para importações</button>}</div>}
    {(!summary||sourcesOpen)&&<Panel id="market-sources" title="Fontes de dados e qualidade" icon="list" infoLink={false} source="Shopee: vendas registradas no GA; ausência de registro não equivale a zero. SINASC: nascimentos por residência da mãe, não compradores.">
      {busy&&<p role="status" className="gm-sub">Consultando a base…</p>}
      {dataset&&<p role="status" className="gm-sub">{dataset.name} · {fmt.format(dataset.rows.length)} registros de Brasil e UFs.</p>}
      <div className="ga-market-actions">
        <label>Ano salvo <input type="number" min="2000" max="2099" value={savedYear} onChange={e=>setSavedYear(e.target.value)} placeholder="Mais recente"/></label>
        <button type="button" className="ndb-btn" disabled={busy||(savedYear!==''&&!/^20\d{2}$/.test(savedYear))} onClick={()=>loadSaved(savedYear)}>Consultar base salva</button>
        {onOpenImports&&<button type="button" className="ndb-link" onClick={onOpenImports}>Gerenciar importações</button>}
      </div>
      {serverNote&&<p role="status" className="ndb-note">{serverNote}</p>}
    </Panel>}
  </section>;
}

function MarketChart({rows}){
  // Uma escala só (vendas por mil nascimentos). Valor escrito acima de cada barra; mês sem dado fica "—".
  const vals=rows.map(r=>r.index==null?null:r.index*10);
  const max=Math.max(0.1,...vals.filter(v=>v!==null)),top=niceMax(max);
  const x=i=>70+i*(800)/Math.max(rows.length-1,1), y=v=>150-v/top*112, bw=Math.min(34,720/Math.max(rows.length,1));
  const f=v=>v.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1});
  const segs=[];let cur=[];
  rows.forEach((r,i)=>{if(r.mov==null){if(cur.length)segs.push(cur.join(' '));cur=[];}else cur.push((cur.length?'L':'M')+x(i)+' '+y(r.mov*10));});
  if(cur.length)segs.push(cur.join(' '));
  return <div className="gm-chartwrap"><svg className="gm-chart" viewBox="0 0 900 175" role="img" aria-label="Vendas por mil nascimentos em cada mês">
    {[0,0.5,1].map(t=><g key={t}><line x1="50" x2="890" y1={y(top*t)} y2={y(top*t)} className="ndb-grid-line"/><text x="44" y={y(top*t)+3} textAnchor="end">{f(top*t)}</text></g>)}
    {rows.map((r,i)=>{const v=vals[i];return <g key={r.month}>
      {v===null?<text x={x(i)} y="146" textAnchor="middle">—</text>:<><rect x={x(i)-bw/2} y={y(v)} width={bw} height={Math.max(1,150-y(v))} rx="3" className="gm-bar-fill"><title>{r.label}: {f(v)} vendas por mil nascimentos</title></rect><text x={x(i)} y={y(v)-4} textAnchor="middle" className="gm-val">{f(v)}</text></>}
      <text x={x(i)} y="168" textAnchor="middle">{r.label.slice(0,3)}</text></g>;})}
    {segs.map((d,k)=><path key={k} d={d} className="gm-mov-line" fill="none"><title>Média móvel de 3 meses</title></path>)}
  </svg></div>;
}
function niceMax(v){const p=Math.pow(10,Math.floor(Math.log10(v))),n=v/p;return (n<=1?1:n<=2?2:n<=5?5:10)*p;}
