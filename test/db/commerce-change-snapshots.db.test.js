// GA-031 — fotos de "o que mudou" num Postgres local descartável, só com dados FICTÍCIOS.
// A migração roda no banco de teste, nunca no Supabase. Rodar: npm run test:db
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, stopServer, newDb } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION = fs.readFileSync(path.join(here, '../../supabase/migrations/20261204190000_commerce_change_snapshots_v1.sql'), 'utf8');
const ROLLBACK = fs.readFileSync(path.join(here, '../../supabase/rollback/20261204190000_commerce_change_snapshots_v1.down.sql'), 'utf8');
before(async () => { await startServer(); });
after(async () => { await stopServer(); });

// O harness já traz commerce_sales_import_batches; a tabela das importações da Amazon só existe se a criarmos aqui.
const DEPS = `
create table if not exists public.commerce_amazon_sales_imports_v1 (id bigint generated always as identity primary key, finished_at timestamptz);
`;
function withDb(name, fn) {
  test(name, async () => {
    const db = await newDb();
    try { await db.main.query(DEPS); await db.main.query(MIGRATION); await fn(db); } finally { await db.close(); }
  });
}
const snap = (db, days, payload) => db.one(`select public.commerce_change_snapshot_v1('ads_actions',$1,$2::jsonb) r`, [days, JSON.stringify(payload)]).then((x) => x.r);
const imp = (db, at) => db.q(`insert into public.commerce_sales_import_batches(platform_code, source_filename, status, created_at, committed_at) values ('SHOPEE','fx.xlsx','COMMITTED',$1,$1)`, [at]);
const P = (n) => ({ v: 1, window: { start: '2026-11-01', end: '2026-11-30' }, items: { 'SHOPEE|1': [n, 'OK'] } });

withDb('primeira foto: grava e não devolve foto anterior', async (db) => {
  await imp(db, '2026-12-01T10:00:00Z');
  const r = await snap(db, 30, P(10));
  assert.equal(r.saved, true); assert.equal(r.previous, null); assert.ok(r.import_key);
  assert.equal(Number((await db.one(`select count(*) n from public.commerce_change_snapshots_v1`)).n), 1);
});

withDb('mesma importação: não duplica e não troca a foto guardada', async (db) => {
  await imp(db, '2026-12-01T10:00:00Z');
  await snap(db, 30, P(10));
  const r = await snap(db, 30, P(99));
  assert.equal(r.saved, false); assert.equal(r.previous, null);
  const row = await db.one(`select payload->'items'->'SHOPEE|1'->>0 u, count(*) over () n from public.commerce_change_snapshots_v1`);
  assert.equal(row.u, '10'); assert.equal(Number(row.n), 1);
});

withDb('importação nova: devolve a foto da anterior, separada por janela (30/60/90)', async (db) => {
  await imp(db, '2026-12-01T10:00:00Z');
  await snap(db, 30, P(10)); await snap(db, 60, P(20));
  await imp(db, '2026-12-03T10:00:00Z');
  const r30 = await snap(db, 30, P(7));
  assert.equal(r30.saved, true); assert.equal(r30.previous.payload.items['SHOPEE|1'][0], 10);
  const r60 = await snap(db, 60, P(5));
  assert.equal(r60.previous.payload.items['SHOPEE|1'][0], 20, 'a janela de 60 dias nunca devolve a de 30');
});

withDb('retenção: guarda só as 10 importações mais recentes por janela', async (db) => {
  for (let i = 1; i <= 12; i++) { await imp(db, `2026-11-${String(i).padStart(2, '0')}T10:00:00Z`); await snap(db, 30, P(i)); }
  const rows = await db.q(`select payload->'items'->'SHOPEE|1'->>0 u from public.commerce_change_snapshots_v1 where days=30 order by import_at`);
  assert.equal(rows.length, 10); assert.equal(rows[0].u, '3'); assert.equal(rows[9].u, '12');
});

withDb('argumentos inválidos são recusados e nada é gravado', async (db) => {
  await imp(db, '2026-12-01T10:00:00Z');
  await assert.rejects(() => db.q(`select public.commerce_change_snapshot_v1('ads_actions',45,'{}'::jsonb)`), /ARGUMENTO_INVALIDO/);
  await assert.rejects(() => db.q(`select public.commerce_change_snapshot_v1('outro',30,'{}'::jsonb)`), /ARGUMENTO_INVALIDO/);
  await assert.rejects(() => db.q(`select public.commerce_change_snapshot_v1('ads_actions',30,'[]'::jsonb)`), /ARGUMENTO_INVALIDO/);
  assert.equal(Number((await db.one(`select count(*) n from public.commerce_change_snapshots_v1`)).n), 0);
});

withDb('permissões: só service_role executa; tabela fechada para anon/authenticated; reversão limpa tudo', async (db) => {
  const q = (r, f) => db.one(`select has_function_privilege('${r}', '${f}', 'execute') ok`).then((x) => x.ok);
  for (const f of ['public.commerce_change_snapshot_v1(text,int,jsonb)', 'public.commerce_import_marker_v1()']) {
    assert.equal(await q('service_role', f), true, f); assert.equal(await q('anon', f), false, f); assert.equal(await q('authenticated', f), false, f);
  }
  const t = await db.one(`select has_table_privilege('anon','public.commerce_change_snapshots_v1','select') a, has_table_privilege('authenticated','public.commerce_change_snapshots_v1','select') b`);
  assert.equal(t.a, false); assert.equal(t.b, false);
  await db.main.query(ROLLBACK);
  assert.equal((await db.one(`select to_regclass('public.commerce_change_snapshots_v1') r`)).r, null);
});
