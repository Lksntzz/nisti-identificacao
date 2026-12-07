// GA-033 — Quadro "Importações": regras puras + contratos da rota, da loja, da migração e da tela. Dados FICTÍCIOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cellState, importTarget, isApplicable, spDay, daysBetween, indexCells, summarize, LIMITS, PLATFORM_ROWS, KIND_COLS } from '../src/ga/commerce-import-status-logic.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const TODAY = '2026-12-07';

test('combinações que não existem: ML e Amazon não têm Shopee Ads nem Pós-venda', () => {
  for (const p of ['ML_ANTIGO', 'ML_NOVO', 'AMAZON']) { assert.equal(isApplicable(p, 'ads'), false); assert.equal(isApplicable(p, 'aftercare'), false); }
  assert.equal(isApplicable('SHOPEE', 'ads'), true); assert.equal(isApplicable('AMAZON', 'performance'), true); assert.equal(isApplicable('AMAZON', 'sales'), true);
  assert.equal(importTarget('AMAZON', 'ads'), null); assert.deepEqual(importTarget('ML_NOVO', 'catalog'), { mode: 'catalog', platform: 'ML_NOVO' });
  assert.equal(cellState(null, 'AMAZON', 'ads', TODAY).state, 'na');
});

test('idade das vendas: até 2 dias verde, até 7 amarelo, depois vermelho (olha o último dia dos dados)', () => {
  const c = d => ({ count: 3, last_at: '2026-12-07T15:00:00Z', period_end: d });
  assert.equal(cellState(c('2026-12-07'), 'SHOPEE', 'sales', TODAY).state, 'ok');
  assert.equal(cellState(c('2026-12-05'), 'SHOPEE', 'sales', TODAY).state, 'ok');
  assert.equal(cellState(c('2026-12-04'), 'SHOPEE', 'sales', TODAY).state, 'warn');
  assert.equal(cellState(c('2026-11-30'), 'SHOPEE', 'sales', TODAY).state, 'warn');
  assert.equal(cellState(c('2026-11-29'), 'SHOPEE', 'sales', TODAY).state, 'late');
  assert.equal(cellState(c('2026-12-04'), 'SHOPEE', 'sales', TODAY).age, 3);
  assert.deepEqual(LIMITS.sales, [2, 7]);
});

test('importar hoje um arquivo velho continua vermelho: vale o fim dos dados, não o dia da importação', () => {
  const s = cellState({ count: 1, last_at: '2026-12-07T15:00:00Z', period_end: '2026-10-01' }, 'ML_NOVO', 'sales', TODAY);
  assert.equal(s.state, 'late'); assert.equal(s.ref, '2026-10-01');
});

test('sem período (catálogo): vale o dia da importação, em horário de São Paulo, e os limites são mais largos', () => {
  assert.equal(cellState({ count: 286, last_at: '2026-11-17T11:00:00Z' }, 'SHOPEE', 'catalog', TODAY).state, 'ok');
  assert.equal(cellState({ count: 286, last_at: '2026-10-20T11:00:00Z' }, 'SHOPEE', 'catalog', TODAY).state, 'warn');
  assert.equal(cellState({ count: 286, last_at: '2026-08-01T11:00:00Z' }, 'SHOPEE', 'catalog', TODAY).state, 'late');
  assert.equal(spDay('2026-12-08T01:30:00Z'), '2026-12-07', '01h30 UTC ainda é dia 7 em São Paulo');
  assert.equal(spDay('2026-12-07'), '2026-12-07'); assert.equal(spDay(null), null); assert.equal(spDay('lixo'), null);
  assert.equal(daysBetween('2026-12-01', '2026-12-07'), 6); assert.equal(daysBetween(null, TODAY), null);
});

test('nunca importado: sem linha, sem contagem ou só lote pendente (que não conta como dado)', () => {
  assert.equal(cellState(undefined, 'SHOPEE', 'aftercare', TODAY).state, 'never');
  assert.equal(cellState({ count: 0, pending: 1, last_at: null }, 'ML_ANTIGO', 'sales', TODAY).state, 'never');
  assert.equal(cellState({ count: 0, pending: 1, last_at: null }, 'ML_ANTIGO', 'sales', TODAY).pending, 1);
  assert.equal(cellState({ count: 2, last_at: null }, 'SHOPEE', 'sales', TODAY).state, 'never');
});

