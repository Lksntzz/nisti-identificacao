# GA-016 Visão estratégica: novo layout (fase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar uma tela nova da Visão estratégica (manchete simples, quedas e crescimentos lado a lado, detalhe técnico recolhido) acessível por `?layout=novo`, sem alterar a tela antiga, o servidor, o SQL nem as regras de cobertura.

**Architecture:** Regras de apresentação (manchete, listas, selo de qualidade) ficam em um módulo puro e testável (`commerce-strategic-headline-logic.js`). Um componente novo (`commerce-strategic-new.jsx` + `.css`, prefixo `nsn-`) busca a mesma rota `strategic-view` com o mesmo isolamento conta/período do GA-012 e só apresenta a resposta. `commerce-admin-app-v2.jsx` escolhe o componente pelo parâmetro da URL; a tela antiga continua padrão.

**Tech Stack:** JavaScript (sem TypeScript), React 18, Vite 8, `node:test`, Playwright/Chromium (`test-browser`).

**Spec:** `docs/referencia/GA-016-visao-estrategica-novo-layout.md` (cópia do documento aprovado `claude/ga-016-visao-estrategica-novo-layout-proposta.md` do Project)

## Global Constraints

- Só apresentação: mesma resposta de `GET /api/admin/commerce/strategic-view`; nenhuma consulta nova, nenhum SQL, nenhuma migração, nenhuma mudança no Worker.
- Só unidades: nenhum termo de faturamento, lucro, margem, ticket ou `R$` no código da tela (teste existente `commerce-strategic-ui.test.js` vale também para a tela nova).
- Dado não comprovado aparece como "—" ou "não calculado" com o motivo; nunca zero. Nunca afirmar queda, alta ou zero sem `coverage.current.proven` e `coverage.previous.proven`.
- `coverageProven` e `coverageUnprovenCause` ficam intocados. `commerce-strategic-view.jsx`, `commerce-strategic-view.css` e o Dashboard ficam idênticos à `main`.
- Cores sempre acompanhadas de sinal (+/−) e seta. Datas em dd/mm/aaaa. Números em pt-BR (`7,7%`).
- Lista de quedas mantém a ordem do servidor, sem barra proporcional, com o aviso `ordering_note` do servidor.
- Visitas, impressões e conversão ficam dentro de "Ver todos". Busca por título/código mantida.
- Só planos gratuitos; repositório público: nada de dados de negócio, senhas ou chaves em arquivos, fixtures fictícias.
- `GA_STRATEGIC_PARALLEL=2` permanece; PRs #937 e #941 permanecem em rascunho.
- Fluxo CLAUDE.md: branch nova a partir da `main`; PR; todos os checks verdes; atualizar `docs/MAPA-GA.md` e `docs/cerebro/ga.md` no mesmo PR; `npm test` passa. Não mesclar sem aprovação do Atlas.

## Review Focus

1. Manchete com `units.change_pct == null` (anterior não comprovado, anterior com 0 vendas) nunca diz queda/alta: pino no Task 1.
2. Variação exatamente 0 ou abaixo de 1% em módulo vira "estáveis", não "queda de 0%": Task 1.
3. Troca rápida de conta/período ou resposta de outra conta não pode mostrar dados da conta errada: Task 2 (guardas no código) e Task 5 (Chromium).
4. Consulta indisponível, lista vazia e lista com limite aparecem diferentes ("indisponível" nunca vira "nenhuma queda"): Task 3 (código) e Task 5 (Chromium, cenário d).
5. Título muito longo e tela estreita (390 px) sem rolagem horizontal, barra de conta dentro da seção e avisos visíveis (não cobertos): Task 5 (Chromium).
6. Selo de qualidade nunca verde com cobertura não comprovada ou parte indisponível: Task 1 e Task 4.

---

### Task 1: Regras puras de apresentação

**Files:**
- Create: `src/ga/commerce-strategic-headline-logic.js`
- Test: `test/commerce-strategic-headline-logic.test.js`

