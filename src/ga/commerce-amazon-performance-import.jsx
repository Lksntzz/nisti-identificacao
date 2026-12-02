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
  const [hint,setHint]=useState('');
  const exportedOf=f=>{const d=new Date(f.lastModified||Date.now());return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
  // O arquivo não traz as datas: o sistema SUGERE o período comparando com as vendas da Amazon no GA; a pessoa confere e pode mudar.
  async function choose(ev){
    const value=ev.target.files?.[0]||null;ev.target.value='';
    setFile(value);setParsed(null);setError('');setSaved(null);setHint('');
    if(!value)return;
    setBusy(true);
    try{
      const p=await readAmazonPerformanceFile(value);
      setParsed(p);
      try{
        const r=await commerceApi('/api/admin/commerce/amazon/performance/suggest-period',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({units:p.totals.units,revenue:p.totals.revenue,exported:exportedOf(value)})});
        const g=r?.suggestion;
        if(g?.start&&g?.end){
          setStart(g.start);setEnd(g.end);
          setHint((g.confident?'Datas sugeridas pelo sistema, conferidas com as vendas da Amazon no GA':'Datas sugeridas, MAS a conferência com o GA não fechou bem')
            +' (diferença de '+String(g.units_diff_pct).replace('.',',')+'% nas unidades e '+String(g.revenue_diff_pct).replace('.',',')+'% na receita). Confira com as datas da Amazon antes de importar.');
        }else setHint('O sistema não conseguiu sugerir o período. Digite as datas usadas na Amazon.');
      }catch{setHint('O sistema não conseguiu sugerir o período. Digite as datas usadas na Amazon.');}
    }catch(err){setError(err.message||'Arquivo inválido.');}
    finally{setBusy(false);}
  }
  async function save(){
    if(!parsed||busy)return;
    setError('');
    let per;
    try{per=validateAmazonPeriod(start,end);}catch(err){setError(err.message);return;}
    setBusy(true);setSaved(null);
    try{
      setSaved(await commerceApi('/api/admin/commerce/amazon/performance/reports',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({report:{...parsed.report,start:per.start,end:per.end},rows:parsed.rows})
      }));
    }catch(err){setError(err.message||'Falha ao importar o desempenho.');}
    finally{setBusy(false);}
  }
  const diff=saved?.created&&saved.ga_revenue>0?(saved.revenue_total-saved.ga_revenue)/saved.ga_revenue*100:null;
  return <section className="shopee-ads-import" aria-label="Importação de desempenho dos anúncios da Amazon">
    <header><h3>Desempenho dos anúncios · Amazon</h3>
      <p>Arquivo .xlsx exportado da <strong>Análise personalizada</strong> da Amazon: painel "Vendas e tráfego da página de detalhes", bloco <strong>"Por produto child"</strong>.
        Mostra sessões (visitas), visualizações, unidades e conversão de cada anúncio. Não altera vendas, pedidos nem SKUs.</p>
    </header>
    <fieldset className="ml-perf-account" disabled={busy}>
      <legend>Período do relatório (a Amazon não grava as datas no arquivo; o sistema sugere ao escolher o arquivo)</legend>
      <label>De <input type="date" value={start} onChange={ev=>{setStart(ev.target.value);setHint('');}}/></label>{' '}
      <label>até <input type="date" value={end} onChange={ev=>{setEnd(ev.target.value);setHint('');}}/></label>
      <small style={{display:'block'}}>{hint||'Escolha o arquivo e o sistema sugere o período.'} Use as datas escolhidas na Amazon. A Amazon avisa "Dados atualizados em": o fim do período não deve passar dessa data.</small>
    </fieldset>
    <label className="shopee-ads-drop">Selecionar relatório (.xlsx)
      <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy} onChange={choose}/>
      <small>{file?.name||'Nenhum arquivo escolhido.'}</small>
    </label>
    {busy&&<p role="status">Conferindo ou importando relatório…</p>}
    {error&&<p className="shopee-ads-error" role="alert">{error}</p>}
    {parsed&&<div className="shopee-ads-preview">
      <h4>Conferência antes da importação</h4>
      <div className="shopee-ads-facts">
        <span><small>Período</small><strong>{start&&end?date(start)+' a '+date(end):'confirme as datas acima'}</strong></span>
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
