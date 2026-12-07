// Preview descartável: Chromium -> router real -> RPC simulada -> PostgreSQL real de CI.
// Não usa Worker remoto, Supabase, credenciais reais ou dados comerciais.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {chromium} from 'playwright';
import {handleCommerceAdminRequest} from '../src/ga/commerce-admin-router.js';
const container=process.env.GA_MARKET_DB_CONTAINER;
assert.match(container||'',/^ga-market-preview-[0-9]+-[0-9]+$/);
const base='http://127.0.0.1:4173', rpcBase='https://isolated-market.invalid';
const env={APP_ENV:'production',COMMERCE_DATA_SCOPE:'live',COMMERCE_COMMIT_ENABLED:'1',SUPABASE_URL:rpcBase,SUPABASE_SERVICE_ROLE_KEY:'synthetic-test-only'};
const sqlValue=v=>v===null?'null':"convert_from(decode('"+Buffer.from(String(v),'utf8').toString('hex')+"','hex'),'UTF8')";
function query(sql){
 const out=execFileSync('docker',['exec','-i',container,'psql','-h','127.0.0.1','-U','postgres','-d','postgres','-X','-qAt','-v','ON_ERROR_STOP=1'],{input:'set role service_role;\n'+sql+';\n',encoding:'utf8',timeout:10000});
 return JSON.parse(out.trim());
}
const originalFetch=globalThis.fetch;
globalThis.fetch=async (url,opts)=>{
 const u=new URL(url);assert.equal(u.origin,rpcBase,'Bloqueado acesso externo');assert.equal(opts.method,'POST');
 const p=JSON.parse(opts.body);let result;
 switch(u.pathname){
 case '/rest/v1/rpc/commerce_market_read_sinasc_v1':
  result=query('select public.commerce_market_read_sinasc_v1('+sqlValue(p.p_year)+'::integer)');break;
 case '/rest/v1/rpc/commerce_market_import_sinasc_v1':
  result=query('select public.commerce_market_import_sinasc_v1('+sqlValue(p.p_year)+'::integer,'+sqlValue(JSON.stringify(p.p_rows))+'::jsonb,'+sqlValue(p.p_filename)+','+sqlValue(p.p_actor)+')');break;
 case '/rest/v1/rpc/commerce_market_shopee_regions_v1':
  result=query('select public.commerce_market_shopee_regions_v1('+sqlValue(p.p_start)+'::date,'+sqlValue(p.p_end)+'::date,'+sqlValue(p.p_sex)+')');break;
 case '/rest/v1/rpc/commerce_data_quality_v1':
  // A cobertura GA-018 é simulada, não há as tabelas completas do marketplace nesta fixture.
  result={platform:p.p_platform,period:{start:p.p_start,end:p.p_end},sales:{status:'PARCIAL'}};break;
 default:throw Error('RPC não permitida: '+u.pathname);
 }
 return Response.json(result);
};
const ufs='11 12 13 14 15 16 17 21 22 23 24 25 26 27 28 29 31 32 33 35 41 42 43 50 51 52 53'.split(' ');
const header='nivel;ano;mes;sexo;nascimentos;indicador;fonte;situacao;codigo_uf;codigo_municipio_sinasc';
const csv=[header,...Array.from({length:12},(_,i)=>i+1).flatMap(m=>['F','M'].flatMap(sex=>{
 const v=sex==='F'?100:200,common=';nascidos_vivos;SINASC;preliminar;';
 return [`brasil;2098;${m};${sex};${v*27}${common};`,...ufs.flatMap(uf=>[`uf;2098;${m};${sex};${v}${common}${uf};`,`municipio;2098;${m};${sex};${v}${common}${uf};${uf}0001`])];
}))].join('\n');
let browser;
try{
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1365,height:1000}});
 const errors=[];
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==base)return route.abort();
  if(!u.pathname.startsWith('/api/'))return route.continue();
  if(!['/api/admin/commerce/market-intelligence/births','/api/admin/commerce/market-intelligence/sales'].includes(u.pathname))return route.abort();
  const response=await handleCommerceAdminRequest(new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.postData()!==null?{body:req.postData()}:{})}),env);
  return route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/test-browser/harness/market-intelligence.html');
 await page.getByText('Ainda não há base salva para o ano consultado.').waitFor();
 assert.equal(await page.locator('input[type=file]').count(),0);
 await page.getByRole('button',{name:'Ir para importações'}).click();
 await page.getByRole('button',{name:'Indicadores de mercado'}).waitFor();
 await page.getByText('Ainda não há base salva para o ano consultado.').waitFor();
 await page.locator('input[type=file]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await page.getByRole('button',{name:'Salvar Brasil e UFs no GA'}).click();
 await page.getByText('Base salva com sucesso.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Abrir Inteligência de Mercado'}).click();
 await page.getByText('Base do GA',{exact:true}).waitFor();
 assert.equal(await page.locator('input[type=file]').count(),0);
 const k=page.locator('.ndb-kpis');
 await k.getByText('20',{exact:true}).waitFor();
 assert.match(await k.innerText(),/32[.\s]?400/);
 await page.getByLabel('Produto',{exact:true}).selectOption('VACMNATEST');
 assert.match(await k.innerText(),/100,00%/);
 await page.getByRole('button',{name:'Ver categoria inteira'}).click();
 await page.getByLabel('Período',{exact:true}).selectOption('1');
 await page.getByLabel('Região',{exact:true}).selectOption('35');
 await k.getByText('7',{exact:true}).waitFor();
 assert.match(await k.innerText(),/7,00%/);
 await page.getByLabel('Região',{exact:true}).selectOption('33');
 assert.match(await k.innerText(),/Sem recorte comparável/);
 await page.getByLabel('Região',{exact:true}).selectOption('');
 await page.getByLabel('Categoria',{exact:true}).selectOption('M');
 await k.getByText('2',{exact:true}).waitFor();

 assert.equal(query('select count(*) from public.commerce_market_imports_v1'),1);
 assert.equal(query('select count(*) from public.commerce_market_observations_v1'),672);
 await page.reload();
 await page.getByText('Base do GA',{exact:true}).waitFor();
 await k.getByText('20',{exact:true}).waitFor();
 // Reimportação real: só na área de indicadores, mantendo a única versão.
 await page.getByRole('button',{name:'Fontes e qualidade'}).click();
 await page.getByRole('button',{name:'Gerenciar importações'}).click();
 await page.getByText('Base ativa consultada.',{exact:true}).waitFor();
 await page.locator('input[type=file]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await page.getByRole('button',{name:'Salvar Brasil e UFs no GA'}).click();
 await page.getByText('Esta base já estava salva.',{exact:true}).waitFor();
 assert.equal(query('select count(*) from public.commerce_market_imports_v1'),1);
 await page.getByRole('button',{name:'Abrir Inteligência de Mercado'}).click();
 await page.getByText('Base do GA',{exact:true}).waitFor();
 await k.getByText('20',{exact:true}).waitFor();
 mkdirSync('ga-preview-shots',{recursive:true});
 await page.screenshot({path:'ga-preview-shots/desktop-dados-ficticios.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:'ga-preview-shots/mobile-dados-ficticios.png',fullPage:true});
 assert.deepEqual(errors,[]);
 console.log('Preview isolado OK: router, SQL real, filtros, gravação, reabertura e reimportação.');
 await context.close();
}finally{if(browser)await browser.close();globalThis.fetch=originalFetch;}
