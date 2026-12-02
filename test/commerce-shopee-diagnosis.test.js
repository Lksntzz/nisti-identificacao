import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildDiagnosis,reportSpan,median} from '../src/ga/commerce-shopee-diagnosis-logic.js';

const it=(id,imp,vis,ord,rev)=>({item_id:String(id),listing_id:id,title:'Anúncio '+id,impressions:imp,clicks:vis,visitors:vis,orders:ord,revenue_paid:rev});
const ov=items=>({reports:[{id:8,filename:'x.xlsx',start:'2026-11-01',end:'2026-11-30'}],selected_id:8,items});

test('período do relatório: 30 dias e id selecionado',()=>{
  assert.deepEqual(reportSpan(ov([])),{id:8,filename:'x.xlsx',start:'2026-11-01',end:'2026-11-30',days:30});
  assert.equal(reportSpan({reports:[],selected_id:null}),null);
});
test('mediana ignora nulos',()=>{assert.equal(median([3,null,1,2]),2);assert.equal(median([]),null);});

test('muita visita, pouca compra: só quem passa do volume mínimo e converte menos da metade da loja',()=>{
  const d=buildDiagnosis(ov([
    it(1,1000,1000,50,500),   // loja: 5%
    it(2,5000,2000,10,100),   // 0,5% -> entra
    it(3,500,50,0,0),         // sem volume mínimo -> não entra
    it(4,2000,1000,40,400)
  ]));
  assert.equal(d.noConv.count,1);
  assert.equal(d.noConv.list[0].item_id,'2');
  assert.ok(d.noConv.list[0].gap>0);
});
test('potencial: converte bem, vende o mínimo e aparece menos que a mediana de quem já vende',()=>{
  const d=buildDiagnosis(ov([
    it(1,100000,3000,90,900),it(2,80000,2400,72,720),it(3,60000,1800,54,540),
    it(4,2000,100,10,100)    // 10% de conv, 10 pedidos, poucas impressões
  ]));
  assert.deepEqual(d.potential.list.map(i=>i.item_id),['4']);
});
test('concentração: soma só faturamento positivo e acha quantos fazem 80%',()=>{
  const d=buildDiagnosis(ov([it(1,1,1,1,800),it(2,1,1,1,100),it(3,1,1,1,100),it(4,1,1,0,0)]));
  assert.equal(d.concentration.selling,3);
  assert.equal(d.concentration.items_for_80,1);
  assert.equal(d.concentration.top10_share,1);
});
test('ativo sem pedido e sem tráfego suficiente; dado ausente não vira zero',()=>{
  const d=buildDiagnosis(ov([it(1,0,0,0,0),it(2,null,null,null,null),it(3,10,5,0,0)]));
  assert.equal(d.idle.count,2); // itens 1 e 3; o item 2 tem pedidos ausentes, não zero
  assert.equal(d.storeConv,0);
});
test('sem itens: tudo vazio e conversão nula',()=>{
  const d=buildDiagnosis({reports:[],items:[]});
  assert.equal(d.storeConv,null);assert.equal(d.noConv.count,0);assert.equal(d.concentration.top10_share,null);
});
test('ligações: rota GET, RPC só leitura e item no menu',()=>{
  const router=readFileSync(new URL('../src/ga/commerce-admin-router.js',import.meta.url),'utf8');
  const store=readFileSync(new URL('../src/ga/commerce-supabase-store.js',import.meta.url),'utf8');
  const app=readFileSync(new URL('../src/ga/commerce-admin-app-v2.jsx',import.meta.url),'utf8');
  assert.match(router,/method==='GET'&&pathname===BASE_PATH\+'\/shopee\/diagnosis'/);
  assert.match(store,/commerce_shopee_performance_overview_v1',\{p_report_id:id,p_compare_id:null\}/);
  assert.match(app,/id: 'shopeeDiagnosis'/);assert.match(app,/CommerceShopeeDiagnosis/);
});
