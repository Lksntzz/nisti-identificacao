// GA-016 — Chromium real: Visão estratégica NOVA (?layout=novo) com API SIMULADA (dados fictícios, reaproveita o simulador do GA-013).
// NUNCA executar contra workers.dev, Supabase ou endpoints externos de produção.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {createSimulator,UNITS,NAME} from './strategic-view.mjs';

const BASE=process.env.NISTI_HARNESS_BASE||'http://127.0.0.1:4173';
const URL_VIEW=BASE+'/test-browser/harness/strategic-view-new.html';
const SHOTS=process.env.NISTI_SHOTS_DIR||'';
const tests=[];const test=(name,fn)=>tests.push({name,fn});
const num=n=>Number(n).toLocaleString('pt-BR');
async function open(browser,{sim=createSimulator(),viewport={width:1365,height:1100}}={}){
  const context=await browser.newContext({viewport,serviceWorkers:'block',locale:'pt-BR',timezoneId:'America/Sao_Paulo'});
  await context.route('**/api/**',sim.handler);
  const page=await context.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(URL_VIEW,{waitUntil:'domcontentloaded'});
  return {page,context,sim,errors};
}
const tid=(page,id)=>page.locator('[data-testid="'+id+'"]');
const pick=(page,id)=>page.locator('[aria-label="Conta"] button',{hasText:NAME[id]});
const text=(page,id)=>tid(page,id).innerText();
const ready=page=>page.waitForSelector('[data-testid="nsn-headline"]');
const FALL={dash:{totals:{cur_units:80,prev_units:100,cur_rev:1,prev_rev:1,listings:25}}};