test('resumo do topo: última importação de qualquer tipo e contagem de atenção, atraso e nunca', () => {
  const data = { cells: [
    { platform: 'SHOPEE', kind: 'sales', last_at: '2026-12-07T10:00:00Z', period_end: '2026-12-07', count: 5 },
    { platform: 'ML_NOVO', kind: 'sales', last_at: '2026-12-01T10:00:00Z', period_end: '2026-12-01', count: 5 },
    { platform: 'AMAZON', kind: 'performance', last_at: '2026-12-07T13:00:00Z', period_end: '2026-12-06', count: 2 }] };
  const s = summarize(data, TODAY);
  assert.equal(s.last, '2026-12-07T13:00:00Z'); assert.equal(s.warn, 1);
  assert.equal(s.never, PLATFORM_ROWS.length * KIND_COLS.length - 6 /* inexistentes */ - 3 /* com dado */);
  assert.equal(s.late, 0);
  assert.equal(indexCells({ cells: [{ platform: 'A', kind: 'b' }, null, {}] }).size, 1);
  assert.equal(summarize(null, TODAY).last, null);
});

test('rota, loja e menu ligados; sem cache próprio e sem escrita', () => {
  const router = read('src/ga/commerce-admin-router.js'), store = read('src/ga/commerce-supabase-store.js'), app = read('src/ga/commerce-admin-app-v2.jsx');
  assert.match(router, /method==='GET'&&pathname===BASE_PATH\+'\/imports\/status'\)return json\(await commerceImportStatus\(env\)\)/);
  assert.match(store, /supabaseRpc\(env,'commerce_import_status_v1',\{\},\{timeoutMs:8000\}\)/);
  assert.match(app, /id: 'imports', label: 'Importações'/); assert.match(app, /<CommerceImportStatus initialTab=\{importTab\}/);
  assert.doesNotMatch(read('src/ga/commerce-read-cache.js'), /imports\/status/);
});

test('migração: só leitura, fechada ao público, só service_role', () => {
  const sql = read('supabase/migrations/20261207140000_commerce_import_status_v1.sql');
  assert.match(sql, /language sql\nstable/); assert.match(sql, /revoke all on function public\.commerce_import_status_v1\(\) from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.commerce_import_status_v1\(\) to service_role/);
  assert.doesNotMatch(sql, /\b(insert|update|delete|alter|drop|truncate)\b\s+(into\s+)?(table\s+)?public\./i);
  assert.doesNotMatch(sql, /commerce_current_sales_listing_daily_v1/);
});

test('tela: janela de importação recebe a plataforma da célula e o histórico de vendas continua na mesma tela', () => {
  const ui = read('src/ga/commerce-import-status.jsx'), modal = read('src/ga/commerce-import-modal.jsx'), center = read('src/ga/commerce-import-center.jsx');
  assert.match(ui, /<CommerceImportHistory key=\{rev\}\/>/); assert.match(ui, /data-testid="import-matrix"/);
  assert.match(ui, /<CommerceImportModal mode=\{target\.mode\} platform=\{target\.platform\}/);
  assert.match(modal, /initialPlatform=\{platform\}/);
  assert.match(center, /startCatalogPlatform\(initialPlatform\)/); assert.match(center, /startCatalogAccount\(initialPlatform\)/);
  assert.match(read('src/ga/commerce-performance-import.jsx'), /PLATFORMS\.some\(p=>p\.value===initialPlatform\)/);
});

test('indicadores de mercado ficam no painel atual de importações, sem substituir o quadro',()=>{
 const ui=read('src/ga/commerce-import-status.jsx'), market=read('src/ga/commerce-market-intelligence.jsx');
 assert.match(ui,/Indicadores de mercado/);assert.match(ui,/<CommerceMarketImport onOpenMarket=/);assert.match(ui,/<MarketplaceImportStatus\/>/);assert.doesNotMatch(market,/type="file"|method:'POST'/);
});
