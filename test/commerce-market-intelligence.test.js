import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSinascCsv,summarizeMarket,marketRatio,prepareSinascYear,marketPeriod,observedMarketRatio,validateSinascYear,normalizeMarketRegions,marketRegionUnits,marketBirthMonths,rankRegions,smoothMonthly,coverageWarning,BR_UFS,regionSummary,shadeBins} from '../src/ga/commerce-market-intelligence-logic.js';
import {normalizeMarketPlatformSales,regionsFromStates,mlStateMaps} from '../src/ga/commerce-market-intelligence-store.js';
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
  assert.throws(()=>prepareSinascYear(parseSinascCsv(fixture),2025),/meses completos/);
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

test('ano parcial: meses completos com os dois sexos são aceitos; mês sem um dos sexos ou ano com mês faltando no meio de um sexo não',()=>{
  const header=fixture.split('\n')[0],rest=fixture.split('\n').slice(1);
  const build=months=>parseSinascCsv([header,...months.flatMap(m=>['F','M'].flatMap(sex=>rest.map(line=>line.replace(';2025;1;F;',';2025;'+m+';'+sex+';'))))].join('\n'));
  const eight=prepareSinascYear(build([1,2,3,4,5,6,7,8]),2025);
  assert.equal(eight.rows.length,448);
  assert.equal(validateSinascYear(eight),true);
  assert.deepEqual(marketBirthMonths(eight.rows,2025),[1,2,3,4,5,6,7,8]);
  const noMale=eight.rows.filter(r=>!(r.period==='2025-08-01'&&r.sex==='M'));
  assert.equal(validateSinascYear({...eight,rows:noMale}),false);
  assert.throws(()=>prepareSinascYear(build([1]).filter(r=>r.sex==='F'),2025),/meses completos/);
  const records=build([1,2,3]);
  assert.equal(summarizeMarket(records,{year:2025,sex:'F',through:3}).value>0,true);
  assert.equal(summarizeMarket(records,{year:2025,sex:'F'}).value,null);
});
test('período anual parcial termina no último mês com nascimentos',()=>{
  assert.deepEqual(marketPeriod('2026','','8'),{start:'2026-01-01',end:'2026-08-31'});
  assert.deepEqual(marketPeriod('2026','3','8'),{start:'2026-03-01',end:'2026-03-31'});
  assert.equal(marketPeriod('2026','','13'),null);
});
test('vendas por plataforma: soma Brasil por mês, sem inventar UF, cobertura exige todas as plataformas',()=>{
  const period={start:'2026-01-01',end:'2026-08-31'};
  const rows=[{platform:'SHOPEE',month:'2026-01-01',units:10},{platform:'ML_NOVO',month:'2026-01-01',units:5},{platform:'ML_NOVO',month:'2026-02-01',units:2}];
  const r=normalizeMarketPlatformSales(rows,{period,sex:'F',platform:'ALL',targets:['SHOPEE','ML_NOVO','ML_ANTIGO','AMAZON'],dqs:[null,null,null,null]});
  assert.equal(r.units,17);
  assert.deepEqual(r.monthly,[{month:1,units:15},{month:2,units:2}]);
  assert.deepEqual(r.regions.states,{});
  assert.equal(r.regions.complete,false);
  assert.equal(r.coverage_complete,false);
  assert.equal(marketRegionUnits(r.regions,'',false),17);
  assert.equal(marketRegionUnits(r.regions,'35',false),null);
  assert.throws(()=>normalizeMarketPlatformSales([{platform:'OUTRA',month:'2026-01-01',units:1}],{period,sex:'F',platform:'ALL',targets:['SHOPEE'],dqs:[null]}),/inválidas/);
});

