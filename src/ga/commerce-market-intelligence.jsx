import React,{useMemo,useState,useRef,useEffect} from 'react';
import {parseSinascCsv,summarizeMarket,prepareSinascYear,marketPeriod,marketRatio,marketRegionUnits,aggregateMarketDetails,marketProducts} from './commerce-market-intelligence-logic.js';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
const API='/api/admin/commerce/market-intelligence';
import './commerce-dashboard.css';
import './commerce-market-intelligence.css';

const fmt=new Intl.NumberFormat('pt-BR');
const UF_NAMES={11:'Rondônia',12:'Acre',13:'Amazonas',14:'Roraima',15:'Pará',16:'Amapá',17:'Tocantins',21:'Maranhão',22:'Piauí',23:'Ceará',24:'Rio Grande do Norte',25:'Paraíba',26:'Pernambuco',27:'Alagoas',28:'Sergipe',29:'Bahia',31:'Minas Gerais',32:'Espírito Santo',33:'Rio de Janeiro',35:'São Paulo',41:'Paraná',42:'Santa Catarina',43:'Rio Grande do Sul',50:'Mato Grosso do Sul',51:'Mato Grosso',52:'Goiás',53:'Distrito Federal'};
const MONTHS=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

export default function CommerceMarketIntelligence(){
  const [dataset,setDataset]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [year,setYear]=useState(''),[month,setMonth]=useState(''),[sex,setSex]=useState('F'),[uf,setUf]=useState('');
  const [sku,setSku]=useState(''),[sourcesOpen,setSourcesOpen]=useState(false);
  const revision=useRef(0);
  const [serverNote,setServerNote]=useState(''),[saving,setSaving]=useState(false),[savedYear,setSavedYear]=useState('');
  const [salesResult,setSalesResult]=useState(null),[salesError,setSalesError]=useState('');
  const salesKey=[year,month,sex].join('|');
  function acceptSaved(result){
    if(!Array.isArray(result?.rows)||!result.rows.length)return false;
    setDataset({name:result.filename,rows:result.rows,persisted:true});
    setYear(String(result.year));setMonth('');setUf('');setSku('');
    setServerNote('Base ativa do banco · '+String(result.imported_at||'').slice(0,10));
    return true;
  }
  async function loadSaved(requestedYear='',signal){
    const id=++revision.current;
    setBusy(true);setError('');
    try{
      const result=await fetchCommercialManager(API+'/births'+(requestedYear?'?year='+encodeURIComponent(requestedYear):''),{signal});
      if(id!==revision.current||signal?.aborted)return;
      if(!acceptSaved(result))setServerNote('Ainda não há base salva para o ano consultado.');
    }catch(err){if(id===revision.current&&!signal?.aborted)setServerNote('Banco de indicadores indisponível. É possível conferir o CSV localmente.');}
    finally{if(id===revision.current&&!signal?.aborted)setBusy(false);}
  }
  useEffect(()=>{
    const controller=new AbortController();
    loadSaved('',controller.signal);
    return ()=>controller.abort();
  },[]);
  useEffect(()=>{
    setSalesResult(null);setSalesError('');
    if(!marketPeriod(year,month))return;
    const controller=new AbortController();
    const params=new URLSearchParams({year,sex});
    if(month)params.set('month',month);
    fetchCommercialManager(API+'/sales?'+params,{signal:controller.signal}).then(data=>{
      const period=marketPeriod(year,month);
      if(data?.platform!=='SHOPEE'||data?.sex!==sex||(data.period&&(data.period.start!==period.start||data.period.end!==period.end)))throw Error('Recorte diferente.');
      if(!controller.signal.aborted)setSalesResult({key:salesKey,data});
    }).catch(err=>{if(!controller.signal.aborted)setSalesError('Consulta de vendas indisponível.');});
    return ()=>controller.abort();
  },[year,month,sex]);
  async function save(){
    if(!dataset||dataset.persisted||saving||busy)return;
    setSaving(true);setError('');
    try{
      const payload={...prepareSinascYear(dataset.rows,year),filename:dataset.name};
      const result=await fetchCommercialManager(API+'/births',{method:'POST',body:JSON.stringify(payload)});
      if(result?.active!==true){setServerNote('Esta versão já existe no histórico e não foi reativada. A base local continua em conferência.');return;}
      setServerNote(result.duplicate?'Esta base já estava salva.':'Base salva com sucesso.');
      await loadSaved(year);
    }catch(err){setError('Não foi possível confirmar a gravação. Você pode repetir a operação sem duplicar a base.');}
    finally{setSaving(false);}
  }
  async function load(e){
    const file=e.target.files?.[0];e.target.value='';
    if(!file)return;
    setSourcesOpen(true);
    const id=++revision.current;
    setError('');setBusy(true);
    try{
      if(file.size>20*1024*1024)throw Error('Arquivo acima de 20 MB. Use o CSV agregado, não os microdados.');
      const rows=parseSinascCsv(await file.text());
      if(id!==revision.current)return;
      setDataset({name:file.name,rows,persisted:false});setServerNote('Arquivo conferido localmente. Salve para disponibilizá-lo no GA.');
      setYear([...new Set(rows.map(r=>r.period.slice(0,4)))].sort().at(-1));setMonth('');setUf('');setSku('');
    }catch(err){if(id===revision.current)setError(err.message||'Não foi possível validar o arquivo.');}
    finally{if(id===revision.current)setBusy(false);}
  }
  const years=useMemo(()=>[...new Set((dataset?.rows||[]).map(r=>r.period.slice(0,4)))].sort(),[dataset]);
  const summary=useMemo(()=>{
    if(!dataset)return null;
    const filter={year,month:month||null,sex};
    const byUf=Object.entries(UF_NAMES).map(([code,name])=>({code,name,...summarizeMarket(dataset.rows,{...filter,level:'uf',uf:code})})).sort((a,b)=>(b.value??-1)-(a.value??-1));
    const scope={year,sex,level:uf?'uf':'brasil',uf};
    const selected=summarizeMarket(dataset.rows,{...scope,month:month||null});
    const monthly=MONTHS.map((label,i)=>({label,...summarizeMarket(dataset.rows,{...scope,month:i+1})}));
    return {selected,byUf,monthly};
  },[dataset,year,month,sex,uf]);
  const show=v=>v===null||v===undefined?'—':fmt.format(v);
  const pct=v=>v===null||v===undefined?'—':v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:3})+'%';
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
  const leader=products.find(p=>p.units>0);
  const concentration=marketRatio(leader?.units,categoryUnits,!uf||categoryRegions?.complete===true);
  const scopedDetails=sku?product?.rows:details;
  const monthly=(summary?.monthly||[]).map((r,i)=>{
    if(month&&Number(month)!==i+1)return null;
    const group=scopedDetails?.filter(d=>d.month===i+1);
    const mr=aggregateMarketDetails(group);
    const value=marketRegionUnits(mr,uf,complete);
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
  const lowRegion=ratio!==null&&!uf&&regions?.complete&&regionRows.filter(r=>r.index!==null&&r.value>0&&r.index<ratio).sort((a,b)=>b.value-a.value)[0];
  const title=sku?(product?product.name+' · '+(share===null?'participação indisponível':pct(share)+' das vendas registradas da categoria'):'Produto sem dados neste recorte'):concentration!==null&&concentration>=70?'Vendas concentradas em '+leader.name:ratio!==null?'Alcance observado de '+pct(ratio):'Dados insuficientes para diagnosticar o mercado';
  const detail=sku?'Compare o modelo com a categoria, considerando o período e a exposição de cada anúncio.':concentration!==null&&concentration>=70?'O modelo líder representa '+pct(concentration)+' das unidades registradas. Investigue dependência comercial e diversificação.':'Compare os nascimentos e as vendas para identificar diferenças de alcance e levantar hipóteses.';
  const scrollTo=id=>document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'});
  return <section className="ndb-root ga-market">
    <div className="ndb-head"><div><h2>Inteligência de Mercado</h2><p>Entenda o tamanho do mercado, seu alcance e onde investigar crescimento.</p></div><span className="ndb-chip tone-neutral">{dataset?.persisted?'Base do GA':'Conferência local'}</span></div>
    {summary?<><div className="ndb-panel ga-market-filters">
      <span className="gm-channel">CANAL <strong>Shopee</strong></span>
      <label>Categoria<select aria-label="Categoria" value={sex} onChange={e=>{setSex(e.target.value);setSku('');}}><option value="F">Vacinação menina</option><option value="M">Vacinação menino</option></select></label>
      <label>Ano<select aria-label="Ano" value={year} onChange={e=>{setYear(e.target.value);setSku('');}}>{years.map(y=><option key={y}>{y}</option>)}</select></label>
      <label>Período<select aria-label="Período" value={month} onChange={e=>{setMonth(e.target.value);setSku('');}}><option value="">Ano inteiro</option>{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></label>
      <label>Produto<select aria-label="Produto" value={sku} disabled={!details} onChange={e=>setSku(e.target.value)}><option value="">Todas as cadernetas</option>{products.map(p=><option value={p.sku} key={p.sku}>{p.name} · {p.sku}</option>)}</select></label>
      <label>Região<select aria-label="Região" value={uf} onChange={e=>setUf(e.target.value)}><option value="">Brasil</option>{Object.entries(UF_NAMES).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    </div>
    <nav className="gm-tabs" aria-label="Áreas de inteligência"><button onClick={()=>scrollTo('market-overview')}>Visão estratégica</button><button onClick={()=>scrollTo('market-products')}>Produtos</button><button onClick={()=>scrollTo('market-regions')}>Regiões</button><button onClick={()=>{setSourcesOpen(!sourcesOpen);if(!sourcesOpen)requestAnimationFrame(()=>scrollTo('market-sources'));}}>Fontes e qualidade</button></nav>
    <p className="ndb-warn">{complete?'Cobertura temporal comprovada na base importada.':'Histórico não verificado.'} {summary.selected.status==='preliminar'?'SINASC preliminar. ':''} Índice de unidades por nascimento, não participação de mercado nem mães atendidas. {uf&&regions&&!regions.complete?'Destinos parcialmente identificados; índices estaduais são referências parciais.':''}</p>
    <section className="ndb-panel gm-hero" id="market-overview"><div><small className="gm-eyebrow">Diagnóstico comercial · {year}</small><h3>{title}</h3><p className="ndb-note">{detail}</p></div><div className="gm-hero-side"><small>Alcance observado</small><strong>{pct(ratio)}</strong><p className="ndb-note">{ratio===null?'Sem recorte comparável':(ratio*10).toLocaleString('pt-BR',{maximumFractionDigits:1})+' unidades por mil nascimentos'}</p></div></section>
    <div className="ndb-kpis">
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Público potencial</span><div className="ndb-kpi-row"><strong>{show(summary.selected.value)}</strong></div><small>{sex==='F'?'Meninas':'Meninos'} nascidos · {uf?UF_NAMES[uf]:'Brasil'}</small></div></div>
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Vendas registradas</span><div className="ndb-kpi-row"><strong>{show(units)}</strong></div><small>{currentSales?(complete?'Cobertura temporal comprovada':'Histórico não verificado'):salesError||'Consultando Shopee…'}</small></div></div>
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Índice de alcance</span><div className="ndb-kpi-row"><strong>{pct(ratio)}</strong></div><small>{verified?'Vendas / nascimentos · cobertura comprovada':ratio!==null?'Referência histórica não verificada':'Sem recorte comparável'}</small></div></div>
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">{sku?'Participação na categoria':'Melhor mês observado'}</span><div className="ndb-kpi-row"><strong>{sku?pct(share):peak?.label||'—'}</strong></div><small>{sku?'Dentro das vendas registradas':peak?show(peak.units)+' unidades':'Sem histórico detalhado'}</small></div></div>
    </div>
    <div className="gm-layout">
      <section className="ndb-panel"><h3>Vendas × natalidade</h3><p className="ndb-note">Escalas independentes; ausência de registro não vira zero. {month?'Mês selecionado.':'Evolução mensal.'}</p><MarketChart rows={monthly}/><div className="ndb-scroll"><table className="ndb-table"><thead><tr><th>Mês</th><th className="num">Nascimentos</th><th className="num">Vendas</th><th className="num">Alcance</th></tr></thead><tbody>{monthly.map(r=><tr key={r.month}><td>{r.label}</td><td className="num">{show(r.value)}</td><td className="num">{show(r.units)}</td><td className="num">{pct(r.index)}</td></tr>)}</tbody></table></div></section>
      <section className="ndb-panel gm-diagnostics"><h3>O que os dados indicam</h3>
        <article><small className="gm-eyebrow">Fato observado</small><strong>{sku?'Participação do modelo':'Concentração do portfólio'}</strong><p>{sku?(share===null?'Participação indisponível.':pct(share)+' das vendas registradas da categoria.'):leader&&concentration!==null?leader.name+' · '+pct(concentration)+' das vendas registradas.':'Detalhamento indisponível.'}</p></article>
        <article><small className="gm-eyebrow">Histórico</small><strong>Evolução das vendas e do mercado</strong><p>{change===null?'Não há dois meses registrados para comparar.':peak.label+' a '+last.label+': vendas registradas '+change.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%; '+(birthsChange===null?'natalidade indisponível.':'nascimentos '+birthsChange.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%.')+' Comparação observada, não causal.'}</p></article>
        <article><small className="gm-eyebrow">Investigar</small><strong>{lowRegion?'Potencial regional a investigar':'Exposição e conversão'}</strong><p>{lowRegion?lowRegion.name+' reúne '+show(lowRegion.value)+' nascimentos, com índice observado abaixo do nacional. ':''}Conferir visitas, conversão, preço, estoque e cobertura dos relatórios antes de definir ações.</p></article>
      </section>
    </div>
    <section className="ndb-panel" id="market-products"><header><h3>Inteligência por caderneta</h3><button className="ndb-link" onClick={()=>setSku('')}>Ver categoria inteira</button></header><p className="ndb-note">Selecione um SKU. Participação dentro da categoria; alcance usa os nascimentos do sexo correspondente.</p>{details===null?<p className="ndb-note">Detalhamento de produtos indisponível ou ainda não conciliado.</p>:!products.length?<p className="ndb-note">Nenhum SKU com registros neste recorte.</p>:<div className="ndb-scroll"><table className="ndb-table"><thead><tr><th>Modelo / SKU</th><th className="num">Unidades</th><th className="num">Participação</th><th className="num">Alcance</th><th>Melhor mês</th></tr></thead><tbody>{products.map(p=>{const ps=marketRatio(p.units,categoryUnits,p.units!==null&&(!uf||(p.regions?.complete&&categoryRegions?.complete)));const pm=p.rows.map(r=>({month:r.month,units:marketRegionUnits(r,uf,complete)})).filter(r=>r.units!==null).sort((a,b)=>b.units-a.units)[0];return <tr key={p.sku} className={sku===p.sku?'gm-selected':''}><td><button className="ndb-link gm-product-link" onClick={()=>{setSku(p.sku);scrollTo('market-overview');}}>{p.name}<small>{p.sku}</small></button></td><td className="num">{show(p.units)}</td><td className="num">{pct(ps)}{ps!==null&&<div className="gm-bar"><i style={{width:Math.min(ps,100)+'%'}}/></div>}</td><td className="num">{pct(marketRatio(p.units,summary.selected.value,p.units!==null))}</td><td>{pm?MONTHS[pm.month-1]:'—'}</td></tr>;})}</tbody></table></div>}</section>
    <section className="ndb-panel" id="market-regions"><h3>Inteligência geográfica</h3><p className="ndb-note">{regions?.national==null?'Sem total nacional conciliado.':show(regions.identified)+' de '+show(regions.national)+' unidades com UF identificada · '+pct(regions.coverage)}. O cruzamento mostra o alcance observado nos 27 estados do produto ou categoria, não a demanda comprovada.</p><div className="ndb-scroll"><table className="ndb-table"><thead><tr><th>Estado</th><th className="num">Nascimentos</th><th className="num">Vendas identificadas</th><th className="num">Alcance</th></tr></thead><tbody>{regionRows.map(r=><tr key={r.code} className={uf===r.code?'gm-selected':''}><td><button className="ndb-link" onClick={()=>setUf(r.code)}>{r.name}</button></td><td className="num">{show(r.value)}</td><td className="num">{show(r.units)}</td><td className="num">{pct(r.index)}</td></tr>)}</tbody></table></div></section>
    </>:<div className="ndb-panel"><h3>Comece pela fonte oficial</h3><p>Importe a base agregada do SINASC para habilitar o cruzamento estratégico.</p></div>}
    <div className="ndb-panel" id="market-sources" hidden={Boolean(summary)&&!sourcesOpen}>
      <h3>Fontes de dados e qualidade · SINASC</h3><p className="ndb-note">Shopee: vendas registradas no GA; ausência de registro não equivale a zero. SINASC: nascimentos por residência, não compradores.</p>
      <p className="ndb-note">Importe o CSV agregado de nascidos vivos. O arquivo é conferido no navegador; ao salvar, apenas os totais anuais de Brasil e UFs são enviados. Não envie os microdados.</p>
      <label className="ga-market-upload">Arquivo agregado <input type="file" accept=".csv,text/csv" onChange={load} disabled={busy||saving}/></label>
      {busy&&<p role="status">Validando dados…</p>}
      {error&&<p role="alert" className="ndb-error">{error} {dataset?'A última base válida continua exibida.':''}</p>}
      {dataset&&<p role="status" className="ndb-note">{dataset.name} · {fmt.format(dataset.rows.length)} registros {dataset.persisted?'salvos de Brasil/UF':'validados localmente'}.</p>}
      <div className="ga-market-actions">
        {dataset&&!dataset.persisted&&<button type="button" className="ndb-btn" disabled={saving||busy} onClick={save}>{saving?'Salvando…':'Salvar Brasil e UFs no GA'}</button>}
        <label>Ano salvo <input type="number" min="2000" max="2099" value={savedYear} onChange={e=>setSavedYear(e.target.value)} placeholder="Mais recente"/></label>
        <button type="button" className="ndb-btn" disabled={saving||busy||(savedYear!==''&&!/^20\d{2}$/.test(savedYear))} onClick={()=>loadSaved(savedYear)}>Consultar base salva</button>
      </div>
      {serverNote&&<p role="status" className="ndb-note">{serverNote}</p>}
    </div>
  </section>;
}

function MarketChart({rows}){
  const maxSales=Math.max(1,...rows.map(r=>r.units??0)),maxBirths=Math.max(1,...rows.map(r=>r.value??0));
  const x=i=>42+i*490/Math.max(rows.length-1,1), y=(v,m)=>180-v/m*145;
  const fmt=v=>v==null?'—':v.toLocaleString('pt-BR');
  return <><div className="ndb-legend"><span><i className="gm-sales-key"/>Vendas registradas</span><span><i className="dash"/>Nascimentos</span></div><svg className="gm-chart" viewBox="0 0 575 215" role="img" aria-label="Evolução de vendas e natalidade">{[35,83,132,180].map(v=><line key={v} x1="28" x2="550" y1={v} y2={v} className="ndb-grid-line"/>)}<text x="4" y="24">{fmt(maxSales)}</text><text x="570" y="24" textAnchor="end">{fmt(maxBirths)}</text>{rows.map((r,i)=><g key={r.month}>{r.units===null?<text x={x(i)} y="177" textAnchor="middle">—</text>:<rect x={x(i)-10} y={y(r.units,maxSales)} width="20" height={180-y(r.units,maxSales)} rx="3" fill="#1d5fd1"><title>{r.label}: {fmt(r.units)} vendas</title></rect>}{i>0&&r.value!==null&&rows[i-1].value!==null&&<line x1={x(i-1)} y1={y(rows[i-1].value,maxBirths)} x2={x(i)} y2={y(r.value,maxBirths)} stroke="#a3b5ce" strokeWidth="2.5" strokeDasharray="5 3"/>}{r.value!==null&&<circle cx={x(i)} cy={y(r.value,maxBirths)} r="3" fill="#a3b5ce"><title>{r.label}: {fmt(r.value)} nascimentos</title></circle>}<text x={x(i)} y="199" textAnchor="middle">{r.label.slice(0,3)}</text></g>)}</svg></>;
}
