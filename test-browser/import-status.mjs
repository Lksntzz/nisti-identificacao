// GA-033 — Chromium real: quadro de Importações com API SIMULADA (dados fictícios, nos formatos reais da função SQL).
// Cobre cores por idade, combinações que não existem, botão Importar pré-selecionando plataforma, erro do quadro sem derrubar o histórico,
// só GET e celular. NUNCA executar contra workers.dev, Supabase ou endpoints externos de produção.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const BASE=process.env.NISTI_HARNESS_BASE||'http://127.0.0.1:4173';
const URL_VIEW=BASE+'/test-browser/harness/import-status.html';
const SHOTS=process.env.NISTI_SHOTS_DIR||'';
const tests=[];const test=(name,fn)=>tests.push({name,fn});
const iso=(daysAgo,hh=17)=>{const d=new Date(Date.now()-daysAgo*86400000);d.setUTCHours(hh,0,0,0);return d.toISOString();};
const day=daysAgo=>iso(daysAgo).slice(0,10);
const CELLS=[
  {platform:'SHOPEE',kind:'sales',last_at:iso(0),period_start:null,period_end:day(0),count:70,pending:2},
  {platform:'ML_ANTIGO',kind:'sales',last_at:iso(4),period_start:null,period_end:day(4),count:13,pending:0},
  {platform:'ML_NOVO',kind:'sales',last_at:iso(20),period_start:null,period_end:day(20),count:8,pending:0},
  {platform:'AMAZON',kind:'sales',last_at:iso(5),period_start:'2026-01-05',period_end:day(5),count:22,pending:0},
  {platform:'SHOPEE',kind:'performance',last_at:iso(5),period_start:day(35),period_end:day(6),count:7,pending:0},
  {platform:'AMAZON',kind:'performance',last_at:iso(0),period_start:day(90),period_end:day(1),count:2,pending:0},
  {platform:'SHOPEE',kind:'ads',last_at:iso(40),period_start:day(41),period_end:day(40),count:3,pending:0},
  {platform:'SHOPEE',kind:'catalog',last_at:iso(25),period_start:null,period_end:null,count:286,pending:0}
];
const HISTORY={items:[],coverage:[],total:0};

function createSimulator(){
  const calls=[];const opts={statusFail:false};
  const handler=async route=>{
    const req=route.request(),url=new URL(req.url());
    calls.push({path:url.pathname,method:req.method()});
    const json=(b,s=200)=>route.fulfill({status:s,contentType:'application/json',body:JSON.stringify(b)});
    if(req.method()!=='GET')return json({error:'Escrita bloqueada no teste'},403);
    if(url.pathname==='/api/admin/commerce/imports/status')return opts.statusFail?json({error:'Função indisponível.'},500):json({cells:CELLS,generated_at:new Date().toISOString()});
    if(url.pathname==='/api/admin/commerce/sales/import-history')return json(HISTORY);
    return json({});
  };
  return {calls,opts,handler};
}
async function open(browser,{sim=createSimulator(),viewport={width:1280,height:900}}={}){
  const context=await browser.newContext({viewport});
  const page=await context.newPage();
  await page.route('**/api/**',sim.handler);
  await page.goto(URL_VIEW);
  return {page,context,sim};
}
const cell=(page,row,col)=>page.locator('[data-testid="import-matrix"] tbody tr').filter({has:page.locator('th',{hasText:new RegExp('^'+row+'$')})}).locator('td').nth(typeof col==='number'?col:COL[col]);
const COL={sales:0,performance:1,ads:2,aftercare:3,catalog:4};

test('quadro: cada célula recebe a cor da idade e tipos inexistentes ficam apagados',async b=>{
  const {page,context}=await open(b);
  await page.waitForSelector('[data-testid="import-matrix"] td[data-state="ok"]');
  assert.equal(await page.locator('[data-testid="import-matrix"] tbody tr').count(),4);
  assert.equal(await page.locator('[data-testid="import-matrix"] thead th').count(),6);
  const st=(r,k)=>cell(page,r,COL[k]).getAttribute('data-state');
  assert.equal(await st('Shopee','sales'),'ok');
  assert.equal(await st('ML Antigo','sales'),'warn');
  assert.equal(await st('ML Novo','sales'),'late');
  assert.equal(await st('Amazon','sales'),'warn');
  assert.equal(await st('Amazon','performance'),'ok');
  assert.equal(await st('Shopee','ads'),'late');
  assert.equal(await st('Shopee','catalog'),'ok');
  assert.equal(await st('Shopee','aftercare'),'never');
  assert.equal(await st('Amazon','ads'),'na');assert.equal(await st('ML Novo','aftercare'),'na');
  assert.equal(await cell(page,'Amazon',COL.ads).locator('button').count(),0,'tipo inexistente não tem botão');
  assert.match(await cell(page,'Shopee','sales').innerText(),/2 pendentes/);
  if(SHOTS)await page.screenshot({path:SHOTS+'/importacoes-desktop.png',fullPage:true});
  await context.close();
});

