import React from 'react';
import PlatformSelector from './commerce-platform-selector.jsx';
import {Dropdown} from './commerce-dropdown.jsx';
import './commerce-screen-bar.css';

// GA-026 — faixa padrão das telas do GA (a mesma do Dashboard): período em texto à esquerda, "dados até" e seletores à direita,
// e a barra de contas logo abaixo. O título da tela fica só no topo do sistema; aqui não há título.
export default function ScreenBar({periodText,importedText,controls=[],info=null,infoWarn=false,dataInfo=null,dataWarn=false,tools=null,platform,onPlatform,platforms,extra=null}){
  return <div className="nsb" data-testid="screen-bar">
    <div className="nsb-top">
      <p className="nsb-period">{periodText||''}{info&&<details className={'nsb-info'+(infoWarn?' is-warn':'')}><summary aria-label="Sobre esta tela">i</summary><div role="note">{info}</div></details>}</p>
      <div className="nsb-right">
        {importedText&&<small className="nsb-imported">{importedText}</small>}
        {extra}
        {dataInfo&&<details className={'nsb-info nsb-data'+(dataWarn?' is-warn':'')}><summary aria-label="Dados e fontes">i</summary><div role="note" className="nsb-data-pop">{dataInfo}</div></details>}
        {controls.map(c=><Dropdown key={c.label} label={c.label} value={c.value} options={c.options} onChange={c.onChange}/>)}
      </div>
    </div>
    {(platform!=null||tools)&&<div className="nsb-row">
      {platform!=null&&<PlatformSelector value={platform} onChange={onPlatform} options={platforms}/>}
      {tools}
    </div>}
  </div>;
}
