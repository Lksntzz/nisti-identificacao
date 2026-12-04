import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSinascCsv,summarizeMarket,marketRatio,prepareSinascYear,marketPeriod,observedMarketRatio,validateSinascYear,normalizeMarketRegions,marketRegionUnits} from '../src/ga/commerce-market-intelligence-logic.js';
const fixture="nivel;ano;mes;sexo;nascimentos;indicador;fonte;situacao;codigo_uf;codigo_municipio_sinasc\nbrasil;2025;1;F;27;nascidos_vivos;SINASC;preliminar;;\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;11;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;11;110001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;12;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;12;120001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;13;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;13;130001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;14;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;14;140001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;15;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;15;150001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;16;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;16;160001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;17;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;17;170001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;21;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;21;210001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;22;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;22;220001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;23;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;23;230001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;24;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;24;240001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;25;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;25;250001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;26;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;26;260001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;27;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;27;270001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;28;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;28;280001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;29;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;29;290001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;31;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;31;310001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;32;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;32;320001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;33;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;33;330001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;35;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;35;350001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;41;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;41;410001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;42;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;42;420001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;43;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;43;430001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;50;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;50;500001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;51;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;51;510001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;52;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;52;520001\nuf;2025;1;F;1;nascidos_vivos;SINASC;preliminar;53;\nmunicipio;2025;1;F;1;nascidos_vivos;SINASC;preliminar;53;530001";
test('SINASC valida níveis sem somá-los juntos e distingue período incompleto',()=>{const rows=parseSinascCsv(fixture);assert.equal(summarizeMarket(rows,{year:2025,month:1,sex:'F'}).value,27);assert.equal(summarizeMarket(rows,{year:2025,sex:'F'}).value,null);assert.equal(summarizeMarket(rows,{year:2025,month:1,sex:'M'}).value,null);});
test('rejeita duplicidade, divergência e código inválido',()=>{assert.throws(()=>parseSinascCsv(fixture+'\n'+fixture.split('\n').at(-1)),/duplicado/);assert.throws(()=>parseSinascCsv(fixture.replace('F;27;','F;28;')),/divergente/);assert.throws(()=>parseSinascCsv(fixture.replace(';110001',';990001')),/inválido/);});
test('índice exige cobertura completa e denominador positivo',()=>{assert.equal(marketRatio(2,100,true),2);assert.equal(marketRatio(2,100,false),null);assert.equal(marketRatio(0,100,true),0);assert.equal(marketRatio(null,100,true),null);assert.equal(marketRatio(1,0,true),null);});

test('recorte anual e fevereiro bissexto',()=>{
  assert.deepEqual(marketPeriod('2025'),{start:'2025-01-01',end:'2025-12-31'});
  assert.deepEqual(marketPeriod('2024','2'),{start:'2024-02-01',end:'2024-02-29'});
  assert.equal(marketPeriod('2025','13'),null);
  assert.equal(marketPeriod(''),null);
});
test('histórico observado é referência distinta de cobertura comprovada',()=>{
  assert.equal(observedMarketRatio(2,100,1),2);
  assert.equal(observedMarketRatio(0,100,0),null);
  assert.equal(observedMarketRatio(null,100,1),null);
  assert.equal(marketRatio(2,100,false),null);
});
test('gravação anual rejeita ano incompleto, valores inválidos e totais divergentes',()=>{
  const header=fixture.split('\n')[0];
  const rest=fixture.split('\n').slice(1);
  const lines=Array.from({length:12},(_,i)=>i+1).flatMap(m=>['F','M'].flatMap(sex=>rest.map(line=>line.replace(';2025;1;F;', ';2025;'+m+';'+sex+';'))));
  const full=parseSinascCsv([header,...lines].join('\n'));
  const payload=prepareSinascYear(full,'2025');
  assert.equal(payload.rows.length,672);
  assert.equal(validateSinascYear(payload),true);
  assert.throws(()=>prepareSinascYear(parseSinascCsv(fixture),2025),/12 meses/);
  for(const rows of [payload.rows.slice(1),[payload.rows[1],...payload.rows.slice(1)],[{...payload.rows[0],value:28},...payload.rows.slice(1)],[{...payload.rows[0],value:27.5},...payload.rows.slice(1)]]){
    assert.equal(validateSinascYear({...payload,rows}),false);
  }
});

test('destinos parciais não viram vendas zero e precisam conciliar com o total nacional',()=>{
 const partial=normalizeMarketRegions({national:100,identified:80,unidentified:20,states:{35:80}});
 assert.equal(partial.coverage,80);
 assert.equal(partial.complete,false);
 assert.equal(marketRegionUnits(partial,'35'),80);
 assert.equal(marketRegionUnits(partial,'33'),null);
 assert.equal(marketRegionUnits(partial,''),100);
 const full=normalizeMarketRegions({national:100,identified:100,unidentified:0,states:{35:100}});
 assert.equal(marketRegionUnits(full,'33'),null);
 assert.equal(marketRegionUnits(full,'33',true),0);
 assert.equal(normalizeMarketRegions({national:100,identified:100,unidentified:0,states:{35:101}}),null);
 assert.equal(normalizeMarketRegions({national:100,identified:80,unidentified:0,states:{35:80}}),null);
 assert.equal(normalizeMarketRegions({national:100,identified:100,unidentified:0,states:{99:100}}),null);
 const missing=normalizeMarketRegions({national:null,identified:0,unidentified:null,states:{}});
 assert.equal(marketRegionUnits(missing,'35'),null);
});
