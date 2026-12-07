import React,{useState} from 'react';
import {readAmazonPerformanceFile,validateAmazonPeriod} from './commerce-amazon-performance-reader.js';
import {commerceApi} from './commerce-admin-api.js';
import './commerce-shopee-ads-import.css';
import {maskMoney} from './commerce-privacy.js';

const num=x=>new Intl.NumberFormat('pt-BR').format(Number(x||0));
const moneyRaw=x=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(x||0));
const money=(...a)=>maskMoney(moneyRaw(...a));
const date=s=>String(s||'').split('-').reverse().join('/');
const STATUS={AMBIGUOUS:'Mais de um anúncio possível',UNMATCHED:'Nenhum anúncio com este nome'};

export default function CommerceAmazonPerformanceImport(){
  const [start,setStart]=useState(''),[end,setEnd]=useState('');
  const [file,setFile]=useState(null),[parsed,setParsed]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(null);
  async function read(value,s,e){
    setParsed(null);setError('');setSaved(null);
    if(!value)return;
    setBusy(true);
    try{
      validateAmazonPeriod(s,e);
      setParsed(await readAmazonPerformanceFile(value,{start:s,end:e}));
    }catch(err){setError(err.message||'Arquivo inválido.');}
    finally{setBusy(false);}
  }
  function choose(ev){
    const value=ev.target.files?.[0]||null;ev.target.value='';
    setFile(value);read(value,start,end);
  }
  function changeDates(s,e){setStart(s);setEnd(e);if(file)read(file,s,e);}
  async function save(){
    if(!parsed||busy)return;
    setBusy(true);setError('');setSaved(null);
    try{
      setSaved(await commerceApi('/api/admin/commerce/amazon/performance/reports',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({report:parsed.report,rows:parsed.rows})
      }));
    }catch(err){setError(err.message||'Falha ao importar o desempenho.');}
    finally{setBusy(false);}
  }
  const diff=saved?.created&&saved.ga_revenue>0?(saved.revenue_total-saved.ga_revenue)/saved.ga_revenue*100:null;
  return <section className="shopee-ads-import" aria-label="Importação de desempenho dos anúncios da Amazon">
    <header><h3>Desempenho dos anúncios · Amazon</h3>
      <p>Arquivo exportado da Amazon: .xlsx da <strong>Análise personalizada</strong> (painel "Vendas e tráfego da página de detalhes", bloco <strong>"Por produto child"</strong>) ou .csv do relatório comercial antigo "Vendas e tráfego da página de detalhes por produto child".
        Mostra sessões (visitas), visualizações, unidades e conversão de cada anúncio. Não altera vendas, pedidos nem SKUs.</p>
    </header>
    <fieldset className="ml-perf-account" disabled={busy}>
      <legend>Período do relatório (o arquivo não traz as datas)</legend>
      <label>De <input type="date" value={start} onChange={ev=>changeDates(ev.target.value,end)}/></label>{' '}
      <label>até <input type="date" value={end} onChange={ev=>changeDates(start,ev.target.value)}/></label>
      <small style={{display:'block'}}>Use as datas escolhidas na Amazon. A Amazon avisa "Dados atualizados em": o fim do período não deve passar dessa data.</small>
    </fieldset>
    <label className="shopee-ads-drop">Selecionar relatório (.xlsx ou .csv)
      <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" disabled={busy} onChange={choose}/>
      <small>{file?.name||'Escolha as datas e depois o arquivo.'}</small>
    </label>
    {busy&&<p role="status">Conferindo ou importando relatório…</p>}
    {error&&<p className="shopee-ads-error" role="alert">{error}</p>}
    {parsed&&<div className="shopee-ads-preview">
      <h4>Conferência antes da importação</h4>
      <div className="shopee-ads-facts">
        <span><small>Período</small><strong>{date(parsed.report.start)} a {date(parsed.report.end)} ({num(parsed.days)} dias)</strong></span>
        <span><small>Produtos no arquivo</small><strong>{num(parsed.totals.rows)}</strong></span>
        <span><small>Sessões</small><strong>{num(parsed.totals.sessions)}</strong></span>
        <span><small>Unidades pedidas</small><strong>{num(parsed.totals.units)}</strong></span>
        <span><small>Receita dos pedidos</small><strong>{money(parsed.totals.revenue)}</strong></span>
      </div>
      <p className="shopee-ads-warning">Este relatório é um total do período inteiro, sem dia a dia. Produtos que não aparecem no arquivo não tiveram sessões no período.
        Os nomes são cruzados com os anúncios do GA ao importar: o que não casar com certeza fica numa lista de pendências e não entra nas métricas.
        Os períodos importados ficam guardados e se sobrepõem (por exemplo, um mês dentro do ano): nunca some um relatório com outro.</p>
      <div className="shopee-ads-preview-scroll"><table><thead><tr>
        <th>Produto</th><th>Sessões</th><th>Visualizações</th><th>Unidades</th><th>Receita</th>
      </tr></thead><tbody>{parsed.rows.slice(0,15).map((r,i)=><tr key={i}>
        <td>{r.title||r.asin}</td><td>{num(r.sessions)}</td><td>{num(r.page_views)}</td><td>{num(r.units)}</td>
        <td>{r.revenue==null?'—':money(r.revenue)}</td></tr>)}</tbody></table></div>
      <button type="button" disabled={busy||saved?.created===false} onClick={save}>{busy?'Importando…':'Importar desempenho'}</button>
      {saved&&<div className="shopee-ads-success" role="status">
        {saved.created===false?<p>Este arquivo já estava importado; nenhuma duplicação realizada.</p>:<>
          <p>Relatório salvo. {num(saved.matched)} de {num(saved.rows)} produtos ligados a anúncios ({num(saved.sessions_total?Math.round(saved.sessions_matched/saved.sessions_total*1000)/10:0)}% das sessões).
            {saved.ambiguous+saved.unmatched>0&&<> {num(saved.ambiguous+saved.unmatched)} ficaram como pendência.</>}</p>
          <p>Conferência com o GA no mesmo período: o relatório tem {num(saved.units_total)} unidades e {money(saved.revenue_total)}; o GA tem {num(saved.ga_units)} unidades e {money(saved.ga_revenue)}
            {diff!=null&&<> (diferença de {String(Math.round(diff*10)/10).replace('.',',')}% na receita)</>}. Uma diferença pequena é esperada; uma grande pede conferir as datas.</p>
          {saved.pending?.length>0&&<details><summary>Pendências (as {num(saved.pending.length)} com mais sessões)</summary>
            <table><thead><tr><th>Produto</th><th>Sessões</th><th>Unidades</th><th>Motivo</th></tr></thead><tbody>
              {saved.pending.map((p,i)=><tr key={i}><td>{p.title}</td><td>{num(p.sessions)}</td><td>{num(p.units)}</td><td>{STATUS[p.status]||p.status}</td></tr>)}
            </tbody></table></details>}
        </>}
      </div>}
    </div>}
  </section>;
}
