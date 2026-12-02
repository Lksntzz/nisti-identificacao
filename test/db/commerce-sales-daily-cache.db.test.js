// Cache das vendas diárias (Shopee, ML Novo, ML Antigo) — Postgres 17 local descartável, só dados FICTÍCIOS.
// Prova: (1) o cache nunca devolve número velho; (2) com o cache válido a resposta é idêntica ao cálculo ao vivo;
// (3) qualquer escrita nas tabelas de origem invalida o cache; (4) permissões fechadas ao público.
// Rodar: npm run test:db
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, stopServer, newDb } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION = fs.readFileSync(path.join(here, '../../supabase/migrations/20261202210000_commerce_sales_daily_cache_v1.sql'), 'utf8');
before(async () => { await startServer(); });
after(async () => { await stopServer(); });

async function withDb(name, fn) {
  test(name, async () => {
    const db = await newDb();
    try { await db.main.query(MIGRATION); await fn(db); } finally { await db.close(); }
  });
}
const batch = (db, platform, snap = 1) => db.one(
  `insert into commerce_sales_import_batches(platform_code, source_filename, status, snapshot_id, committed_at)
   values ($1,'f.xlsx','COMMITTED',$2,now()) returning id`, [platform, snap]).then((x) => x.id);
const shopee = (db, b, day, sku, units) => db.q(
  `insert into commerce_shopee_sales_sku_daily_v1(batch_id, sale_date, sku_norm, units, orders_with_item, product_revenue) values ($1,$2::date,$3,$4::int,$4::int,$4::int*10)`, [b, day, sku, units]);
async function ml(db, b, day, ext, units) {
  await db.q(`insert into commerce_sales_import_stage_summary(batch_id, period_key, period_start, period_end, units, product_revenue) values ($1,$2::text,$2::date,$2::date,$3::int,$3::int*20)
              on conflict do nothing`, [b, day, units]);
  await db.q(`insert into commerce_sales_listing_daily_v1(batch_id, sale_date, external_listing_id, sku_norm, units, orders_with_item, product_revenue) values ($1,$2::date,$3,'S1',$4::int,$4::int,$4::int*20)`, [b, day, ext, units]);
}
const wrapper = (db, plat) => db.q(`select sale_date::text d, units::int u, revenue::numeric r from commerce_sales_daily_source_v2($1,'1900-01-01','2999-12-31') order by 1`, [plat]);
const live = (db, plat) => db.q(`select sale_date::text d, units::int u, revenue::numeric r from commerce_sales_daily_source_live_v2($1,'1900-01-01','2999-12-31') order by 1`, [plat]);
const refresh = (db) => db.one(`select commerce_sales_daily_cache_refresh_v1() r`).then((x) => x.r);
const state = (db) => db.one(`select gen::int, built_gen::int from commerce_sales_daily_cache_state_v1`);
async function seed(db) {
  const s = await batch(db, 'SHOPEE', 1); await shopee(db, s, '2026-11-01', 'A', 3); await shopee(db, s, '2026-11-02', 'A', 4); await shopee(db, s, '2026-11-02', 'B', 1);
  const n = await batch(db, 'ML_NOVO', 2); await ml(db, n, '2026-11-01', 'MLB1', 5); await ml(db, n, '2026-11-03', 'MLB2', 2);
  const a = await batch(db, 'ML_ANTIGO', 3); await ml(db, a, '2026-11-02', 'MLB9', 7);
}

withDb('sem cache construído, a resposta é a do cálculo ao vivo; depois do refresh é idêntica nas três plataformas', async (db) => {
  await seed(db);
  assert.equal((await state(db)).built_gen, null);
  for (const p of ['SHOPEE', 'ML_NOVO', 'ML_ANTIGO']) assert.deepEqual(await wrapper(db, p), await live(db, p));
  const r = await refresh(db);
  assert.ok(r.rows >= 5);
  const st = await state(db); assert.equal(st.built_gen, st.gen);
  for (const p of ['SHOPEE', 'ML_NOVO', 'ML_ANTIGO']) { const w = await wrapper(db, p); assert.ok(w.length > 0); assert.deepEqual(w, await live(db, p)); }
  const part = await db.q(`select sale_date::text d, units::int u from commerce_sales_daily_source_v2('SHOPEE','2026-11-02','2026-11-02')`);
  assert.deepEqual(part, [{ d: '2026-11-02', u: 5 }]);
});

withDb('com cache válido ele é realmente lido (prova com valor marcado) e plataforma fora da lista segue ao vivo', async (db) => {
  await seed(db); await refresh(db);
  await db.q(`update commerce_sales_daily_cache_v1 set units = units + 1000 where platform_code='SHOPEE'`);
  assert.ok((await wrapper(db, 'SHOPEE')).every((x) => x.u >= 1000), 'leu do cache');
  assert.deepEqual(await wrapper(db, 'AMAZON'), await live(db, 'AMAZON'));
  assert.deepEqual(await wrapper(db, 'XYZ'), []);
});

