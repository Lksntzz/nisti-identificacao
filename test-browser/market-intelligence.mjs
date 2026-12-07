import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {parseSinascCsv,prepareSinascYear} from '../src/ga/commerce-market-intelligence-logic.js';
const base='http://127.0.0.1:4173';
const ufs='11 12 13 14 15 16 17 21 22 23 24 25 26 27 28 29 31 32 33 35 41 42 43 50 51 52 53'.split(' ');
const header='nivel;ano;mes;sexo;nascimentos;indicador;fonte;situacao;codigo_uf;codigo_municipio_sinasc';
const csv=[header,...Array.from({length:12},(_,i)=>i+1).flatMap(m=>['F','M'].flatMap(sex=>{
 const value=sex==='F'?100:200, common=';nascidos_vivos;SINASC;preliminar;';
 return [`brasil;2025;${m};${sex};${value*27}${common};`,...ufs.flatMap(uf=>[`uf;2025;${m};${sex};${value}${common}${uf};`,`municipio;2025;${m};${sex};${value}${common}${uf};${uf}0001`])];
}))].join('\n');
const records=parseSinascCsv(csv);
let saved=null, posts=0;
const browser=await chromium.launch({headless:true});
try {
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1365,height:1000}});
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==base)return route.abort();
  if(!u.pathname.startsWith('/api/'))return route.continue();
  const json=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  if(u.pathname.endsWith('/births')){
   if(req.method()==='GET')return json(saved||{rows:[]});
   if(req.method()==='POST'){
    const p=req.postDataJSON();assert.deepEqual(p.rows,prepareSinascYear(records,2025).rows);posts++;
    saved={filename:p.filename,year:p.year,imported_at:'2026-12-01',rows:records.filter(r=>r.level!=='municipio')};
    return json({active:true,duplicate:false});
   }
  }
  if(u.pathname.endsWith('/sales')&&req.method()==='GET'){
   const sex=u.searchParams.get('sex'),month=u.searchParams.get('month');
   const units=sex==='F'?(month?10:120):(month?20:240);
   const details=(month?[Number(month)]:Array.from({length:12},(_,i)=>i+1)).flatMap(m=>[0.6,0.4].map((share,i)=>{
    const n=(sex==='F'?10:20)*share,sku=(sex==='F'?'VACMNA':'VACMNO')+'TEST'+i;
    return {month:m,sku,name:'Caderneta teste '+i,national:n,identified:n,unidentified:0,states:{35:n},complete:true,coverage:100};
   }));
   return json({details,platform:'SHOPEE',sex,regions:{national:units,identified:units,unidentified:0,states:{35:units},complete:true,coverage:100},coverage_complete:false});
  }
  return json({error:'unexpected request'},400);
 });
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/test-browser/harness/market-intelligence.html');
 await page.getByText('Ainda não há base salva para o ano consultado.').waitFor();
 assert.equal(await page.locator('input[type=file]').count(),0);
 await page.getByRole('button',{name:'Ir para importações'}).click();
 await page.getByRole('button',{name:'Indicadores de mercado'}).waitFor();
 await page.getByText('Ainda não há base salva para o ano consultado.').waitFor();
 // Regressão visual: abas não podem absorver o espaço vertical do painel.
 for(const viewport of [{width:1365,height:1000},{width:390,height:844}]){
  await page.setViewportSize(viewport);
  const tabs=await page.getByRole('navigation',{name:'Tipos de importação'}).boundingBox();
  const upload=await page.locator('input[type=file]').boundingBox();
  assert.ok(tabs&&tabs.height<=64,'abas devem ter altura compacta: '+JSON.stringify(tabs));
  assert.ok(upload&&upload.y-tabs.y<320,'seletor de arquivo deve ficar logo abaixo das abas');
 }
 await page.setViewportSize({width:1365,height:1000});
 await page.locator('input[type=file]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await page.getByRole('button',{name:'Salvar Brasil e UFs no GA'}).click();
 await page.getByText('Base salva com sucesso.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Abrir Inteligência de Mercado'}).click();
 await page.getByText('Base do GA',{exact:true}).waitFor();
 assert.equal(await page.locator('input[type=file]').count(),0);
 const kpis=page.locator('.ndb-kpis');
 await kpis.getByText('120',{exact:true}).waitFor();
 assert.match(await kpis.innerText(),/32[.\s]?400/);
 assert.match(await kpis.innerText(),/Referência histórica não verificada/);
 await page.getByLabel('Produto',{exact:true}).selectOption('VACMNATEST0');
 await kpis.getByText('72',{exact:true}).waitFor();
 assert.match(await kpis.innerText(),/60,00%/);
 await page.getByRole('button',{name:'Ver categoria inteira'}).click();
 await kpis.getByText('120',{exact:true}).waitFor();
 await page.getByLabel('Categoria',{exact:true}).selectOption('M');
 await kpis.getByText('240',{exact:true}).waitFor();
 await page.getByLabel('Período',{exact:true}).selectOption('1');
 await kpis.getByText('20',{exact:true}).waitFor();
 await page.getByLabel('Região',{exact:true}).selectOption('35');
 assert.match(await kpis.innerText(),/10,00%/);
 await page.getByLabel('Região',{exact:true}).selectOption('33');
 assert.match(await kpis.innerText(),/Sem recorte comparável/);

 assert.equal(posts,1);
 await page.reload();
 await page.getByText('Base do GA',{exact:true}).waitFor();
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.locator('.ga-market').count(),1);
 assert.equal(await page.locator('#market-regions tbody tr').count(),27);
 assert.equal(await page.locator('#market-sources').isVisible(),false);
 await page.getByRole('button',{name:'Fontes e qualidade'}).click();
 await page.locator('#market-sources').waitFor();
 assert.deepEqual(errors,[]);
 console.log('Market intelligence browser: import, save, reload, sex, period, state and unverified coverage OK');
 await context.close();
} finally {await browser.close();}
