import React,{useRef,useState} from 'react';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import {parseAmazonOrders,chunkLines} from './commerce-amazon-logic.js';
import './commerce-amazon.css';

// Importação das vendas da Amazon (relatório "Todos os pedidos" da própria Amazon), dentro da Central de Importações (Vendas → Amazon). Cancelados não contam.
const BASE='/api/admin/commerce/amazon/sales';
const nf=n=>n==null?'—':Number(n).toLocaleString('pt-BR');
const fmtDate=d=>d?String(d).slice(0,10).split('-').reverse().join('/'):'—';

export default function AmazonSalesImport({onDone}){
  const [files,setFiles]=useState([]);
  const [busy,setBusy]=useState(false);
  const [msg,setMsg]=useState(null);
  const input=useRef(null);
  async function pick(e){
    const list=[...(e.target.files||[])];setMsg(null);
    const out=[];
    for(const f of list){const r=parseAmazonOrders(await f.text());out.push({name:f.name,size:f.size,...r});}
    setFiles(out);
  }
  const ready=files.length>0&&files.every(f=>f.errors.length===0&&f.lines.length>0);
  async function send(){
    setBusy(true);setMsg(null);
    try{
      let units=0,rows=0;
      for(const f of files){
        const {import_id}=await fetchCommercialManager(BASE+'/imports',{method:'POST',body:JSON.stringify({filename:f.name})});
        const parts=chunkLines(f.lines);
        for(let i=0;i<parts.length;i++){
          setMsg({kind:'info',text:`${f.name}: enviando parte ${i+1} de ${parts.length}…`});
          await fetchCommercialManager(`${BASE}/imports/${import_id}/lines`,{method:'POST',body:JSON.stringify({lines:parts[i]})});
        }
        const fin=await fetchCommercialManager(`${BASE}/imports/${import_id}/finish`,{method:'POST',body:'{}'});
        units+=Number(fin.units)||0;rows+=Number(fin.rows)||0;
      }
      setMsg({kind:'ok',text:`Importação concluída: ${nf(rows)} linhas de pedido e ${nf(units)} unidades gravadas.`});
      setFiles([]);if(input.current)input.current.value='';
      onDone?.();
    }catch(err){setMsg({kind:'bad',text:(err?.message||'Falha ao importar.')+' Nada fica pela metade: pode enviar o mesmo arquivo de novo.'});}
    finally{setBusy(false);}
  }
  const sizeText=f=>f.size/1024/1024>=1?(f.size/1024/1024).toFixed(1)+' MB':Math.max(1,Math.ceil(f.size/1024))+' KB';
  const good=files.filter(f=>f.errors.length===0&&f.summary);
  const tot=good.reduce((a,f)=>({u:a.u+f.summary.units,o:a.o+f.summary.orders,c:a.c+f.summary.cancelled}),{u:0,o:0,c:0});
  const firsts=good.map(f=>f.summary.first).filter(Boolean).sort(),lasts=good.map(f=>f.summary.last).filter(Boolean).sort();
  return <div className="amz-root amz-up is-embedded">
    <ul className="amz-up-rules">
      <li>Relatório <b>"Todos os pedidos"</b> da Amazon (Seller Central), em texto <b>.txt</b>; até ~30 dias por arquivo, pode escolher vários.</li>
      <li><b>Cancelados não entram.</b> Pedidos ainda não enviados entram; se forem cancelados depois, reenvie o período.</li>
      <li>O dia vale no horário de Brasília e o valor é o dos itens, sem frete. Do endereço só o <b>estado</b> sobe (para as vendas por região); CPF, endereço e CEP não saem do seu computador.</li>
    </ul>
    <label className={'import-center-file amz-up-drop'+(busy?' disabled':'')}>
      <input ref={input} type="file" accept=".txt,.tsv,.csv,text/plain,text/tab-separated-values" multiple onChange={pick} disabled={busy} aria-label="Selecionar relatórios da Amazon"/>
      <span className="import-center-file-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 20h14"/></svg></span>
      <strong className="import-center-filename">{files.length?'Trocar ou adicionar arquivos':'Selecionar relatórios .txt'}</strong>
      <small>{files.length?`${files.length} arquivo${files.length>1?'s':''} lido${files.length>1?'s':''}. Clique para escolher de novo.`:'Aceita vários arquivos de uma vez'}</small>
    </label>
    {files.length>0&&<div className="amz-up-list">
      {files.map(f=><div key={f.name} className={'amz-up-file '+(f.errors.length?'is-bad':'is-ok')}>
        <div className="amz-up-name"><b title={f.name}>{f.name}</b><small>{sizeText(f)}</small></div>
        {f.errors.length>0?<ul>{f.errors.map((e,i)=><li key={i}>{e}</li>)}</ul>
          :<div className="amz-up-chips">
            <span>{fmtDate(f.summary.first)} a {fmtDate(f.summary.last)}</span>
            <span><b>{nf(f.summary.units)}</b> un.</span>
            <span>{nf(f.summary.orders)} pedidos</span>
            {f.summary.cancelled>0&&<span className="is-muted">{nf(f.summary.cancelled)} cancelados (fora)</span>}
            {f.summary.withoutSku>0&&<span className="is-warn">{nf(f.summary.withoutSku)} un. sem SKU</span>}
          </div>}
      </div>)}
    </div>}
    {good.length>0&&<div className="amz-up-total" data-testid="amazon-total">
      <span><b>{nf(tot.u)}</b> unidades</span><span>{nf(tot.o)} pedidos</span><span>{fmtDate(firsts[0])} a {fmtDate(lasts[lasts.length-1])}</span><span className="is-muted">{nf(tot.c)} cancelados fora</span>
    </div>}
    <div className="import-center-action-line">
      <button type="button" className="import-center-primary" disabled={!ready||busy} onClick={send}>{busy?'Enviando…':files.length>1?`Enviar ${files.length} arquivos ao GA`:'Enviar ao GA'}</button>
      {files.length>0&&!busy&&<button type="button" className="amz-up-clear" onClick={()=>{setFiles([]);setMsg(null);if(input.current)input.current.value='';}}>Limpar</button>}
    </div>
    {msg&&<p className={'amz-up-msg is-'+msg.kind} role="status">{msg.text}</p>}
  </div>;
}
