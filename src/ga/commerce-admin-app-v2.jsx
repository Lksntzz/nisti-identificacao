import { requestFreshData } from './commerce-manager-fetch.js';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import '../app.css';
import './commerce-admin.css';
import LOGO from '../assets/logo.png';
import CommerceCommercialPanel from './commerce-commercial-panel.jsx';
import CommerceProductsView from './commerce-products-view.jsx';
import CommerceDashboard from './commerce-dashboard.jsx';
import CommerceImportStatus from './commerce-import-status.jsx';
import CommerceMarketIntelligence from './commerce-market-intelligence.jsx';
import CommerceDataQuality from './commerce-data-quality.jsx';
import CommerceStrategicView from './commerce-strategic-view.jsx';
import CommerceStrategicNew from './commerce-strategic-new.jsx';
import {isNewLayout} from './commerce-strategic-headline-logic.js';
import CommerceDecisionCenter from './commerce-decision-center.jsx';
import CommerceAbcEvolution from './commerce-abc-evolution.jsx';
import CommerceProblems from './commerce-problems.jsx';
import CommerceAdsActions from './commerce-ads-actions.jsx';
import { fetchCommercialManager } from './commerce-manager-fetch.js';
import { usePrivacy, setPrivate } from './commerce-privacy.js';
import { useDark, setDark, applyTheme } from './commerce-theme.js';
import '../nisti-motion.css';
import '../nisti-motion.js';
import './commerce-dark.css';

const IS_GA = typeof window !== 'undefined' && (window.location.hostname === 'ga.sistemanistiid.online' || (import.meta.env.DEV && window.location.pathname === '/ga-preview'));
const LOGOUT_ACTION = IS_GA ? '/ga-logout' : '/admin-logout';
if (IS_GA && typeof document !== 'undefined') document.title = 'GA - Gestor de Anúncio';

const NAV_ITEMS = Object.freeze([
  { id: 'dashboard', label: 'Resumo de vendas', icon: 'chart' },
  { id: 'strategic', label: 'Vendas: subiu ou caiu?', icon: 'trend' },
  { id: 'decisions', label: 'Prioridades por conta', icon: 'checklist' },
  { id: 'abcEvolution', label: 'Curva ABC por produto', icon: 'bars' },
  { id: 'adsActions', label: 'Diagnóstico de anúncios', icon: 'target' },
  { id: 'catalog', label: 'Ficha dos anúncios', icon: 'grid' },
  { id: 'planning', label: 'Produtos (cadastro)', icon: 'package' },
  { id: 'imports', label: 'Importações', icon: 'upload' },
  { id: 'quality', label: 'Qualidade dos dados', icon: 'shield' },
  { id: 'marketIntelligence', label: 'Inteligência de Mercado', icon: 'market' }
]);

const COMMERCIAL_SUBITEMS = Object.freeze([
  { id: 'categories', label: 'Vendas por categoria', icon: 'tag' },
  { id: 'why', label: 'Anúncios com problema', icon: 'alert', view: 'why' }
]);

// Grupos do menu e frase de cada tela (aparece embaixo do título e ao passar o mouse). 'categories' é a visão de categorias da Ficha dos anúncios.
const MENU_GROUPS = Object.freeze([
  { title: 'VENDAS', ids: ['dashboard', 'categories', 'marketIntelligence'] },
  { title: 'AÇÃO', ids: ['adsActions', 'decisions'] },
  { title: 'CATÁLOGO', ids: ['catalog', 'planning'] },
  { title: 'DADOS', ids: ['imports', 'quality'] }
]);
const VIEW_HINTS = Object.freeze({
  dashboard: 'Totais, gráficos, curva ABC e anúncios em alta.',
  marketIntelligence: 'Público potencial, indicadores externos e alcance comercial.',
  categories: 'Vendas por coleção e categoria, mês a mês.',
  abcEvolution: 'Como cada produto (SKU) sobe ou desce na curva ABC.',
  adsActions: 'Cada anúncio e variação, com o que fazer e o histórico de vendas.',
  decisions: 'Onde está o maior impacto em unidades, por conta.',
  catalog: 'Preço, finanças, Ads e pós-venda de cada anúncio.',
  planning: 'Produtos mestre e SKUs.',
  imports: 'Relatórios de vendas e bases de indicadores de mercado.',
  quality: 'Lacunas e inconsistências nos dados.'
});