**Interfaces:**
- Consumes: formato de `buildStrategicView` (`commerce-strategic-logic.js`): `v.status`, `v.units {current, previous, change_pct, verified:{current,previous}}`, `v.coverage.{current,previous}.proven`, `v.parts`, `v.notices[].kind`, `v.movements.{growth,drops}` (campos `available`, `kind` ('CANDIDATO' ou confirmado), `total`, `items[{listing_id, external_id, title, units, units_previous}]`, `ordering_note`).
- Produces:
  - `STABLE_PCT = 1`
  - `isNewLayout(search: string): boolean` (`?layout=novo`)
  - `brDate(iso: string | null): string` (`2026-11-20` → `20/11/2026`; nulo ou inválido → `—`)
  - `pctText(n: number | null): string` (`7.7` → `7,7`)
  - `headline(v: object): {state: 'ALTA'|'QUEDA'|'ESTAVEL'|'NAO_CALCULADA'|'SEM_INFORMACAO', title: string, detail: string, current: number|null, previous: number|null, diff: number|null, change_pct: number|null}`
  - `movers(group: object|null, limit = 5): {available: boolean, candidate: boolean, total: number|null, items: {key: string, title: string, external_id: string|null, from: number|null, to: number|null, diff: number|null}[], note: string|null}`
  - `qualitySeal(v: object): {tone: 'ok'|'warn'|'bad', text: string}`

- [ ] **Step 1: Escrever os testes que falham**, em `node:test`, com `v` fictício mínimo:
  - `headline`: `change_pct -7.7` e `diff -500` → `state 'QUEDA'`, `title 'Vendas em queda de 7,7%'`, `detail '500 unidades a menos que no período anterior.'`; `+6.3` → `'ALTA'`, `'Vendas em alta de 6,3%'`; `0` e `0.9` e `-0.9` → `'ESTAVEL'`, `'Vendas estáveis'`; `change_pct null` com `verified.previous false` → `'NAO_CALCULADA'`, `title 'Variação não calculada'`, `detail 'A cobertura do período anterior não está comprovada.'`; com `verified.current false` o motivo é o do período atual (atual vence o anterior); com os dois verificados e `previous 0` → `NAO_CALCULADA` com `detail 'Os dois períodos precisam estar comprovados e o anterior precisa ter vendas.'`; `v.status 'SEM_INFORMACAO'` → `'SEM_INFORMACAO'`. Em todos os casos `NAO_CALCULADA`/`SEM_INFORMACAO`: `diff` e `change_pct` são `null`.
  - `movers`: `available false` → `items []` e `available false`; `limit` corta; `diff = to - from`; `candidate` verdadeiro quando `kind === 'CANDIDATO'`; `note` repete `ordering_note`; grupo `null` → `available false`.
  - `qualitySeal`: `'ok'` só com os dois `proven` verdadeiros, nenhuma parte `INDISPONIVEL`/`RESPOSTA_INVALIDA` e nenhum aviso essencial; qualquer parte indisponível → `'bad'`; cobertura não comprovada → `'warn'` com texto citando "cobertura não comprovada".
  - `isNewLayout('?layout=novo')` verdadeiro; `''`, `'?layout=velho'`, `'?x=1'` falsos. `brDate(null)` e `brDate('abc')` → `—`.
- [ ] **Step 2: Rodar e ver falhar:** `node --test test/commerce-strategic-headline-logic.test.js`. Esperado: FAIL (módulo inexistente).
- [ ] **Step 3: Implementar** as funções acima em `src/ga/commerce-strategic-headline-logic.js` (funções puras, sem React, sem `fetch`). `headline` nunca calcula percentual: usa só `v.units.change_pct` e `v.units.verified`; `diff = current - previous` só quando `change_pct != null`.
- [ ] **Step 4: Rodar e ver passar:** mesmo comando. Esperado: todos PASS.
- [ ] **Step 5: Verificação por mutação** (anotar no ledger): trocar `ESTAVEL` por `< 2` e ver um teste falhar; fazer `qualitySeal` ignorar `proven` e ver falhar; desfazer.
- [ ] **Step 6: Commit** em branch `ga-016-visao-estrategica-novo-layout` (criada a partir da `main`): `feat(ga): regras puras da Visão estratégica nova (GA-016)`.

