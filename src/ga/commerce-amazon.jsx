import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import {buildAmazonView,filterSkus,SKU_FILTERS,STATUS_LABEL,ymLabel,parseBlingSales,chunkLines} from './commerce-amazon-logic.js';
import './commerce-amazon.css';

// Vendas da Amazon (pedidos do Bling). Só unidades. Tabela própria: não muda nenhum número da Shopee nem do Mercado Livre.
const BASE='/api/admin/commerce/amazon/sales';
const nf=n=>n==null?'—':Number(n).toLocaleString('pt-BR');
const fmtDate=d=>d?String(d).slice(0,10).split('-').reverse().join('/'):'—';
const chg=c=>c==null?'—':(c>0?'+':'')+String(c).replace('.',',')+'%';
const tone=c=>c==null?'':c<=-20?'is-down':c>=20?'is-up':'';
const PAGE=60;

function Card({title,sub,c}){
  return <div className={'amz-card '+tone(c.change)}>
    <span className="lbl">{title}</span>
    <strong>{nf(c.units)} un.</strong>
    <span className="cmp">{c.covered?<>{chg(c.change)} <small>contra {nf(c.base)} un. no mesmo período do ano anterior</small></>:<small>Sem dados do ano anterior para comparar</small>}</span>
    <small className="sub">{sub}</small>
  </div>;
}

function Importer({onDone}){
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
      onDone();
    }catch(err){setMsg({kind:'bad',text:(err?.message||'Falha ao importar.')+' Nada fica pela metade: pode enviar o mesmo arquivo de novo.'});}
    finally{setBusy(false);}
  }
  return <details className="amz-import">
    <summary>Importar vendas do Bling</summary>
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
  </details>;
}

export default function CommerceAmazon(){
  const [data,setData]=useState(null);
  const [error,setError]=useState(null);
  const [loading,setLoading]=useState(true);
  const [filter,setFilter]=useState('caiu');
  const [search,setSearch]=useState('');
  const [limit,setLimit]=useState(PAGE);
  const load=useCallback(()=>{
    const ctl=new AbortController();setLoading(true);setError(null);
    fetchCommercialManager(BASE,{signal:ctl.signal}).then(d=>{setData(d);setLoading(false);}).catch(e=>{if(e?.name==='AbortError')return;setError(e?.message||'Não foi possível carregar as vendas da Amazon.');setLoading(false);});
    return ()=>ctl.abort();
  },[]);
  useEffect(()=>load(),[load]);
  useEffect(()=>setLimit(PAGE),[filter,search]);
  const view=useMemo(()=>buildAmazonView(data),[data]);
  const rows=useMemo(()=>view?filterSkus(view.skus,filter,search):[],[view,filter,search]);
  return <section className="amz-root">
    <p className="amz-note">Fonte: pedidos do Bling (Amazon FBA), só unidades. Pode diferir poucos pontos percentuais do painel de vendas da Amazon (data de corte e pedidos cancelados). Não entra nos totais das outras plataformas.</p>
    <Importer onDone={load}/>
    {loading&&<p className="amz-loading">Carregando…</p>}
    {error&&<p className="amz-error" role="alert">{error}</p>}
    {!loading&&!error&&!view&&<p className="amz-empty">Ainda não há vendas da Amazon no GA. Abra "Importar vendas do Bling" e envie os arquivos.</p>}
    {view&&<>
      <p className="amz-meta">Dados de {fmtDate(view.firstDate)} até {fmtDate(view.lastDate)}{data?.last_import?.at&&` · última importação em ${fmtDate(data.last_import.at)}`}{view.partialMonth&&` · ${ymLabel(view.partialMonth)} está em andamento e não entra nas comparações`}.</p>
      <div className="amz-cards">
        <Card title="Último mês fechado" sub={view.cards.month.label} c={view.cards.month}/>
        <Card title="Últimos 3 meses fechados" sub={view.cards.quarter.label} c={view.cards.quarter}/>
        <Card title="Ano até agora" sub={view.cards.year.label} c={view.cards.year}/>
      </div>
      <div className="amz-block">
        <h3>Unidades por mês</h3>
        <table className="amz-table amz-months"><thead><tr><th>Mês</th>{view.cmpYears.map(y=><th key={y} colSpan={1}>{y}</th>)}<th className="num">Variação</th></tr></thead>
          <tbody>{view.table.map(r=><tr key={r.label}><td>{r.label}</td>
            {r.cells.map(c=><td key={c.ym}>{c.units==null?<span className="amz-na">—</span>:<span className="amz-bar"><i style={{width:Math.max(2,Math.round(c.units/view.max*100))+'%'}}/><em>{nf(c.units)}{c.partial?' *':''}</em></span>}</td>)}
            <td className={'num '+tone(r.change)}>{chg(r.change)}</td></tr>)}</tbody></table>
        {view.partialMonth&&<small className="amz-foot">* mês em andamento.</small>}
      </div>
      <div className="amz-block">
        <h3>Produtos: {ymLabel(view.win3[0])} a {ymLabel(view.win3[2])} contra o mesmo período de {Number(view.win3[0].slice(0,4))-1}</h3>
        <div className="amz-tools">
          <div className="amz-chips" role="group" aria-label="Filtrar produtos">{SKU_FILTERS.map(([k,l])=><button key={k} type="button" aria-pressed={filter===k} className={filter===k?'on':''} onClick={()=>setFilter(k)}>{l}</button>)}</div>
          <input type="search" placeholder="Buscar SKU, nome ou ASIN" value={search} onChange={e=>setSearch(e.target.value)} aria-label="Buscar produto"/>
        </div>
        <div className="amz-scroll"><table className="amz-table"><thead><tr><th>Produto</th><th className="num">Antes</th><th className="num">Agora</th><th className="num">Variação</th><th>Situação</th><th className="num">Última venda</th></tr></thead>
          <tbody>{rows.slice(0,limit).map(s=><tr key={s.sku}>
            <td><b>{s.name||'(sem cadastro no GA)'}</b><small>{s.sku}{s.asin?` · ${s.asin}`:''}{s.product_status==='DISCONTINUED'?' · desativado':''}{!s.in_catalog&&s.sku!=='(sem SKU)'?' · sem produto no GA':''}</small></td>
            <td className="num">{nf(s.base)}</td><td className="num">{nf(s.cur)}</td><td className={'num '+tone(s.change)}>{chg(s.change)}</td>
            <td><span className={'amz-pill st-'+s.status}>{STATUS_LABEL[s.status]}</span></td><td className="num">{fmtDate(s.last_sale)}</td></tr>)}
            {rows.length===0&&<tr><td colSpan={6} className="amz-na">Nenhum produto neste filtro.</td></tr>}</tbody></table></div>
        {rows.length>limit&&<button type="button" className="amz-btn ghost" onClick={()=>setLimit(l=>l+PAGE)}>Mostrar mais ({rows.length-limit})</button>}
        {(view.withoutSku>0||view.notInCatalog>0)&&<small className="amz-foot">{view.withoutSku>0&&`${nf(view.withoutSku)} un. de pedidos sem SKU no Bling aparecem como "(sem SKU)". `}{view.notInCatalog>0&&`${view.notInCatalog} SKU(s) vendidos ainda não têm produto no GA.`}</small>}
      </div>
    </>}
  </section>;
}
