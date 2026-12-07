// GA-033 — quadro de importações (função só de leitura) num Postgres local descartável, só com dados FICTÍCIOS.
// Rodar: npm run test:db
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, stopServer, newDb } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION = fs.readFileSync(path.join(here, '../../supabase/migrations/20261207140000_commerce_import_status_v1.sql'), 'utf8');
const ROLLBACK = fs.readFileSync(path.join(here, '../../supabase/rollback/20261207140000_commerce_import_status_v1.down.sql'), 'utf8');
before(async () => { await startServer(); });
after(async () => { await stopServer(); });

// O harness já traz commerce_sales_import_batches; as demais tabelas existem só em produção, então entram aqui, mínimas.
const DEPS = `
create table if not exists public.commerce_amazon_sales_imports_v1 (id bigint generated always as identity primary key, finished_at timestamptz, first_date date, last_date date);
create table if not exists public.commerce_shopee_performance_reports_v1 (id bigint generated always as identity primary key, imported_at timestamptz, period_start date, period_end date);
create table if not exists public.commerce_amazon_performance_reports_v1 (id bigint generated always as identity primary key, imported_at timestamptz, period_start date, period_end date);
create table if not exists public.commerce_ml_performance_reports_v1 (id bigint generated always as identity primary key, account_code text, imported_at timestamptz, period_start date, period_end date);
create table if not exists public.commerce_shopee_ads_reports_v1 (id bigint generated always as identity primary key, inserted_at timestamptz, period_start date, period_end date);
create table if not exists public.commerce_shopee_aftercare_reports_v1 (id bigint generated always as identity primary key, imported_at timestamptz, period_start date, period_end date);
create table if not exists public.commerce_marketplaces (id bigint generated always as identity primary key, code text);
create table if not exists public.commerce_listings (id bigint generated always as identity primary key, marketplace_id bigint, account_code text, updated_at timestamptz, last_checked_at timestamptz);
`;
function withDb(name, fn) {
  test(name, async () => {
    const db = await newDb();
    try { await db.main.query(DEPS); await db.main.query(MIGRATION); await fn(db); } finally { await db.close(); }
  });
}
const status = db => db.one('select public.commerce_import_status_v1() r').then(x => x.r);
const cell = (r, platform, kind) => r.cells.find(c => c.platform === platform && c.kind === kind);

withDb('banco vazio: devolve lista vazia, sem erro', async db => {
  const r = await status(db);
  assert.deepEqual(r.cells, []); assert.ok(r.generated_at);
});

withDb('vendas: último lote aplicado por plataforma e lotes pendentes separados', async db => {
  const ins = (p, st, at, dt) => db.q(`insert into commerce_sales_import_batches(platform_code, source_filename, status, data_through, created_at, committed_at) values ($1,'fx.xlsx',$2,$3,$4,$5)`, [p, st, dt, at, st === 'COMMITTED' ? at : null]);
  await ins('SHOPEE', 'COMMITTED', '2026-12-01T10:00:00Z', '2026-11-30'); await ins('SHOPEE', 'COMMITTED', '2026-12-04T10:00:00Z', '2026-12-03');
  await ins('SHOPEE', 'STAGED', '2026-12-05T10:00:00Z', '2026-12-04'); await ins('ML_ANTIGO', 'STAGED', '2026-12-05T10:00:00Z', '2026-10-15');
  await db.q(`insert into commerce_amazon_sales_imports_v1(finished_at, first_date, last_date) values ('2026-12-02T10:00:00Z','2026-01-05','2026-11-30'), ('2026-12-03T10:00:00Z','2026-01-05','2026-12-02')`);
  const r = await status(db);
  const s = cell(r, 'SHOPEE', 'sales');
  assert.equal(s.period_end, '2026-12-03', 'o lote pendente não conta como dado aplicado'); assert.equal(s.count, 2); assert.equal(s.pending, 1);
  assert.equal(s.last_at.slice(0, 10), '2026-12-04');
  const ml = cell(r, 'ML_ANTIGO', 'sales');
  assert.equal(ml.count, 0); assert.equal(ml.pending, 1); assert.equal(ml.last_at, null);
  const a = cell(r, 'AMAZON', 'sales');
  assert.equal(a.period_start, '2026-01-05'); assert.equal(a.period_end, '2026-12-02'); assert.equal(a.count, 2);
});

