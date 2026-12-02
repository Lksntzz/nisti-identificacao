import React,{useEffect,useMemo,useState} from 'react';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import {Dropdown,InfoIcon,listingUrl} from './commerce-dashboard.jsx';
import {maskMoney} from './commerce-privacy.js';
import {campaignWarning} from './commerce-problems-logic.js';
import {buildDiagnosis} from './commerce-shopee-diagnosis-logic.js';
import './commerce-dashboard.css';
import './commerce-shopee-diagnosis.css';

const num=v=>v==null?'—':Number(v).toLocaleString('pt-BR',{maximumFractionDigits:0});
const money=v=>maskMoney(v==null?'—':Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0}));
const pc=(v,d=1)=>v==null?'—':(Number(v)*100).toLocaleString('pt-BR',{maximumFractionDigits:d})+'%';
const dm=v=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(v||''));return m?m[3]+'/'+m[2]+'/'+m[1].slice(2):'—';};
const SRC='Só anúncios ATIVOS da Shopee, lidos de UM relatório de desempenho importado. Conversão = pedidos ÷ visitantes, recalculada somando os números (nunca média de taxas). Não estima dinheiro: mostra pedidos e visitas reais do relatório. Os limites de volume mínimo crescem com o tamanho do período.';

function Title({i}){
  const url=listingUrl('SHOPEE',i.item_id);
  return url?<a className="sdg-title" href={url} target="_blank" rel="noreferrer" title={i.title}>{i.title}</a>:<b className="sdg-title" title={i.title}>{i.title}</b>;
}
function Section({title,hint,count,empty,head,children}){
  return <section className="sdg-section" aria-label={title}>
    <header><h3>{title}{count!=null&&<span className="sdg-count">{num(count)}</span>}</h3><p>{hint}</p></header>
    {children&&children.length!==0?<div className="sdg-table" role="table"><div className="sdg-head" role="row">{head.map(h=><span key={h}>{h}</span>)}</div><ul>{children}</ul></div>:<p className="ndb-empty">{empty}</p>}
  </section>;
}

export default function CommerceShopeeDiagnosis(){
  const [report,setReport]=useState('');
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    const c=new AbortController();setLoading(true);
    fetchCommercialManager('/api/admin/commerce/shopee/diagnosis'+(report?'?report='+report:''),{signal:c.signal})
      .then(d=>{setData(d);setError('');setLoading(false);})
      .catch(e=>{if(!c.signal.aborted){setError(e.message||'Não foi possível carregar o diagnóstico.');setLoading(false);}});
    return()=>c.abort();
  },[report]);
  const dg=useMemo(()=>data?buildDiagnosis(data):null,[data]);
  const reports=data?.reports||[];
  const rep=dg?.report;
  const warn=rep?campaignWarning(rep.start,rep.end):null;
  return <section className="nwy-root" aria-label="Diagnóstico Shopee">
    <header className="ndb-head">
      <div className="ndb-head-title"><div><p>{rep?'Relatório '+dm(rep.start)+' a '+dm(rep.end)+' ('+rep.days+' dias)':'Onde a Shopee mostra, clica e não compra'}</p></div></div>
      <div className="ndb-head-filters">
        {reports.length>0&&<Dropdown label="Relatório" value={String(data.selected_id||'')} options={reports.map(r=>[String(r.id),dm(r.start)+' a '+dm(r.end)])} onChange={setReport}/>}
        <InfoIcon text={SRC} label="Como o GA calcula"/>
      </div>
    </header>
    {error&&<p className="ndb-error" role="alert">{error}</p>}
    {loading&&!data&&<p className="ndb-empty">Consultando…</p>}
    {data&&!rep&&<p className="ndb-warn">Nenhum relatório de desempenho da Shopee importado. Importe em Gestor de Anúncios → Importar arquivo → Desempenho.</p>}
    {dg&&rep&&<>
      {warn&&<p className="ndb-warn">{warn} Compare com um período sem campanha antes de decidir.</p>}
      {rep.days<14&&<p className="ndb-warn">Período curto ({rep.days} dias): poucas visitas por anúncio, as listas ficam instáveis.</p>}
      <div className="sdg-kpis">
        <div><span>Anúncios ativos no relatório</span><b>{num(dg.totals.items)}</b></div>
        <div><span>Visitantes</span><b>{num(dg.totals.visitors)}</b></div>
        <div><span>Pedidos</span><b>{num(dg.totals.orders)}</b></div>
        <div><span>Conversão da loja</span><b>{pc(dg.storeConv,2)}</b></div>
      </div>
      <Section title="Muita visita, pouca compra" count={dg.noConv.count}
        hint={'Pelo menos '+num(dg.minVisitors)+' visitantes e conversão menos da metade da loja. Conferir: preço, fotos, frete, avaliações, estoque. Ordenado por pedidos a menos que a média da loja.'}
        empty="Nenhum anúncio com tráfego relevante converte tão mal." head={['Anúncio','Visitantes','Pedidos','Conversão','Pedidos a menos']}>
        {dg.noConv.list.map(i=><li key={i.item_id}><Title i={i}/><span>{num(i.visitors)}</span><span>{num(i.orders)}</span><span>{pc(i.conv,2)}</span><b>{num(i.gap)}</b></li>)}
      </Section>
      <Section title="Converte bem, mas aparece pouco" count={dg.potential.count}
        hint={'Pelo menos '+num(dg.minOrders)+' pedidos, conversão igual ou melhor que a loja e menos impressões que a mediana dos anúncios que já vendem ('+num(dg.impMedian)+'). Candidatos a título/palavras-chave ou a Shopee Ads.'}
        empty="Nenhum anúncio se encaixa." head={['Anúncio','Impressões','Pedidos','Conversão']}>
        {dg.potential.list.map(i=><li key={i.item_id}><Title i={i}/><span>{num(i.impressions)}</span><span>{num(i.orders)}</span><b>{pc(i.conv,2)}</b></li>)}
      </Section>
      <section className="sdg-section" aria-label="Concentração de vendas">
        <header><h3>Concentração do faturamento</h3><p>Faturamento pago do relatório: {money(dg.concentration.total_revenue)} em {num(dg.concentration.selling)} anúncios com venda.</p></header>
        <p className="sdg-conc">{dg.concentration.top10_share==null?'Sem faturamento no relatório.':<>Os <b>10 maiores</b> anúncios fazem <b>{pc(dg.concentration.top10_share,0)}</b> do faturamento; <b>{num(dg.concentration.items_for_80)}</b> anúncios somam 80%.</>}</p>
        {dg.concentration.top.length>0&&<ol className="sdg-top">{dg.concentration.top.map(i=><li key={i.item_id}><Title i={i}/><b>{money(i.revenue)}</b></li>)}</ol>}
      </section>
      <Section title="Ativos sem pedido e sem tráfego" count={dg.idle.count}
        hint={num(dg.idle.no_impressions)+' deles com zero impressão. Os que têm muita visita e não vendem já aparecem na primeira lista. O GA só sugere: confira na Shopee antes de desativar.'}
        empty="Nenhum anúncio ativo nessa situação." head={['Anúncio','Impressões','Visitantes']}>
        {dg.idle.list.map(i=><li key={i.item_id}><Title i={i}/><span>{num(i.impressions)}</span><span>{num(i.visitors)}</span></li>)}
      </Section>
      <p className="nwy-note">Mostrando até 15 por lista. Anúncios inativos no GA não entram. Pedidos e visitas são os do relatório da Shopee, não do GA.</p>
    </>}
  </section>;
}
