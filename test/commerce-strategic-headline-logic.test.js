// GA-016 — regras puras de apresentação da Visão estratégica nova (manchete, listas, selo de qualidade). Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {STABLE_PCT,isNewLayout,brDate,pctText,headline,movers,qualitySeal,slowPeriodNote} from '../src/ga/commerce-strategic-headline-logic.js';

const mk=(over={})=>({status:'OK',units:{current:1500,previous:2000,change_pct:-25,verified:{current:true,previous:true}},
  coverage:{current:{proven:true},previous:{proven:true}},parts:{dashboard:'OK',overview:'OK'},notices:[],...over});
const withUnits=(u,rest={})=>mk({units:{current:1500,previous:2000,change_pct:null,verified:{current:true,previous:true},...u},...rest});

test('headline: queda comprovada',()=>{
  const h=headline(withUnits({current:6000,previous:6500,change_pct:-7.7}));
  assert.equal(h.state,'QUEDA');assert.equal(h.title,'Vendas em queda de 7,7%');
  assert.equal(h.detail,'500 unidades a menos que no período anterior.');
  assert.equal(h.diff,-500);assert.equal(h.change_pct,-7.7);
});
test('headline: alta comprovada',()=>{
  const h=headline(withUnits({current:1742,previous:1639,change_pct:6.3}));
  assert.equal(h.state,'ALTA');assert.equal(h.title,'Vendas em alta de 6,3%');
  assert.equal(h.detail,'103 unidades a mais que no período anterior.');
});
test('headline: variação 0 ou abaixo de 1% em módulo é estável, nunca "queda de 0%"',()=>{
  assert.equal(STABLE_PCT,1);
  for(const p of [0,0.9,-0.9]){
    const h=headline(withUnits({current:1000,previous:1000,change_pct:p}));
    assert.equal(h.state,'ESTAVEL');assert.equal(h.title,'Vendas estáveis');
  }
  assert.equal(headline(withUnits({current:1010,previous:1000,change_pct:1})).state,'ALTA');
  assert.equal(headline(withUnits({current:990,previous:1000,change_pct:-1})).state,'QUEDA');
});
test('headline: sem variação calculada nunca diz queda nem alta; o motivo vem da cobertura',()=>{
  const prev=headline(withUnits({verified:{current:true,previous:false}}));
  assert.equal(prev.state,'NAO_CALCULADA');assert.equal(prev.title,'Variação não calculada');
  assert.equal(prev.detail,'A cobertura do período anterior não está comprovada.');
  assert.equal(prev.diff,null);assert.equal(prev.change_pct,null);
  const cur=headline(withUnits({verified:{current:false,previous:false}}));
  assert.equal(cur.detail,'A cobertura do período atual não está comprovada.');
  const zero=headline(withUnits({current:50,previous:0}));
  assert.equal(zero.state,'NAO_CALCULADA');
  assert.equal(zero.detail,'Os dois períodos precisam estar comprovados e o anterior precisa ter vendas.');
  for(const h of [prev,cur,zero])assert.doesNotMatch(h.title+h.detail,/queda de|alta de|estáveis/i);
});
test('headline: sem informação',()=>{
  const h=headline(mk({status:'SEM_INFORMACAO'}));
  assert.equal(h.state,'SEM_INFORMACAO');assert.equal(h.diff,null);assert.equal(h.change_pct,null);
});

