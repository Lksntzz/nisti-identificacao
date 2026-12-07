import React,{useEffect,useMemo,useState} from 'react';
import ScreenBar from './commerce-screen-bar.jsx';
import {changesLine,CHANGE_MIN_UNITS,CHANGE_MIN_PCT} from './commerce-ads-changes-logic.js';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import {listingUrl} from './commerce-dashboard.jsx';
import {useSalesMonths,MonthsPanelRow} from './commerce-sales-breakdown.jsx';
import {bestMonth,monthLabel} from './commerce-sales-breakdown-helpers.js';
import {maskMoney} from './commerce-privacy.js';
import {PLATFORM_LABEL,windowWarning} from './commerce-problems-logic.js';
import {VariationsPanel,VariationOwnMonths,useVariationMonths} from './commerce-ads-variations.jsx';
import {CHIPS,changedSet,showUpdateChip,actionFor,chipCounts,filterRows,sortRows,groupByListing,summarize,toCsv} from './commerce-ads-actions-logic.js';
import './commerce-ads-actions.css';

const DAYS=[30,60,90],PAGE=50;
const SORTS=[['lost','Dinheiro em jogo'],['units','Vendas'],['delta','Variação'],['revenue','Faturamento'],['visits','Visitas'],['conv','Conversão']];
const num=v=>v==null?'—':Number(v).toLocaleString('pt-BR',{maximumFractionDigits:0});
const money=v=>maskMoney(v==null?'—':Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0}));
const pct=(v,d=0)=>v==null?'—':(v>0?'+':'')+Number(v).toLocaleString('pt-BR',{maximumFractionDigits:d})+'%';
const dmyHm=v=>{if(!v)return '';const d=new Date(v);if(Number.isNaN(d.getTime()))return '';const o={timeZone:'America/Sao_Paulo'};return d.toLocaleDateString('pt-BR',{...o,day:'2-digit',month:'2-digit'})+' '+d.toLocaleTimeString('pt-BR',{...o,hour:'2-digit',minute:'2-digit'});};
const KIND_TXT={stopped:'parou',resumed:'voltou a vender',fell:'entrou em queda',recovered:'saiu da queda'};
const dmy=v=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(v||''));return m?m[3]+'/'+m[2]+'/'+m[1]:'—';};
const ML_LONG_DAYS=45;
const dm=v=>{const m=/^\d{4}-(\d{2})-(\d{2})/.exec(String(v||''));return m?m[2]+'/'+m[1]:'—';};
const cpct=v=>v==null?'—':String(v).replace('.',',')+'%';
function useMlFunnel(row,enabled){
  const [state,setState]=useState({id:null,reports:null,error:false});
  const ext=row.external_listing_id;
  useEffect(()=>{
    if(!enabled)return undefined;
    const c=new AbortController();
    fetchCommercialManager('/api/admin/commerce/ads-actions/ml-funnel?id='+encodeURIComponent(ext),{signal:c.signal})
      .then(d=>{if(!c.signal.aborted)setState({id:ext,reports:Array.isArray(d?.reports)?d.reports:[],error:false});})
      .catch(e=>{if(e?.name!=='AbortError'&&!c.signal.aborted)setState({id:ext,reports:null,error:true});});
    return ()=>c.abort();
  },[ext,enabled]);
  return state.id===ext?state:{id:ext,reports:null,error:false};
}
function MlFunnel({state}){
  if(state.error)return <p className="naa-muted">Não consegui carregar as visitas deste anúncio.</p>;
  if(!state.reports)return <p className="naa-muted">Carregando visitas…</p>;
  if(!state.reports.length)return <p className="naa-muted">Este anúncio não aparece em nenhum relatório de desempenho do Mercado Livre importado.</p>;
  return <>
    <table className="naa-mini"><thead><tr><th>Período</th><th>Visitas</th><th>Vendas</th><th>Conversão</th></tr></thead><tbody>
      {state.reports.map(r=>{const long=r.days>ML_LONG_DAYS;
        return <tr key={r.report_id} className={long?'is-long':''}>
          <td>{dm(r.start)} a {dm(r.end)}{long?' · total de '+r.days+' dias':''}</td><td>{num(r.visits)}</td><td>{num(r.sales)}</td><td>{cpct(r.conv_pct)}</td></tr>;})}
    </tbody></table>
    <p className="naa-muted">Conversão = vendas ÷ visitas únicas do anúncio. Linhas de período longo são totais e não entram na comparação mês a mês.</p></>;
}
const COLOR={red:'#dc2626',amber:'#d97706',green:'#059669',gray:'#64748b'};