withDb('desempenho: período é o do relatório MAIS RECENTE, não o maior período já importado', async db => {
  await db.q(`insert into commerce_amazon_performance_reports_v1(imported_at, period_start, period_end) values
    ('2026-12-02T10:00:00Z','2026-01-01','2026-11-30'), ('2026-12-07T10:00:00Z','2026-09-08','2026-12-06')`);
  await db.q(`insert into commerce_ml_performance_reports_v1(account_code, imported_at, period_start, period_end) values
    ('NOVO','2026-12-01T10:00:00Z','2026-11-01','2026-11-30'), ('NOVO','2026-12-04T10:00:00Z','2026-12-01','2026-12-03'), ('ANTIGO','2026-12-03T10:00:00Z','2026-11-01','2026-11-30')`);
  await db.q(`insert into commerce_shopee_performance_reports_v1(imported_at, period_start, period_end) values ('2026-12-02T10:00:00Z','2026-11-01','2026-11-30')`);
  const r = await status(db);
  const a = cell(r, 'AMAZON', 'performance');
  assert.equal(a.period_start, '2026-09-08'); assert.equal(a.period_end, '2026-12-06'); assert.equal(a.count, 2);
  assert.equal(cell(r, 'ML_NOVO', 'performance').period_end, '2026-12-03'); assert.equal(cell(r, 'ML_ANTIGO', 'performance').period_end, '2026-11-30');
  assert.equal(cell(r, 'SHOPEE', 'performance').count, 1);
});

withDb('ads, pós-venda e catálogo (ML separado por conta)', async db => {
  await db.q(`insert into commerce_shopee_ads_reports_v1(inserted_at, period_start, period_end) values ('2026-12-02T10:00:00Z','2026-12-01','2026-12-02')`);
  await db.q(`insert into commerce_shopee_aftercare_reports_v1(imported_at, period_start, period_end) values ('2026-12-02T11:00:00Z','2026-11-01','2026-11-30')`);
  await db.q(`insert into commerce_marketplaces(code) values ('SHOPEE'),('MERCADO_LIVRE'),('AMAZON')`);
  await db.q(`insert into commerce_listings(marketplace_id, account_code, updated_at, last_checked_at) values
    (1,null,'2026-11-17T10:00:00Z','2026-11-17T11:00:00Z'), (1,null,'2026-11-10T10:00:00Z',null),
    (2,'ANTIGO','2026-11-17T10:00:00Z',null), (2,'NOVO','2026-11-16T10:00:00Z',null), (3,null,'2026-12-01T10:00:00Z',null)`);
  const r = await status(db);
  assert.equal(cell(r, 'SHOPEE', 'ads').period_end, '2026-12-02'); assert.equal(cell(r, 'SHOPEE', 'aftercare').period_end, '2026-11-30');
  const c = cell(r, 'SHOPEE', 'catalog'); assert.equal(c.count, 2); assert.equal(new Date(c.last_at).toISOString().slice(0, 13), '2026-11-17T11');
  assert.equal(cell(r, 'ML_ANTIGO', 'catalog').count, 1); assert.equal(cell(r, 'ML_NOVO', 'catalog').count, 1); assert.equal(cell(r, 'AMAZON', 'catalog').count, 1);
});

withDb('só leitura e fechada: não altera nada, só service_role executa, reversão remove a função', async db => {
  await db.q(`insert into commerce_amazon_sales_imports_v1(finished_at, first_date, last_date) values ('2026-12-02T10:00:00Z','2026-01-05','2026-11-30')`);
  const before = await db.one(`select count(*) n from commerce_amazon_sales_imports_v1`);
  await status(db); await status(db);
  assert.equal((await db.one(`select count(*) n from commerce_amazon_sales_imports_v1`)).n, before.n);
  const f = r => db.one(`select has_function_privilege('${r}','public.commerce_import_status_v1()','execute') ok`).then(x => x.ok);
  assert.equal(await f('service_role'), true); assert.equal(await f('anon'), false); assert.equal(await f('authenticated'), false);
  const vol = await db.one(`select provolatile v from pg_proc where proname='commerce_import_status_v1'`); assert.equal(vol.v, 's');
  await db.main.query(ROLLBACK);
  assert.equal((await db.one(`select to_regproc('public.commerce_import_status_v1()') r`)).r, null);
});
