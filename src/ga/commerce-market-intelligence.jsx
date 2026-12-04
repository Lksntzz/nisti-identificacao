import React,{useMemo,useState,useRef} from 'react';
import {parseSinascCsv,summarizeMarket} from './commerce-market-intelligence-logic.js';
import './commerce-dashboard.css';
import './commerce-market-intelligence.css';

const fmt=new Intl.NumberFormat('pt-BR');
const UF_NAMES={11:'Rondônia',12:'Acre',13:'Amazonas',14:'Roraima',15:'Pará',16:'Amapá',17:'Tocantins',21:'Maranhão',22:'Piauí',23:'Ceará',24:'Rio Grande do Norte',25:'Paraíba',26:'Pernambuco',27:'Alagoas',28:'Sergipe',29:'Bahia',31:'Minas Gerais',32:'Espírito Santo',33:'Rio de Janeiro',35:'São Paulo',41:'Paraná',42:'Santa Catarina',43:'Rio Grande do Sul',50:'Mato Grosso do Sul',51:'Mato Grosso',52:'Goiás',53:'Distrito Federal'};
const MONTHS=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

export default function CommerceMarketIntelligence(){
  const [dataset,setDataset]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [year,setYear]=useState(''),[month,setMonth]=useState(''),[sex,setSex]=useState('F'),[uf,setUf]=useState('');
  const revision=useRef(0);
  async function load(e){
    const file=e.target.files?.[0];e.target.value='';
    if(!file)return;
    const id=++revision.current;
    setError('');setBusy(true);
    try{
      if(file.size>20*1024*1024)throw Error('Arquivo acima de 20 MB. Use o CSV agregado, não os microdados.');
      const rows=parseSinascCsv(await file.text());
      if(id!==revision.current)return;
      setDataset({name:file.name,rows});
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
  return <section className="ndb-root ga-market">
    <div className="ndb-head"><div><h2>Alcance de mercado</h2><p>Público potencial por categoria e região.</p></div><span className="ndb-chip tone-neutral">Validação local</span></div>
    <div className="ndb-panel">
      <h3>Fonte de dados · SINASC</h3>
      <p className="ndb-note">Importe o CSV agregado de nascidos vivos. Esta etapa apenas confere os dados; nada é salvo no banco. O arquivo completo de microdados não deve ser enviado.</p>
      <label className="ga-market-upload">Arquivo agregado <input type="file" accept=".csv,text/csv" onChange={load} disabled={busy}/></label>
      {busy&&<p role="status">Validando dados…</p>}
      {error&&<p role="alert" className="ndb-error">{error} {dataset?'A última base válida continua exibida.':''}</p>}
      {dataset&&<p role="status" className="ndb-note">{dataset.name} · {fmt.format(dataset.rows.length)} registros validados. A base será descartada ao sair desta tela.</p>}
    </div>
    {summary?<><div className="ndb-panel ga-market-filters">
      <label>Categoria<select value={sex} onChange={e=>setSex(e.target.value)}><option value="F">Vacinação menina</option><option value="M">Vacinação menino</option></select></label>
      <label>Ano<select value={year} onChange={e=>setYear(e.target.value)}>{years.map(y=><option key={y}>{y}</option>)}</select></label>
      <label>Período<select value={month} onChange={e=>setMonth(e.target.value)}><option value="">Ano inteiro</option>{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></label>
      <label>Região<select value={uf} onChange={e=>setUf(e.target.value)}><option value="">Brasil</option>{Object.entries(UF_NAMES).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    </div>
    <div className="ndb-kpis">
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Público potencial</span><div className="ndb-kpi-row"><strong>{show(summary.selected.value)}</strong></div><small>{sex==='F'?'Meninas':'Meninos'} nascidos · {summary.selected.months}/{summary.selected.expected} meses presentes</small></div></div>
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Nossas vendas</span><div className="ndb-kpi-row"><strong>—</strong></div><small>Integração Shopee pendente</small></div></div>
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Índice de alcance</span><div className="ndb-kpi-row"><strong>—</strong></div><small>Exige vendas e cobertura comprovada</small></div></div>
      <div className="ndb-kpi"><div className="ndb-kpi-body"><span className="ndb-kpi-label">Situação da fonte</span><div className="ndb-kpi-row"><strong>{summary.selected.status||'Sem dados'}</strong></div><small>SINASC · {uf?UF_NAMES[uf]:'Brasil'}</small></div></div>
    </div>
    <div className="ndb-panel"><h3>Diagnóstico da base</h3><p>{summary.selected.value===null?'Período incompleto: o total e o índice ficam indisponíveis.':fmt.format(summary.selected.value)+' nascimentos no recorte selecionado.'} {peak?'Maior volume mensal observado no ano: '+peak.label+' ('+fmt.format(peak.value)+').':''}</p><p className="ndb-note">Não representa quantidade comprovada de mães atendidas. A etapa seguinte conecta vendas com cobertura validada.</p></div>
    <div className="ndb-row r-half">
      <section className="ndb-panel"><h3>Nascimentos por mês · {year}</h3><div className="ndb-scroll"><table className="ndb-table"><thead><tr><th>Mês</th><th className="num">Nascimentos</th></tr></thead><tbody>{summary.monthly.map(r=><tr key={r.label}><td>{r.label}</td><td className="num">{show(r.value)}</td></tr>)}</tbody></table></div></section>
      <section className="ndb-panel"><h3>Nascimentos por estado</h3><div className="ndb-scroll"><table className="ndb-table"><thead><tr><th>Estado</th><th className="num">Nascimentos</th></tr></thead><tbody>{summary.byUf.map(r=><tr key={r.code}><td>{r.name}</td><td className="num">{show(r.value)}</td></tr>)}</tbody></table></div></section>
    </div></>:<div className="ndb-panel"><h3>Comece pela fonte oficial</h3><p>Selecione a base agregada do SINASC para conferir o público potencial. Outros indicadores serão conectados nas próximas etapas.</p></div>}
  </section>;
}
