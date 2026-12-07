import React,{useCallback,useEffect,useRef,useState} from 'react';
import {fetchCommercialManager} from './commerce-manager-fetch.js';
import ScreenBar from './commerce-screen-bar.jsx';
import CommerceImportModal from './commerce-import-modal.jsx';
import CommerceImportHistory from './commerce-import-history.jsx';
import CommerceMarketImport from './commerce-market-import.jsx';
import {PLATFORM_ROWS,KIND_COLS,cellState,importTarget,indexCells,summarize,spDay} from './commerce-import-status-logic.js';
import './commerce-import-status.css';

const dm=day=>{const m=String(day||'').match(/^\d{4}-(\d{2})-(\d{2})/);return m?m[2]+'/'+m[1]:'—';};
const dmy=day=>{const m=String(day||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[3]+'/'+m[2]+'/'+m[1]:'—';};
const dmyHm=iso=>{
  const d=new Date(iso);
  return Number.isNaN(d.getTime())?'—':d.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).replace(',','');
};
const STATE_TXT={ok:'Em dia',warn:'Atenção: já faz alguns dias',late:'Atrasado',never:'Nunca importado',na:'Não existe para esta plataforma'};
const REF_TXT={sales:'Dados até',performance:'Período até',ads:'Período até',aftercare:'Período até',catalog:'Atualizado em'};

function Cell({cell,platform,kind,label,today,onImport}){
  const s=cellState(cell,platform,kind,today),target=importTarget(platform,kind);
  if(s.state==='na')return <td className="nis-cell is-na" data-state="na" title={STATE_TXT.na}><span aria-hidden="true">—</span></td>;
  const hasPeriod=cell?.period_start&&cell?.period_end;
  const tip=[STATE_TXT[s.state]+(s.age!=null?' · '+REF_TXT[kind]+' '+dmy(s.ref)+(s.age>0?' ('+s.age+' dia'+(s.age>1?'s':'')+' atrás)':''):''),
    hasPeriod?'Período '+dmy(cell.period_start)+' a '+dmy(cell.period_end):'',
    cell?.count?cell.count+' importaç'+(cell.count>1?'ões':'ão'):'',
    s.pending?s.pending+' pendente'+(s.pending>1?'s':'')+' (não aplicada'+(s.pending>1?'s':'')+')':''].filter(Boolean).join('\n');
  return <td className={'nis-cell is-'+s.state} data-state={s.state} title={tip}>
    <span className="nis-dot" aria-hidden="true"/>
    <span className="nis-main">{s.state==='never'?'Nunca':dm(s.ref)}</span>
    {cell?.last_at&&<small className="nis-when">importado {dmyHm(cell.last_at)}</small>}
    {s.pending>0&&<small className="nis-pending">{s.pending} pendente{s.pending>1?'s':''}</small>}
    {target&&<button type="button" className="nis-import" onClick={ev=>onImport(target,ev.currentTarget)}
      aria-label={'Importar '+label+' · '+KIND_COLS.find(([k])=>k===kind)[1]}>Importar</button>}
  </td>;
}

export default function CommerceImportStatus({initialTab='sales',onOpenMarket}){
  const [tab,setTab]=useState(initialTab);
  return <div className="nis-workspace"><nav className="nis-type-tabs" aria-label="Tipos de importação"><button type="button" className={tab==='sales'?'is-active':''} aria-pressed={tab==='sales'} onClick={()=>setTab('sales')}>Relatórios de vendas</button><button type="button" className={tab==='market'?'is-active':''} aria-pressed={tab==='market'} onClick={()=>setTab('market')}>Indicadores de mercado</button></nav>{tab==='market'?<CommerceMarketImport onOpenMarket={onOpenMarket}/>:<MarketplaceImportStatus/>}</div>;
}

function MarketplaceImportStatus(){
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [rev,setRev]=useState(0),[target,setTarget]=useState(null);
  const focusRef=useRef(null);
  const today=spDay(new Date().toISOString());
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError('');
    fetchCommercialManager('/api/admin/commerce/imports/status',{signal:controller.signal})
      .then(setData).catch(e=>{if(!controller.signal.aborted)setError(e.message||'Não foi possível carregar o quadro.');})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[rev]);
  const reload=useCallback(()=>setRev(v=>v+1),[]);
  const cells=indexCells(data),sum=summarize(data,today);
  function openImport(t,button){focusRef.current=button;setTarget(t);}
  return <section className="nis-root" aria-label="Importações">
    <ScreenBar periodText="" importedText={sum.last?'Última importação '+dmyHm(sum.last):''}
      dataInfo={data?<>{sum.late?sum.late+' atrasada'+(sum.late>1?'s':'')+'. ':''}{sum.warn?sum.warn+' pedem atenção. ':''}{sum.never?sum.never+' nunca importada'+(sum.never>1?'s':'')+'.':''}{!sum.late&&!sum.warn&&!sum.never?'Tudo em dia.':''}</>:null}
      dataWarn={Boolean(sum.late||sum.never)}
      info={<>Cada célula mostra a última importação de um tipo de arquivo em uma plataforma. A data grande é até quando os dados vão: em <b>Vendas</b>, o último dia com pedidos; em <b>Desempenho</b>, <b>Shopee Ads</b> e <b>Pós-venda</b>, o fim do período que você digitou ao importar; em <b>Catálogo</b>, a última atualização dos anúncios (um catálogo parado não quer dizer erro). A cor mostra a idade: verde em dia, amarelo atenção, vermelho atrasado. Passe o mouse na célula para ver o período e quantas importações existem. "—" é um tipo que a plataforma não tem no sistema. Vendas da Amazon vêm do relatório de pedidos do Bling.</>}
      tools={<button type="button" className="nis-refresh" onClick={reload} disabled={loading}>{loading?'Atualizando…':'Atualizar'}</button>}/>
    {error&&<p className="nis-error" role="alert">O quadro não está disponível agora: {error} O histórico de vendas abaixo continua funcionando.</p>}
    <div className="nis-card"><div className="nis-scroll"><table className="nis-table" data-testid="import-matrix">
      <thead><tr><th scope="col">Plataforma</th>{KIND_COLS.map(([k,l])=><th scope="col" key={k}>{l}</th>)}</tr></thead>
      <tbody>{PLATFORM_ROWS.map(([platform,label])=><tr key={platform}><th scope="row">{label}</th>
        {KIND_COLS.map(([kind])=><Cell key={kind} cell={cells.get(platform+'|'+kind)} platform={platform} kind={kind} label={label} today={today} onImport={openImport}/>)}</tr>)}</tbody>
    </table></div></div>
    <h3 className="nis-history-title">Histórico de vendas</h3>
    <CommerceImportHistory key={rev}/>
    {target&&<CommerceImportModal mode={target.mode} platform={target.platform} returnFocusRef={focusRef}
      onClose={()=>{setTarget(null);reload();}} onChooseAnother={()=>{setTarget(null);reload();}}
      onSalesChanged={reload} onCatalogChanged={reload}/>}
  </section>;
}
