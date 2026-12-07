import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMarketDetails,normalizeMarketRegions,aggregateMarketDetails,marketProducts,marketRegionUnits} from '../src/ga/commerce-market-intelligence-logic.js';
const period={start:'2098-01-01',end:'2098-12-31'};
const region=normalizeMarketRegions({national:20,identified:14,unidentified:6,states:{35:7,29:3,31:4}});
const raw=[{sku:'VACMNATEST1',name:'Teste A',month:1,national:10,identified:10,unidentified:0,states:{35:7,29:3}},{sku:'VACMNATEST2',name:'Teste B',month:2,national:10,identified:4,unidentified:6,states:{31:4}}];
test('detalhes conciliam SKU, mês e UF sem atribuir destinos de outro SKU',()=>{
 const rows=normalizeMarketDetails(raw,region,'F',period);
 assert.equal(rows.length,2);
 assert.deepEqual(aggregateMarketDetails(rows),region);
 const products=marketProducts(rows,'35',false);
 assert.equal(products[0].sku,'VACMNATEST1');
 assert.equal(products[0].units,7);
 assert.equal(products[1].units,null);
 assert.equal(marketRegionUnits(products[0].regions,'31',true),0);
 assert.equal(marketRegionUnits(products[1].regions,'35',true),null);
});
test('rejeita total, UF, mês, sexo e SKU duplicado divergentes',()=>{
 for(const rows of [[...raw,raw[0]],[raw[0]], [{...raw[0],month:13},raw[1]],[{...raw[0],sku:'VACMNOTEST1'},raw[1]],[{...raw[0],states:{35:10}},raw[1]]])
  assert.equal(normalizeMarketDetails(rows,region,'F',period),null);
 assert.equal(normalizeMarketDetails([],normalizeMarketRegions({national:null,identified:0,unidentified:null,states:{}}),'F',period).length,0);
});
