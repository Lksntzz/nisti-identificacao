// Desempenho da Amazon (Análise personalizada) — importação e leitura num Postgres 17 local descartável, só com dados FICTÍCIOS.
// A migração é só um ARQUIVO nesta etapa: aqui ela roda no banco de teste, nunca no Supabase.
// Rodar: npm run test:db
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, stopServer, newDb } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION = fs.readFileSync(path.join(here, '../../supabase/migrations/20261202190000_commerce_amazon_performance_v1.sql'), 'utf8')
  + fs.readFileSync(path.join(here, '../../supabase/migrations/20261202200000_commerce_amazon_performance_suggest_period_v1.sql'), 'utf8');

before(async () => { await startServer(); });
after(async () => { await stopServer(); });

const DEPS = `
create table public.commerce_marketplaces (id bigserial primary key, code text not null);
create table public.commerce_listings (id bigserial primary key, marketplace_id bigint, external_listing_id text, listing_status text,
  title text, account_code text, last_checked_at timestamptz);
create table public.fx_sales (platform_code text, sale_date date, external_listing_id text, units integer, product_revenue numeric default 0);
drop view public.commerce_current_sales_listing_daily_v1;
create view public.commerce_current_sales_listing_daily_v1 as select platform_code, sale_date, external_listing_id, units, product_revenue from public.fx_sales;
insert into public.commerce_marketplaces(code) values ('SHOPEE'), ('AMAZON');
`;

async function withDb(name, fn) {
  test(name, async () => {
    const db = await newDb();
    try {
      await db.main.query(DEPS);
      await db.main.query(MIGRATION);
      await fn(db);
    } finally { await db.close(); }
  });
}

const sha = (n) => String(n).padStart(64, '0');
const listing = (db, ext, title) => db.q(
  `insert into commerce_listings(marketplace_id,external_listing_id,listing_status,title) values ((select id from commerce_marketplaces where code='AMAZON'),$1,'ACTIVE',$2)`, [ext, title]);
const sale = (db, ext, day, units) => db.q(`insert into fx_sales(platform_code,sale_date,external_listing_id,units) values ('AMAZON',$1,$2,$3)`, [day, ext, units]);
const rep = (n = 1, start = '2026-01-01', end = '2026-11-29') => ({ sha256: sha(n), filename: `relatorio-${n}.xlsx`, start, end });
const row = (title, sessions, units, extra = {}) => ({ title, sessions, page_views: sessions * 2, buy_box: 99.5, units, orders: units, revenue: units * 40, ...extra });
const imp = (db, report, rows) => db.one(`select public.commerce_amazon_performance_import_v1($1::jsonb,$2::jsonb) r`, [JSON.stringify(report), JSON.stringify(rows)]).then((x) => x.r);
const latest = (db, id = null) => db.one(`select public.commerce_amazon_performance_latest_v1($1::bigint) r`, [id]).then((x) => x.r);

async function seed(db) {
  await listing(db, 'B000000001', 'Agenda Azul');
  await listing(db, 'B000000002', 'Caderno Rosa');
  await listing(db, 'B000000003', 'Planner Gestante');
  await listing(db, 'B000000004', 'Planner Gestante');
  await listing(db, 'B000000005', 'Sem Vendas Nenhuma');
  await sale(db, 'B000000003', '2026-05-10', 321);
  await sale(db, 'B000000004', '2026-05-10', 50);
}

