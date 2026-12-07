import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../src/ga/commerce-dark.css';
import CommerceMarketIntelligence from '../../src/ga/commerce-market-intelligence.jsx';
import CommerceImportStatus from '../../src/ga/commerce-import-status.jsx';
function Harness(){const [view,setView]=useState('market');return view==='market'?<CommerceMarketIntelligence onOpenImports={()=>setView('imports')}/>:<CommerceImportStatus initialTab="market" onOpenMarket={()=>setView('market')}/>;}
createRoot(document.getElementById('root')).render(<Harness/>);
