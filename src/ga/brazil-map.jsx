// Mapa do Brasil pintado por vendas ÷ nascimentos (por mil), com nascimentos e vendas de cada região. Contornos: ver brazil-map-data.js.
import {useMemo,useState} from 'react';
import {BRAZIL_MAP} from './brazil-map-data.js';
import {BR_UFS,regionSummary,shadeBins} from './commerce-market-intelligence-logic.js';

const BINS=5;
export default function BrazilMap({rows,selected,onSelect,show,mil}){
  const [mode,setMode]=useState('region');
  const [hover,setHover]=useState(null);
  const regions=useMemo(()=>regionSummary(rows),[rows]);
  const byCode=useMemo(()=>new Map((rows||[]).map(r=>[String(r.code),r])),[rows]);
  const regionOf=useMemo(()=>new Map(BR_UFS.map(u=>[u.sigla,u])),[]);
  const items=BRAZIL_MAP.locations.map(l=>{
    const u=regionOf.get(l.id),row=byCode.get(u?.code),reg=regions.find(g=>g.id===u?.region);
    const src=mode==='region'?reg:row;
    const low=mode==='uf'&&row?.low===true;
    return {id:l.id,path:l.path,code:u?.code,name:mode==='region'?reg?.name:row?.name||l.name,uf:row?.name||l.name,births:src?.births??src?.value??null,units:src?.units??null,index:low?null:(src?.index??null),low};
  });
  const bins=shadeBins(items.map(i=>i.index),BINS);
  const vals=items.map(i=>i.index).filter(v=>v!==null);
  const lo=vals.length?Math.min(...vals):null,hi=vals.length?Math.max(...vals):null;
  const binOf=new Map(items.map((i,k)=>[i.id,bins[k]]));
  const info=hover?items.find(i=>i.id===hover):null;
  const regionBin=new Map(regions.map((g,k)=>[g.id,shadeBins(regions.map(x=>x.index),BINS)[k]]));
  return <div className="gm-map" data-testid="gm-map">
    <div className="gm-map-tools" role="group" aria-label="Como pintar o mapa">
      <button type="button" className={'ndb-btn'+(mode==='region'?' is-on':'')} aria-pressed={mode==='region'} onClick={()=>setMode('region')}>Por região</button>
      <button type="button" className={'ndb-btn'+(mode==='uf'?' is-on':'')} aria-pressed={mode==='uf'} onClick={()=>setMode('uf')}>Por estado</button>
    </div>
    <div className="gm-map-grid">
      <div>
        <svg className="gm-map-svg" viewBox={BRAZIL_MAP.viewBox} role="img" aria-label="Mapa do Brasil pintado por vendas por mil nascimentos">
          <defs><pattern id="gm-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" className="gm-hatch-bg"/><line x1="0" y1="0" x2="0" y2="6" className="gm-hatch-line"/></pattern></defs>
          {items.map(i=>{const b=binOf.get(i.id);const cls='gm-map-uf '+(i.low?'gm-m-low':b===null||b===undefined?'gm-m-none':'gm-m'+b)+(selected===i.code?' is-selected':'');
            return <path key={i.id} d={i.path} className={cls} fill={i.low?'url(#gm-hatch)':undefined} tabIndex={0} role="button" aria-label={i.uf+(i.index===null?': sem comparação':': '+mil(i.index)+' vendas por mil nascimentos')} onMouseEnter={()=>setHover(i.id)} onMouseLeave={()=>setHover(null)} onFocus={()=>setHover(i.id)} onBlur={()=>setHover(null)} onClick={()=>i.code&&onSelect&&onSelect(i.code)} onKeyDown={e=>{if((e.key==='Enter'||e.key===' ')&&i.code&&onSelect){e.preventDefault();onSelect(i.code);}}}/>;})}
        </svg>
        <div className="gm-map-legend" aria-hidden="true"><span>{lo===null?'—':mil(lo)}</span>{Array.from({length:BINS},(_,k)=><i key={k} className={'gm-map-sw gm-m'+k}/>)}<span>{hi===null?'—':mil(hi)}</span><small>vendas por mil nascimentos</small></div>
        <div className="gm-map-legend" aria-hidden="true"><i className="gm-map-sw gm-m-low"/><small>base pequena (menos de 30 vendas): sem comparação</small></div>
      </div>
      <div className="gm-map-side">
        <p className="gm-sub" role="status" aria-live="polite">{info?<><b>{mode==='region'?info.name+' · '+info.uf:info.uf}</b>: {show(info.births)} nascimentos · {show(info.units)} vendas · {info.index===null?(info.low?'base pequena':'sem comparação'):mil(info.index)+' por mil'}</>:'Passe o mouse (ou toque) num estado. Clique para filtrar por ele.'}</p>
        <table className="ndb-table"><thead><tr><th>Região</th><th className="num">Nascimentos</th><th className="num">Vendas</th><th className="num">Por mil nasc.</th></tr></thead><tbody>{regions.map(g=><tr key={g.id}><td><i className={'gm-map-sw '+(regionBin.get(g.id)==null?'gm-m-none':'gm-m'+regionBin.get(g.id))}/> {g.name}</td><td className="num">{show(g.births)}</td><td className="num">{show(g.units)}</td><td className="num">{mil(g.index)}</td></tr>)}</tbody></table>
        <p className="gm-sub">Vendas só aparecem quando todos os estados da região têm estado identificado; senão ficam “—”, para não comparar venda parcial com nascimento completo.</p>
      </div>
    </div>
  </div>;
}
