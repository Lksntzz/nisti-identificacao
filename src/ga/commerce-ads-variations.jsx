import React,{useEffect,useState} from 'react';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import {monthLabel} from './commerce-sales-breakdown-helpers.js';
import {maskMoney} from './commerce-privacy.js';
import {actionFor,variationRows} from './commerce-ads-actions-logic.js';

const num=v=>v==null?'—':Number(v).toLocaleString('pt-BR',{maximumFractionDigits:0});
const money=v=>maskMoney(v==null?'—':Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0}));
const pct=v=>v==null?'—':(v>0?'+':'')+Number(v).toLocaleString('pt-BR',{maximumFractionDigits:0})+'%';
const dmy=v=>{const m=/^\d{4}-(\d{2})-(\d{2})/.exec(String(v||''));return m?m[2]+'/'+m[1]:'—';};
const MAX_MONTHS=12;

// Vendas mês a mês de cada variação do anúncio (Shopee). Só abre a consulta quando a gaveta é de um anúncio com variações.
export function useVariationMonths(ext,enabled){
  const [st,setSt]=useState({id:null,data:null,error:false});
  useEffect(()=>{
    if(!enabled)return undefined;
    const c=new AbortController();
    fetchCommercialManager('/api/admin/commerce/ads-actions/variation-months?id='+encodeURIComponent(ext),{signal:c.signal})
      .then(d=>{if(!c.signal.aborted)setSt({id:ext,data:d,error:false});})
      .catch(()=>{if(!c.signal.aborted)setSt({id:ext,data:null,error:true});});
    return ()=>c.abort();
  },[ext,enabled]);
  return st.id===ext?st:{id:ext,data:null,error:false};
}

// Lista de variações do anúncio: clicar abre a página daquela variação (onPick). Sem tabelas de dados misturados.
export function VariationsPanel({row,data,onPick}){
  const sib=variationRows(data,row);
  if(sib.length<2)return null;
  const mine=s=>row.variation_name!=null&&s.variation_id===row.variation_id&&s.variation_name===row.variation_name;
  return <section><h4>Variações deste anúncio</h4>
    <ul className="naa-varlist">
      {sib.map((s,i)=>{const a=actionFor(s,data.store_conv_pct);
        return <li key={i}><button type="button" className={mine(s)?'is-self':''} aria-current={mine(s)?'true':undefined} onClick={()=>onPick(s)}>
          <span className="naa-var-name"><b>{s.variation_name||'—'}</b>{s.sku?<small>{s.sku}</small>:null}</span>
          <span className="naa-var-num">{num(s.units_cur)} un<small>{s.group==='PAROU'?'Parou':pct(s.delta_pct)}</small></span>
          <em className={'naa-badge tone-'+a.tone}>{a.label}</em></button></li>;})}
    </ul>
    <p className="naa-muted">Clique numa variação para ver os dados só dela. Visitas e conversão são do anúncio inteiro.</p></section>;
}

// Gaveta de UMA variação: histórico mês a mês dela mesma (não do anúncio inteiro).
export function VariationOwnMonths({row,months}){
  const mine=months.data?.variations?.[row.variation_id];
  const listing=Array.isArray(months.data?.listing)?months.data.listing:[];
  if(months.error)return <p className="naa-muted">Não consegui carregar o histórico desta variação.</p>;
  if(!months.data)return <p className="naa-muted">Carregando histórico…</p>;
  if(!row.variation_id)return <p className="naa-muted">Esta linha é o que sobrou do anúncio sem variação identificada; veja o mês a mês no anúncio inteiro.</p>;
  if(!Array.isArray(mine)||!mine.length)return <p className="naa-muted">Esta variação não tem vendas por mês no histórico.</p>;
  return <div className="naa-months"><table className="naa-mini"><thead><tr><th>Mês</th><th>Unidades</th><th>Faturamento</th><th>% do anúncio</th></tr></thead><tbody>
    {mine.slice(-MAX_MONTHS).map(m=>{const t=Number(listing.find(x=>x.month===m.month)?.units||0);
      return <tr key={m.month}><td>{monthLabel(m.month)}</td><td>{num(m.units)}</td><td>{money(m.revenue)}</td><td>{t>0?Math.round(m.units/t*100)+'%':'—'}</td></tr>;})}
  </tbody></table></div>;
}
