// GA-026 — faixa padrão das telas: sem título duplicado no corpo, período + dados até + contas, igual ao Dashboard.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const bar=read('src/ga/commerce-screen-bar.jsx');
const screens={'Central de decisões':read('src/ga/commerce-decision-center.jsx'),'Evolução ABC':read('src/ga/commerce-abc-evolution.jsx')};

test('faixa padrão: período, dados até, seletores e barra de contas; sem título',()=>{
  assert.match(bar,/PlatformSelector/);assert.match(bar,/Dropdown/);assert.match(bar,/nsb-period/);assert.match(bar,/nsb-imported/);
  assert.doesNotMatch(bar,/<h[1-3]/);
});
for(const [n,s] of Object.entries(screens))test(n+': usa a faixa padrão e não repete o título no corpo',()=>{
  assert.match(s,/<ScreenBar/);assert.doesNotMatch(s,/<h1/);assert.doesNotMatch(s,/ndc-seg|nae-seg|ndc-head|nae-head/);
});
test('o seletor de contas aceita lista própria e o Dashboard segue com a lista padrão',()=>{
  const sel=read('src/ga/commerce-platform-selector.jsx');
  assert.match(sel,/options=SCOPE_PLATFORMS/);
  assert.match(read('src/ga/commerce-dashboard.jsx'),/<PlatformSelector value=\{platform\} onChange=\{setPlatform\} hints=\{platHints\}\/>/);
});
test('Dropdown mora em arquivo próprio e o Dashboard continua exportando',()=>{
  assert.match(read('src/ga/commerce-dropdown.jsx'),/export function Dropdown/);
  assert.match(read('src/ga/commerce-dashboard.jsx'),/export \{Dropdown\}/);
});