### Task 2: Casca do componente, troca por `?layout=novo`, barra, avisos e manchete

**Files:**
- Create: `src/ga/commerce-strategic-new.jsx`, `src/ga/commerce-strategic-new.css`
- Modify: `src/ga/commerce-admin-app-v2.jsx:360` (escolha do componente)
- Test: `test/commerce-strategic-new-ui.test.js`

**Interfaces:**
- Consumes: Task 1 (`headline`, `isNewLayout`, `brDate`, `pctText`); `fetchCommercialManager`, `scopeKey`, `isCurrentScope`, `matchesPlatform`, `STRATEGIC_PLATFORMS`, `STRATEGIC_DAYS` (mesmos imports de `commerce-strategic-view.jsx`).
- Produces: `export default function CommerceStrategicNew(): JSX.Element`, com data-testids `nsn-root`, `nsn-toolbar`, `nsn-alerts`, `nsn-headline` (atributo `data-state` = `headline().state`), `nsn-periods`. Os Tasks 3 e 4 acrescentam seções dentro de `nsn-root`, nesta ordem: toolbar, alerts, headline, situação, movers, evolução, categorias, qualidade.

- [ ] **Step 1: Escrever os testes que falham** (estilo de `commerce-strategic-ui.test.js`, leitura do código-fonte): o componente novo tem os mesmos três guardas de isolamento (`isCurrentScope(entry,key)`, `matchesPlatform(current,platform)`, `Number(current.days)===days`) e chama `/api/admin/commerce/strategic-view?platform=`; não contém `faturamento|lucro|margem|ticket|R$`; o `.css` novo não contém `position:fixed` nem `position:sticky`; `commerce-admin-app-v2.jsx` importa o componente novo e usa `isNewLayout(window.location.search)`; `git diff main -- src/ga/commerce-strategic-view.jsx src/ga/commerce-strategic-view.css src/ga/commerce-dashboard.jsx` vazio (mesmo padrão de `execFileSync` já usado em `commerce-strategic-ui.test.js`).
- [ ] **Step 2: Rodar e ver falhar:** `node --test test/commerce-strategic-new-ui.test.js`. Esperado: FAIL.
- [ ] **Step 3: Implementar `CommerceStrategicNew`:** estados e efeito de busca como na tela antiga (cancelar com `AbortController`, descartar resposta de outra conta/período, mostrar `error`, `wrong` e "Carregando…"); barra com seletores de conta e período e botão Atualizar, datas via `brDate`; faixa compacta `nsn-alerts` com os avisos essenciais (`SEM_INFORMACAO`, `PERIODO_ATUAL_NAO_COMPROVADO`, `PERIODO_ANTERIOR_NAO_COMPROVADO`, `BASE_UNIDADES_DIVERGENTE`) e as partes indisponíveis, mesmos textos da tela antiga, com botão "Ver detalhes de qualidade" que abre o bloco de qualidade (Task 4); manchete `nsn-headline` com o texto de `headline(v)` e os três números (atuais, anteriores, variação; `—` quando `null`). CSS: barra e avisos dentro do fluxo normal do componente.
- [ ] **Step 4: Trocar o componente em `commerce-admin-app-v2.jsx`:** `activeView === 'strategic'` renderiza `CommerceStrategicNew` quando `isNewLayout(window.location.search)`, senão `CommerceStrategicView` (confirmar antes que o GA lê a URL por `window.location.search`, sem rota por hash). O teste `menu: Visão estratégica fica depois do Dashboard` em `commerce-strategic-ui.test.js` compara a string exata `activeView === 'strategic' && <CommerceStrategicView />`: atualizar essa asserção para a nova expressão e registrar um `Ruling` no ledger.
- [ ] **Step 5: Rodar:** `node --test test/commerce-strategic-new-ui.test.js test/commerce-strategic-ui.test.js`. Esperado: PASS.
- [ ] **Step 6: Commit:** `feat(ga): casca da Visão estratégica nova com manchete (GA-016)`.

