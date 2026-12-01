// GA-016 — Visão estratégica nova (?layout=novo): contrato da tela por leitura do código-fonte. Comportamento real: test-browser/strategic-view-new.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const ui=read('src/ga/commerce-strategic-new.jsx'),css=read('src/ga/commerce-strategic-new.css'),app=read('src/ga/commerce-admin-app-v2.jsx');
const code=ui.replace(/^\s*\/\/.*$/gm,'');
const OLD_FILES=['src/ga/commerce-strategic-view.jsx','src/ga/commerce-strategic-view.css','src/ga/commerce-dashboard.jsx','src/ga/commerce-dashboard.css'];

test('nova: nenhum termo de faturamento, lucro, margem ou ticket',()=>{
  assert.doesNotMatch(code,/faturamento|lucro|margem|ticket|R\$/i);
});
test('nova: mesmo isolamento conta/período do GA-012 e mesma rota',()=>{
  assert.ok(code.includes('isCurrentScope(entry,key)')&&code.includes('matchesPlatform(current,platform)')&&code.includes('Number(current.days)===days'));
  assert.ok(code.includes('/api/admin/commerce/strategic-view?platform='));
  assert.ok(code.includes('STRATEGIC_PLATFORMS')&&!code.includes("'TODAS'"));
  assert.ok(code.includes('AbortController'));
});
test('nova: estrutura e data-testids da casca',()=>{
  for(const id of ['nsn-root','nsn-toolbar','nsn-alerts','nsn-headline','nsn-periods'])assert.ok(code.includes('data-testid="'+id+'"'),id);
  assert.ok(code.includes('data-state={h.state}'));
  assert.ok(code.includes('headline(v)'));
});
test('nova: avisos essenciais e partes indisponíveis continuam visíveis',()=>{
  for(const k of ['SEM_INFORMACAO','PERIODO_ATUAL_NAO_COMPROVADO','PERIODO_ANTERIOR_NAO_COMPROVADO','BASE_UNIDADES_DIVERGENTE'])assert.ok(code.includes(k),k);
  assert.ok(code.includes('Partes indisponíveis ou descartadas')&&code.includes('Ver detalhes de qualidade'));
  assert.ok(code.includes('A resposta recebida não corresponde à conta ou ao período escolhidos e foi descartada.'));
});
test('nova: variação mostra "—" quando não calculada; datas em dd/mm/aaaa',()=>{
  assert.ok(code.includes('brDate(')&&code.includes("'—'"));
  assert.ok(code.includes('brDate(v.periods.current.start)')&&code.includes('brDate(v.periods.previous.end)'));
});
test('nova: CSS sem position fixed/sticky (barra e avisos ficam no fluxo)',()=>{
  assert.doesNotMatch(css,/position\s*:\s*(fixed|sticky)/);
});
test('app: a tela nova é a padrão; ?layout=antigo mantém a antiga',()=>{
  assert.ok(app.includes("import CommerceStrategicNew from './commerce-strategic-new.jsx'"));
  assert.ok(app.includes('isNewLayout(window.location.search)'));
  assert.ok(app.includes("activeView === 'strategic' && (isNewLayout(window.location.search) ? <CommerceStrategicNew /> : <CommerceStrategicView />)"));
});

