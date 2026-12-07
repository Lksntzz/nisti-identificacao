import React,{useMemo,useState,useRef,useEffect} from 'react';
import {parseSinascCsv,summarizeMarket,prepareSinascYear,marketPeriod,marketRatio,marketRegionUnits} from './commerce-market-intelligence-logic.js';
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
  const revision=useRef(0);
  const [serverNote,setServerNote]=useState(''),[saving,setSaving]=useState(false),[savedYear,setSavedYear]=useState('');
  const [salesResult,setSalesResult]=useState(null),[salesError,setSalesError]=useState('');
  const salesKey=[year,month,sex].join('|');
  function acceptSaved(result){
    if(!Array.isArray(result?.rows)||!result.rows.length)return false;
    setDataset({name:result.filename,rows:result.rows,persisted:true});
    setYear(String(result.year));setMonth('');setUf('');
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
    const id=++revision.current;
    setError('');setBusy(true);
    try{
      if(file.size>20*1024*1024)throw Error('Arquivo acima de 20 MB. Use o CSV agregado, não os microdados.');
      const rows=parseSinascCsv(await file.text());
      if(id!==revision.current)return;
      setDataset({name:file.name,rows,persisted:false});setServerNote('Arquivo conferido localmente. Salve para disponibilizá-lo no GA.');
      setYear([...new Set(rows.map(r=>r.period.slice(0,4)))].sort().at(-1));setMonth('');setUf('');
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
  const peak=summary?.monthly.filter(r=>r.value!==null).sort((a,b)=>b.value-a.value)[0];
  const show=v=>v===null||v===undefined?'—':fmt.format(v);
  const currentSales=salesResult?.key===salesKey?salesResult.data:null;
  const regions=currentSales?.regions;
  const units=marketRegionUnits(regions,uf,currentSales?.coverage_complete===true);
  const geoComplete=regions?.complete===true;
  const covered=currentSales?.coverage_complete===true&&(!uf||geoComplete);
  const verified=marketRatio(units,summary?.selected.value,covered);
  const reference=marketRatio(units,summary?.selected.value,units!==null&&(!uf||geoComplete||units>0));
  const ratio=verified??reference;
  const pct=v=>v===null||v===undefined?'—':v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:3})+'%';
  const ratioText=pct(ratio);
  const salesStatus=currentSales?(uf&&!geoComplete?'Destinos parciais':currentSales.coverage_complete?'Cobertura temporal comprovada':'Histórico não verificado'):salesError||'Consultando Shopee…';
  const regionRows=(summary?.byUf||[]).map(r=>{
    const units=marketRegionUnits(regions,r.code,currentSales?.coverage_complete===true);
    return {...r,units,index:marketRatio(units,r.value,units!==null&&(geoComplete||units>0))};
  });
  return <section className="ndb-root ga-market">
    <div className="ndb-head"><div><h2>Alcance de mercado</h2><p>Público potencial por categoria e região.</p></div><span className="ndb-chip tone-neutral">{dataset?.persisted?'Base do GA':'Conferência local'}</span></div>
    <div className="ndb-panel">
      <h3>Fonte de dados · SINASC</h3>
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
    {summary?<><div className="ndb-panel ga-market-filters">
      <label>Categoria<select aria-label="Categoria" value={sex} onChange={e=>setSex(e.target.value)}><option value="F">Vacinação menina</option><option value="M">Vacinação menino</option></select></label>
      <label>Ano<select aria-label="Ano" value={year} onChange={e=>setYear(e.target.value)}>{years.map(y=><option key={y}>{y}</option>)}</select></label>
      <label>Período<select aria-label="Período" value={month} onChange={e=>setMonth(e.target.value)}><option value="">Ano inteiro</option>{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></label>
      <label>Região<select aria-label="Região" value={uf} onChange={e=>setUf(e.target.value)}><option value="">Brasil</option>{Object.entries(UF_NAMES).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    </div>
    <div className="ndb-kpis">
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Público potencial</span><div className="ndb-kpi-row"><strong>{show(summary.selected.value)}</strong></div><small>{sex==='F'?'Meninas':'Meninos'} nascidos · {summary.selected.months}/{summary.selected.expected} meses presentes</small></div></div>
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Nossas vendas</span><div className="ndb-kpi-row"><strong>{show(units)}</strong></div><small>{salesStatus}</small></div></div>
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Índice de alcance</span><div className="ndb-kpi-row"><strong>{ratioText}</strong></div><small>{verified!==null?'Vendas / nascimentos · cobertura comprovada':reference!==null?(uf&&!geoComplete?'Índice observado · destinos parciais':'Referência histórica não verificada'):'Sem recorte comparável'}</small></div></div>
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Situação da fonte</span><div className="ndb-kpi-row"><strong>{summary.selected.status||'Sem dados'}</strong></div><small>SINASC · {uf?UF_NAMES[uf]:'Brasil'}</small></div></div>
    </div>
    <div className="ndb-panel"><h3>Diagnóstico da base</h3><p>{summary.selected.value===null?'Período incompleto: o total e o índice ficam indisponíveis.':fmt.format(summary.selected.value)+' nascimentos no recorte selecionado.'} {peak?'Maior volume mensal observado no ano: '+peak.label+' ('+fmt.format(peak.value)+').':''}</p><p className="ndb-note">Índice de unidades vendidas por nascimento, não participação comprovada nem quantidade de mães atendidas. O recorte histórico não verificado é apresentado como referência, nunca como resultado definitivo.</p></div>
    <div className="ndb-panel"><h3>Cobertura dos destinos Shopee</h3><p>{regions?.national==null?'Sem total nacional conciliado.':show(regions.identified)+' de '+show(regions.national)+' unidades com UF identificada · '+pct(regions.coverage)}</p><p className="ndb-note">A conciliação geográfica mede apenas os registros importados. Ela não comprova que todos os pedidos do marketplace foram importados. UF ausente não significa zero quando os destinos estão incompletos.</p></div>
    <div className="ndb-row r-half">
      <section className="ndb-panel"><h3>Nascimentos por mês · {year}</h3><div className="ndb-scroll"><table className="ndb-table"><thead><tr><th>Mês</th><th className="num">Nascimentos</th></tr></thead><tbody>{summary.monthly.map(r=><tr key={r.label}><td>{r.label}</td><td className="num">{show(r.value)}</td></tr>)}</tbody></table></div></section>
      <section className="ndb-panel"><h3>Alcance por estado</h3><p className="ndb-note">{!currentSales?'Aguardando vendas.':currentSales.coverage_complete&&geoComplete?'Cobertura temporal e geográfica comprovadas na base importada.':'Índices de referência, não participação comprovada.'}</p><div className="ndb-scroll"><table className="ndb-table"><thead><tr><th>Estado</th><th className="num">Nascimentos</th><th className="num">Vendas identificadas</th><th className="num">Índice</th></tr></thead><tbody>{regionRows.map(r=><tr key={r.code}><td>{r.name}</td><td className="num">{show(r.value)}</td><td className="num">{show(r.units)}</td><td className="num">{pct(r.index)}</td></tr>)}</tbody></table></div></section>
    </div></>:<div className="ndb-panel"><h3>Comece pela fonte oficial</h3><p>Selecione a base agregada do SINASC para conferir o público potencial. Outros indicadores serão conectados nas próximas etapas.</p></div>}
  </section>;
}
