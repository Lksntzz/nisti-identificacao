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
   if(req.method()==='GET'){const y=u.searchParams.get('year');if(saved&&y&&y!==String(saved.year))return json({rows:[],years:['2024','2025']});return json(saved?{...saved,years:['2024','2025']}:{rows:[]});}
   if(req.method()==='POST'){
    const p=req.postDataJSON();assert.deepEqual(p.rows,prepareSinascYear(records,2025).rows);posts++;
    saved={filename:p.filename,year:p.year,imported_at:'2026-12-01',rows:records.filter(r=>r.level!=='municipio')};
    return json({active:true,duplicate:false});
   }
  }
  if(u.pathname.endsWith('/sales')&&req.method()==='GET'){
   const sex=u.searchParams.get('sex'),month=u.searchParams.get('month');
   const platform=u.searchParams.get('platform')||'SHOPEE';
   if(platform!=='SHOPEE')return json({details:null,platform,sex,monthly:[{month:1,units:6}],by_platform:[],regions:{national:6,identified:0,unidentified:6,states:{},complete:false,coverage:0},coverage_complete:false});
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
 if(process.env.NISTI_SHOTS_DIR)await page.screenshot({path:process.env.NISTI_SHOTS_DIR+'/importacao-indicadores.png',fullPage:true});
 await page.locator('input[type=file]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await page.getByRole('button',{name:'Salvar Brasil e UFs no GA'}).click();
 await page.getByText('Base salva com sucesso.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Abrir Inteligência de Mercado'}).click();
 await page.locator('.nsb').waitFor();
 assert.equal(await page.locator('input[type=file]').count(),0);
 const kpis=page.locator('.ndb-kpis');
 const pick=async(label,text)=>{await page.locator('.nsb .ndb-dd-btn',{hasText:label}).click();await page.getByRole('option',{name:text}).first().click();};
 // padrão: todas as plataformas; sem estado guardado o painel mostra 0 identificadas, nunca a nota antiga
 await page.getByText(/unidades com UF identificada/).waitFor();
 assert.equal(await page.getByText('O GA ainda não guarda o estado das vendas desta plataforma.').count(),0);
 await pick('Plataforma','Shopee');
 await kpis.getByText('120',{exact:true}).waitFor();
 assert.match(await kpis.innerText(),/32[.\s]?400/);
 assert.match(await page.locator('.nsb-data-pop').textContent(),/Histórico não verificado/);
 await pick('Produto','Caderneta teste 0');
 await kpis.getByText('72',{exact:true}).waitFor();
 assert.match(await kpis.innerText(),/60,0%/);
 await page.getByRole('button',{name:'Ver categoria inteira'}).click();
 await kpis.getByText('120',{exact:true}).waitFor();
 if(process.env.NISTI_SHOTS_DIR){await page.setViewportSize({width:1365,height:1500});await page.screenshot({path:process.env.NISTI_SHOTS_DIR+'/mercado-claro.png',fullPage:true});await page.evaluate(()=>document.documentElement.classList.add('ga-dark'));await page.screenshot({path:process.env.NISTI_SHOTS_DIR+'/mercado-escuro.png',fullPage:true});await page.evaluate(()=>document.documentElement.classList.remove('ga-dark'));await page.setViewportSize({width:1280,height:800});}
 await pick('Categoria','Vacinação menino');
 await kpis.getByText('240',{exact:true}).waitFor();
 // anos salvos no banco aparecem no filtro Ano, mesmo sem base carregada para eles
 await page.getByRole('button',{name:'Ano 2025'}).click();
 assert.equal(await page.getByRole('option',{name:'2024'}).count(),1);
 await page.keyboard.press('Escape');
 await pick('Período','Janeiro');
 await kpis.getByText('20',{exact:true}).waitFor();
 await pick('Região','São Paulo');
 assert.match(await page.locator('.gm-hero').innerText(),/100,0/);
 await pick('Região','Rio de Janeiro');
 assert.match(await page.locator('.gm-hero').innerText(),/Sem recorte comparável/);
 assert.equal(await page.locator('[data-testid=gm-map] path.gm-map-uf').count(),27);
 assert.equal(await page.locator('[data-testid=gm-map] tbody tr').count(),5);
 assert.equal(await page.getByText('O que os dados indicam').count(),0);
 if(process.env.MAP_SHOT)await page.locator('[data-testid=gm-map]').screenshot({path:process.env.MAP_SHOT});

 assert.equal(posts,1);
 await page.reload();
 await page.locator('.nsb').waitFor();
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.locator('.ga-market').count(),1);
 await page.locator('.nsb .ndb-dd-btn',{hasText:'Plataforma'}).click();
 await page.getByRole('option',{name:'Shopee'}).first().click();
 await page.locator('#market-regions tbody tr').first().waitFor();
 assert.equal(await page.locator('#market-regions tbody tr').count(),27);
 assert.equal(await page.locator('#market-sources').isVisible(),false);
 await page.getByRole('button',{name:'Fontes e qualidade'}).click();
 await page.locator('#market-sources').waitFor();
 assert.deepEqual(errors,[]);
 console.log('Market intelligence browser: import, save, reload, sex, period, state and unverified coverage OK');
 await context.close();
} finally {await browser.close();}
