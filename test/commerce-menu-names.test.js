import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/ga/commerce-admin-app-v2.jsx', import.meta.url), 'utf8');
const block = (name) => app.slice(app.indexOf(`const ${name} = Object.freeze([`), app.indexOf(']);', app.indexOf(`const ${name} = Object.freeze([`)));
const items = (b) => [...b.matchAll(/\{ id: '([^']+)', label: '([^']+)'(?:, icon: '([^']+)')?/g)].map((m) => ({ id: m[1], label: m[2], icon: m[3] }));

const NOVOS = {
  dashboard: 'Resumo de vendas',
  strategic: 'Vendas: subiu ou caiu?',
  decisions: 'Prioridades por conta',
  abcEvolution: 'Curva ABC por produto',
  adsActions: 'Diagnóstico de anúncios',
  catalog: 'Ficha dos anúncios',
  planning: 'Produtos (cadastro)',
  imports: 'Histórico de importações',
  quality: 'Qualidade dos dados',
  marketIntelligence: 'Inteligência de Mercado'
};

test('menu: nomes novos de cada ferramenta (ids internos inalterados)', () => {
  const nav = items(block('NAV_ITEMS'));
  assert.deepEqual(Object.fromEntries(nav.map((i) => [i.id, i.label])), NOVOS);
  const sub = items(block('COMMERCIAL_SUBITEMS'));
  assert.deepEqual(sub.map((i) => [i.id, i.label]), [['categories', 'Vendas por categoria'], ['why', 'Anúncios com problema']]);
});

test('menu: nenhum nome antigo no menu nem nos títulos', () => {
  for (const old of ["'Dashboard'", "'Visão estratégica'", "'Central de decisões'", "'Evolução ABC'", "'Painel Comercial'", "'Categorias'"]) {
    assert.equal(app.includes(old), false, `nome antigo ainda presente: ${old}`);
  }
});

test('menu: todo item e subitem tem ícone próprio, definido em SidebarIcon', () => {
  const all = [...items(block('NAV_ITEMS')), ...items(block('COMMERCIAL_SUBITEMS'))];
  assert.equal(all.length, 12);
  const icons = all.map((i) => i.icon);
  assert.ok(icons.every(Boolean), 'item sem ícone');
  assert.equal(new Set(icons).size, 12, 'ícones repetidos');
  // 'grid' é o desenho padrão (último return de SidebarIcon); os demais têm ramo próprio.
  for (const name of icons.filter((n) => n !== 'grid')) assert.ok(app.includes(`name === '${name}'`), `ícone sem desenho: ${name}`);
  assert.match(app, /<SidebarIcon name=\{item\.icon\}/);
});

test('menu: títulos das telas usam os mesmos nomes do menu', () => {
  const titles = app.slice(app.indexOf('const VIEW_TITLES'), app.indexOf(']);', app.indexOf('const VIEW_TITLES')) > 0 ? app.indexOf('});', app.indexOf('const VIEW_TITLES')) : undefined);
  for (const [id, label] of Object.entries(NOVOS)) {
    if (id === 'planning') continue;
    assert.ok(titles.includes(`${id}: '${label}'`), `título de ${id}`);
  }
  assert.ok(titles.includes("sales: 'Ficha dos anúncios'"));
});

test('menu recolhido: subitens sem marcador e sem recuo, para o ícone ficar na mesma coluna dos outros', () => {
  const css = readFileSync(new URL('../src/ga/commerce-admin.css', import.meta.url), 'utf8');
  assert.match(css, /\.admin-sidebar \.sidebar-sublist\{[^}]*list-style:none[^}]*margin:0[^}]*padding:0/);
});

test('menu em 4 grupos (Vendas, Ação, Catálogo, Dados) e frase de cada tela', () => {
  assert.match(app, /title: 'VENDAS', ids: \['dashboard', 'categories', 'marketIntelligence'\]/);
  assert.match(app, /title: 'AÇÃO', ids: \['adsActions', 'decisions'\]/);
  assert.match(app, /title: 'CATÁLOGO', ids: \['catalog', 'planning'\]/);
  assert.match(app, /title: 'DADOS', ids: \['imports', 'quality'\]/);
  for (const id of ['dashboard', 'categories', 'abcEvolution', 'adsActions', 'decisions', 'catalog', 'planning', 'imports', 'quality', 'marketIntelligence']) {
    assert.match(app, new RegExp(`  ${id}: '[^']+\\.',?\\n`), `frase de ${id}`);
  }
  assert.match(app, /className="admin-page-hint"/);
});

test('Curva ABC por produto saiu do menu, mas a tela e o código continuam guardados', () => {
  assert.match(app, /HIDDEN_FROM_MENU = Object\.freeze\(\['strategic', 'why', 'abcEvolution'\]\)/);
  const groups = app.slice(app.indexOf('MENU_GROUPS'), app.indexOf('VIEW_HINTS'));
  assert.doesNotMatch(groups, /abcEvolution/);
  assert.match(app, /activeView === 'abcEvolution' && <CommerceAbcEvolution \/>/);
});
