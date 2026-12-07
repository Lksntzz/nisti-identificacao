// GA-035 — "marcar como visto" das novidades, num Postgres local descartável (dados fictícios). Rodar: npm run test:db
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, stopServer, newDb } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (p) => fs.readFileSync(path.join(here, '../../supabase', p), 'utf8');
const M1 = rd('migrations/20261204190000_commerce_change_snapshots_v1.sql'), M2 = rd('migrations/20261207180000_commerce_change_seen_v1.sql');
const DOWN = rd('rollback/20261207180000_commerce_change_seen_v1.down.sql');
before(async () => { await startServer(); });
after(async () => { await stopServer(); });
const DEPS = `create table if not exists public.commerce_amazon_sales_imports_v1 (id bigint generated always as identity primary key, finished_at timestamptz);`;
function withDb(name, fn) {
  test(name, async () => { const db = await newDb(); try { await db.main.query(DEPS); await db.main.query(M1); await db.main.query(M2); await fn(db); } finally { await db.close(); } });
}
const snap = (db, days) => db.one(`select public.commerce_change_snapshot_v1('ads_actions',$1,$2::jsonb) r`, [days, JSON.stringify({ v: 1, window: {}, items: {} })]).then((x) => x.r);
const imp = (db, at) => db.q(`insert into public.commerce_sales_import_batches(platform_code, source_filename, status, created_at, committed_at) values ('SHOPEE','fx.xlsx','COMMITTED',$1,$1)`, [at]);

withDb('importação nova começa como não vista; marcar vale para todas as janelas', async (db) => {
  await imp(db, '2026-12-01T10:00:00Z');
  assert.equal((await snap(db, 30)).seen, false);
  const m = (await db.one(`select public.commerce_change_seen_v1() r`)).r;
  assert.equal(m.marked, 1);
  assert.equal((await snap(db, 30)).seen, true);
  assert.equal((await snap(db, 60)).seen, true, 'janela criada depois também vale como vista');
});
withDb('marcar duas vezes não muda nada e nova importação volta a ser não vista', async (db) => {
  await imp(db, '2026-12-01T10:00:00Z'); await snap(db, 30);
  await db.one(`select public.commerce_change_seen_v1()`);
  assert.equal((await db.one(`select public.commerce_change_seen_v1() r`)).r.marked, 0);
  await imp(db, '2026-12-05T10:00:00Z');
  assert.equal((await snap(db, 30)).seen, false);
});
withDb('só o service_role executa e o rollback volta ao estado da GA-031', async (db) => {
  const g = await db.one(`select has_function_privilege('anon','public.commerce_change_seen_v1()','execute') a, has_function_privilege('service_role','public.commerce_change_seen_v1()','execute') s`);
  assert.equal(g.a, false); assert.equal(g.s, true);
  await db.main.query(DOWN);
  await imp(db, '2026-12-01T10:00:00Z');
  const r = await snap(db, 30);
  assert.equal('seen' in r, false);
  assert.equal((await db.one(`select count(*) n from information_schema.columns where table_name='commerce_change_snapshots_v1' and column_name='seen_at'`)).n, '0');
});
