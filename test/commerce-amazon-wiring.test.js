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
  assert.match(router,/Number\.isInteger\(l\.u\)/);
});

test('store usa só funções SQL _v1 da Amazon',()=>{
  for(const f of ['commerce_amazon_sales_dashboard_v1','commerce_amazon_sales_import_start_v1','commerce_amazon_sales_import_lines_v1','commerce_amazon_sales_import_finish_v1'])assert.ok(store.includes(f),f);
});

test('migração: tabelas com RLS, funções só para service_role, chave (pedido, SKU)',()=>{
  assert.match(sql,/primary key \(order_no, sku\)/);
  assert.match(sql,/enable row level security/);
  assert.match(sql,/revoke all on function public\.%s from public, anon, authenticated/);
  assert.match(sql,/grant execute on function public\.%s to service_role/);
  assert.equal(/commerce_current_sales_listing_daily_v1/.test(sql.replace(/--.*$/gm,'')),false,'não pode mexer na view compartilhada');
});

test('tela lê o arquivo no navegador e envia só campos sem dado pessoal',()=>{
  assert.match(ui,/parseBlingSales\(await f\.text\(\)\)/);
  assert.equal(/CPF|e-mail Comprador|Endereço/.test(store+read('src/ga/commerce-amazon-logic.js').replace(/\/\/.*$/gm,'')),false);
  assert.match(ui,/\/finish/);
});

test('importação da Amazon fica na Central de Importações (Vendas), sem tela própria no menu',()=>{
  const c=read('src/ga/commerce-import-center.jsx'),a=read('src/ga/commerce-admin-app-v2.jsx');
  assert.match(c,/\['AMAZON', 'Amazon \(pedidos do Bling\)'\]/);
  assert.match(c,/salesPlatform==='AMAZON'\?<Step/);
  assert.match(c,/<AmazonSalesImport onDone=\{onSalesChanged\}\/>/);
  assert.ok(!/id: 'amazon'|CommerceAmazon\b/.test(a),'menu/tela "Vendas da Amazon" removidos');
  assert.ok(!fs.existsSync(new URL('../src/ga/commerce-amazon.jsx',import.meta.url)));
});