### Task 3: Situação, quedas, crescimentos e "Ver todos"

**Files:**
- Modify: `src/ga/commerce-strategic-new.jsx`, `src/ga/commerce-strategic-new.css`
- Test: `test/commerce-strategic-new-ui.test.js`

**Interfaces:**
- Consumes: `movers` (Task 1); `v.movements.{growth,drops,stopped,never}` com `total`, `shown`, `limit`, `available`, `kind`, `count_label`, `limit_note`, `ordering_note`, `note`; componente de tráfego e tabela como em `commerce-strategic-view.jsx:32-70` (reescritos no arquivo novo; não importar do antigo).
- Produces: seções com data-testids `nsn-situation` (4 botões: Crescimento, Queda, Parados, `Nunca venderam (histórico importado)`), `nsn-movers-drops`, `nsn-movers-growth`, `nsn-all-table` (aberta por "Ver todos", com busca, coluna de tráfego e `relatório de dd/mm/aaaa a dd/mm/aaaa`).

- [ ] **Step 1: Testes que falham:** (fonte) a seção usa `Consulta indisponível no momento` para `available false` e `Nenhum anúncio nesta lista.` para lista vazia; mostra `limit_note` e `ordering_note`; o botão se chama `Nunca venderam`; não há `<progress`, nem elemento de barra proporcional nas quedas. (Chromium virá no Task 5.)
- [ ] **Step 2: Rodar e ver falhar.** Esperado: FAIL.
- [ ] **Step 3: Implementar** os quatro botões (rótulos definidos no próprio arquivo novo; valor via `total ?? shown`, "maiores ganhos exibidos" quando `total == null`, "não confirmado" quando candidato, igual à tela antiga); duas listas lado a lado com 5 itens cada, linha `from → to` e diferença com sinal e seta; título "Possíveis quedas/crescimentos" quando `candidate`; "Ver todos" abre a tabela completa do grupo escolhido (busca, tráfego com datas do relatório, `Mostrar todos`); em tela estreita as listas empilham.
- [ ] **Step 4: Rodar:** `node --test test/commerce-strategic-new-ui.test.js`. Esperado: PASS.
- [ ] **Step 5: Commit:** `feat(ga): situação e listas de quedas e crescimentos (GA-016)`.

### Task 4: Evolução, categorias e qualidade recolhida

**Files:**
- Modify: `src/ga/commerce-strategic-new.jsx`, `src/ga/commerce-strategic-new.css`
- Test: `test/commerce-strategic-new-ui.test.js`

**Interfaces:**
- Consumes: `LineChart`, `BarChart` de `commerce-strategic-chart.jsx` (mesmas props usadas em `commerce-strategic-view.jsx:168-176`); `qualitySeal` (Task 1); `v.evolution`, `v.categories`, `v.sales_split`, `v.validation`, `v.sources`, `v.notices`, `v.parts`.
- Produces: seções `nsn-evolution`, `nsn-categories`, `nsn-quality` (recolhida por padrão; abre pelo botão "Ver detalhes de qualidade") com `nsn-seal` (`data-tone` = `qualitySeal(v).tone`).

- [ ] **Step 1: Testes que falham** (fonte): o selo usa `qualitySeal`; nenhum texto "comprovada" é fixo no JSX; as notas `daily-note`, `months-note`, `cat-note`, `limitations`, `sources` da tela antiga existem na nova com os mesmos textos; tabela de valores da evolução continua disponível em `<details>`; variação de categoria só calculada quando `categories.verified.current && categories.verified.base` (`—` caso contrário).
- [ ] **Step 2: Rodar e ver falhar.** Esperado: FAIL.
- [ ] **Step 3: Implementar** evolução (alternância Diária/Mensal, lacunas e marcadores como hoje, legenda atual contínuo × anterior tracejado), tabela de categorias e coleções com aviso de comparação anual, bloco de qualidade recolhido com o conteúdo técnico atual (cobertura por janela, avisos, divisão por SKU, conferência, origem).
- [ ] **Step 4: Rodar:** `node --test test/commerce-strategic-new-ui.test.js`. Esperado: PASS.
- [ ] **Step 5: Commit:** `feat(ga): evolução, categorias e qualidade na Visão estratégica nova (GA-016)`.

