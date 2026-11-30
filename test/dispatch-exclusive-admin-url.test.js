import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import edgeRouter from '../src/edge-router.js';

const origin='https://nisti-identificacao.lksntz1411.workers.dev';
const token='b'.repeat(64);
const env={
  APP_ENV:'test',
  ADMIN_PASSWORD:'test-admin-password',
  DISPATCH_SENDER_TOKEN_SHA256:createHash('sha256').update(token).digest('hex'),
  ASSETS:{fetch:async()=>new Response('<!doctype html><main id="root"></main>',{headers:{'content-type':'text/html'}})}
};
function query(path,init={}){return edgeRouter.fetch(new Request(origin+path,init),env,{})}

test('passwordless dispatch shell has no admin redirect and no privileged data',async()=>{
  const resp=await query('/painel-expedicao');
  assert.equal(resp.status,200);
  assert.match(resp.headers.get('cache-control'),/no-store/);
  assert.equal(resp.headers.get('x-robots-tag'),'noindex, nofollow');
  assert.match(await resp.text(),/id="root"/);
  const anonymous=await query('/api/expedition-panel');
  assert.equal(anonymous.status,401);
  const denied=await query('/api/expedition-panel/options');
  assert.equal(denied.status,401);
});

test('private sender token grants persistent HttpOnly dispatch-only session',async()=>{
  const activate=await query('/api/expedition-panel/activate',{
    method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({token})
  });
  assert.equal(activate.status,200);
  const cookie=activate.headers.get('set-cookie')||'';
  assert.match(cookie,/__Host-nisti_dispatch_sender=/);
  assert.match(cookie,/HttpOnly; Secure; SameSite=Strict/);
  assert.match(cookie,/Max-Age=34560000/);
  const session=await query('/api/expedition-panel/session',{headers:{cookie:cookie.split(';')[0]}});
  assert.deepEqual(await session.json(),{authorized:true});

  for(const [path,method] of [
    ['/api/expedition-panel/monitor-key','POST'],
    ['/api/expedition-panel/pair/approve','POST'],
    ['/api/expedition-panel/bad-action','POST']
  ]){
    const response=await query(path,{
      method,headers:{cookie:cookie.split(';')[0],origin},
      body:'{}'
    });
    assert.equal(response.status,403,path);
  }
  const admin=await query('/api/admin/dispatch');
  assert.equal(admin.status,401,'senha administrativa continua protegida');
  const logout=await query('/api/expedition-panel/logout',{
    method:'POST',headers:{origin,cookie:cookie.split(';')[0]}
  });
  assert.equal(logout.status,200);
  assert.match(logout.headers.get('set-cookie')||'',/Max-Age=0/);
});

test('invalid and revoked links do not activate or reuse access',async()=>{
  for(const input of [null,'12345','f'.repeat(64)]){
    const r=await query('/api/expedition-panel/activate',{
      method:'POST',headers:{origin,'content-type':'application/json'},
      body:JSON.stringify({token:input})
    });
    assert.equal(r.status,401);
    assert.equal(r.headers.get('set-cookie'),null);
  }
  const revoked=await edgeRouter.fetch(
    new Request(origin+'/api/expedition-panel/session',{headers:{cookie:'__Host-nisti_dispatch_sender='+token}}),
    {...env,DISPATCH_SENDER_TOKEN_SHA256:'c'.repeat(64)},{}
  );
  assert.deepEqual(await revoked.json(),{authorized:false});
});

test('authorization stays scoped to the sender URL and never runs on mural host',async()=>{
  const r=await edgeRouter.fetch(new Request('https://mural.sistemanistiid.online/painel-expedicao'),env,{});
  assert.equal(r.status,404);
  const a=await query('/api/expedition-panel/batch',{method:'POST',headers:{origin},body:'{}'});
  assert.equal(a.status,401);
  const denied=await query('/api/expedition-panel/activate',{method:'POST',headers:{origin:'https://evil.example','content-type':'application/json'},body:JSON.stringify({token})});
  assert.equal(denied.status,403);
});

