import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {storeConversion,funnelFor} from '../src/ga/commerce-listing-funnel-logic.js';

const it=(visits,orders,imp=1000,clicks=100)=>({visits,orders,impressions:imp,clicks,start:'2026-11-01',end:'2026-11-30'});
const perf={items:{a:it(1000,50),b:it(2000,10),c:it(null,null),d:it(0,0)}};

test('conversão da loja soma contagens e ignora dado ausente',()=>{
  assert.equal(storeConversion(perf),60/3000);
  assert.equal(storeConversion({items:{}}),null);assert.equal(storeConversion(null),null);
});
test('funil do anúncio: conversão, CTR e selo só com volume mínimo',()=>{
  const sc=storeConversion(perf);
  const b=funnelFor(perf.items.b,sc);
  assert.equal(b.conv,10/2000);assert.equal(b.ctr,0.1);assert.equal(b.flag,'MUITA_VISITA_POUCA_COMPRA');
  assert.equal(funnelFor(perf.items.a,sc).flag,null);
  assert.equal(funnelFor(it(50,0),sc).flag,null); // poucas visitas: não conclui
});
test('sem relatório, sem visitas ou sem taxa da loja: nada de zero inventado',()=>{
  assert.equal(funnelFor(undefined,0.02),null);
  const f=funnelFor(it(0,0,0,0),0.02);
  assert.equal(f.conv,null);assert.equal(f.ctr,null);assert.equal(f.flag,null);
  assert.equal(funnelFor(it(500,1),null).flag,null);
});
test('lista de anúncios: coluna Funil Shopee só para Shopee e busca o relatório mais recente',()=>{
  const ui=readFileSync(new URL('../src/ga/commerce-ad-manager.jsx',import.meta.url),'utf8');
  assert.match(ui,/shopee\/performance\/latest/);
  assert.match(ui,/item\.source==='SHOPEE'\?funnelFor\(/);
  assert.match(ui,/<th title="[^"]*">Funil Shopee<\/th>/);
});

test('Desempenho: colunas opcionais Impressões, CTR e Pedidos no seletor "+ Colunas"',()=>{
  const ui=readFileSync(new URL('../src/ga/commerce-dashboard.jsx',import.meta.url),'utf8');
  assert.match(ui,/\['impr','Impressões'\],\['ctr','CTR'\],\['orders','Pedidos'\]/);
  assert.match(ui,/pf\.clicks\/pf\.impressions\*100/); // CTR = cliques ÷ impressões, recalculado
  assert.match(ui,/showImpr&&<th/);assert.match(ui,/showCtr&&<td/);assert.match(ui,/showOrders&&<td/);
});