function resolveBase(){
  const git=(...a)=>execFileSync('git',a,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  const has=ref=>{try{git('rev-parse','--verify','--quiet',ref+'^{commit}');return true;}catch{return false;}};
  for(const r of ['origin/main','refs/remotes/origin/main'])if(has(r))return r;
  try{
    git('fetch','--no-tags','--depth=1','origin','+refs/heads/main:refs/remotes/origin/main');
    if(has('refs/remotes/origin/main'))return 'refs/remotes/origin/main';
  }catch{/* sem rede */}
  return null;
}
test('tela antiga e Dashboard idênticos aos da main',t=>{
  let inside=false;
  try{inside=execFileSync('git',['rev-parse','--is-inside-work-tree'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()==='true';}catch{/* sem git */}
  const base=inside?resolveBase():null;
  if(!base){
    assert.ok(!process.env.CI,'CI sem origin/main: não foi possível verificar a preservação da tela antiga.');
    t.skip('origin/main indisponível fora do CI');
    return;
  }
  // Dashboard liberado em 01/12/2026 para ligar a Amazon (aprovado pelo Lucas); o resto continua protegido.
  const diff=execFileSync('git',['diff','--name-only',base,'--',...OLD_FILES.filter(f=>!/commerce-dashboard\.(jsx|css)$/.test(f))],{encoding:'utf8'}).trim();
  assert.equal(diff,'','Arquivo da tela antiga ou do Dashboard alterado em relação à main: '+diff);
});

// ---- Task 3: situação, quedas, crescimentos e "Ver todos" ----
test('nova: indisponível não é lista vazia; limites e ordem do servidor aparecem',()=>{
  assert.ok(code.includes('Consulta indisponível no momento')&&code.includes('Nenhum anúncio nesta lista.'));
  assert.ok(code.includes('g.limit_note')&&code.includes('ordering_note')&&code.includes('Candidatos pelos dados importados'));
  assert.ok(code.includes('movers(mv.drops')&&code.includes('movers(mv.growth'));
});
test('nova: quatro botões de situação, "Nunca venderam" e barra proporcional nas listas',()=>{
  for(const id of ['nsn-situation','nsn-all-table'])assert.ok(code.includes('data-testid="'+id+'"'),id);
  for(const id of ['nsn-movers-drops','nsn-movers-growth'])assert.ok(code.includes(' testid="'+id+'"')&&code.includes('data-testid={testid}'),id);
  for(const r of ['Crescimento','Queda','Parados','Nunca venderam (histórico importado)'])assert.ok(code.includes(r),r);
  assert.ok(code.includes('nsn-bar')&&code.includes('r.bar'));
  assert.ok(code.includes('maiores ganhos exibidos')&&code.includes('não confirmado'));
});
test('nova: "Ver todos" mantém busca, tráfego com datas do relatório e sinais nas diferenças',()=>{
  assert.ok(code.includes('Buscar anúncio')&&code.includes('traffic-period')&&code.includes('brDate(t.period.start)'));
  assert.ok(code.includes('Mostrar todos os ')&&code.includes('Ver todos'));
  assert.ok(code.includes('▲')&&code.includes('▼'));
});

// ---- Task 4: evolução, categorias e qualidade ----
test('nova: selo de qualidade vem de qualitySeal; nenhum texto de "cobertura comprovada" fixo',()=>{
  assert.ok(code.includes('qualitySeal(v)')&&code.includes('data-testid="nsn-seal"')&&code.includes('data-tone={seal.tone}'));
  assert.doesNotMatch(code,/Cobertura comprovada|cobertura comprovada nos/);
  assert.ok(code.includes('id="nsn-quality"')&&code.includes('open={qOpen}'));
});
test('nova: notas, tabelas e conferências da tela antiga foram preservadas',()=>{
  for(const id of ['daily-note','months-note','cat-note','limitations','sources','quality-body','evo-table-daily','evo-table-monthly'])assert.ok(code.includes('data-testid="'+id+'"'),id);
  for(const t of ['Cobertura do período atual não comprovada: dias marcados (círculo vazado) não provam ausência de vendas.',
    'Soma dos dias importados: meses hachurados têm dias sem informação ou sem verificação',
    'Valores não verificados (cobertura não comprovada): variação não calculada.','Ver tabela dos valores','Evolução indisponível no momento.',
    'Conferência de origem limitada:','Os números não fecham entre si: conferir antes de usar.'])assert.ok(code.includes(t),t);
  assert.ok(code.includes('<LineChart')&&code.includes('<BarChart')&&code.includes("from './commerce-strategic-chart.jsx'"));
});
test('nova: variação de categoria/anúncio só com cobertura comprovada; senão "—"',()=>{
  assert.ok(code.includes('v.categories?.verified.current&&v.categories?.verified.base')||code.includes('v?.categories?.verified.current&&v?.categories?.verified.base'));
  assert.ok(code.includes('catVerified?pct(varPct(c.units,c.base)):\'—\'')&&code.includes('bothProven?pct(varPct(r.units,r.units_previous)):\'—\''));
});
test('nova: o CSS define as variáveis que os gráficos reaproveitados usam',()=>{
  for(const n of ['--nsv-cur','--nsv-prev','--nsv-ink','--nsv-soft'])assert.ok(css.includes(n+':'),n);
});

test('unidades não verificadas mostram "não verificado" no cartão da manchete (revisão final)',()=>{
  const src=read('src/ga/commerce-strategic-new.jsx');
  assert.match(src,/h\.current_verified/);
  assert.match(src,/h\.previous_verified/);
  assert.match(src,/não verificado/);
});

test('aviso de período lento aparece na barra, ligado a slowPeriodNote (GA-P03)',()=>{
  const src=read('src/ga/commerce-strategic-new.jsx');
  assert.match(src,/slowPeriodNote\(platform,days\)/);
  assert.ok(src.includes('data-testid="nsn-slow-note"'));
});
