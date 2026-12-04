import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ui = read('src/ga/commerce-ads-actions.jsx');
const app = read('src/ga/commerce-admin-app-v2.jsx');

test('tela: busca /ads-actions com 30/60/90, chips, colunas e aviso de campanha', () => {
  assert.match(ui, /\/api\/admin\/commerce\/ads-actions\?days=/);
  assert.match(ui, /const DAYS=\[30,60,90\]/);
  assert.match(ui, /CHIPS\.map\(/);
  for (const col of ['Anúncio · variação', 'Vendas (', 'vs base', 'Faturamento', 'Visitas · conversão', 'O que fazer']) assert.ok(ui.includes(col), col);
  assert.match(ui, /windowWarning\(data\?\.window\)/);
});

test('tela: valores em reais passam por maskMoney (Ocultar valores global) e diz que visitas são do anúncio', () => {
  assert.match(ui, /maskMoney\(/);
  assert.match(ui, /Visitas e conversão são do anúncio/);
});

test('tela: painel lateral, agrupar por anúncio, exportar CSV e carregar mais', () => {
  assert.match(ui, /O QUE FAZER/); assert.match(ui, /Agrupar por anúncio/); assert.match(ui, /Exportar CSV/); assert.match(ui, /Carregar mais/);
  assert.match(ui, /O que conferir antes de mexer/);
});

test('menu: item "Anúncios: o que fazer" abre a tela nova e as telas antigas continuam', () => {
  assert.match(app, /\{ id: 'adsActions', label: 'Diagnóstico de anúncios'/);
  assert.match(app, /activeView === 'adsActions' && <CommerceAdsActions \/>/);
  assert.match(app, /id: 'strategic'/); assert.match(app, /id: 'catalog'/); assert.match(app, /id: 'why'/);
});

test('painel lateral: histórico mês a mês do anúncio (mesma tabela da Lista de anúncios)', () => {
  assert.match(ui, /import \{useSalesMonths,MonthsPanelRow\} from '\.\/commerce-sales-breakdown\.jsx'/);
  assert.match(ui, /useSalesMonths\(\[\{id:row\.listing_id\}\]\)/);
  assert.match(ui, /<MonthsPanelRow listingId=\{row\.listing_id\} data=\{sm\} colSpan=\{1\}\/>/);
  assert.match(ui, /Histórico mês a mês/);
  assert.match(ui, /histórico é do anúncio inteiro/);
});

test('painel lateral: Criado em e Melhor mês do anúncio', () => {
  assert.match(ui, /import \{bestMonth,monthLabel\} from '\.\/commerce-sales-breakdown-helpers\.js'/);
  assert.match(ui, /bestMonth\(sm\.months,sm\.last_day\)/);
  assert.match(ui, /Criado em/); assert.match(ui, /Melhor mês/); assert.match(ui, /row\.created_on/);
});

test('menu: "Vendas: subiu ou caiu?" e "Anúncios com problema" saem do menu, mas as telas continuam acessíveis por atalho', () => {
  assert.match(app, /HIDDEN_FROM_MENU = Object\.freeze\(\['strategic', 'why'\]\)/);
  assert.match(app, /group\.ids\.filter\(id => !HIDDEN_FROM_MENU\.includes\(id\)\)/);
  assert.match(app, /activeView === 'why' && <CommerceProblems/);
  assert.match(app, /activeView === 'strategic' &&/);
});

test('GA-019: anúncio do ML mostra visitas e conversão por relatório, sem somar período longo', () => {
  assert.match(ui, /ads-actions\/ml-funnel\?id=/);
  assert.match(ui, /startsWith\('ML'\)/);
  assert.match(ui, /Visitas e conversão por relatório/);
  assert.match(ui, /ML_LONG_DAYS=45/);
  assert.match(ui, /não entram na comparação mês a mês/);
});

test('GA-020: visual do Diagnóstico — faixa de resumo, chips com cor, linha com barra de situação', () => {
  const css = read('src/ga/commerce-ads-actions.css');
  assert.match(ui, /naa-strip-main/); assert.match(ui, /naa-strip-split/); assert.match(ui, /data-chip=\{k\}/);
  assert.match(ui, /'naa-row sev-'\+a\.tone/); assert.match(ui, /naa-plat plat-/);
  assert.match(css, /\.naa-row\.sev-red \.naa-line/); assert.match(css, /-webkit-line-clamp:2/);
  assert.match(css, /\.ga-dark \.naa-plat/);
});

test('GA-021: Anúncios e Variações são índices separados e não se misturam', () => {
  assert.match(ui, /\[level,setLevel\]=useState\('ANUNCIO'\)/);
  assert.match(ui, /data\?\.listings/);
  assert.match(ui, /filter\(r=>r\.variation_name!=null\)/);
  assert.match(ui, /setLevel\(k\);setChip\('ACAO'\)/);
  assert.match(ui, /byAd\?null:<label/);
  assert.match(ui, /mesma conta do Dashboard/);
});
