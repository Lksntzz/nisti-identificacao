import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAmazonPerformanceSheets, validateAmazonPeriod } from '../src/ga/commerce-amazon-performance-reader.js';

// Planilhas FICTÍCIAS no formato da Análise personalizada da Amazon (bloco "Por produto child").
const CHILD_HEAD = ['Código ASIN parent', 'Nome do produto parent', 'ASIN', 'Nome do produto', 'Sessões', 'Porcentagem de sessões (%)',
  'Porcentagem da sessão B2B (%)', 'Visualizações de página', 'Visualizações de página – Total – B2B', 'Índice de Ofertas em destaque',
  'Índice de % de Ofertas em destaque B2B (%)', 'Unidades pedidas', 'Porcentagem de sessão de unidade (%)', 'Porcentagem da sessão B2B (%)',
  'Receita dos pedidos (R$)', 'Total order items'];
const child = (name, sessions, views, bb, units, rev, items, asin = null) =>
  [null, name, asin, name, sessions, 0.1, 0, views, 0, bb, 0, units, 0.03, 0, rev, items];
const sheetOf = (...rows) => [{ sheet: 'metric-data', data: rows }];
const OK = sheetOf(CHILD_HEAD,
  ['Total', null, null, null, 1500, 1, 0, 2100, 0, 0.96, 0, 40, 0.03, 0, 1600.5, 38],
  child('Agenda Azul', 1000, 1400, 0.99, 30, 1200.5, 28),
  child('Caderno Rosa', 500, 700, 1, 10, 400, 10),
  child('Sem Venda', 0, 0, null, 0, 0, 0));
const PERIOD = { start: '2026-01-01', end: '2026-11-29' };

test('lê o bloco child: ignora a linha Total, converte fração em % e soma os totais', () => {
  const r = parseAmazonPerformanceSheets(OK, 'metric-data_1.xlsx', PERIOD);
  assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows[0], { title: 'Agenda Azul', sessions: 1000, page_views: 1400, buy_box: 99, units: 30, orders: 28, revenue: 1200.5 });
  assert.equal(r.rows[1].buy_box, 100); assert.equal(r.rows[2].buy_box, null);
  assert.deepEqual(r.totals, { rows: 3, sessions: 1500, units: 40, revenue: 1600.5 });
  assert.deepEqual(r.report, { filename: 'metric-data_1.xlsx', start: '2026-01-01', end: '2026-11-29' });
  assert.equal(r.days, 333);
});

test('usa o ASIN quando a coluna vier preenchida e ignora ASIN malformado', () => {
  const s = sheetOf(CHILD_HEAD, child('Agenda Azul', 10, 12, 1, 1, 40, 1, 'b0abc12345'), child('Outra', 5, 6, 1, 0, 0, 0, 'curto'));
  const r = parseAmazonPerformanceSheets(s, 'a.xlsx', PERIOD);
  assert.equal(r.rows[0].asin, 'B0ABC12345'); assert.equal(r.rows[1].asin, undefined);
});

test('números como texto em formato brasileiro e inválidos', () => {
  const s = sheetOf(CHILD_HEAD, child('A', '45.340', '60.000', 0.5, '2.117', 'R$ 84.468,30', '2.088'));
  const r = parseAmazonPerformanceSheets(s, 'a.xlsx', PERIOD);
  assert.equal(r.rows[0].sessions, 45340); assert.equal(r.rows[0].units, 2117); assert.equal(r.rows[0].revenue, 84468.3);
  assert.throws(() => parseAmazonPerformanceSheets(sheetOf(CHILD_HEAD, child('A', 'abc', 1, 1, 1, 1, 1)), 'a.xlsx', PERIOD), /Número inválido/);
  assert.throws(() => parseAmazonPerformanceSheets(sheetOf(CHILD_HEAD, child('A', -3, 1, 1, 1, 1, 1)), 'a.xlsx', PERIOD), /Número inválido/);
});

test('recusa o bloco parent, o bloco por SKU e arquivos sem sessões, com mensagem que diz o que exportar', () => {
  const parent = sheetOf(['Código ASIN parent', 'Nome do produto parent', 'Sessões', 'Unidades pedidas', 'Receita dos pedidos (R$)'], [null, 'Agenda', 10, 1, 40]);
  assert.throws(() => parseAmazonPerformanceSheets(parent, 'p.xlsx', PERIOD), /Por produto child/);
  const sku = sheetOf(['Código ASIN parent', 'Nome do produto parent', 'Código SKU', 'Sessões', 'Unidades pedidas', 'Receita dos pedidos (R$)'], [null, 'Agenda', 'SKU1', null, 1, 40]);
  assert.throws(() => parseAmazonPerformanceSheets(sku, 's.xlsx', PERIOD), /Por produto child/);
  const zero = sheetOf(CHILD_HEAD, child('A', 0, 0, null, 0, 0, 0));
  assert.throws(() => parseAmazonPerformanceSheets(zero, 'z.xlsx', PERIOD), /nenhuma sessão/);
  assert.throws(() => parseAmazonPerformanceSheets([], 'v.xlsx', PERIOD), /Planilha vazia/);
  assert.throws(() => parseAmazonPerformanceSheets(sheetOf(['x', 'y'], [1, 2]), 'x.xlsx', PERIOD), /Não reconheci/);
});

test('o período digitado é validado: datas reais, fim depois do início, no máximo 401 dias, sem futuro', () => {
  const today = '2026-12-02';
  assert.deepEqual(validateAmazonPeriod('2026-01-01', '2026-11-29', today), { start: '2026-01-01', end: '2026-11-29', days: 333 });
  assert.throws(() => validateAmazonPeriod('', '2026-11-29', today), /Informe/);
  assert.throws(() => validateAmazonPeriod('2026-02-30', '2026-11-29', today), /inválid/);
  assert.throws(() => validateAmazonPeriod('2026-11-29', '2026-01-01', today), /depois do início/);
  assert.throws(() => validateAmazonPeriod('2025-01-01', '2026-11-29', today), /401 dias/);
  assert.throws(() => validateAmazonPeriod('2026-11-01', '2026-12-05', today), /futuro/);
  assert.equal(validateAmazonPeriod('2026-12-02', '2026-12-02', today).days, 1);
});

test('sem período informado, só lê o arquivo (as datas são sugeridas e confirmadas depois)', () => {
  const r = parseAmazonPerformanceSheets(OK, 'metric-data_1.xlsx');
  assert.deepEqual(r.report, { filename: 'metric-data_1.xlsx' });
  assert.equal(r.days, null); assert.equal(r.totals.sessions, 1500);
});