test('Importar numa célula abre a janela já na plataforma e no tipo certos',async b=>{
  const {page,context}=await open(b);
  await page.waitForSelector('[data-testid="import-matrix"] td[data-state="ok"]');
  await cell(page,'Amazon',COL.performance).getByRole('button',{name:/Importar/}).click();
  await page.waitForSelector('.nim-import-dialog');
  assert.equal(await page.locator('input[name="performance-platform"]:checked').evaluate(el=>el.parentElement.textContent.trim()),'Amazon');
  assert.match(await page.locator('.nim-import-dialog-heading').innerText(),/Desempenho/);
  await page.keyboard.press('Escape');await page.waitForSelector('.nim-import-dialog',{state:'detached'});
  await cell(page,'ML Antigo',COL.catalog).getByRole('button',{name:/Importar/}).click();
  await page.waitForSelector('.nim-import-dialog');
  assert.equal(await page.locator('#ml-import-account').inputValue(),'ANTIGO');
  await page.keyboard.press('Escape');await page.waitForSelector('.nim-import-dialog',{state:'detached'});
  await cell(page,'ML Novo','sales').getByRole('button',{name:/Importar/}).click();
  await page.waitForSelector('.nim-import-dialog');
  assert.match(await page.locator('.nim-import-dialog').innerText(),/Mercado Livre Novo/);
  await context.close();
});

test('falha do quadro: mensagem clara e o histórico de vendas continua na tela',async b=>{
  const sim=createSimulator();sim.opts.statusFail=true;
  const {page,context}=await open(b,{sim});
  await page.waitForSelector('.nis-error[role="alert"]');
  assert.match(await page.locator('.nis-error').innerText(),/histórico de vendas abaixo continua/);
  assert.equal(await page.locator('.nih-root').count(),1);
  await context.close();
});

test('só leitura: o quadro nunca escreve',async b=>{
  const {page,context,sim}=await open(b);
  await page.waitForSelector('[data-testid="import-matrix"] td[data-state="ok"]');
  assert.deepEqual([...new Set(sim.calls.map(c=>c.method))],['GET']);
  assert.ok(sim.calls.some(c=>c.path==='/api/admin/commerce/imports/status'));
  await context.close();
});

test('tema escuro do GA e tema claro: texto das células sempre legível (contraste mínimo 4,5), seja qual for o tema do sistema operacional',async b=>{
  for(const [osScheme,gaDark] of [['dark',false],['light',true],['dark',true],['light',false]]){
    const context=await b.newContext({viewport:{width:1280,height:900},colorScheme:osScheme});
    const page=await context.newPage();await page.route('**/api/**',createSimulator().handler);await page.goto(URL_VIEW);
    if(gaDark)await page.evaluate(()=>document.documentElement.classList.add('ga-dark'));
    await page.waitForSelector('[data-testid="import-matrix"] td[data-state="ok"]');
    const ratio=await page.evaluate(()=>{
      const rgb=c=>c.match(/[\d.]+/g).slice(0,3).map(Number),lum=([r,g,b])=>{const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);};return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b);};
      const bg=el=>{for(let n=el;n;n=n.parentElement){const c=getComputedStyle(n).backgroundColor;if(c&&!/rgba\(.*,\s*0\)|transparent/.test(c))return c;}return 'rgb(255,255,255)';};
      const worst=[];
      for(const sel of ['.nis-main','.nis-import','.nis-when','tbody th']){
        const el=document.querySelector('td[data-state="ok"] '+sel)||document.querySelector(sel);
        const a=lum(rgb(getComputedStyle(el).color)),c=lum(rgb(bg(el))),hi=Math.max(a,c),lo=Math.min(a,c);
        worst.push((hi+0.05)/(lo+0.05));
      }
      return Math.min(...worst);
    });
    assert.ok(ratio>=4.5,'contraste '+ratio.toFixed(2)+' com sistema '+osScheme+' e GA '+(gaDark?'escuro':'claro'));
    if(SHOTS&&osScheme==='dark'&&gaDark)await page.screenshot({path:SHOTS+'/importacoes-escuro.png',fullPage:true});
    await context.close();
  }
});

test('celular: a tabela rola por dentro e a página não rola para o lado',async b=>{
  const {page,context}=await open(b,{viewport:{width:390,height:844}});
  await page.waitForSelector('[data-testid="import-matrix"] td[data-state="ok"]');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),true);
  if(SHOTS)await page.screenshot({path:SHOTS+'/importacoes-celular.png',fullPage:true});
  await context.close();
});

const launchOpts=process.env.NISTI_CHROMIUM?{executablePath:process.env.NISTI_CHROMIUM,args:['--no-sandbox','--disable-gpu']}:{};
const browser=await chromium.launch(launchOpts);
let failed=0;
for(const t of tests){
  try{await t.fn(browser);console.log('ok  - '+t.name);}
  catch(e){failed++;console.log('FAIL- '+t.name+'\n  '+String(e.message).split('\n').slice(0,6).join('\n  '));}
}
await browser.close();
if(failed){console.log(failed+' falha(s)');process.exit(1);}
console.log('Todos os '+tests.length+' testes de navegador passaram.');