const items=n=>Array.from({length:n},(_,i)=>({listing_id:i+1,external_id:'X'+(i+1),title:'Anúncio '+(i+1),units:10-i,units_previous:20}));
test('movers: corta no limite, calcula a diferença e repete a nota de ordem',()=>{
  const m=movers({available:true,kind:'CONFIRMADO',total:13,items:items(8),ordering_note:'ordem do servidor'},5);
  assert.equal(m.available,true);assert.equal(m.candidate,false);assert.equal(m.total,13);
  assert.equal(m.items.length,5);assert.equal(m.items[0].from,20);assert.equal(m.items[0].to,10);assert.equal(m.items[0].diff,-10);
  assert.equal(m.items[0].title,'Anúncio 1');assert.equal(m.note,'ordem do servidor');
});
test('movers: candidato; indisponível não vira lista vazia confirmada; grupo nulo',()=>{
  assert.equal(movers({available:true,kind:'CANDIDATO',total:null,items:items(2)}).candidate,true);
  const down=movers({available:false,items:[]});
  assert.equal(down.available,false);assert.deepEqual(down.items,[]);
  const none=movers(null);
  assert.equal(none.available,false);assert.deepEqual(none.items,[]);
  const empty=movers({available:true,kind:'CONFIRMADO',total:0,items:[]});
  assert.equal(empty.available,true);assert.deepEqual(empty.items,[]);
});

test('qualitySeal: verde só com cobertura comprovada, partes ok e nenhum aviso essencial',()=>{
  assert.equal(qualitySeal(mk()).tone,'ok');
  const warn=qualitySeal(mk({coverage:{current:{proven:true},previous:{proven:false}}}));
  assert.equal(warn.tone,'warn');assert.match(warn.text,/cobertura não comprovada/);
  assert.equal(qualitySeal(mk({coverage:{current:{proven:false},previous:{proven:true}}})).tone,'warn');
  assert.equal(qualitySeal(mk({notices:[{kind:'BASE_UNIDADES_DIVERGENTE'}]})).tone,'warn');
  assert.equal(qualitySeal(mk({parts:{dashboard:'INDISPONIVEL'}})).tone,'bad');
  assert.equal(qualitySeal(mk({parts:{dashboard:'RESPOSTA_INVALIDA'}})).tone,'bad');
});

test('isNewLayout, brDate e pctText',()=>{
  for(const s of ['','?layout=novo','?x=1','?layout=','?layout=velho']) assert.equal(isNewLayout(s),true);
  assert.equal(isNewLayout('?layout=antigo'),false);
  assert.equal(brDate('2026-11-20'),'20/11/2026');
  assert.equal(brDate(null),'—');assert.equal(brDate('abc'),'—');
  assert.equal(pctText(7.7),'7,7');assert.equal(pctText(-7.7),'7,7');assert.equal(pctText(null),'—');
});

test('headline expõe se as unidades de cada período foram verificadas (revisão final)',()=>{
  const h=headline({status:'OK',units:{current:0,previous:null,change_pct:null,verified:{current:false,previous:false}}});
  assert.equal(h.current_verified,false);
  assert.equal(h.previous_verified,false);
  const ok=headline({status:'OK',units:{current:10,previous:20,change_pct:-50,verified:{current:true,previous:true}}});
  assert.equal(ok.current_verified,true);
});

test('movers: barra proporcional em unidades, relativa à maior diferença da lista; sem diferença = sem barra',()=>{
  const m=movers({available:true,kind:'CONFIRMADO',total:3,items:[
    {listing_id:'a',title:'A',units_previous:10,units:0},{listing_id:'b',title:'B',units_previous:10,units:5},{listing_id:'c',title:'C',units_previous:null,units:3}]});
  assert.deepEqual(m.items.map(i=>i.bar),[100,50,null]);
  const z=movers({available:true,kind:'CONFIRMADO',items:[{listing_id:'a',title:'A',units_previous:4,units:4}]});
  assert.equal(z.items[0].bar,0);
});

test('slowPeriodNote: só Shopee com 30 dias ou mais avisa que pode demorar e vir incompleto',()=>{
  assert.equal(slowPeriodNote('SHOPEE',7),null);
  for(const d of [30,60,90]) assert.match(slowPeriodNote('SHOPEE',d),/podem demorar/);
  for(const p of ['ML_ANTIGO','ML_NOVO']) for(const d of [7,30,60,90]) assert.equal(slowPeriodNote(p,d),null);
});