function Spark({weekly,tone}){
  const w=Array.isArray(weekly)?weekly.map(Number):[];
  if(w.length<2)return <span className="naa-spark-empty">—</span>;
  const max=Math.max(...w,1),pts=w.map((v,i)=>(i*(64/(w.length-1))).toFixed(1)+','+(20-(v/max)*18).toFixed(1)).join(' ');
  return <svg width="64" height="22" viewBox="0 0 64 22" aria-hidden="true"><polyline points={pts} fill="none" stroke={COLOR[tone]||COLOR.gray} strokeWidth="2"/></svg>;
}

function Bars({weekly}){
  const w=Array.isArray(weekly)?weekly.map(Number):[];
  if(!w.length)return <p className="naa-muted">Sem vendas por semana para esta linha.</p>;
  const max=Math.max(...w,1);
  return <svg viewBox="0 0 260 90" width="100%" role="img" aria-label={'Vendas por semana: '+w.join(', ')}>
    {w.map((v,i)=><rect key={i} x={i*20+2} y={80-(v/max)*76} width="15" height={Math.max(1,(v/max)*76)} rx="3" fill="#3b82f6"/>)}
    <line x1="0" y1="80.5" x2="260" y2="80.5" stroke="#cbd5e1"/>
  </svg>;
}

function Drawer({row,data,onClose,onPick}){
  const a=actionFor(row,data.store_conv_pct),url=listingUrl(row.platform,row.external_listing_id);
  const shopee=row.platform==='SHOPEE';
  const months=useSalesMonths([{id:row.listing_id}]),sm=months[String(row.listing_id)];
  const ml=String(row.platform||'').startsWith('ML'),mlf=useMlFunnel(row,ml);
  const ownVar=shopee&&row.variation_name!=null;
  const vmonths=useVariationMonths(row.external_listing_id,ownVar);
  const parent=ownVar?(data.listings||[]).find(l=>l.platform===row.platform&&l.external_listing_id===row.external_listing_id):null;
  const best=sm?bestMonth(sm.months,sm.last_day):null;
  return <aside className="naa-drawer" aria-label="Detalhe do anúncio">
    <div className="naa-drawer-head">
      <div><small>{PLATFORM_LABEL[row.platform]||row.platform} · anúncio {row.external_listing_id}{row.variation_name?' · '+row.variation_name:''}</small>
        <h3>{row.title}</h3>{row.sku?<small>SKU {row.sku}</small>:null}</div>
      <div className="naa-drawer-actions">
        {row.sku?<button type="button" onClick={()=>navigator.clipboard?.writeText(row.sku)}>Copiar SKU</button>:null}
        {url?<a href={url} target="_blank" rel="noreferrer">Abrir no site</a>:null}
        <button type="button" onClick={onClose} aria-label="Fechar">Fechar ✕</button>
      </div>
    </div>
    {ownVar&&parent?<button type="button" className="naa-back" onClick={()=>onPick(parent)}>← Voltar ao anúncio</button>:null}
    <div className={'naa-todo tone-'+a.tone}><b>O QUE FAZER</b><strong>{a.label}</strong><p>{a.reason}</p></div>
    <div className="naa-kpis">
      <div><small>Vendas na janela</small><b>{num(row.units_cur)} un</b><span>{pct(row.delta_pct)} vs base</span></div>
      <div><small>Faturamento</small><b>{money(row.revenue_cur)}</b><span>base: {money(row.revenue_base)}</span></div>
      <div><small>Visitas</small><b>{num(row.visitors)}</b><span>{shopee?'do anúncio':'sem dado'}</span></div>
      <div><small>Conversão</small><b>{row.conv_pct==null?'—':String(row.conv_pct).replace('.',',')+'%'}</b><span>loja: {data.store_conv_pct==null?'—':String(data.store_conv_pct).replace('.',',')+'%'}</span></div>
    </div>
    <p className="naa-facts"><span>Criado em <b>{row.created_on?dmy(row.created_on):'não informado'}</b></span>
      <span>Melhor mês <b>{best?monthLabel(best.month)+' · '+num(best.units)+' un.'+(best.ongoing?' (em andamento)':''):'—'}</b></span></p>
    <section><h4>Vendas por semana (13 semanas)</h4><Bars weekly={row.weekly}/></section>
    {ownVar?<section><h4>Histórico mês a mês desta variação</h4><VariationOwnMonths row={row} months={vmonths}/>
      <p className="naa-muted">Só as vendas desta variação. O anúncio inteiro aparece ao fechar e abrir o anúncio na lista.</p></section>
    :<section><h4>Histórico mês a mês</h4>
      {sm?<div className="naa-months"><table><tbody><MonthsPanelRow listingId={row.listing_id} data={sm} colSpan={1} pageSize={6}/></tbody></table></div>:<p className="naa-muted">Carregando histórico…</p>}
      <p className="naa-muted">O histórico é do anúncio inteiro (todas as variações somadas). Clique num mês para ver os dias.</p></section>}
    {shopee&&row.impressions!=null?<section><h4>Funil do anúncio (último relatório)</h4>
      <p className="naa-funnel"><span>Impressões <b>{num(row.impressions)}</b></span><span>Visitas <b>{num(row.visitors)}</b></span><span>Conversão <b>{row.conv_pct==null?'—':String(row.conv_pct).replace('.',',')+'%'}</b></span></p></section>:null}
    {ml?<section><h4>Visitas e conversão por relatório (Mercado Livre)</h4><MlFunnel state={mlf}/></section>:null}
    {shopee?<VariationsPanel row={row} data={data} onPick={onPick}/>:null}
    <section><h4>O que conferir antes de mexer</h4>
      <ol className="naa-check"><li>Preço: comparar com os concorrentes que mais vendem.</li><li>Foto principal e título: começam pela palavra que o cliente busca?</li><li>Frete e prazo.</li><li>Estoque da variação.</li></ol></section>
    <p className="naa-muted">Visitas, impressões e conversão são do anúncio inteiro (a Shopee não separa por variação). As vendas são por variação.
      Financeiro, Ads e pós-venda: abra a ficha completa em “Lista de anúncios”.</p>
  </aside>;
}

