// GA-031 — "o que mudou desde a última importação": regras puras + contrato da rota, da loja e da tela.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { snapshotPayload, diffSnapshots, buildChanges, changesLine, relevantDelta, CHANGE_MIN_UNITS, CHANGE_MIN_PCT } from '../src/ga/commerce-ads-changes-logic.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const L = (platform, listing_id, units_cur, group = 'OK') => ({ platform, listing_id, units_cur, group });
const snap = (...ls) => snapshotPayload({ window: { start: '2026-11-01', end: '2026-11-30' }, listings: ls });

test('foto: chave plataforma|anúncio, unidades e grupo; anúncio sem id é ignorado', () => {
  const p = snap(L('SHOPEE', 1, 10), L('AMAZON', 2, 0, 'PAROU'), { platform: 'SHOPEE', units_cur: 5 });
  assert.deepEqual(p.items, { 'SHOPEE|1': [10, 'OK'], 'AMAZON|2': [0, 'PAROU'] });
  assert.equal(p.v, 1); assert.deepEqual(p.window, { start: '2026-11-01', end: '2026-11-30' });
  assert.deepEqual(snapshotPayload(null).items, {});
});

test('limite de relevância: pelo menos 3 un e 10% do valor anterior', () => {
  assert.equal(CHANGE_MIN_UNITS, 3); assert.equal(CHANGE_MIN_PCT, 0.1);
  assert.equal(relevantDelta(10, 12), 0, '2 un não conta');
  assert.equal(relevantDelta(10, 13), 3);
  assert.equal(relevantDelta(100, 105), 0, '5% de 100 não conta');
  assert.equal(relevantDelta(100, 90), -10);
  assert.equal(relevantDelta(0, 3), 3);
});

test('diferenças: parou, voltou, entrou em queda, saiu da queda, subiu e caiu', () => {
  const prev = snap(L('S', 1, 10, 'OK'), L('S', 2, 0, 'PAROU'), L('S', 3, 20, 'OK'), L('S', 4, 20, 'QUEDA'), L('S', 5, 20, 'OK'), L('S', 6, 20, 'OK'), L('S', 7, 20, 'OK'));
  const cur = snap(L('S', 1, 0, 'PAROU'), L('S', 2, 6, 'OK'), L('S', 3, 8, 'QUEDA'), L('S', 4, 19, 'OK'), L('S', 5, 30, 'SOBE'), L('S', 6, 14, 'OK'), L('S', 7, 21, 'OK'));
  const d = diffSnapshots(prev, cur);
  assert.deepEqual(Object.fromEntries(Object.entries(d.by_listing).map(([k, v]) => [k, v.kind])),
    { 'S|1': 'stopped', 'S|2': 'resumed', 'S|3': 'fell', 'S|4': 'recovered', 'S|5': 'up', 'S|6': 'down' });
  assert.equal(d.by_listing['S|7'], undefined, '1 un de diferença não entra');
  assert.equal(d.by_listing['S|3'].units_prev, 20); assert.equal(d.by_listing['S|3'].delta, -12); assert.equal(d.by_listing['S|3'].group_prev, 'OK');
  assert.deepEqual(d.summary, { stopped: 1, resumed: 1, fell: 1, recovered: 1, up: 1, down: 1, compared: 7 });
});

test('anúncio que não existia na foto anterior não vira mudança nem é contado', () => {
  const d = diffSnapshots(snap(L('S', 1, 10)), snap(L('S', 1, 10), L('S', 9, 50, 'SOBE')));
  assert.equal(d.summary.compared, 1); assert.deepEqual(d.by_listing, {});
});

test('sem mudança relevante: resumo zerado e frase vazia', () => {
  const d = diffSnapshots(snap(L('S', 1, 10), L('S', 2, 5)), snap(L('S', 1, 11), L('S', 2, 5)));
  assert.equal(changesLine(d.summary), ''); assert.deepEqual(d.by_listing, {});
});

test('frase do topo: singular e plural, só o que mudou, sempre sobre anúncios', () => {
  assert.equal(changesLine({ stopped: 1, resumed: 3, fell: 0, recovered: 0, up: 0, down: 0 }), '1 anúncio parou · 3 voltaram a vender');
  assert.equal(changesLine({ stopped: 0, resumed: 0, fell: 2, recovered: 1, up: 4, down: 1 }), '2 entraram em queda · 1 saiu da queda · 4 subiram e 1 caiu nas unidades');
  assert.equal(changesLine(null), '');
});

test('bloco changes: primeira importação não inventa comparação; com foto anterior traz since e mudanças', () => {
  const cur = snap(L('S', 1, 0, 'PAROU'));
  const first = buildChanges(cur, { import_at: '2026-12-01T10:00:00Z', previous: null });
  assert.equal(first.first, true); assert.equal(first.since, null); assert.equal(first.summary, null); assert.deepEqual(first.by_listing, {});
  const next = buildChanges(cur, { import_at: '2026-12-03T10:00:00Z', previous: { import_at: '2026-12-01T10:00:00Z', taken_at: '2026-12-01T11:00:00Z', payload: snap(L('S', 1, 10)) } });
  assert.equal(next.first, false); assert.equal(next.since.import_at, '2026-12-01T10:00:00Z'); assert.equal(next.summary.stopped, 1);
  const bad = buildChanges(cur, { previous: { import_at: 'x', payload: { items: null } } });
  assert.equal(bad.summary, null, 'foto anterior inválida não quebra');
  assert.equal(buildChanges(cur, null).first, true);
});

test('rota: grava a foto e anexa changes sem nunca derrubar o Diagnóstico', () => {
  const router = read('src/ga/commerce-admin-router.js'); const store = read('src/ga/commerce-supabase-store.js');
  assert.match(router, /import \{ snapshotPayload, buildChanges, cardBlocks \} from '\.\/commerce-ads-changes-logic\.js'/);
  assert.match(router, /commerceChangeSnapshot\(env,\{days,payload:current\}\)/);
  assert.match(router, /catch\{changes=null;\}/); assert.match(router, /return json\(\{\.\.\.adsData,changes\}\)/);
  assert.match(router, /adsData\.listings\.length/, 'não grava foto vazia');
  assert.match(store, /'commerce_change_snapshot_v1',\{p_scope:'ads_actions',p_days:d,p_payload:payload\}/);
});

test('migração: tabela fechada, retenção de 10, chave única por importação, só service_role', () => {
  const sql = read('supabase/migrations/20261204190000_commerce_change_snapshots_v1.sql');
  assert.match(sql, /enable row level security/); assert.match(sql, /unique \(scope, days, import_key\)/); assert.match(sql, /limit 10/);
  assert.match(sql, /revoke all on function public\.commerce_change_snapshot_v1\(text,int,jsonb\) from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.commerce_change_snapshot_v1\(text,int,jsonb\) to service_role/);
  assert.doesNotMatch(sql, /commerce_current_sales_listing_daily_v1|alter table public\.commerce_sales|update public\.commerce_sales/);
});

test('tela: frase no topo, setas só no nível Anúncios, aviso de primeira importação e ⓘ explicando o limite', () => {
  const ui = read('src/ga/commerce-ads-actions.jsx');
  assert.match(ui, /data-testid="changes-line"/); assert.match(ui, /começa na próxima importação/);
  assert.match(ui, /byAd\?data\?\.changes\?\.by_listing\?\.\[r\.platform\+'\|'\+r\.listing_id\]:null/);
  assert.match(ui, /data-testid="change-mark"/); assert.match(ui, /CHANGE_MIN_UNITS/);
});
