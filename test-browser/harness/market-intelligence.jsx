import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import CommerceMarketIntelligence from '../../src/ga/commerce-market-intelligence.jsx';
import CommerceImportHistory from '../../src/ga/commerce-import-history.jsx';
function Harness(){const [view,setView]=useState('market');return view==='market'?<CommerceMarketIntelligence onOpenImports={()=>setView('imports')}/>:<CommerceImportHistory initialTab="market" onOpenMarket={()=>setView('market')}/>;}
createRoot(document.getElementById('root')).render(<Harness/>);
