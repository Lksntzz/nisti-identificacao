import React,{useEffect,useMemo,useRef,useState} from 'react';
import {parseSinascCsv,prepareSinascYear,validateSinascYear,summarizeMarket} from './commerce-market-intelligence-logic.js';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import './commerce-dashboard.css';
import './commerce-market-intelligence.css';
const API='/api/admin/commerce/market-intelligence/births';
const fmt=n=>n==null?'—':n.toLocaleString('pt-BR');
export default function CommerceMarketImport({onOpenMarket}){
 const [local,setLocal]=useState(null),[year,setYear]=useState(''),[active,setActive]=useState(null);
 const [lookup,setLookup]=useState(''),[busy,setBusy]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
 const revision=useRef(0);
 async function readActive(y='',signal){
  const id=++revision.current;
  setBusy(true);setError('');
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
  const id=++revision.current;setBusy(true);setError('');setNote('');setLocal(null);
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
 const totals=useMemo(()=>local?['F','M'].map(sex=>summarizeMarket(local.rows,{year,sex}).value):[],[local,year]);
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
 return <section className="ndb-root ga-market" aria-label="Importação de indicadores de mercado">
  <div className="ndb-panel"><header><h3>Indicadores de mercado · SINASC</h3>{onOpenMarket&&<button type="button" className="ndb-link" onClick={onOpenMarket}>Abrir Inteligência de Mercado</button>}</header>
   <p className="ndb-note">Importe o CSV agregado de nascidos vivos. O GA confere os totais por município, UF e Brasil localmente. Apenas os totais de Brasil e UFs são enviados ao banco. Não envie microdados.</p>
   <label className="ga-market-upload">Arquivo agregado <input type="file" accept=".csv,text/csv" onChange={load} disabled={busy||saving}/></label>
   {local&&<><p><strong>{local.name}</strong> · {fmt(local.rows.length)} registros validados localmente</p>
    <label className="ndb-select"><span>Ano a importar</span><select aria-label="Ano a importar" value={year} disabled={busy||saving} onChange={e=>setYear(e.target.value)}>{local.years.map(y=><option key={y}>{y}</option>)}</select></label>
    <div className="ndb-kpis"><div className="ndb-kpi">Meninas <strong>{fmt(totals[0])}</strong></div><div className="ndb-kpi">Meninos <strong>{fmt(totals[1])}</strong></div></div>
    {!prepared&&<p role="alert" className="ndb-warn">A gravação exige 12 meses, ambos os sexos e 27 UFs conciliadas.</p>}
    <div className="ga-market-actions"><button type="button" className="ndb-btn" disabled={!prepared||busy||saving} onClick={save}>{saving?'Salvando…':'Salvar Brasil e UFs no GA'}</button></div></>}
   {busy&&<p role="status">Validando dados…</p>}{error&&<p className="ndb-error" role="alert">{error}</p>}{note&&<p role="status" className="ndb-note">{note}</p>}
  </div>
  <div className="ndb-panel"><h3>Base ativa de indicadores</h3><div className="ga-market-actions"><label>Ano salvo <input type="number" min="2000" max="2099" value={lookup} onChange={e=>setLookup(e.target.value)} placeholder="Mais recente"/></label><button type="button" className="ndb-btn" disabled={busy||saving||(lookup!==''&&!/^20\d{2}$/.test(lookup))} onClick={()=>readActive(lookup)}>Consultar base salva</button></div>
   {active?<><p><strong>{active.filename}</strong> · {active.year}</p><p className="ndb-note">Base do GA · {fmt(active.rows.length)} registros · {String(active.imported_at||'').slice(0,10)}</p></>:<p className="ndb-note">Nenhuma base ativa exibida.</p>}
   <p className="ndb-note">A troca de versão preserva o histórico. O mesmo conteúdo não cria nova importação.</p>
  </div>
 </section>;
}