// Telas que a nova "Anúncios: o que fazer" substituiu: saem do menu, mas o código e os atalhos (ex.: cartões do Resumo) continuam.
const HIDDEN_FROM_MENU = Object.freeze(['strategic', 'why', 'abcEvolution']);

const VIEW_TITLES = Object.freeze({
  dashboard: 'Resumo de vendas',
  marketIntelligence: 'Inteligência de Mercado',
  strategic: 'Vendas: subiu ou caiu?',
  decisions: 'Prioridades por conta',
  abcEvolution: 'Curva ABC por produto',
  adsActions: 'Diagnóstico de anúncios',
  catalog: 'Ficha dos anúncios',
  planning: 'Produtos (cadastro)',
  sales: 'Ficha dos anúncios',
  imports: 'Importações',
  quality: 'Qualidade dos dados',
  why: 'Anúncios com problema'
});

function SidebarIcon({ name }) {
  const props = {
    viewBox: '0 0 24 24',
    width: 18,
    height: 18,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round'
  };

  if (name === 'package') {
    return (
      <svg {...props}>
        <path d="m16.5 9.4-9-5.19" />
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
        <polyline points="3.29 7 12 12 20.71 7" />
        <line x1="12" x2="12" y1="22" y2="12" />
      </svg>
    );
  }

  if (name === 'chart') {
    return (
      <svg {...props}>
        <path d="M3 3v18h18" />
        <path d="m7 16 4-5 3 3 5-7" />
      </svg>
    );
  }

  if (name === 'upload') {
    return (
      <svg {...props}>
        <path d="M12 3v12" />
        <path d="m7 8 5-5 5 5" />
        <path d="M5 21h14" />
        <path d="M5 17v4" />
        <path d="M19 17v4" />
      </svg>
    );
  }

  if (name === 'trend') {
    return (
      <svg {...props}>
        <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
        <polyline points="16 7 22 7 22 13" />
      </svg>
    );
  }

  if (name === 'checklist') {
    return (
      <svg {...props}>
        <polyline points="9 11 12 14 22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    );
  }

  if (name === 'market') {
    return <svg {...props}><circle cx="10" cy="10" r="6"/><path d="m14.5 14.5 5 5M7 10l2 2 4-4"/></svg>;
  }
  if (name === 'target') {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="4" />
        <line x1="12" x2="12" y1="1" y2="5" />
      </svg>
    );
  }

  if (name === 'bars') {
    return (
      <svg {...props}>
        <line x1="18" x2="18" y1="20" y2="10" />
        <line x1="12" x2="12" y1="20" y2="4" />
        <line x1="6" x2="6" y1="20" y2="14" />
      </svg>
    );
  }

  if (name === 'shield') {
    return (
      <svg {...props}>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <polyline points="9 12 11 14 15 10" />
      </svg>
    );
  }

  if (name === 'tag') {
    return (
      <svg {...props}>
        <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
        <line x1="7" x2="7.01" y1="7" y2="7" />
      </svg>
    );
  }

  if (name === 'cart') {
    return (
      <svg {...props}>
        <circle cx="9" cy="20" r="1.5" />
        <circle cx="18" cy="20" r="1.5" />
        <path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h8.1a2 2 0 0 0 2-1.5L21.5 8H6" />
      </svg>
    );
  }

  if (name === 'alert') {
    return (
      <svg {...props}>
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" x2="12" y1="9" y2="13" />
        <line x1="12" x2="12.01" y1="17" y2="17" />
      </svg>
    );
  }

  if (name === 'list') {
    return (
      <svg {...props}>
        <line x1="8" x2="21" y1="6" y2="6" />
        <line x1="8" x2="21" y1="12" y2="12" />
        <line x1="8" x2="21" y1="18" y2="18" />
        <line x1="3" x2="3.01" y1="6" y2="6" />
        <line x1="3" x2="3.01" y1="12" y2="12" />
        <line x1="3" x2="3.01" y1="18" y2="18" />
      </svg>
    );
  }

  return (
    <svg {...props}>
      <rect width="7" height="7" x="3" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="14" rx="1" />
      <rect width="7" height="7" x="3" y="14" rx="1" />
    </svg>
  );
}