test('GA-040: estados do Mercado Livre entram na região sem inventar o que não tem UF',()=>{
  const rows=[{platform:'ML_NOVO',month:'2026-01-01',units:10},{platform:'AMAZON',month:'2026-01-01',units:5}];
  const period={start:'2026-01-01',end:'2026-01-31'};
  const r=normalizeMarketPlatformSales(rows,{period,sex:'F',platform:'ALL',targets:['ML_NOVO','AMAZON'],dqs:[null,null],stateMaps:[{'35':6,'33':2}]});
  assert.deepEqual(r.regions,{national:15,identified:8,unidentified:7,states:{'35':6,'33':2},complete:false,coverage:100*8/15});
  assert.equal(marketRegionUnits(normalizeMarketRegions(r.regions),'35',false),6);
});
test('GA-040: estados somam entre plataformas, ignoram código inválido e descartam o que passa do total',()=>{
  assert.deepEqual(regionsFromStates(10,[{'35':3},{'35':2,'41':1},{'99':4,'ab':1}]).states,{'35':5,'41':1});
  const over=regionsFromStates(4,[{'35':5}]);
  assert.deepEqual(over,{national:4,identified:0,unidentified:4,states:{},complete:false,coverage:0});
  assert.equal(regionsFromStates(6,[{'35':6}]).complete,true);
  assert.deepEqual(mlStateMaps([{platform:'ML_NOVO',states:{'35':1}},{platform:'AMAZON',states:{'35':9}},{platform:'ML_ANTIGO'}],['ML_NOVO','ML_ANTIGO']),[{'35':1}]);
  assert.deepEqual(mlStateMaps([{platform:'ML_NOVO',states:{'35':1}},{platform:'AMAZON',states:{'35':9}}],['AMAZON']),[{'35':9}]);
});

test('rankRegions compara com a média e põe base pequena no fim',()=>{
  const r=rankRegions([
    {code:'35',name:'SP',units:100,value:1000},
    {code:'33',name:'RJ',units:40,value:1000},
    {code:'12',name:'AC',units:5,value:10},
    {code:'11',name:'RO',units:null,value:500},
  ],30);
  assert.deepEqual(r.map(x=>x.code),['35','33','12','11']);
  assert.equal(r[0].low,false);assert.equal(r[2].low,true);assert.equal(r[3].rel,null);
  assert.ok(r[0].rel>1&&r[1].rel<1);
  assert.equal(rankRegions([{code:'35',name:'SP',units:null,value:0}])[0].rel,null);
});

test('smoothMonthly: acumulado e média móvel de 3 meses ignoram mês sem dado',()=>{
  const m=smoothMonthly([{units:10,value:1000},{units:20,value:1000},{units:null,value:1000},{units:30,value:1000},{units:30,value:1000}]);
  assert.equal(m[0].acc,1);assert.equal(m[1].acc,1.5);assert.equal(m[2].acc,1.5);
  assert.equal(m[0].mov,null);assert.equal(m[1].mov,null);assert.equal(m[2].mov,null);assert.equal(m[3].mov,null);
  assert.equal(m[4].acc,90/4000*100);
  const n=smoothMonthly([{units:10,value:1000},{units:20,value:1000},{units:30,value:1000}]);
  assert.equal(n[2].mov,2);
  assert.deepEqual(smoothMonthly(null),[]);
});
test('coverageWarning avisa histórico não comprovado e baixa cobertura de estado',()=>{
  assert.equal(coverageWarning(true,{coverage:0.97}),null);
  assert.match(coverageWarning(false,null),/piso/);
  assert.match(coverageWarning(true,{coverage:0.5}),/50%/);
  assert.equal(coverageWarning(true,null),null);
});

test('regionSummary soma por região e exige todos os estados com venda',()=>{
  const rows=BR_UFS.map(u=>({code:u.code,value:1000,units:u.region==='N'?null:10}));
  const s=regionSummary(rows);
  assert.equal(s.length,5);
  const n=s.find(x=>x.id==='N'),se=s.find(x=>x.id==='SE');
  assert.equal(n.units,null);assert.equal(n.index,null);assert.equal(n.births,7000);
  assert.equal(se.units,40);assert.equal(se.births,4000);assert.equal(se.index,1);
  assert.equal(BR_UFS.length,27);
});
test('shadeBins divide em faixas e deixa sem dado como null',()=>{
  assert.deepEqual(shadeBins([0,10,5,null],5),[0,4,2,null]);
  assert.deepEqual(shadeBins([3,3],5),[4,4]);
  assert.deepEqual(shadeBins([null],5),[null]);
});
