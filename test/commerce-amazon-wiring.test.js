import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const router=read('src/ga/commerce-admin-router.js');
const store=read('src/ga/commerce-amazon-store.js');
const ui=read('src/ga/commerce-amazon-import.jsx');
const sql=read('supabase/migrations/20261201120000_commerce_amazon_sales_v1.sql');

test('rotas da Amazon existem e validam a entrada',()=>{
  for(const r of ["'/amazon/sales'","'/amazon/sales/imports'","amazon\\/sales\\/imports"])assert.ok(router.includes(r),'rota ausente: '+r);
  assert.match(router,/lines\.length>1000/);
  assert.match(router,/Number\.isInteger\(l\.u\)&&l\.u>=0/);
});

test('store usa só funções SQL _v1 da Amazon',()=>{
  for(const f of ['commerce_amazon_sales_dashboard_v1','commerce_amazon_sales_import_start_v1','commerce_amazon_sales_import_lines_v2','commerce_amazon_sales_import_finish_v1'])assert.ok(store.includes(f),f);
});

test('migração: tabelas com RLS, funções só para service_role, chave (pedido, SKU)',()=>{
  assert.match(sql,/primary key \(order_no, sku\)/);
  assert.match(sql,/enable row level security/);
  assert.match(sql,/revoke all on function public\.%s from public, anon, authenticated/);
  assert.match(sql,/grant execute on function public\.%s to service_role/);
  assert.equal(/commerce_current_sales_listing_daily_v1/.test(sql.replace(/--.*$/gm,'')),false,'não pode mexer na view compartilhada');
});

test('tela lê o arquivo no navegador e envia só campos sem dado pessoal',()=>{
  assert.match(ui,/parseAmazonOrders\(await f\.text\(\)\)/);
  assert.equal(/CPF|e-mail Comprador|Endereço/.test(store+read('src/ga/commerce-amazon-logic.js').replace(/\/\/.*$/gm,'')),false);
  assert.match(ui,/\/finish/);
});

test('importação da Amazon fica na Central de Importações (Vendas), sem tela própria no menu',()=>{
  const c=read('src/ga/commerce-import-center.jsx'),a=read('src/ga/commerce-admin-app-v2.jsx');
  assert.match(c,/\['AMAZON', 'Amazon \(relatório de pedidos\)'\]/);
  assert.match(c,/salesPlatform==='AMAZON'\?<Step/);
  assert.match(c,/<AmazonSalesImport onDone=\{onSalesChanged\}\/>/);
  assert.ok(!/id: 'amazon'|CommerceAmazon\b/.test(a),'menu/tela "Vendas da Amazon" removidos');
  assert.ok(!fs.existsSync(new URL('../src/ga/commerce-amazon.jsx',import.meta.url)));
});

test('fonte da Amazon: relatório de pedidos da Amazon, cancelado remove linha (função v2, só service_role)',()=>{
  const m=read('supabase/migrations/20261201240000_commerce_amazon_import_pedidos_v2.sql');
  assert.match(m,/units<0 or units>10000/);assert.match(m,/delete from commerce_amazon_sales_lines_v1 l using src s/);
  assert.match(m,/revoke all on function public\.commerce_amazon_sales_import_lines_v2/);assert.match(m,/grant execute on function public\.commerce_amazon_sales_import_lines_v2\(bigint, jsonb\) to service_role/);
  assert.match(read('src/ga/commerce-amazon-logic.js'),/America\/Sao_Paulo/);
});

test('importador da Amazon carrega as cores da própria classe (botão não pode ficar branco sobre branco)',()=>{
  assert.match(read('src/ga/commerce-amazon-import.jsx'),/className="amz-root amz-up is-embedded"/);
  assert.match(read('src/ga/commerce-amazon.css'),/\.amz-root\{--bg:#fff[^}]*--bar2:#4f7be8/);
});

test('versão dos dados inclui as importações da Amazon (senão o cache do banco mostra o Dashboard vazio)',()=>{
  const m=read('supabase/migrations/20261201260000_commerce_data_version_amazon_v1.sql');
  assert.match(m,/commerce_amazon_sales_imports_v1/);assert.match(m,/finished_at is not null/);assert.match(m,/trecho esperado 1x/);
});