function CommerceSidebar({ activeView, onViewChange, sidebarOpen, onCloseSidebar, commercialView, onCommercialView }) {
  return (
    <>
      {sidebarOpen && <div className="sidebar-mobile-backdrop" onClick={onCloseSidebar} />}
      <aside className={`admin-sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <div className="sidebar-brand">
            <img src={LOGO} alt="NISTI ID" className="sidebar-brand-logo" />
            <div className="sidebar-brand-text">
              <span className="sidebar-brand-title">{IS_GA ? 'GA' : 'NISTI ID'}</span>
              <span className="sidebar-brand-subtitle">{IS_GA ? 'GESTOR DE ANÚNCIO' : 'CATÁLOGO COMERCIAL'}</span>
            </div>
          </div>
        </div>

        {!IS_GA && <div className="sidebar-highlight-wrap">
          <a href="/admin" className="sidebar-highlight-btn">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 18-6-6 6-6" />
            </svg>
            <span>Voltar ao NISTI ID</span>
          </a>
        </div>}

        <nav className="sidebar-nav">
          {MENU_GROUPS.map(group => (
            <div className="sidebar-section" key={group.title}>
              <span className="sidebar-section-title">{group.title}</span>
              <ul className="sidebar-section-list">
                {group.ids.filter(id => !HIDDEN_FROM_MENU.includes(id)).map(id => {
                  const isCategories = id === 'categories';
                  const item = isCategories ? COMMERCIAL_SUBITEMS.find(sub => sub.id === 'categories') : NAV_ITEMS.find(entry => entry.id === id);
                  const isActive = isCategories
                    ? activeView === 'catalog' && commercialView === 'categories'
                    : activeView === id && (id !== 'catalog' || commercialView === 'ads');
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        title={VIEW_HINTS[id]}
                        className={`sidebar-nav-item ${isActive ? 'active' : ''}`}
                        onClick={() => {
                          if (isCategories) { onCommercialView('categories'); onViewChange('catalog'); onCloseSidebar(); return; }
                          if (id === 'catalog') onCommercialView('ads');
                          onViewChange(id);
                          onCloseSidebar();
                        }}
                      >
                        <SidebarIcon name={item.icon} />
                        <span className="sidebar-item-label">{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <form method="POST" action="/admin-logout" onSubmit={event => { if (IS_GA) event.currentTarget.action = LOGOUT_ACTION; }} className="nim-logout-form"><button type="submit" className="sidebar-logout-btn">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>Encerrar Sessão</span>
          </button></form>
        </div>
      </aside>
    </>
  );
}

// Estado real da conexão com o banco: consulta o endpoint /health (que faz uma leitura no Supabase).
// Verde = respondeu; vermelho = falhou; cinza = verificando. Reverifica a cada 60 s (só com a aba visível) e ao atualizar.
function useDatabaseStatus(revision) {
  const [status, setStatus] = useState({ state: 'checking', at: null, detail: '' });
  const check = useCallback(async signal => {
    setStatus(current => ({ ...current, state: 'checking' }));
    let detail = '';
    // Duas tentativas antes de ficar vermelho: uma falha momentânea (rede, Worker frio) não deve assustar.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const result = await fetchCommercialManager('/api/admin/commerce/health', { signal });
        if (signal?.aborted) return;
        if (result?.ok === true) { setStatus({ state: 'ok', at: new Date(), detail: '' }); return; }
        detail = result?.error || 'o banco não respondeu';
      } catch (error) {
        if (signal?.aborted) return;
        detail = error?.message || 'falha na consulta';
      }
      if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 2500));
      if (signal?.aborted) return;
    }
    setStatus({ state: 'error', at: new Date(), detail });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    check(controller.signal);
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') check(controller.signal);
    }, 60000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [check, revision]);
  return status;
}

function DatabaseStatus({ status }) {
  const label = status.state === 'ok' ? 'Conectado ao banco de dados'
    : status.state === 'error' ? 'Sem conexão com o banco de dados' : 'Verificando conexão…';
  const when = status.at ? ' · verificado às ' + status.at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <span className={'commerce-db-status is-' + status.state} role="status" title={label + when + (status.state === 'error' && status.detail ? ' · ' + status.detail : '')} aria-label={label}>
      <span className="commerce-live-dot" aria-hidden="true" />
      <span className="commerce-db-status-text">{status.state === 'ok' ? 'Conectado' : status.state === 'error' ? 'Sem conexão' : 'Verificando'}</span>
    </span>
  );
}

export default function CommerceAdminAppV2() {
  const privacy = usePrivacy();
  const dark = useDark();
  useEffect(() => { applyTheme(); return () => document.documentElement.classList.remove('ga-dark'); }, []);
  const [activeView, setActiveView] = useState('dashboard');
  const [importTab,setImportTab]=useState('sales');
  const [perfOpen, setPerfOpen] = useState(null);
  const [commercialView, setCommercialView] = useState('ads');
  useEffect(() => {
    const go = e => { if (NAV_ITEMS.some(item => item.id === e.detail)) setActiveView(e.detail); };
    window.addEventListener('ga:navigate', go);
    return () => window.removeEventListener('ga:navigate', go);
  }, []);
  const [problemsFilter, setProblemsFilter] = useState(null);
  const [adsFocus, setAdsFocus] = useState(null);
  const openPerformance = (tab, filter = null) => { setPerfOpen({ tab, filter, nonce: Date.now() }); setCommercialView('ads'); setActiveView('catalog'); };
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [salesRevision, setSalesRevision] = useState(0);

  const dbStatus = useDatabaseStatus(salesRevision);
  const activeItem = useMemo(
    () => NAV_ITEMS.find(item => item.id === activeView) || NAV_ITEMS[0],
    [activeView]
  );

  return (
    <div className="admin-layout-root commerce-admin-root">
      <CommerceSidebar
        activeView={activeView}
        onViewChange={v=>{if(v==='imports')setImportTab('sales');setActiveView(v);}}
        commercialView={commercialView}
        onCommercialView={setCommercialView}
        sidebarOpen={sidebarOpen}
        onCloseSidebar={() => setSidebarOpen(false)}
      />

      <div className="admin-main-wrapper">
        <header className="admin-topbar-header">
          <div className="topbar-left">
            <button
              type="button"
              className="hamburger-btn"
              onClick={() => setSidebarOpen(value => !value)}
              aria-label="Alternar menu lateral"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#334155" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
            <div className="admin-page-heading">
              <h1 className="admin-page-title">{IS_GA ? (activeView === 'catalog' && commercialView === 'categories' ? 'Vendas por categoria' : activeView === 'why' ? VIEW_TITLES.why : (VIEW_TITLES[activeItem.id] || activeItem.label)) : 'Catálogo Comercial'}</h1>
              {IS_GA && VIEW_HINTS[activeView === 'catalog' && commercialView === 'categories' ? 'categories' : activeView] && <p className="admin-page-hint">{VIEW_HINTS[activeView === 'catalog' && commercialView === 'categories' ? 'categories' : activeView]}</p>}
            </div>
          </div>

          <div className="topbar-right">
            {!IS_GA && <a href="/admin" className="topbar-logout-btn">
              <span>NISTI ID</span>
            </a>}
            <button
              type="button"
              className={'commerce-privacy-btn commerce-theme-btn' + (dark ? ' is-on' : '')}
              onClick={() => setDark(!dark)}
              aria-pressed={dark}
              aria-label={dark ? 'Voltar ao modo claro' : 'Ativar modo noturno'}
              title={dark ? 'Modo noturno ligado. Clique para voltar ao claro' : 'Ativar modo noturno'}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
              </svg>
              <span>{dark ? 'Modo noturno' : 'Modo claro'}</span>
            </button>
            <button
              type="button"
              className={'commerce-privacy-btn' + (privacy ? ' is-on' : '')}
              onClick={() => setPrivate(!privacy)}
              aria-pressed={privacy}
              aria-label={privacy ? 'Mostrar valores' : 'Ocultar valores'}
              title={privacy ? 'Valores ocultos. Clique para mostrar' : 'Ocultar valores em reais'}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {privacy
                  ? <><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-10-8-10-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22" /><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" /></>
                  : <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>}
              </svg>
              <span>{privacy ? 'Valores ocultos' : 'Ocultar valores'}</span>
            </button>
            <DatabaseStatus status={dbStatus} />
            <button
              type="button"
              className={'commerce-refresh-icon' + (dbStatus.state === 'checking' ? ' is-spinning' : '')}
              onClick={() => { requestFreshData(); setSalesRevision(value => value + 1); }}
              aria-label="Atualizar dados"
              title="Atualizar dados"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
            </button>
            {!IS_GA && <form method="POST" action="/admin-logout" className="nim-logout-form"><button type="submit" className="topbar-logout-btn">
              <span>Sair</span>
            </button></form>}
          </div>
        </header>

        <main className="admin-page-content commerce-admin-page-content">
          <div key={activeView + ':' + salesRevision} className="commerce-admin-view-transition">
            {(activeView === 'catalog' || activeView === 'sales') && <CommerceCommercialPanel perfOpen={perfOpen} view={activeView === 'catalog' ? commercialView : 'ads'} />}
            {activeView === 'planning' && <CommerceProductsView />}
            {activeView === 'dashboard' && <CommerceDashboard onOpenAd={(f) => { setAdsFocus({ ...f, nonce: Date.now() }); setActiveView('adsActions'); }} onOpenQuality={() => setActiveView('quality')} onOpenTab={openPerformance} onOpenProblems={(f) => { setProblemsFilter({ ...(f || {}), nonce: Date.now() }); setActiveView('why'); }} onOpenCategories={() => { setCommercialView('categories'); setActiveView('catalog'); }} />}
            {activeView === 'imports' && <CommerceImportStatus initialTab={importTab} onOpenMarket={()=>setActiveView('marketIntelligence')}/>}
            {activeView === 'strategic' && (isNewLayout(window.location.search) ? <CommerceStrategicNew /> : <CommerceStrategicView />)}
            {activeView === 'decisions' && <CommerceDecisionCenter />}
            {activeView === 'abcEvolution' && <CommerceAbcEvolution />}
            {activeView === 'adsActions' && <CommerceAdsActions focus={adsFocus} />}
            {activeView === 'quality' && <CommerceDataQuality />}
            {activeView === 'marketIntelligence' && <CommerceMarketIntelligence onOpenImports={()=>{setImportTab('market');setActiveView('imports');}}/>}
            {activeView === 'why' && <CommerceProblems key={problemsFilter?.nonce || 'menu'} initialFilter={problemsFilter} />}
          </div>
        </main>

        <footer className="commerce-footer">
          NISTI PRINT · Catálogo Comercial · Supabase PostgreSQL
        </footer>
      </div>
    </div>
  );
}
