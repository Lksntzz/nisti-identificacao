import React,{useRef,useState} from 'react';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import {parseBlingSales,chunkLines} from './commerce-amazon-logic.js';
import './commerce-amazon.css';

// Importação das vendas da Amazon (pedidos do Bling), dentro da Central de Importações (Vendas → Amazon). Só unidades e faturamento do pedido.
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
    for(const f of list){const r=parseBlingSales(await f.text());out.push({name:f.name,...r});}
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
  return <div className="amz-import is-embedded">
    <div className="amz-import-body">
      <p>No Bling: <b>Vendas → Pedidos de venda</b>, filtro da Amazon (FBA), período, marque todos e use <b>Exportar</b> com os itens do pedido. O Bling corta em 10.000 linhas por arquivo: exporte um período menor se precisar, ou envie vários arquivos de uma vez. Pode repetir dias e arquivos: o mesmo pedido não é contado duas vezes. O arquivo é lido no seu computador; só data, SKU, quantidade, valor e número do pedido são enviados (nada de CPF, endereço ou e-mail).</p>
      <input ref={input} type="file" accept=".csv,text/csv" multiple onChange={pick} disabled={busy}/>
      {files.map(f=><div key={f.name} className={'amz-file '+(f.errors.length?'is-bad':'is-ok')}>
        <b>{f.name}</b>
        {f.errors.length>0?<ul>{f.errors.map((e,i)=><li key={i}>{e}</li>)}</ul>
          :<span>{nf(f.summary.lines)} linhas · {nf(f.summary.units)} un. · {nf(f.summary.orders)} pedidos · {fmtDate(f.summary.first)} a {fmtDate(f.summary.last)}{f.summary.withoutSku>0&&` · ${nf(f.summary.withoutSku)} un. sem SKU`}</span>}
      </div>)}
      <button type="button" className="amz-btn" disabled={!ready||busy} onClick={send}>{busy?'Enviando…':'Enviar ao GA'}</button>
      {msg&&<p className={'amz-msg is-'+msg.kind} role="status">{msg.text}</p>}
    </div>
  </div>;
}
