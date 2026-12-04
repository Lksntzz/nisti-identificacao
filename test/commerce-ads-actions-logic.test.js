import test from 'node:test';
import assert from 'node:assert/strict';
import { CHIPS, actionFor, chipCounts, filterRows, sortRows, groupByListing, toCsv, summarize } from '../src/ga/commerce-ads-actions-logic.js';

const row = (o = {}) => ({ platform: 'SHOPEE', external_listing_id: '1', title: 'Caderno A', variation_name: 'Rosa', sku: 'CAD-RS', group: 'OK',
  units_cur: 10, units_base: 10, revenue_cur: 100, revenue_base: 100, delta_pct: 0, lost_revenue: 0, visitors: 1000, conv_pct: 2, ...o });

test('Precisa de ação = Parou + Em queda + Converte mal + Nunca vendeu; Subindo e Manter ficam de fora', () => {
  const rows = [row({ group: 'PAROU' }), row({ group: 'QUEDA' }), row({ group: 'PIOR' }), row({ group: 'NUNCA' }), row({ group: 'SOBE' }), row({ group: 'OK' }), row({ group: 'INATIVO' })];
  const c = chipCounts(rows);
  assert.equal(c.ACAO, 4); assert.equal(c.PAROU, 1); assert.equal(c.QUEDA, 1); assert.equal(c.PIOR, 1); assert.equal(c.NUNCA, 1); assert.equal(c.SOBE, 1); assert.equal(c.TODOS, 7);
  assert.deepEqual(CHIPS.map(x => x[0]), ['ACAO', 'PAROU', 'QUEDA', 'PIOR', 'NUNCA', 'SOBE', 'TODOS']);
});

test('ação sugerida e motivo por grupo', () => {
  assert.equal(actionFor(row({ group: 'PAROU' }), 3.6).label, 'Checar urgente');
  assert.equal(actionFor(row({ group: 'QUEDA', delta_pct: -41 }), 3.6).label, 'Melhorar anúncio');
  assert.match(actionFor(row({ group: 'QUEDA', delta_pct: -41 }), 3.6).reason, /41% abaixo/);
  assert.match(actionFor(row({ group: 'PIOR', conv_pct: 1.2 }), 3.6).reason, /1,2%.*3,6%/);
  assert.equal(actionFor(row({ group: 'NUNCA' }), 3.6).label, 'Desativar?');
  assert.equal(actionFor(row({ group: 'SOBE', delta_pct: 60 }), 3.6).label, 'Escalar');
  assert.equal(actionFor(row({ group: 'OK' }), 3.6).label, 'Manter');
  assert.equal(actionFor(row({ group: 'INATIVO' }), 3.6).label, 'Inativo');
});

test('filtro por situação, plataforma e busca (título, SKU, código, variação)', () => {
  const rows = [row({ group: 'PAROU', title: 'Agenda 2027', sku: 'AG27', external_listing_id: '99' }), row({ group: 'OK' }), row({ group: 'QUEDA', platform: 'AMAZON', title: 'Planner' })];
  assert.equal(filterRows(rows, { chip: 'ACAO' }).length, 2);
  assert.equal(filterRows(rows, { chip: 'TODOS', platform: 'AMAZON' }).length, 1);
  assert.equal(filterRows(rows, { chip: 'TODOS', search: 'ag27' }).length, 1);
  assert.equal(filterRows(rows, { chip: 'TODOS', search: '99' }).length, 1);
  assert.equal(filterRows(rows, { chip: 'TODOS', search: 'rosa' }).length, 3);
});

test('ordenação padrão por dinheiro em jogo; nulos por último nas demais', () => {
  const rows = [row({ title: 'b', lost_revenue: 10 }), row({ title: 'a', lost_revenue: 500 }), row({ title: 'c', lost_revenue: 0, delta_pct: null })];
  assert.deepEqual(sortRows(rows, 'lost').map(r => r.title), ['a', 'b', 'c']);
  assert.deepEqual(sortRows(rows, 'delta').map(r => r.title).at(-1), 'c');
  assert.equal(rows[0].title, 'b'); // não altera o original
});

test('agrupar por anúncio soma variações e usa a pior situação', () => {
  const rows = [row({ variation_name: 'Rosa', group: 'OK', units_cur: 5, revenue_cur: 50, lost_revenue: 0 }), row({ variation_name: 'Azul', group: 'QUEDA', units_cur: 3, revenue_cur: 30, lost_revenue: 40 }), row({ external_listing_id: '2', group: 'SOBE' })];
  const g = groupByListing(rows);
  assert.equal(g.length, 2);
  const a = g.find(x => x.external_listing_id === '1');
  assert.equal(a.group, 'QUEDA'); assert.equal(a.units_cur, 8); assert.equal(a.lost_revenue, 40); assert.equal(a.children.length, 2);
});

test('resumo: dinheiro em jogo soma só linhas de ação e conta anúncios distintos', () => {
  const s = summarize([row({ group: 'QUEDA', lost_revenue: 100 }), row({ group: 'PAROU', lost_revenue: 50, external_listing_id: '2' }), row({ group: 'SOBE', lost_revenue: 0 })]);
  assert.equal(s.lost, 150); assert.equal(s.acao, 2); assert.equal(s.listings, 2);
});

test('CSV em português: cabeçalho, ; como separador, aspas escapadas, vírgula decimal', () => {
  const csv = toCsv([row({ title: 'Caderno "Top"; azul', revenue_cur: 1234.5, delta_pct: -41.2, group: 'QUEDA' })], 3.6);
  const [head, line] = csv.split('\n');
  assert.match(head, /^Plataforma;Anúncio;Código;Variação;SKU;/);
  assert.match(line, /"Caderno ""Top""; azul"/);
  assert.match(line, /1234,50/); assert.match(line, /-41,2/); assert.match(line, /Melhorar anúncio/);
});

test('GA-022: matriz mês a mês por variação, com "sem variação" e total do anúncio', async () => {
  const { monthMatrix, variationRows } = await import('../src/ga/commerce-ads-actions-logic.js');
  const row = { platform: 'SHOPEE', external_listing_id: '1' };
  const rows = [
    { platform: 'SHOPEE', external_listing_id: '1', variation_id: 'a', variation_name: 'Rosa' },
    { platform: 'SHOPEE', external_listing_id: '1', variation_id: 'b', variation_name: 'Azul' },
    { platform: 'SHOPEE', external_listing_id: '1', variation_id: null, variation_name: 'Sem variação identificada' },
    { platform: 'SHOPEE', external_listing_id: '2', variation_id: 'c', variation_name: 'Outro anúncio' },
    { platform: 'AMAZON', external_listing_id: '1', variation_id: null, variation_name: null }
  ];
  const sib = variationRows({ rows }, row);
  assert.equal(sib.length, 3);
  const mx = monthMatrix(sib, {
    variations: { a: [{ month: '2026-10', units: 5 }, { month: '2026-11', units: 7 }], b: [{ month: '2026-11', units: 2 }] },
    listing: [{ month: '2026-10', units: 5 }, { month: '2026-11', units: 12 }]
  });
  assert.deepEqual(mx.yms, ['2026-10', '2026-11']);
  assert.deepEqual(mx.lines.map(l => [l.name, l.vals]), [['Rosa', [5, 7]], ['Azul', [0, 2]]]);
  assert.deepEqual(mx.total, [5, 12]);
  assert.deepEqual(mx.resid, [0, 3]);
  assert.equal(monthMatrix(sib, { variations: { a: [{ month: '2026-10', units: 5 }], b: [] }, listing: [{ month: '2026-10', units: 5 }] }).resid, null);
});