withDb('casa por título único, desempata repetidos pelas unidades do GA e deixa o resto como pendência', async (db) => {
  await seed(db);
  const r = await imp(db, rep(), [
    row('Agenda Azul', 1000, 30), row('  caderno ROSA ', 500, 10),
    row('Planner Gestante', 5598, 318), row('Planner Gestante', 1544, 50),
    row('Título que não existe', 77, 1)
  ]);
  assert.equal(r.created, true);
  assert.equal(r.matched, 4); assert.equal(r.ambiguous, 0); assert.equal(r.unmatched, 1);
  assert.equal(r.sessions_total, 1000 + 500 + 5598 + 1544 + 77); assert.equal(r.sessions_matched, 1000 + 500 + 5598 + 1544);
  assert.deepEqual(r.pending.map((p) => p.title), ['Título que não existe']);
  assert.equal(r.units_total, 30 + 10 + 318 + 50 + 1); assert.equal(r.revenue_total, (30 + 10 + 318 + 50 + 1) * 40);
  assert.equal(r.ga_units, 371, 'vendas do GA no período do relatório, para conferência');
  const l = await latest(db);
  assert.equal(l.items.B000000003.visits, 5598); assert.equal(l.items.B000000004.visits, 1544);
  assert.equal(l.items.B000000001.conversion_pct, 3); // 30 / 1000
  assert.equal(l.items.B000000001.buy_box_pct, 99.5);
  assert.equal(l.items.B000000005, undefined, 'anúncio fora do relatório não ganha métrica inventada');
  const how = await db.q(`select external_listing_id,match_method from commerce_amazon_performance_rows_v1 order by row_no`);
  assert.deepEqual(how.map((x) => x.match_method), ['TITLE', 'TITLE', 'TITLE_UNITS', 'TITLE_UNITS', null]);
});

withDb('título repetido sem como separar pelas unidades fica AMBIGUOUS e fora das métricas', async (db) => {
  await listing(db, 'B000000003', 'Planner Gestante'); await listing(db, 'B000000004', 'Planner Gestante');
  await listing(db, 'B000000001', 'Agenda Azul'); await listing(db, 'B000000002', 'Caderno Rosa');
  await sale(db, 'B000000003', '2026-05-10', 100); await sale(db, 'B000000004', '2026-05-10', 102); // quase iguais
  const r = await imp(db, rep(), [row('Agenda Azul', 10, 1), row('Caderno Rosa', 20, 2), row('Planner Gestante', 900, 101)]);
  assert.equal(r.matched, 2); assert.equal(r.ambiguous, 1);
  const l = await latest(db);
  assert.deepEqual(Object.keys(l.items).sort(), ['B000000001', 'B000000002']);
  assert.equal(l.pending[0].status, 'AMBIGUOUS');
});

withDb('com ASIN na linha usa o ASIN; o mesmo anúncio nunca recebe duas linhas', async (db) => {
  await seed(db);
  const r = await imp(db, rep(), [
    row('qualquer nome', 100, 5, { asin: 'b000000001' }), row('Agenda Azul', 200, 9), row('Caderno Rosa', 50, 2)
  ]);
  assert.equal(r.matched, 2); assert.equal(r.ambiguous, 1);
  const l = await latest(db);
  assert.equal(l.items.B000000001.visits, 100, 'a primeira linha vence; a repetida vai para pendência');
  assert.equal(l.items.B000000002.visits, 50);
  const m = await db.q(`select match_method from commerce_amazon_performance_rows_v1 where row_no=1`);
  assert.equal(m[0].match_method, 'ASIN');
});

withDb('menos de 60% de linhas casadas recusa a importação e não deixa nada gravado', async (db) => {
  await seed(db);
  await assert.rejects(() => imp(db, rep(), [row('Agenda Azul', 10, 1), row('x1', 1, 1), row('x2', 1, 1), row('x3', 1, 1)]), /Só 1 de 4 linhas casaram/);
  const c = await db.one(`select (select count(*) from commerce_amazon_performance_reports_v1) rep,(select count(*) from commerce_amazon_performance_rows_v1) rows`);
  assert.equal(Number(c.rep), 0); assert.equal(Number(c.rows), 0);
});