test('(a) manchete de queda com os dois períodos comprovados',async b=>{
  const sim=createSimulator();sim.opts.mode.SHOPEE={over:FALL};
  const {page,context,errors}=await open(b,{sim});await ready(page);
  assert.equal(await tid(page,'nsn-headline').getAttribute('data-state'),'QUEDA');
  const t=await text(page,'nsn-headline');
  assert.match(t,/Vendas em queda de 20%/);assert.match(t,/20 unidades a menos que no período anterior\./);
  assert.match(await text(page,'nsn-change'),/▼ −20%/);
  assert.match(await text(page,'nsn-periods'),/Atual: \d{2}\/\d{2}\/2026 a \d{2}\/\d{2}\/2026/);
  if(SHOTS){mkdirSync(SHOTS,{recursive:true});await page.screenshot({path:SHOTS+'/novo-shopee-queda.png',fullPage:true});}
  assert.deepEqual(errors,[]);await context.close();
});
test('(a2) alta comprovada nas três contas, com números distintos',async b=>{
  const {page,context}=await open(b);await ready(page);
  for(const id of ['SHOPEE','ML_ANTIGO','ML_NOVO']){
    await pick(page,id).click();
    await page.waitForFunction(n=>document.querySelector('[data-testid="nsn-units-current"]')?.textContent===n,num(UNITS[id]));
    assert.equal(await tid(page,'nsn-headline').getAttribute('data-state'),'ALTA');
    assert.match(await text(page,'nsn-change'),/▲ \+/);
  }
  await context.close();
});
test('(b) período anterior não comprovado: "Variação não calculada", sem queda nem alta, e o motivo aparece',async b=>{
  const sim=createSimulator();sim.opts.mode.SHOPEE={proven:true,prevOk:false};
  const {page,context}=await open(b,{sim});await ready(page);
  assert.equal(await tid(page,'nsn-headline').getAttribute('data-state'),'NAO_CALCULADA');
  const t=await text(page,'nsn-headline');
  assert.match(t,/Variação não calculada/);assert.match(t,/A cobertura do período anterior não está comprovada\./);
  assert.doesNotMatch(t,/queda de|alta de|estáveis/i);
  assert.equal((await text(page,'nsn-change')).trim(),'—');
  await context.close();
});
test('(c) troca rápida de conta e resposta de outra conta',async b=>{
  const sim=createSimulator();sim.hold('SHOPEE',7);
  const {page,context,errors}=await open(b,{sim});
  await pick(page,'ML_ANTIGO').click();await pick(page,'ML_NOVO').click();
  await page.waitForFunction(n=>document.querySelector('[data-testid="nsn-units-current"]')?.textContent===n,num(UNITS.ML_NOVO));
  sim.release('SHOPEE',7);await page.waitForTimeout(400);
  assert.equal(await text(page,'nsn-units-current'),num(UNITS.ML_NOVO));
  assert.doesNotMatch(await page.locator('.nsn-root').innerText(),/Agenda Shopee|Capa Floral Shopee/);
  assert.deepEqual(errors,[]);await context.close();
  const sim2=createSimulator();sim2.opts.mode.SHOPEE={wrongPlatform:true};
  const o=await open(b,{sim:sim2});
  await o.page.waitForSelector('.nsn-error');
  assert.match(await o.page.locator('.nsn-root').innerText(),/não corresponde à conta ou ao período escolhidos e foi descartada/);
  assert.equal(await tid(o.page,'nsn-headline').count(),0);
  await o.context.close();
});
test('(d) indisponível não vira lista vazia; lista vazia diz isso',async b=>{
  const sim=createSimulator();sim.opts.mode.SHOPEE={failed:['overview']};
  const {page,context}=await open(b,{sim});await ready(page);
  const g=await text(page,'nsn-movers-growth');
  assert.match(g,/Consulta indisponível no momento/);assert.doesNotMatch(g,/Nenhum anúncio nesta lista/);
  assert.match(await text(page,'parts-down'),/Partes indisponíveis ou descartadas/);
  await context.close();
  const sim2=createSimulator();sim2.opts.mode.SHOPEE={over:{dash:{drops:{total:0,items:[]}}}};
  const o=await open(b,{sim:sim2});await ready(o.page);
  assert.match(await text(o.page,'nsn-movers-drops'),/Nenhum anúncio nesta lista\./);
  await o.context.close();
});
test('(d2) quedas e crescimentos lado a lado, com barra proporcional; "Ver todos" abre a tabela com busca e tráfego',async b=>{
  const {page,context}=await open(b);await ready(page);
  const drops=await tid(page,'nsn-movers-drops').boundingBox(),growth=await tid(page,'nsn-movers-growth').boundingBox();
  assert.ok(Math.abs(drops.y-growth.y)<4&&drops.x!==growth.x,'listas lado a lado');
  assert.match(await text(page,'nsn-movers-drops'),/10 → 2/);assert.match(await text(page,'nsn-movers-drops'),/▼ −8 un\./);
  assert.match(await text(page,'nsn-movers-growth'),/▲ \+30 un\./);
  assert.ok(await tid(page,'nsn-movers-drops').locator('.nsn-bar').count()>0,'barras nas quedas');
  const w=await tid(page,'nsn-movers-drops').locator('.nsn-bar i').first().evaluate(e=>e.style.width);assert.match(w,/^\d+(\.\d+)?%$/);
  assert.equal(await tid(page,'nsn-all-table').count(),0);
  await tid(page,'nsn-movers-growth').getByRole('button',{name:'Ver todos'}).click();
  await tid(page,'nsn-all-table').waitFor();
  assert.match(await text(page,'nsn-all-table'),/Visitas/);assert.match(await text(page,'traffic-period'),/relatório de \d{2}\/\d{2}\/2026 a \d{2}\/\d{2}\/2026/);
  await page.getByLabel('Buscar anúncio').fill('zzzz');
  assert.match(await text(page,'nsn-all-table'),/Nenhum anúncio corresponde à busca/);
  await context.close();
});
test('(e) selo de qualidade: verde só se comprovado, âmbar se não, vermelho com parte indisponível',async b=>{
  const ok=await open(b);await ready(ok.page);
  assert.equal(await tid(ok.page,'nsn-seal').getAttribute('data-tone'),'ok');await ok.context.close();
  const s1=createSimulator();s1.opts.mode.SHOPEE={proven:false,prevOk:false};
  const w=await open(b,{sim:s1});await ready(w.page);
  assert.equal(await tid(w.page,'nsn-seal').getAttribute('data-tone'),'warn');
  assert.equal(await tid(w.page,'nsn-headline').getAttribute('data-state'),'NAO_CALCULADA');await w.context.close();
  const s2=createSimulator();s2.opts.mode.SHOPEE={failed:['overview']};
  const d=await open(b,{sim:s2});await ready(d.page);
  assert.equal(await tid(d.page,'nsn-seal').getAttribute('data-tone'),'bad');await d.context.close();
});
test('(f) barra e faixa de avisos dentro da seção, visíveis e clicáveis; detalhes de qualidade abrem',async b=>{
  const sim=createSimulator();sim.opts.mode.SHOPEE={proven:false,prevOk:false};
  const {page,context}=await open(b,{sim});await ready(page);
  const root=await tid(page,'nsn-root').boundingBox(),bar=await tid(page,'nsn-toolbar').boundingBox(),al=await tid(page,'nsn-alerts').boundingBox();
  assert.ok(bar.y>=root.y-1&&al.y>=bar.y+bar.height-1,'barra no topo da seção e avisos logo abaixo');
  const hit=await page.evaluate(({x,y})=>{const e=document.elementFromPoint(x,y);return !!e?.closest('[data-testid="nsn-alerts"]');},{x:al.x+al.width/2,y:al.y+Math.min(al.height/2,10)});
  assert.equal(hit,true,'a faixa de avisos não está coberta por outro elemento');
  assert.equal(await page.locator('[data-testid="nsn-alerts"] .nsn-warn').count()>0,true);
  await page.getByRole('button',{name:'Ver detalhes de qualidade'}).click();
  await page.waitForSelector('#nsn-quality details[open]');
  assert.match(await text(page,'quality-body'),/não comprovada/);
  await context.close();
});
test('(g) título enorme e telas de 1280 e 390 px sem rolagem horizontal',async b=>{
  const long='Caderneta '.repeat(20)+'X'.repeat(120);
  for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
    const sim=createSimulator();sim.opts.mode.SHOPEE={over:{dash:{drops:{total:3,items:[{listing_id:2,platform:'SHOPEE',external_id:'B2',title:long,units:2,units_previous:10}]}}}};
    const {page,context}=await open(b,{sim,viewport});await ready(page);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),true,'rolagem horizontal em '+viewport.width);
    if(SHOTS)await page.screenshot({path:SHOTS+'/novo-shopee-'+viewport.width+'.png',fullPage:true});
    await context.close();
  }
});
test('evolução, categorias e anúncios mais vendidos funcionam; variação de categoria só com cobertura',async b=>{
  const {page,context}=await open(b);await ready(page);
  await page.getByRole('tab',{name:'Mensal'}).click();
  assert.match(await tid(page,'evo-table-monthly').textContent(),/Mês anterior/,'tabela mensal existe (dentro de details)');
  await page.getByRole('tab',{name:'Anúncios'}).click();
  assert.match(await text(page,'nsn-categories'),/anterior/i);
  await page.getByRole('tab',{name:'Categorias'}).click();
  assert.match(await text(page,'cat-note'),/Comparação anual/);
  await context.close();
});

if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const launchOpts=process.env.NISTI_CHROMIUM?{executablePath:process.env.NISTI_CHROMIUM,args:['--no-sandbox','--disable-gpu']}:{};
  const browser=await chromium.launch(launchOpts);
  let failed=0;
  for(const t of tests){
    try{await t.fn(browser);console.log('ok  - '+t.name);}
    catch(e){failed++;console.log('FAIL- '+t.name+'\n  '+String(e.message).split('\n').slice(0,6).join('\n  '));}
  }
  await browser.close();
  if(failed){console.log(failed+' falha(s)');process.exit(1);}
  console.log('Todos os '+tests.length+' testes de navegador (layout novo) passaram.');
}
