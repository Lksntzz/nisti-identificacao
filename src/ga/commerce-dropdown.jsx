import React,{useEffect,useRef,useState} from 'react';
import './commerce-dashboard.css';

// Seletor suave do GA (usado no Dashboard e na barra padrão das telas). Vive aqui para as telas não importarem o Dashboard.
export function Dropdown({label,value,options,onChange}){
  const [open,setOpen]=useState(false);
  const ref=useRef(null);
  useEffect(()=>{
    if(!open)return undefined;
    const down=e=>{if(ref.current&&!ref.current.contains(e.target))setOpen(false);};
    const key=e=>{if(e.key==='Escape')setOpen(false);};
    document.addEventListener('mousedown',down);document.addEventListener('keydown',key);
    return()=>{document.removeEventListener('mousedown',down);document.removeEventListener('keydown',key);};
  },[open]);
  const cur=options.find(o=>o[0]===value);
  return <div className="ndb-dd" ref={ref}>
    <button type="button" className="ndb-dd-btn" aria-haspopup="listbox" aria-expanded={open} onClick={()=>setOpen(o=>!o)}>
      <span>{label}</span><b>{cur?cur[1]:''}</b>
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    {open&&<ul className="ndb-dd-list" role="listbox" aria-label={label}>{options.map(([v,l,blocked])=><li key={v}>
      <button type="button" role="option" aria-selected={v===value} aria-disabled={blocked?true:undefined} disabled={Boolean(blocked)} title={blocked||undefined} className={(v===value?'is-active':'')+(blocked?' is-blocked':'')} onClick={()=>{if(blocked)return;onChange(v);setOpen(false);}}>{l}{blocked&&<small className="ndb-dd-lock">bloqueado</small>}</button></li>)}</ul>}
  </div>;
}
