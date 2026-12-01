import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCsv,parseBlingSales,chunkLines,lastClosedMonth,buildAmazonView,classify,filterSkus,ymAdd,pct} from '../src/ga/commerce-amazon-logic.js';

// Dados fictícios (o repositório é público: nada de pedido real).
const HEAD='"Número pedido";"Nome Comprador";"Data";"SKU";"Quantidade";"Valor Total"';
const csv=(...rows)=>'﻿'+[HEAD,...rows].join('\r\n');
const row=(o,d,sku,q,v)=>`"${o}";"Fulano; de Tal";"${d}";"${sku}";"${q}";"${v}"`;

test('parseCsv lê ; com aspas, aspas duplicadas e quebra de linha dentro do campo',()=>{
  const r=parseCsv('a;"b;c";"d ""x"" e"\r\n"f\ng";h;\r\n');
  assert.deepEqual(r,[['a','b;c','d "x" e'],['f\ng','h','']]);
});

test('parseBlingSales soma pedido+SKU repetido, aceita vírgula decimal e não leva dado pessoal',()=>{
  const r=parseBlingSales(csv(row('1','01/11/2026','AAA','1,00','49,90'),row('1','01/11/2026','AAA','2,00','99,80'),row('2','02/11/2026','','1,00','10,00')));
  assert.deepEqual(r.errors,[]);
  assert.equal(r.lines.length,2);
  assert.deepEqual(r.lines[0],{o:'1',s:'AAA',d:'2026-11-01',u:3,r:149.7});
  assert.deepEqual(Object.keys(r.lines[0]).sort(),['d','o','r','s','u']);
  assert.equal(r.summary.units,4);assert.equal(r.summary.orders,2);assert.equal(r.summary.withoutSku,1);
  assert.equal(r.summary.first,'2026-11-01');assert.equal(r.summary.last,'2026-11-02');
});

test('parseBlingSales bloqueia arquivo com problema em vez de estimar',()=>{
  assert.match(parseBlingSales('a;b\r\n1;2').errors[0],/Faltam colunas/);
  assert.match(parseBlingSales(csv(row('1','31/02/2026','A','1,00','1,00'))).errors[0],/Linha 2: data inválida/);
  assert.match(parseBlingSales(csv(row('1','01/11/2026','A','1,50','1,00'))).errors[0],/quantidade inválida/);
  assert.match(parseBlingSales(csv(row('1','01/11/2026','A','1,00','abc'))).errors[0],/valor inválido/);
  const bad=parseBlingSales(csv(row('1','01/11/2026','A','1,00','1,00'),row('','01/11/2026','A','1,00','1,00')));
  assert.equal(bad.lines.length,0);assert.match(bad.errors[0],/sem número de pedido/);
});

test('chunkLines divide em partes de no máximo 500',()=>{
  const c=chunkLines(Array.from({length:1203},(_,i)=>i));
  assert.deepEqual(c.map(x=>x.length),[500,500,203]);
});

test('lastClosedMonth: mês só é fechado se a última data é o último dia',()=>{
  assert.deepEqual(lastClosedMonth('2026-11-30'),{closed:'2026-11',partial:null});
  assert.deepEqual(lastClosedMonth('2026-11-17'),{closed:'2026-10',partial:'2026-11'});
  assert.equal(lastClosedMonth(null),null);
  assert.equal(ymAdd('2026-01',-1),'2025-12');assert.equal(ymAdd('2025-12',1),'2026-01');
});

test('classify usa limiares 20% e 60% e trata volume baixo',()=>{
  assert.equal(classify(5,5),'pouco');
  assert.equal(classify(0,50),'parou');
  assert.equal(classify(20,100),'caiu_muito');
  assert.equal(classify(70,100),'caiu');
  assert.equal(classify(100,100),'estavel');
  assert.equal(classify(130,100),'subiu');
  assert.equal(classify(30,0),'novo');
  assert.equal(pct(10,0),null);
});

const month=(m,units)=>({m,units,orders:units,revenue:units*40});
function data(){
  const months=[];
  for(let i=1;i<=12;i++)months.push(month(`2025-${String(i).padStart(2,'0')}`,100));
  for(let i=1;i<=11;i++)months.push(month(`2026-${String(i).padStart(2,'0')}`,50));
  return {first_date:'2025-01-01',last_date:'2026-11-30',months,skus:[
    {sku:'A',name:'Produto A',asin:'B0A',in_catalog:true,total:600,by_month:{'2025-09':30,'2025-10':30,'2025-11':30,'2026-09':5,'2026-10':5,'2026-11':5}},
    {sku:'B',name:'Produto B',asin:null,in_catalog:true,total:90,by_month:{'2025-09':10,'2025-10':10,'2025-11':10,'2026-09':0}},
    {sku:'C',name:null,asin:null,in_catalog:true,total:60,by_month:{'2026-09':20,'2026-10':20,'2026-11':20}},
    {sku:'(sem SKU)',name:null,asin:null,in_catalog:false,total:3,by_month:{'2026-11':3}}]};
}
test('buildAmazonView compara mês, trimestre e ano com o mesmo período do ano anterior',()=>{
  const v=buildAmazonView(data());
  assert.equal(v.closedMonth,'2026-11');assert.equal(v.partialMonth,null);
  assert.equal(v.cards.month.change,-50);
  assert.equal(v.cards.quarter.units,150);assert.equal(v.cards.quarter.base,300);assert.equal(v.cards.quarter.change,-50);
  assert.equal(v.cards.year.units,550);assert.equal(v.cards.year.base,1100);
  assert.equal(v.table.length,12);assert.equal(v.table[0].cells[1].units,50);assert.equal(v.table[11].cells[1].units,null);
  assert.equal(v.table[0].change,-50);
  const by=Object.fromEntries(v.skus.map(s=>[s.sku,s.status]));
  assert.deepEqual(by,{A:'caiu_muito',B:'parou',C:'novo','(sem SKU)':'pouco'});
  assert.equal(v.withoutSku,3);
});

test('sem cobertura do ano anterior a variação não é calculada (ausência não é zero)',()=>{
  const d=data();d.months=d.months.filter(m=>m.m>='2026-01');
  const v=buildAmazonView(d);
  assert.equal(v.cards.month.change,null);assert.equal(v.cards.month.covered,false);
  assert.equal(buildAmazonView({months:[]}),null);
});

test('mês em andamento não entra como fechado nem como queda',()=>{
  const d=data();d.last_date='2026-11-17';
  const v=buildAmazonView(d);
  assert.equal(v.closedMonth,'2026-10');assert.equal(v.partialMonth,'2026-11');
  assert.equal(v.table[10].change,null);
});

test('filterSkus filtra por situação e busca, ordenando pela maior perda',()=>{
  const v=buildAmazonView(data());
  assert.deepEqual(filterSkus(v.skus,'parou','').map(s=>s.sku),['B']);
  assert.deepEqual(filterSkus(v.skus,'caiu','').map(s=>s.sku),['A','B']);
  assert.deepEqual(filterSkus(v.skus,'subiu','').map(s=>s.sku),['C']);
  assert.deepEqual(filterSkus(v.skus,'todos','produto a').map(s=>s.sku),['A']);
  assert.equal(filterSkus(v.skus,'todos','')[0].sku,'A');
});