export default function CommerceAdsActions({focus=null}={}){
  // focus (vem do card Atenção do painel): {platform,listing_id,days,all}. Abre direto o anúncio, ou só filtra a plataforma.
  const [days,setDays]=useState([30,60,90].includes(Number(focus?.days))?Number(focus.days):30),[platform,setPlatform]=useState(focus?.platform||'TODAS'),[chip,setChip]=useState(focus?.all?'TODOS':'ACAO');
  const [search,setSearch]=useState(''),[sort,setSort]=useState('lost'),[grouped,setGrouped]=useState(false),[level,setLevel]=useState('ANUNCIO');
  const [limit,setLimit]=useState(PAGE),[sel,setSel]=useState(null),[open,setOpen]=useState({});
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[retry,setRetry]=useState(0);
  useEffect(()=>{
    const c=new AbortController();setLoading(true);setError('');
    fetchCommercialManager('/api/admin/commerce/ads-actions?days='+days,{signal:c.signal})
      .then(x=>{if(!c.signal.aborted)setData(x);}).catch(e=>{if(!c.signal.aborted)setError(e.message||'Falha ao carregar.');})
      .finally(()=>{if(!c.signal.aborted)setLoading(false);});
    return ()=>c.abort();
  },[days,retry]);
  useEffect(()=>{setLimit(PAGE);setSel(null);},[days,platform,chip,search,sort,grouped,level]);
  // Depois de carregar, seleciona o anúncio pedido pelo card (a lista pode não mostrá-lo no filtro atual; o painel lateral abre mesmo assim).
  useEffect(()=>{
    if(!focus||focus.all||!data||String(data?.window?.days??days)!==String(days))return;
    const r=(data.listings||[]).find(x=>x.platform===focus.platform&&String(x.listing_id)===String(focus.listing_id));
    if(r)setSel(r);
  },[focus,data]);
  const byAd=level==='ANUNCIO',store=data?.store_conv_pct;
  // Dois índices separados: "Anúncios" usa o total do anúncio (bate com o Dashboard); "Variações" usa uma linha por variação.
  const rows=useMemo(()=>byAd?(data?.listings||[]):(data?.rows||[]).filter(r=>r.variation_name!=null),[data,byAd]);
  const scoped=useMemo(()=>filterRows(rows,{chip:'TODOS',platform,search}),[rows,platform,search]);
  const changed=useMemo(()=>changedSet(data?.changes),[data]);
  const updChip=showUpdateChip(data?.changes,byAd);
  const counts=useMemo(()=>chipCounts(scoped,changed),[scoped,changed]);
  const list=useMemo(()=>sortRows(filterRows(scoped,{chip,changed}),sort),[scoped,chip,sort,changed]);
  // Se o chip some (marcado como visto, ou trocou para Variações), a lista volta para "Precisa de ação".
  useEffect(()=>{if(chip==='ATUALIZ'&&!updChip)setChip('ACAO');},[updChip,chip]);
  const [seenBusy,setSeenBusy]=useState(false);
  const markSeen=()=>{setSeenBusy(true);fetchCommercialManager('/api/admin/commerce/ads-actions/changes-seen',{method:'POST',body:'{}'}).then(()=>setRetry(n=>n+1)).catch(()=>{}).finally(()=>setSeenBusy(false));};
  const view=useMemo(()=>grouped&&!byAd?sortRows(groupByListing(list),sort):list,[grouped,byAd,list,sort]);
  const sum=useMemo(()=>summarize(scoped),[scoped]);
  const lostBy=useMemo(()=>{const o={};for(const r of scoped)if(r.group==='PAROU'||r.group==='QUEDA')o[r.group]=(o[r.group]||0)+(Number(r.lost_revenue)||0);return o;},[scoped]);
  const warn=windowWarning(data?.window);
  const platforms=Object.keys(data?.per_platform||{});
  const exportCsv=()=>{const b=new Blob(['﻿'+toCsv(list,store)],{type:'text/csv;charset=utf-8'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download='anuncios-o-que-fazer.csv';a.click();URL.revokeObjectURL(u);};
  const pick=r=>setSel(sel===r?null:r);
  const line=(r,child)=>{const a=actionFor(r,store);
    return <li key={(r.platform)+r.external_listing_id+(r.variation_id||r.variation_name||'')} className={'naa-row sev-'+a.tone+(sel===r?' is-sel':'')+(child?' is-child':'')}>
      <button type="button" className="naa-line" onClick={()=>pick(r)} aria-pressed={sel===r}>
        <span className="naa-ad"><b>{r.title}</b><small><i className={'naa-plat plat-'+String(r.platform).toLowerCase()}>{PLATFORM_LABEL[r.platform]||r.platform}</i>{(r.variation_name?' · '+r.variation_name:'')+(r.n_variations>1?' · '+r.n_variations+' variações':'')+(r.sku?' · '+r.sku:'')}</small></span>
        <span className="naa-sales"><Spark weekly={r.weekly} tone={a.tone}/><b>{num(r.units_cur)} un</b>{(()=>{const c=byAd?data?.changes?.by_listing?.[r.platform+'|'+r.listing_id]:null;return c?<i className={'naa-arrow '+(c.delta>=0?'is-up':'is-down')} title={'Na importação anterior: '+num(c.units_prev)+' un'+(KIND_TXT[c.kind]?' · '+KIND_TXT[c.kind]:'')} data-testid="change-mark">{c.delta>=0?'▲':'▼'}{num(Math.abs(c.delta))}</i>:null;})()}</span>
        <span><em className={'naa-delta tone-'+a.tone}>{r.group==='PAROU'?'Parou':pct(r.delta_pct)}</em></span>
        <span>{money(r.revenue_cur)}</span>
        <span className="naa-funnel-cell"><small>{r.visitors==null?'—':num(r.visitors)+' visitas'}</small> <b>{r.conv_pct==null?'':String(r.conv_pct).replace('.',',')+'%'}</b></span>
        <span className="naa-act"><em className={'naa-badge tone-'+a.tone}>{a.label}</em><small>{a.reason}</small></span>
      </button></li>;};
  return <div className={'naa-root'+(sel?' has-drawer':'')}>
    <div className="naa-main">
      <ScreenBar periodText={data?'Janela '+dmy(data.window?.start)+' a '+dmy(data.window?.end)+' · base: '+dmy(data.window?.base_start)+' a '+dmy(data.window?.base_end):''}
        importedText={data?.window?.end?'Dados até '+dmy(data.window.end):''}
        controls={[{label:'Período',value:days,options:DAYS.map(d=>[d,'Últimos '+d+' dias']),onChange:setDays}]}
        info={data?<><p>Janela {dmy(data.window?.start)} a {dmy(data.window?.end)} comparada com a média por dia de {dmy(data.window?.base_start)} a {dmy(data.window?.base_end)}.</p>
          <p>{byAd?'Cada linha é um anúncio inteiro (mesma conta do Dashboard). Ao abrir, você vê as variações.':'Cada linha é uma variação da Shopee. Mercado Livre e Amazon não têm variação nas vendas: veja em Anúncios.'}</p>
          {data?.changes?.since?<p>Setas e a frase "desde a importação" comparam esta janela com a foto da importação de {dmyHm(data.changes.since.import_at)}. Só aparecem mudanças de pelo menos {CHANGE_MIN_UNITS} un e {Math.round(CHANGE_MIN_PCT*100)}% do valor anterior; as setas valem no nível Anúncios.</p>:null}
          {warn?<p className="naa-warn">{warn}</p>:null}</>:null} infoWarn={Boolean(warn)}
        platform={platform} onPlatform={setPlatform}
        tools={(
        <div className="naa-filters">
          <div className="naa-seg" role="group" aria-label="Nível">{[['ANUNCIO','Anúncios'],['VARIACAO','Variações']].map(([k,l])=><button key={k} type="button" className={k===level?'is-on':''} onClick={()=>{setLevel(k);setChip('ACAO');}}>{l}</button>)}</div>
          <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar nome, SKU ou código do anúncio" aria-label="Buscar"/>
          <label>Ordenar por <select value={sort} onChange={e=>setSort(e.target.value)}>{SORTS.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
          {byAd?null:<label className="naa-check-lbl"><input type="checkbox" checked={grouped} onChange={e=>setGrouped(e.target.checked)}/> Agrupar por anúncio</label>}
          <button type="button" onClick={exportCsv} disabled={!list.length}>Exportar CSV</button>
        </div>
        )}/>

      {data?.changes?<p className={'naa-changes'+(data.changes.since?'':' is-first')} data-testid="changes-line">{data.changes.since
        ?<>Desde a importação de <b>{dmyHm(data.changes.since.import_at||data.changes.since.taken_at)}</b>: {changesLine(data.changes.summary)||'sem mudança relevante nos anúncios.'}</>
        :'A comparação com a importação anterior começa na próxima importação.'}</p>:null}
      {error?<div className="naa-error" role="alert">{error} <button type="button" onClick={()=>setRetry(n=>n+1)}>Tentar de novo</button></div>:null}
      {loading&&!data?<p className="naa-muted">Carregando…</p>:null}
      {data?<>
        <div className="naa-strip">
          <div className="naa-strip-main"><small>Dinheiro em jogo</small><b>{money(sum.lost)}</b>
            <span>a menos que a base, em {byAd?num(sum.acao)+' anúncios':num(sum.acao)+' variações ('+num(sum.listings)+' anúncios)'} que pedem ação</span></div>
          <dl className="naa-strip-split">{[['PAROU','Parou'],['QUEDA','Em queda']].map(([k,l])=><div key={k} data-chip={k}><dt>{l}</dt><dd>{money(lostBy[k]||0)}</dd><small>{num(counts[k])} {byAd?'anúncios':'variações'}</small></div>)}</dl>
        </div>
        <div className="naa-chips" role="group" aria-label="Situação">{[...(updChip?[['ATUALIZ','Atualização']]:[]),...CHIPS].map(([k,l])=><button key={k} type="button" data-chip={k} className={k===chip?'is-on':''} onClick={()=>setChip(k)}>{l} <b>{num(counts[k])}</b></button>)}</div>
        {chip==='ATUALIZ'&&<p className="naa-update" data-testid="update-bar">Anúncios que mudaram na última importação de vendas. <button type="button" onClick={markSeen} disabled={seenBusy}>Marcar como visto</button></p>}
        <ul className="naa-table">
          <li className="naa-head"><span>Anúncio · variação</span><span>Vendas ({days} dias)</span><span>vs base</span><span>Faturamento</span><span>Visitas · conversão</span><span>O que fazer</span></li>
          {view.slice(0,limit).map(r=>grouped?<React.Fragment key={r.platform+r.external_listing_id}>
              {line({...r,variation_name:r.children.length>1?r.children.length+' variações':r.children[0]?.variation_name,sku:r.children.length>1?null:r.children[0]?.sku,weekly:null,delta_pct:null},false)}
              <li className="naa-expand"><button type="button" onClick={()=>setOpen({...open,[r.platform+r.external_listing_id]:!open[r.platform+r.external_listing_id]})}>{open[r.platform+r.external_listing_id]?'Esconder variações':'Ver variações'}</button></li>
              {open[r.platform+r.external_listing_id]?r.children.map(c=>line(c,true)):null}
            </React.Fragment>:line(r,false))}
          {!view.length&&!loading?<li className="naa-empty">Nada nesta situação com os filtros atuais.</li>:null}
        </ul>
        <div className="naa-foot"><span>Mostrando {Math.min(limit,view.length)} de {view.length}. Visitas e conversão são do anúncio (a Shopee não separa por variação).</span>
          {limit<view.length?<button type="button" onClick={()=>setLimit(n=>n+PAGE)}>Carregar mais {PAGE}</button>:null}</div>
      </>:null}
    </div>
    {sel&&data?<Drawer key={sel.platform+sel.external_listing_id+(sel.variation_id||sel.variation_name||'')} row={sel} data={data} onClose={()=>setSel(null)} onPick={setSel}/>:null}
  </div>;
}
