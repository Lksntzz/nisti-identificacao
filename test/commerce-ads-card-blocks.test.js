import test from 'node:test';
import assert from 'node:assert/strict';
import {cardBlocks} from '../src/ga/commerce-ads-changes-logic.js';
import {readFileSync} from 'node:fs';

const L=(platform,id,units,title)=>({platform,listing_id:id,external_listing_id:'x'+id,title,units_cur:units});
const ads={listings:[L('SHOPEE',1,0,'A'),L('SHOPEE',2,5,'B'),L('SHOPEE',3,30,'C'),L('SHOPEE',4,2,'D'),L('SHOPEE',5,9,'E'),L('ML_NOVO',9,0,'F'),L('AMAZON',7,10,'G')]};
const by={'SHOPEE|1':{kind:'stopped',units_prev:8,delta:-8},'SHOPEE|2':{kind:'fell',units_prev:20,delta:-15},'SHOPEE|3':{kind:'up',units_prev:10,delta:20},
  'SHOPEE|4':{kind:'resumed',units_prev:0,delta:2},'SHOPEE|5':{kind:'down',units_prev:20,delta:-11},'ML_NOVO|9':{kind:'stopped',units_prev:4,delta:-4}};
const changes={first:false,since:{import_at:'2026-12-02T10:00:00Z'},import_at:'2026-12-07T10:00:00Z',summary:{},by_listing:by};

test('card: até 3 por plataforma, paradas e quedas primeiro, e o total real da plataforma', () => {
  const r=cardBlocks(ads,changes);
  const sh=r.blocks.find(b=>b.platform==='SHOPEE');
  assert.equal(sh.total,5);
  assert.deepEqual(sh.items.map(i=>i.title),['A','B','D']);
  assert.equal(r.blocks[0].platform,'SHOPEE');
});
test('card: plataforma sem mudança não aparece e o item leva o id para abrir o anúncio', () => {
  const r=cardBlocks(ads,changes);
  assert.equal(r.blocks.some(b=>b.platform==='AMAZON'),false);
  assert.deepEqual(r.blocks.find(b=>b.platform==='ML_NOVO').items[0],{platform:'ML_NOVO',listing_id:9,external_listing_id:'x9',title:'F',kind:'stopped',delta:-4,units_prev:4,units_cur:0});
});
test('card: primeira importação (sem foto anterior) não inventa novidade', () => {
  const r=cardBlocks(ads,{first:true,since:null,by_listing:{}});
  assert.equal(r.first,true);assert.deepEqual(r.blocks,[]);
});
test('card: sem dados nunca quebra', () => {
  assert.deepEqual(cardBlocks(null,null).blocks,[]);
});
test('ligações: o card só aparece com onOpenAd e o anúncio abre pelo foco', () => {
  const app=readFileSync('src/ga/commerce-admin-app-v2.jsx','utf8'),ads2=readFileSync('src/ga/commerce-ads-actions.jsx','utf8'),rt=readFileSync('src/ga/commerce-admin-router.js','utf8');
  assert.match(app,/onOpenAd=\{\(f\) => \{ setAdsFocus/);
  assert.match(app,/<CommerceAdsActions focus=\{adsFocus\} \/>/);
  assert.match(ads2,/focus\.listing_id/);
  assert.match(rt,/view'\)==='card'/);
});

import {chipCounts,filterRows,showUpdateChip,changedSet} from '../src/ga/commerce-ads-actions-logic.js';
test('chip Atualização: só aparece com novidade não vista, no nível Anúncios', () => {
  const ch={first:false,seen:false,by_listing:{'SHOPEE|1':{kind:'stopped'}}};
  assert.equal(showUpdateChip(ch,true),true);
  assert.equal(showUpdateChip({...ch,seen:true},true),false,'depois de marcado como visto some');
  assert.equal(showUpdateChip({...ch,first:true},true),false,'sem foto anterior não aparece');
  assert.equal(showUpdateChip({...ch,by_listing:{}},true),false,'sem mudança não aparece');
  assert.equal(showUpdateChip(ch,false),false,'nível Variações não tem o chip');
  assert.equal(showUpdateChip(null,true),false);
});
test('chip Atualização: filtra só os anúncios que mudaram e respeita a busca', () => {
  const rows=[{platform:'SHOPEE',listing_id:1,group:'PAROU',title:'Mochila azul'},{platform:'SHOPEE',listing_id:2,group:'OK',title:'Carrinho'},{platform:'AMAZON',listing_id:1,group:'OK',title:'Outro'}];
  const changed=changedSet({by_listing:{'SHOPEE|1':{},'SHOPEE|2':{}}});
  assert.deepEqual(filterRows(rows,{chip:'ATUALIZ',changed}).map(r=>r.title),['Mochila azul','Carrinho']);
  assert.deepEqual(filterRows(rows,{chip:'ATUALIZ',changed,search:'carr'}).map(r=>r.title),['Carrinho']);
  assert.equal(chipCounts(rows,changed).ATUALIZ,2);
  assert.deepEqual(filterRows(rows,{chip:'ATUALIZ'}),[],'sem conjunto não mostra nada');
});
