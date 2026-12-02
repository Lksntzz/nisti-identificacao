# GA-017 Anúncios: o que fazer — plano de implementação

> **Para executores:** use superpowers:executing-plans. Passos com checkbox.

**Meta:** nova tela única por anúncio+variação com ação sugerida.
**Arquitetura:** função SQL `commerce_ads_actions_v1(p_days)` → store → rota `GET /api/admin/commerce/ads-actions?days=` → componente React que filtra/ordena no navegador.
**Stack:** JS, React 18, Cloudflare Worker, Supabase Postgres.
**Spec:** `docs/superpowers/specs/2026-12-02-ga-017-anuncios-o-que-fazer-design.md`

## Restrições globais
- Função nova `_v1`, `revoke ... from public, anon, authenticated`, `grant execute ... to service_role`; STABLE, `search_path public`.
- Migração salva em `supabase/migrations/` E aplicada manualmente; teste de escrita/leitura com bloco `DO` terminado em `raise exception 'TESTE_OK'`.
- Só leitura; não alterar views, ABC nem importação. Repositório público: sem dados de negócio nos arquivos.
- PRs separados, esperar todos os checks, squash, esperar Deploy Production. Atualizar `docs/MAPA-GA.md` e `docs/cerebro/ga.md` no mesmo PR de cada etapa.
- Texto da tela em português. Só planos gratuitos.

## Review Focus
- Venda sem vínculo a variação não pode sumir: soma das linhas de um anúncio = total do anúncio (teste de conciliação no SQL).
- Variações herdam visitas/conversão do anúncio; a tela diz isso.
- Anúncio inativo com vendas na base não pode sumir de "Parou".
- Plataforma sem base suficiente nunca vira queda.

### Task 1: Função SQL `commerce_ads_actions_v1`
**Files:** Create `supabase/migrations/20261202240000_commerce_ads_actions_v1.sql`; Test `test/commerce-ads-actions-sql.test.js`.
**Produces:** `commerce_ads_actions_v1(p_days int) returns jsonb` = `{window, store_conv_pct, platforms:{pc:{base_ok}}, rows:[{platform, listing_id, external_listing_id, title, variation_id, variation_name, sku, active, units_cur, units_base, revenue_cur, revenue_base, delta_pct, lost_revenue, weekly:[13 ints], impressions, visitors, conv_pct, group, action, reason}]}`.
- [ ] Teste de texto da migração: tem `revoke`, `grant ... service_role`, `p_days not in (30,60,90)`, não referencia nada de escrita (sem insert/update/delete).
- [ ] Rodar: `npx vitest run test/commerce-ads-actions-sql.test.js` → FALHA (arquivo não existe).
- [ ] Escrever a função a partir de `commerce_problem_groups_v1` (CTE `cs` materialized, janela e base idênticas) trocando o grão por listing+variação: vendas Shopee por SKU diário → `commerce_shopee_sku_owner_reviewed_v1` → `commerce_listing_products` (nome da variação); parte sem vínculo vira linha `variation_id null` com `variation_name 'Sem variação identificada'`; demais plataformas = linha por anúncio.
- [ ] Provar no Supabase, bloco `DO`+rollback: (a) soma de unidades/receita das linhas por anúncio = valor por anúncio de `cs` para 30/60/90; (b) contagens por grupo no nível de anúncio batem com `commerce_problem_groups_v1`; (c) chamada < 3 s.
- [ ] Aplicar migração, conferir, commit.

### Task 2: Store e rota
**Files:** Modify `src/ga/commerce-supabase-store.js`, `src/ga/commerce-admin-router.js`; Test `test/commerce-ads-actions-route.test.js`.
- [ ] Teste: `GET /api/admin/commerce/ads-actions?days=90` chama RPC `commerce_ads_actions_v1` com `p_days:90`; `days=45` → 400; exige login admin como as rotas vizinhas.
- [ ] Implementar `commerceAdsActions(env,{days})` com `commerce_cached_read_v1` e `?fresh=1`, copiando o padrão de `commerceProblemGroups`.

### Task 3: Regras puras de tela
**Files:** Create `src/ga/commerce-ads-actions-logic.js`; Test `test/commerce-ads-actions-logic.test.js`.
**Produces:** `chipCounts(rows)`, `filterRows(rows,{chip,search,platform})`, `sortRows(rows,key)`, `groupByListing(rows)`, `toCsv(rows)`.
- [ ] Testes: "Precisa de ação" = Parou+Queda+Converte mal+Nunca; busca por título/SKU/código; ordenação padrão por `lost_revenue` desc; agrupar soma as variações; CSV com cabeçalho em português e vírgula decimal escapada.
- [ ] Implementar e passar.

### Task 4: Tela
**Files:** Create `src/ga/commerce-ads-actions.jsx` e `.css`; Test `test/commerce-ads-actions-ui.test.js` (leitura do fonte, estilo dos testes vizinhos).
- [ ] Teste: textos "Anúncios: o que fazer", chips, colunas, aviso "Visitas e conversão são do anúncio", `windowWarning`.
- [ ] Implementar faixa de resumo, chips, tabela (miniatura de 13 semanas em SVG), "Carregar mais" de 50 em 50, painel lateral (Resumo, funil, variações, o que conferir, link "Abrir ficha completa" na Lista de anúncios), ocultar valores, exportar CSV.

### Task 5: Menu e documentação
**Files:** Modify `src/ga/commerce-admin-app-v2.jsx`, `docs/MAPA-GA.md`, `docs/cerebro/ga.md`.
- [ ] Novo item "Anúncios: o que fazer" no menu; telas antigas mantidas.
- [ ] Atualizar mapa (seção 10) e nota do cérebro; `npm test` e `npm run build` verdes; PR, checks, squash, deploy.