test('sender panel shows platform personalization but no monitor administration',()=>{
  const ui=fs.readFileSync(new URL('../src/expedicao/expedition-dispatch-standalone.jsx',import.meta.url),'utf8');
  const view=fs.readFileSync(new URL('../src/expedicao/NotificationDispatchView.jsx',import.meta.url),'utf8');
  assert.match(ui,/NotificationDispatchView senderMode/);
  assert.match(ui,/window\.location\.hash/);
  assert.match(ui,/history\.replaceState/);
  assert.doesNotMatch(ui,/href="\/admin"|href="\/monitor-notificacoes"/);
  assert.match(view,/id:'settings',label:'Personalizar informações'/);
  assert.match(view,/tab==='settings'&&<div/);
  assert.match(view,/!senderMode&&<div className="nid-panel nid-monitor-setup-panel"/);
  assert.match(view,/request\(endpoints\.options,\{/);
  assert.doesNotMatch(view,/if\(senderMode\|\|savingOptions\)/);
  assert.match(view,/\/api\/expedition-panel\/batch/);
  assert.match(view,/\/api\/admin\/dispatch\/batch/);
});


test('private URL authorizes a fresh browser with a redirect and an HttpOnly cookie',async()=>{
  const response=await query('/painel-expedicao?acesso='+token+'&utm_source=chatgpt.com');
  assert.equal(response.status,200);
  const transition=await response.text();
  assert.match(transition,/http-equiv="refresh" content="0;url=\/painel-expedicao"/);
  assert.doesNotMatch(transition,/acesso=[0-9a-f]{64}/);
  assert.equal(response.headers.get('referrer-policy'),'no-referrer');
  assert.match(response.headers.get('set-cookie')||'',/HttpOnly; Secure; SameSite=Strict/);
  const cookie=response.headers.get('set-cookie').split(';')[0];
  const status=await query('/api/expedition-panel/session',{headers:{cookie}});
  assert.equal((await status.json()).authorized,true);
});

test('incomplete sender link cannot grant access',async()=>{
  const response=await query('/painel-expedicao?acesso=invalid');
  assert.equal(response.status,403);
  assert.equal(response.headers.get('set-cookie'),null);
  const plain=await query('/painel-expedicao?utm_source=chatgpt.com');
  assert.equal(plain.status,200);
  assert.equal(plain.headers.get('set-cookie'),null);
});


test('private invitation path authorizes another PC with no admin session or query',async()=>{
  const invite=await query('/convite-expedicao/'+token+'?utm_source=chatgpt.com');
  assert.equal(invite.status,200);
  assert.match(invite.headers.get('set-cookie')||'',/HttpOnly; Secure; SameSite=Strict/);
  assert.match(invite.headers.get('cache-control')||'',/no-store/);
  const inviteHtml=await invite.text();
  assert.match(inviteHtml,/url=\/painel-expedicao/);
  assert.doesNotMatch(inviteHtml,new RegExp(token));
  const cookie=invite.headers.get('set-cookie').split(';')[0];
  const session=await query('/api/expedition-panel/session',{headers:{cookie}});
  assert.deepEqual(await session.json(),{authorized:true});
  const page=await query('/painel-expedicao',{headers:{cookie}});
  assert.equal(page.status,200);
  const admin=await query('/api/admin/dispatch',{headers:{cookie}});
  assert.equal(admin.status,401);
});

test('private invitation rejects wrong token and mural hostname',async()=>{
  const bad=await query('/convite-expedicao/'+'f'.repeat(64));
  assert.equal(bad.status,403);
  assert.equal(bad.headers.get('set-cookie'),null);
  const mural=await edgeRouter.fetch(new Request('https://mural.sistemanistiid.online/convite-expedicao/'+token),env,{});
  assert.equal(mural.status,404);
});


test('sender may customize per-platform modes without admin or monitor privileges',async()=>{
  const authorizedCookie='__Host-nisti_dispatch_sender='+token;
  const headers={cookie:authorizedCookie,origin,'content-type':'application/json'};
  // Authorized request reaches the shared validation rather than a sender 403.
  for(const body of [
    {platform:'SHOPEE',options:['RETIRAR CAPA']},
    {platform:'SHOPEE',options:['Full','full']},
    {platform:'INVALID',options:['Full']}
  ]){
    const response=await query('/api/expedition-panel/options',{
      method:'POST',headers,body:JSON.stringify(body)
    });
    assert.equal(response.status,400,'invalid customization must be rejected by dispatch validation');
  }
  // The same endpoint is forbidden without a valid private sender session.
  const anonymous=await query('/api/expedition-panel/options',{
    method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({platform:'SHOPEE',options:['Full']})
  });
  assert.equal(anonymous.status,401);
  for(const path of ['/api/expedition-panel/monitor-key','/api/expedition-panel/pair/approve',
    '/api/expedition-panel/pair/pending']){
    const response=await query(path,{method:'POST',headers,body:'{}'});
    assert.equal(response.status,403,path);
  }
  const senderRoute=fs.readFileSync(new URL('../src/expedicao/expedition-dispatch-sender-router.js',import.meta.url),'utf8');
  assert.match(senderRoute,/path===API\+'\/options'&&\(request\.method==='GET'\|\|request\.method==='POST'\)/);
});


test('Conectar is available only with sender session and cannot access admin features',async()=>{
  const missing=await query('/api/expedition-panel/connect',{method:'POST',headers:{origin}});
  assert.equal(missing.status,401);
  const forged=await query('/api/expedition-panel/connect',{method:'POST',headers:{origin:'https://evil.example',cookie:'__Host-nisti_dispatch_sender='+token}});
  assert.equal(forged.status,403);
  const authorized=await query('/api/expedition-panel/connect',{method:'POST',headers:{origin,cookie:'__Host-nisti_dispatch_sender='+token}});
  assert.notEqual(authorized.status,403);
  const admin=await query('/api/admin/dispatch/connect',{method:'POST',headers:{origin}});
  assert.equal(admin.status,401);
  const view=fs.readFileSync(new URL('../src/expedicao/NotificationDispatchView.jsx',import.meta.url),'utf8');
  assert.match(view,/Conectar/);
  assert.match(view,/connectMonitor/);
  assert.match(view,/api\/expedition-panel\/connect/);
});

test('incomplete invitation routes never fall through to Scanner and cannot authorize access',async()=>{
  for(const path of ['/convite-expedicao','/convite-expedicao/']){
    const response=await query(path);
    assert.equal(response.status,400,path);
    assert.match(response.headers.get('cache-control')||'',/no-store/);
    assert.equal(response.headers.get('set-cookie'),null);
    assert.match(await response.text(),/Link privado incompleto/);
  }
  const app=fs.readFileSync(new URL('../src/entry.jsx',import.meta.url),'utf8');
  assert.match(app,/window\.location\.pathname === '\/convite-expedicao'/);
  assert.match(app,/window\.location\.pathname\.startsWith\('\/convite-expedicao\/'\)/);
  const sharedInvite=await query('/convite-expedicao/'+token);
  assert.equal(sharedInvite.status,200);
  assert.match(sharedInvite.headers.get('set-cookie')||'',/HttpOnly/);
});


test('opening the panel renews the sender cookie, including old 30-day ones',async()=>{
  const cookie='__Host-nisti_dispatch_sender='+token;
  const session=await query('/api/expedition-panel/session',{headers:{cookie}});
  assert.deepEqual(await session.json(),{authorized:true});
  const renewed=session.headers.get('set-cookie')||'';
  assert.match(renewed,/__Host-nisti_dispatch_sender=b{64}/);
  assert.match(renewed,/HttpOnly; Secure; SameSite=Strict/);
  assert.match(renewed,/Max-Age=34560000/);
  const anonymous=await query('/api/expedition-panel/session');
  assert.deepEqual(await anonymous.json(),{authorized:false});
  assert.equal(anonymous.headers.get('set-cookie'),null,'sem acesso valido nao grava cookie');
});

const envio='https://envio.sistemanistiid.online';
function envioQuery(path,init={}){return edgeRouter.fetch(new Request(envio+path,init),env,{})}

test('envio host serves only the sender panel',async()=>{
  const root=await envioQuery('/');
  assert.equal(root.status,302);
  assert.equal(root.headers.get('location'),envio+'/painel-expedicao');
  const panel=await envioQuery('/painel-expedicao');
  assert.equal(panel.status,200);
  assert.match(await panel.text(),/id="root"/);
  for(const path of ['/assets/app.js','/nisti-logo.png','/platform-logos/shopee.svg','/sw.js']){
    assert.equal((await envioQuery(path)).status,200,path);
  }
  const session=await envioQuery('/api/expedition-panel/session');
  assert.deepEqual(await session.json(),{authorized:false});
  const invite=await envioQuery('/convite-expedicao/'+token);
  assert.equal(invite.status,200);
  assert.match(invite.headers.get('set-cookie')||'',/Max-Age=34560000/);
});

test('envio host never exposes scanner, admin, monitor or general APIs',async()=>{
  for(const path of ['/admin','/admin-login','/admin-commerce','/monitor-notificacoes','/mural','/index.html.bak','/api/admin/dispatch','/api/dispatch/view','/api/products','/api/mural']){
    const r=await envioQuery(path);
    assert.equal(r.status,404,path);
    assert.match(await r.text(),/exclusiva do painel de envio/);
  }
  const post=await envioQuery('/admin-login',{method:'POST',headers:{origin:envio},body:'x=1'});
  assert.equal(post.status,404);
  const asset=await envioQuery('/assets/app.js',{method:'POST',headers:{origin:envio}});
  assert.equal(asset.status,404,'assets so por leitura');
});

// ---- Painel aberto (DISPATCH_SENDER_OPEN="1"): só no endereço próprio do painel ----
const openEnv={...env,DISPATCH_SENDER_OPEN:'1'};
function envioOpen(path,init={}){return edgeRouter.fetch(new Request(envio+path,init),openEnv,{})}

test('painel aberto: envio.sistemanistiid.online funciona sem link privado',async()=>{
  const session=await envioOpen('/api/expedition-panel/session');
  assert.deepEqual(await session.json(),{authorized:true,open:true});
  assert.equal(session.headers.get('set-cookie'),null,'sem cookie para renovar');
  // Passa da autorização: o erro vem da validação do envio (400), não de acesso (401/403).
  const batch=await envioOpen('/api/expedition-panel/batch',{method:'POST',headers:{origin:envio,'content-type':'application/json'},body:'{}'});
  assert.equal(batch.status,400);
  const options=await envioOpen('/api/expedition-panel/bad-action',{method:'POST',headers:{origin:envio}});
  assert.equal(options.status,403,'ação fora da lista continua negada');
});

test('painel aberto não abre admin, monitor, chaves nem outros hosts',async()=>{
  for(const path of ['/admin','/api/admin/dispatch','/api/dispatch/view','/monitor-notificacoes']){
    assert.equal((await envioOpen(path)).status,404,path);
  }
  for(const path of ['/api/expedition-panel/monitor-key','/api/expedition-panel/pair/approve','/api/expedition-panel/pair/pending']){
    const r=await envioOpen(path,{method:'POST',headers:{origin:envio}});
    assert.equal(r.status,403,path);
  }
  // Mesmo com a variável ligada, qualquer outro host continua exigindo o link privado.
  const other=await edgeRouter.fetch(new Request(origin+'/api/expedition-panel/session'),openEnv,{});
  assert.deepEqual(await other.json(),{authorized:false});
  const otherBatch=await edgeRouter.fetch(new Request(origin+'/api/expedition-panel/batch',{method:'POST',headers:{origin},body:'{}'}),openEnv,{});
  assert.equal(otherBatch.status,401);
  const adminHost=await edgeRouter.fetch(new Request('https://admin.sistemanistiid.online/api/expedition-panel/session'),openEnv,{});
  assert.deepEqual(await adminHost.json(),{authorized:false});
});

test('painel aberto: variável ausente ou diferente de "1" volta a exigir o link',async()=>{
  for(const value of [undefined,'0','true','']){
    const e={...env,DISPATCH_SENDER_OPEN:value};
    const r=await edgeRouter.fetch(new Request(envio+'/api/expedition-panel/session'),e,{});
    assert.deepEqual(await r.json(),{authorized:false},String(value));
  }
  const closedBatch=await envioQuery('/api/expedition-panel/batch',{method:'POST',headers:{origin:envio},body:'{}'});
  assert.equal(closedBatch.status,401);
});

test('painel aberto: a tela esconde "Encerrar acesso"',()=>{
  const ui=fs.readFileSync('src/expedicao/expedition-dispatch-standalone.jsx','utf8');
  assert.match(ui,/body\.open===true/);
  assert.match(ui,/access==='allowed'&&!open&&/);
});
