import React,{useEffect,useMemo,useRef,useState} from 'react';
import {parseSinascCsv,prepareSinascYear,validateSinascYear,summarizeMarket,marketBirthMonths} from './commerce-market-intelligence-logic.js';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import ScreenBar from './commerce-screen-bar.jsx';
import {Dropdown} from './commerce-dropdown.jsx';
import {Icon,Panel} from './commerce-dashboard.jsx';
import './commerce-dashboard.css';
import './commerce-market-intelligence.css';
const API='/api/admin/commerce/market-intelligence/births';
const fmt=n=>n==null?'—':n.toLocaleString('pt-BR');
export default function CommerceMarketImport({onOpenMarket}){
 const [local,setLocal]=useState(null),[year,setYear]=useState(''),[active,setActive]=useState(null);
 const [lookup,setLookup]=useState(''),[busy,setBusy]=useState(false),[busyLabel,setBusyLabel]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
 const revision=useRef(0);
 async function readActive(y='',signal){
  const id=++revision.current;
  setBusy(true);setBusyLabel('Consultando a base salva…');setError('');
  try{
   const result=await fetchCommercialManager(API+(y?'?year='+encodeURIComponent(y):''),{signal});
   if(id!==revision.current||signal?.aborted)return false;
   setActive(Array.isArray(result?.rows)&&result.rows.length?result:null);
   setNote(result?.rows?.length?'Base ativa consultada.':'Ainda não há base salva para o ano consultado.');
   return Boolean(result?.rows?.length);
  }catch(e){if(id===revision.current&&!signal?.aborted){setActive(null);setError('Banco de indicadores indisponível.');}return false;}
  finally{if(id===revision.current&&!signal?.aborted)setBusy(false);}
 }
 useEffect(()=>{const controller=new AbortController();readActive('',controller.signal);return()=>{revision.current++;controller.abort();};},[]);
 async function load(e){
  const file=e.target.files?.[0];e.target.value='';if(!file)return;
  const id=++revision.current;setBusy(true);setBusyLabel('Conferindo o arquivo…');setError('');setNote('');setLocal(null);
  try{
   if(file.size>20*1024*1024)throw Error('Arquivo acima de 20 MB. Use o CSV agregado, não os microdados.');
   const rows=parseSinascCsv(await file.text());
   if(id!==revision.current)return;
   const ys=[...new Set(rows.map(r=>r.period.slice(0,4)))].sort();
   setLocal({name:file.name,rows,years:ys});setYear(ys.at(-1));setNote('Arquivo conferido localmente. Revise os totais antes de salvar.');
  }catch(e){if(id===revision.current)setError(e.message||'Arquivo inválido.');}
  finally{if(id===revision.current)setBusy(false);}
 }
 const prepared=useMemo(()=>{if(!local)return null;try{const p=prepareSinascYear(local.rows,year);return validateSinascYear(p)?p:null;}catch{return null;}},[local,year]);
 const totals=useMemo(()=>{
  if(!local)return [];
  const months=marketBirthMonths(local.rows,year),through=months.length&&months.length<12?months.at(-1):null; // ano parcial: soma só janeiro até o último mês
  return ['F','M'].map(sex=>summarizeMarket(local.rows,{year,sex,through}).value);
 },[local,year]);
 async function save(){
  if(!prepared||!local||saving||busy)return;
  setSaving(true);setError('');setNote('');
  try{
   const result=await fetchCommercialManager(API,{method:'POST',body:JSON.stringify({...prepared,filename:local.name})});
   if(result?.active!==true){setNote('Esta versão já existe no histórico e não foi reativada. Nada foi alterado.');return;}
   const confirmed=await readActive(year);
   if(confirmed){setLocal(null);setLookup(year);setNote(result.duplicate?'Esta base já estava salva.':'Base salva com sucesso.');}
   else setError('O banco informou a gravação, mas não foi possível consultar a base ativa. Confira antes de repetir.');
  }catch(e){setError('Não foi possível confirmar a gravação. Você pode repetir sem duplicar a base.');}
  finally{setSaving(false);}
 }
 const info='Importe o CSV agregado de nascidos vivos do SINASC. O GA confere os totais por município, UF e Brasil no seu computador; só os totais de Brasil e UFs vão ao banco. Não envie microdados.';
 return <section className="ndb-root nis-page ga-market gmi" aria-label="Importação de indicadores de mercado">
  <ScreenBar periodText="Nascidos vivos por mês, sexo e UF (SINASC)" info={info} extra={onOpenMarket?<button type="button" className="ndb-link" onClick={onOpenMarket}>Abrir Inteligência de Mercado</button>:null}/>
  <div className="gmi-grid">
   <Panel title="Importar arquivo" icon="list" source="CSV agregado. Os totais são conferidos aqui, antes de qualquer envio." infoLink={false}>
    <div className="gmi-pick"><label className="gmi-btn"><input type="file" accept=".csv,text/csv" onChange={load} disabled={busy||saving} aria-label="Arquivo agregado"/><span>Escolher arquivo CSV</span></label><span className="gmi-fname">{local?local.name:'Nenhum arquivo escolhido'}</span></div>
    {local&&<>
     <p className="gmi-line"><strong>{fmt(local.rows.length)}</strong> registros conferidos no seu computador</p>
     <div className="gmi-year"><Dropdown label="Ano a importar" value={year} options={local.years.map(y=>[y,y])} onChange={setYear}/></div>
     <div className="ndb-kpis gmi-kpis"><article className="ndb-kpi"><span className="ndb-kpi-ico"><Icon name="pie"/></span><div className="ndb-kpi-body"><span className="ndb-kpi-label">Meninas</span><div className="ndb-kpi-row"><strong>{fmt(totals[0])}</strong></div><small>nascidas em {year}</small></div></article>
      <article className="ndb-kpi"><span className="ndb-kpi-ico"><Icon name="pie"/></span><div className="ndb-kpi-body"><span className="ndb-kpi-label">Meninos</span><div className="ndb-kpi-row"><strong>{fmt(totals[1])}</strong></div><small>nascidos em {year}</small></div></article></div>
     {!prepared&&<p role="alert" className="ndb-warn">A gravação exige meses completos, ambos os sexos e 27 UFs conciliadas (ano parcial é aceito).</p>}
     <button type="button" className="ndb-cta gmi-save" disabled={!prepared||busy||saving} onClick={save}>{saving?'Salvando…':'Salvar Brasil e UFs no GA'}</button></>}
    {busy&&<p role="status" className="gmi-status">{busyLabel||'Aguarde…'}</p>}{error&&<p className="ndb-error" role="alert">{error}</p>}{note&&<p role="status" className="gmi-status">{note}</p>}
   </Panel>
   <Panel title="Base ativa de indicadores" icon="box" source="A troca de versão preserva o histórico. O mesmo conteúdo não cria nova importação." infoLink={false}>
    <div className="gmi-lookup"><label className="gmi-year-input"><span>Ano salvo</span><input type="number" min="2000" max="2099" value={lookup} onChange={e=>setLookup(e.target.value)} placeholder="Mais recente"/></label><button type="button" className="gmi-btn is-ghost" disabled={busy||saving||(lookup!==''&&!/^20\d{2}$/.test(lookup))} onClick={()=>readActive(lookup)}><span>Consultar base salva</span></button></div>
    {active?<dl className="gmi-dl"><div><dt>Arquivo</dt><dd>{active.filename}</dd></div><div><dt>Ano</dt><dd>{active.year}</dd></div><div><dt>Registros</dt><dd>{fmt(active.rows.length)} · Base do GA</dd></div><div><dt>Importado em</dt><dd>{String(active.imported_at||'').slice(0,10)||'—'}</dd></div></dl>:<p className="ndb-empty">Nenhuma base ativa exibida.</p>}
   </Panel>
  </div>
 </section>;
}