### Task 5: Chromium, documentação e PR

**Files:**
- Create: `test-browser/harness/strategic-view-new.html`, `test-browser/harness/strategic-view-new.jsx` (copiar o padrão de `test-browser/harness/strategic-view.*`, montando `CommerceStrategicNew`), `test-browser/strategic-view-new.mjs`, `docs/referencia/GA-016-visao-estrategica-novo-layout.md`
- Modify: `.github/workflows/browser-smoke.yml` (novo passo depois da linha do `strategic-view.mjs`), `docs/MAPA-GA.md` (nova seção "GA-016 — Visão estratégica, novo layout (fase 1)"), `docs/cerebro/ga.md`

**Interfaces:**
- Consumes: `payload(platform, days, {proven, failed, over, prevOk})` exportado por `test-browser/strategic-view.mjs` (API simulada com dados fictícios); mesma convenção do script antigo (nunca contra produção).
- Produces: script `node test-browser/strategic-view-new.mjs` com saída `OK` e código 0.

- [ ] **Step 1: Escrever os cenários que falham** (Chromium, API simulada, dados fictícios): (a) manchete `QUEDA` com `data-state="QUEDA"` quando os dois períodos são comprovados; (b) `NAO_CALCULADA` e texto do motivo quando o anterior não é comprovado, e nenhum "queda"/"alta" na manchete; (c) troca rápida de conta com respostas fora de ordem: a tela termina na conta escolhida; resposta de outra conta é descartada com a mensagem existente; (d) `available false` em quedas mostra "Consulta indisponível", lista vazia mostra "Nenhum anúncio nesta lista."; (e) selo `data-tone="warn"` com cobertura não comprovada e `"bad"` com parte indisponível; (f) a barra `nsn-toolbar` e a faixa `nsn-alerts` estão dentro de `nsn-root` e o centro da faixa recebe o clique (`elementFromPoint` aponta para ela, não para outro elemento); (g) título com 200 caracteres e viewports 1280 e 390 px: `document.documentElement.scrollWidth <= clientWidth`; (h) `?layout=novo` ausente não monta o componente novo.
- [ ] **Step 2: Rodar e ver falhar o que ainda não existe; corrigir o componente (não o teste) até passar:** `npm run build` e `node test-browser/strategic-view-new.mjs` (mesmos comandos do workflow `browser-smoke.yml`). Esperado: todos os cenários PASS.
- [ ] **Step 3: Documentação:** copiar o documento aprovado para `docs/referencia/GA-016-visao-estrategica-novo-layout.md` (sem dados de negócio); MAPA-GA e cérebro: o que mudou, a rota/tela (`?layout=novo`), arquivos novos, testes, e que a fase 2 (trocar o padrão) e o pedido ao Atlas de ordenar quedas por unidades são separados.
- [ ] **Step 4: Verificação final:** `npm test`, `npm run build`, `node test-browser/strategic-view.mjs` (tela antiga) e `node test-browser/strategic-view-new.mjs`. Esperado: tudo passa; ledger com contagem de testes.
- [ ] **Step 5: Commit e PR:** `docs+test(ga): GA-016 fase 1 (Chromium, MAPA, cérebro)`; abrir PR em rascunho com `gh api` (CLAUDE.md), corpo com resumo, testes e as decisões do ledger (`Ruling`); esperar todos os checks. **Parar antes do merge:** o merge e o acompanhamento do Deploy Production dependem da aprovação do Atlas.