withDb('arquivo repetido não duplica e dados inválidos são recusados', async (db) => {
  await seed(db);
  const rows = [row('Agenda Azul', 10, 1)];
  assert.equal((await imp(db, rep(), rows)).created, true);
  const again = await imp(db, rep(), rows);
  assert.equal(again.created, false);
  assert.equal(Number((await db.one(`select count(*) c from commerce_amazon_performance_reports_v1`)).c), 1);
  await assert.rejects(() => imp(db, rep(2, '2026-11-29', '2026-01-01'), rows), /inválido/);
  await assert.rejects(() => imp(db, rep(3), [row('Agenda Azul', -5, 1)]), /inválidas/);
  await assert.rejects(() => imp(db, rep(4), [{ sessions: 5, units: 1 }]), /inválidas/);
});

withDb('leitura: o relatório de período mais recente é o padrão e dá para escolher outro', async (db) => {
  await seed(db);
  const a = await imp(db, rep(1, '2026-01-01', '2026-11-29'), [row('Agenda Azul', 1000, 30)]);
  const b = await imp(db, rep(2, '2026-11-01', '2026-11-29'), [row('Agenda Azul', 100, 5)]);
  let l = await latest(db);
  assert.equal(l.reports.length, 2);
  assert.equal(l.selected.id, a.report_id, 'mesmo fim: vence o período mais longo');
  assert.equal(l.items.B000000001.visits, 1000);
  l = await latest(db, b.report_id);
  assert.equal(l.selected.id, b.report_id); assert.equal(l.items.B000000001.visits, 100);
  const c = await imp(db, rep(3, '2026-12-01', '2026-12-02'), [row('Agenda Azul', 7, 0)]);
  l = await latest(db);
  assert.equal(l.selected.id, c.report_id, 'fim mais recente vence');
  assert.equal(l.items.B000000001.conversion_pct, 0);
  assert.equal(l.selected.sessions_total, 7);
});

withDb('sem nenhum relatório a leitura devolve estrutura vazia', async (db) => {
  const l = await latest(db);
  assert.deepEqual(l.reports, []); assert.deepEqual(l.items, {}); assert.deepEqual(l.pending, []);
});

const suggest = (db, units, revenue, exported) => db.one(`select public.commerce_amazon_performance_suggest_period_v1($1::bigint,$2::numeric,$3::date) r`, [units, revenue, exported]).then((x) => x.r);
async function daily(db, from, to, units = 10) {
  await listing(db, 'B000000009', 'Agenda Azul');
  await db.q(`insert into fx_sales(platform_code,sale_date,external_listing_id,units,product_revenue)
    select 'AMAZON',g::date,'B000000009',$3::int+(extract(doy from g)::int*7%13),($3::int+(extract(doy from g)::int*7%13))*40 from generate_series($1::date,$2::date,interval '1 day') g`, [from, to, units]);
}

withDb('sugere o período do ano e o de um mês pelas vendas do GA; sem vendas ou entrada ruim devolve nulo', async (db) => {
  await daily(db, '2026-01-01', '2026-12-01');
  const tot = (a, b) => db.one(`select sum(units)::bigint u, sum(product_revenue) r from fx_sales where sale_date between $1 and $2`, [a, b]);
  const y = await tot('2026-01-01', '2026-11-29'), n = await tot('2026-11-01', '2026-11-29');
  const year = await suggest(db, y.u, y.r, '2026-12-02');
  assert.equal(year.start, '2026-01-01'); assert.equal(year.end, '2026-11-29');
  assert.equal(year.confident, true);
  const nov = await suggest(db, n.u, n.r, '2026-12-02');
  assert.deepEqual([nov.start, nov.end], ['2026-11-01', '2026-11-29']);
  const off = await suggest(db, n.u, 5000, '2026-12-02');
  assert.equal(off.confident, false, 'receita muito diferente não é confiável');
  assert.equal(await suggest(db, 0, 10, '2026-12-02'), null);
  assert.equal(await suggest(db, 100, 10, '2019-01-01'), null);
});

withDb('sem vendas da Amazon no GA, não há o que sugerir', async (db) => {
  assert.equal(await suggest(db, 100, 4000, '2026-12-02'), null);
});