withDb('qualquer escrita nas tabelas de origem invalida o cache: nunca devolve número velho', async (db) => {
  await seed(db); await refresh(db);
  const writes = [
    (b) => db.q(`insert into commerce_shopee_sales_sku_daily_v1(batch_id, sale_date, sku_norm, units, orders_with_item, product_revenue) values ($1,'2026-11-10','Z',9,9,90)`, [b.s]),
    (b) => db.q(`update commerce_shopee_sales_sku_daily_v1 set units = units + 1 where batch_id = $1 and sale_date='2026-11-01'`, [b.s]),
    (b) => db.q(`delete from commerce_shopee_sales_sku_daily_v1 where batch_id = $1 and sale_date='2026-11-10'`, [b.s]),
    (b) => ml(db, b.n, '2026-11-20', 'MLB5', 6),
    (b) => db.q(`update commerce_sales_import_batches set committed_at = now() where id = $1`, [b.a]),
    (b) => db.q(`delete from commerce_sales_listing_daily_v1 where batch_id = $1 and sale_date='2026-11-20'`, [b.n]),
  ];
  const ids = { s: (await db.one(`select id from commerce_sales_import_batches where platform_code='SHOPEE'`)).id,
    n: (await db.one(`select id from commerce_sales_import_batches where platform_code='ML_NOVO'`)).id,
    a: (await db.one(`select id from commerce_sales_import_batches where platform_code='ML_ANTIGO'`)).id };
  for (const w of writes) {
    await w(ids);
    const st = await state(db); assert.notEqual(st.built_gen, st.gen, 'cache invalidado pela escrita');
    for (const p of ['SHOPEE', 'ML_NOVO', 'ML_ANTIGO']) assert.deepEqual(await wrapper(db, p), await live(db, p), 'sem cache, igual ao vivo');
    await refresh(db);
    for (const p of ['SHOPEE', 'ML_NOVO', 'ML_ANTIGO']) assert.deepEqual(await wrapper(db, p), await live(db, p), 'cache refeito, igual ao vivo');
  }
  await db.q(`truncate commerce_sales_listing_daily_v1`);
  const st = await state(db); assert.notEqual(st.built_gen, st.gen, 'truncate também invalida');
  assert.deepEqual(await wrapper(db, 'ML_NOVO'), await live(db, 'ML_NOVO'));
});

withDb('escrita aberta em outra transação não contamina: o cache só some depois da confirmação, junto com os dados', async (db) => {
  await seed(db); await refresh(db);
  const other = await db.client();
  await other.query('begin');
  await other.query(`insert into commerce_shopee_sales_sku_daily_v1(batch_id, sale_date, sku_norm, units, orders_with_item, product_revenue)
    values ((select id from commerce_sales_import_batches where platform_code='SHOPEE'),'2026-11-15','Q',50,50,500)`);
  // outra conexão ainda não enxerga nem o dado nem o gen novo: cache válido e igual ao que ela vê ao vivo
  assert.deepEqual(await wrapper(db, 'SHOPEE'), await live(db, 'SHOPEE'));
  assert.ok(!(await wrapper(db, 'SHOPEE')).some((x) => x.d === '2026-11-15'));
  await other.query('commit');
  assert.ok((await wrapper(db, 'SHOPEE')).some((x) => x.d === '2026-11-15'), 'depois do commit, vem ao vivo com o dado novo');
  const st = await state(db); assert.notEqual(st.built_gen, st.gen);
});

withDb('refresh que perde a corrida (gen muda no meio) deixa o cache ignorado; permissões fechadas ao público', async (db) => {
  await seed(db); await refresh(db);
  await db.q(`update commerce_sales_daily_cache_state_v1 set gen = gen + 1`);
  assert.deepEqual(await wrapper(db, 'SHOPEE'), await live(db, 'SHOPEE'));
  const grants = await db.q(`select p.proname,
      has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u
    from pg_proc p where p.proname in ('commerce_sales_daily_source_v2','commerce_sales_daily_cache_refresh_v1','commerce_sales_daily_cache_bump_v1')`);
  assert.equal(grants.length, 3);
  for (const g of grants) { assert.equal(g.a, false, g.proname); assert.equal(g.u, false, g.proname); }
  const tbl = await db.q(`select c.relname, c.relrowsecurity rls, has_table_privilege('anon', c.oid, 'select') a, has_table_privilege('authenticated', c.oid, 'select') u
    from pg_class c where c.relname in ('commerce_sales_daily_cache_v1','commerce_sales_daily_cache_state_v1')`);
  for (const t of tbl) { assert.equal(t.rls, true); assert.equal(t.a, false); assert.equal(t.u, false); }
});
