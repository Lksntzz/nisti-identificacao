import test from 'node:test';
import assert from 'node:assert/strict';
import {amazonUfCode,parseCsv,parseAmazonOrders,chunkLines,lastClosedMonth,buildAmazonView,classify,filterSkus,ymAdd,pct} from '../src/ga/commerce-amazon-logic.js';

// Dados fictícios (o repositório é público: nada de pedido real).

test('parseCsv lê ; com aspas, aspas duplicadas e quebra de linha dentro do campo',()=>{
  const r=parseCsv('a;"b;c";"d ""x"" e"\r\n"f\ng";h;\r\n');
  assert.deepEqual(r,[['a','b;c','d "x" e'],['f\ng','h','']]);
});

const HEAD='amazon-order-id\tpurchase-date\torder-status\titem-status\tsku\tquantity\tcurrency\titem-price\titem-promotion-discount\tcpf\tship-city';
const ar=(o,d,st,sku,q,p,disc='0')=>[o,d,st==='Cancelled'?'Cancelled':'Shipped',st,sku,q,st==='Cancelled'?'':'BRL',p,disc,'12345678900','Cidade'].join('\t');
const tsv=(...r)=>[HEAD,...r].join('\r\n');

test('parseAmazonOrders: soma pedido+SKU, usa o dia de São Paulo, tira cancelado e não leva dado pessoal',()=>{
  const r=parseAmazonOrders(tsv(
    ar('A1','2026-12-01T02:26:34+00:00','Shipped','AAA','1','49.90'),   // 30/11 23:26 em Brasília
    ar('A1','2026-12-01T02:26:34+00:00','Shipped','AAA','2','99.80','10.00'),
    ar('A2','2026-11-02T13:00:00+00:00','Pending','','1','10.00'),
    ar('A3','2026-11-03T13:00:00+00:00','Cancelled','BBB','0','')));
  assert.deepEqual(r.errors,[]);
  assert.deepEqual(r.lines.find(l=>l.o==='A1'),{o:'A1',s:'AAA',d:'2026-11-30',u:3,r:139.7});
  assert.deepEqual(r.lines.find(l=>l.o==='A3'),{o:'A3',s:'BBB',d:'2026-11-03',u:0,r:0}); // vai como u=0: remove o que já existia
  assert.deepEqual(Object.keys(r.lines[0]).sort(),['d','o','r','s','u']);
  assert.equal(r.summary.units,4);assert.equal(r.summary.orders,2);assert.equal(r.summary.withoutSku,1);assert.equal(r.summary.cancelled,1);
  assert.equal(r.summary.first,'2026-11-02');assert.equal(r.summary.last,'2026-11-30');
  assert.equal(JSON.stringify(r).includes('12345678900'),false);
});

test('parseAmazonOrders bloqueia arquivo com problema em vez de estimar',()=>{
  assert.match(parseAmazonOrders('a\tb\r\n1\t2').errors[0],/não parece o relatório/);
  assert.match(parseAmazonOrders(tsv(ar('A1','31/02/2026','Shipped','A','1','1.00'))).errors[0],/Linha 2: data inválida/);
  assert.match(parseAmazonOrders(tsv(ar('A1','2026-11-01T10:00:00+00:00','Shipped','A','1.5','1.00'))).errors[0],/quantidade inválida/);
  assert.match(parseAmazonOrders(tsv(ar('A1','2026-11-01T10:00:00+00:00','Shipped','A','1','abc'))).errors[0],/valor inválido/);
  const usd=parseAmazonOrders(tsv(ar('A1','2026-11-01T10:00:00+00:00','Shipped','A','1','1.00').replace('BRL','USD')));
  assert.match(usd.errors[0],/moeda/);
  const bad=parseAmazonOrders(tsv(ar('A1','2026-11-01T10:00:00+00:00','Shipped','A','1','1.00'),ar('','2026-11-01T10:00:00+00:00','Shipped','A','1','1.00')));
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

test('amazonUfCode: sigla, nome com ou sem acento, texto estragado e CEP como reserva',()=>{
  assert.equal(amazonUfCode('SP',''),'35');assert.equal(amazonUfCode('Sp',''),'35');
  assert.equal(amazonUfCode('São Paulo',''),'35');assert.equal(amazonUfCode('SAO  PAULO',''),'35');assert.equal(amazonUfCode('SÃ£o PAULO',''),'35');
  assert.equal(amazonUfCode('Distrito Federal',''),'53');assert.equal(amazonUfCode('pernambuco',''),'26');assert.equal(amazonUfCode('Rio de janeiro',''),'33');
  assert.equal(amazonUfCode('Mato Grosso do Sul',''),'50');assert.equal(amazonUfCode('Mato Grosso',''),'51');
  assert.equal(amazonUfCode('RIO','21230-354'),'33');            // nome incompleto: vale o CEP
  assert.equal(amazonUfCode('','69053020'),'13');assert.equal(amazonUfCode('','69301-000'),'14');assert.equal(amazonUfCode('','73700000'),'52');
  assert.equal(amazonUfCode('XX','123'),null);assert.equal(amazonUfCode('',''),null);
});

test('parseAmazonOrders: leva só o código do estado (nunca CEP ou endereço) e não perde o estado ao somar itens repetidos',()=>{
  const head=HEAD+'\tship-state\tship-postal-code';
  const row=(o,sku,q,st,cep)=>ar(o,'2026-11-02T13:00:00+00:00','Shipped',sku,q,'10.00')+'\t'+st+'\t'+cep;
  const r=parseAmazonOrders([head,row('B1','AAA','1','SP','01310100'),row('B1','AAA','1','','01310100'),row('B2','BBB','1','Pernambuco','50000000'),row('B3','CCC','1','','')].join('\r\n'));
  assert.deepEqual(r.errors,[]);
  assert.equal(r.lines.find(l=>l.o==='B1').f,'35');assert.equal(r.lines.find(l=>l.o==='B2').f,'26');assert.equal('f' in r.lines.find(l=>l.o==='B3'),false);
  assert.equal(r.summary.withUf,3);assert.equal(r.summary.units,4);
  assert.equal(JSON.stringify(r).includes('01310100'),false);assert.equal(JSON.stringify(r).includes('50000000'),false);
});
