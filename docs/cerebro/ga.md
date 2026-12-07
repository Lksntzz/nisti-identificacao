# GA — Gestor de Anúncios

Painel de gestão comercial em `ga.sistemanistiid.online`. Leitura e análise de vendas por marketplace (Shopee, Mercado Livre antigo e novo), anúncios, importações e comparações entre anos.
Detalhe completo (tabelas, funções, histórico): [[MAPA-GA]]. Esta nota é só o resumo para se orientar.

## Caminho de um dado

`tela (src/commerce-*.jsx)` → `/api/admin/commerce/...` → router (`src/ga/commerce-admin-router.js` e vizinhos) → store (`src/ga/commerce-supabase-store.js`, via `supabaseRpc`) → função SQL `commerce_*_vN` → tabelas.

O navegador nunca fala com o banco. Toda função SQL do GA termina em `_vN` e só `service_role` executa.

## Telas

- **Dashboard** (`commerce-dashboard.jsx`): faturamento por mês/plataforma, quedas, ABC, Ads.
- **Anúncios com problema** (menu 'why', abaixo de Categorias; `commerce-problems.jsx`, regras em `commerce-problems-logic.js`): unidade = ANÚNCIO ativo, em 4 grupos (Parou = sem venda na janela escolhida, Em queda, Pior performance, Nunca vendeu; os cards do Dashboard abrem o painel com os mesmos filtros), um por anúncio nessa ordem; janela 30/60/90 contra a média dos 3 meses completos anteriores. Rotas `/api/admin/commerce/problems/groups` e `/problems/platforms`, SQL `commerce_problem_groups_v1` e `commerce_platform_diagnosis_v1`. Pior performance e Nunca vendeu só Shopee; ML não tem motivo nem idade. O GA só sugere desativar. Dashboard: sem cards Faturamento/Vendendo, Vendas por dia recolhível, plataforma em pizza, Atenção e Resumo por plataforma (`commerce-dashboard-problems.jsx`). O painel antigo abaixo (Por que parou) deixou de ser exibido; arquivo mantido.
- **Coluna Funil Shopee** (Lista de anúncios, `commerce-ad-manager.jsx` + `commerce-listing-funnel-logic.js`): visitas, conversão e CTR do relatório de desempenho mais recente por anúncio Shopee, com selo "Muita visita, pouca compra". Só interface (rota `/shopee/performance/latest` já existente). Sem filtro por falta de paginação no servidor. Detalhes em [[MAPA-GA]].
- **Conciliação Shopee** (só SQL, sem tela; GA-011): `commerce_shopee_reconciliation_v1(p_start,p_end,p_limit)`, só leitura, só `service_role`. Compara vendas por SKU (fonte) com vendas por anúncio (base `commerce_current_sales_listing_daily_v1`) usando o vínculo `commerce_shopee_sku_owner_reviewed_v1` (SKU antigo→atual preservado). SKU sem vínculo nunca é descartado (`unmatched_skus` completo); dia sem importação é dado ausente (`status` SEM_DADOS/PARCIAL/COMPLETO, `coverage.missing_ranges`), nunca zero. `residual` deve ser 0.
- **Por que parou** (menu, abaixo de Categorias; `commerce-why-stopped.jsx`): anúncios ativos da Shopee que caíram/pararam e o motivo provável (visibilidade, cliques, conversão, preço) comparando dois relatórios `parentskudetail` sem sobreposição (`commerce_shopee_why_stopped_v1`).
- **Vendas da Amazon** (import em `commerce-amazon-import.jsx`, dentro da Central de Importações → Vendas → "Amazon (relatório de pedidos)"; `commerce-amazon-logic.js`, `commerce-amazon-store.js`): a tela própria foi removida em 01/12/2026; a fonte agora é o relatório "Todos os pedidos" da própria Amazon (traz cancelados; leitor `parseAmazonOrders`, função `commerce_amazon_sales_import_lines_v2`), não mais o Bling; ver o item Amazon abaixo e o [[MAPA-GA]].
- **Painel Comercial** (`commerce-ad-manager.jsx`): lista de anúncios, vínculo por SKU, botão "Importar arquivo".
- **Planejamento de Produtos** (`commerce-products-view.jsx`): ativo, rascunho, desativado.
- **Histórico de importações** (`commerce-import-history.jsx`).
- **Histórico do anúncio** (aba no detalhe de anúncio Shopee, `commerce-listing-sheet.jsx`): vendas por semana, preço praticado, funil, o que sobra por unidade, cancelamentos, Ads. Lê `commerce_shopee_listing_sheet_v1`. Dados de pedido vêm de `commerce_shopee_order_extras_daily_v1` (ver [[importacao]]).
- **Categorias** (`commerce-categories-panel.jsx`, `commerce-dashboard-categories.jsx`): vendas por categoria; usa a comparação entre anos (`annual-coverage`).

A tela **Comparação anual** foi removida em 05/11/2026 (PR #839) e o back-end sem uso foi apagado depois. Ver o fim do [[MAPA-GA]].

- **Seletor de plataformas (GA-012, publicada, validação visual em produção pendente):** `commerce-platform-selector.jsx`, `commerce-platform-scope-logic.js` (chave de escopo; respostas de outra conta são descartadas), `commerce-platform-quality-strip.jsx` (GA-018 por conta, só após o dashboard). Não ler `overview.ads` (SQL devolve Ads da Shopee em qualquer plataforma).
- **GA-021 (PUBLICADA em 24/11/2026, PR #918; migração `20261124150000` aplicada, histórico `20261124204202`):** corrige dez funções que liam a tabela legada de vendas da Shopee crua (somavam os lotes abertos 77 e 78). Nova fonte `commerce_shopee_current_sku_daily_v1` com a regra da GA-019; total x vinculada x sem vínculo em `commerce_shopee_sales_link_split_v1`. Lotes 77 e 78 continuam abertos (não aplicar, excluir nem descartar). **GA-013 (Visão estratégica) segue suspensa** até autorização do Lucas (a GA-021 já está publicada): sem faturamento/lucro/margem e sem classificar crescimento, queda ou ausência de vendas sem cobertura completa (cobertura comprovada só de 01/10/2026 em diante). Detalhes no [[MAPA-GA]] (seção "GA-021").
- **Qualidade dos dados (GA-018, publicada):** `commerce-data-quality.jsx` → `/api/admin/commerce/data-quality` → `commerce_data_quality_v1` (somente leitura, sem cache). Atualização, cobertura e conciliação são separadas; conciliação é só consistência interna. Tela refinada na GA-018A (resumo no topo, seções, cartões enxutos; lógica de apresentação em `commerce-data-quality-logic.js`; conciliação geral só aprovada se todas as aplicáveis estiverem conciliadas). Detalhes no `docs/MAPA-GA.md`.

## Regras de negócio que já causaram erro

- **Comparação por anúncio (histórico, tela removida):** a unidade era o número do anúncio (`external_listing_id`), nunca o SKU; "novo" = sem venda no ano-base inteiro; mês em andamento comparava o ano-base cortado na mesma data; ausência de dado não é zero (Mercado Livre 2025 nunca foi importado). Se a tela voltar, retomar essas regras.
- **Importação Shopee:** confirmado = status válido E pagamento. Cancelados (ML e Shopee) ficam fora. Full = "Pedido FBS" = Yes ou "Opção de envio" = Full.

- Amazon (01/12/2026): 197 anúncios ativos cadastrados (todos vinculados: 111 a produto existente, 22 por SKU extra de produto existente e 64 com produto novo, sem categoria ainda), e vendas em **tela própria** "Vendas da Amazon" (`commerce-amazon.jsx`, tabela `commerce_amazon_sales_lines_v1`, fonte: CSV de pedidos do Bling lido no navegador, importado pelo botão da própria tela). Desde a Etapa A (01/12/2026) a view compartilhada tem um bloco `AMAZON` (`commerce_amazon_daily_v1`), mas o Consolidado (TODAS) segue só com as 3 plataformas em overview, dashboard_v1 e diagnosis; as telas são ligadas uma a uma: o **Dashboard** já tem a opção Amazon (4 funções SQL + 4 rotas; ABC, cohorts, qualidade e problemas ainda não). A **Visão estratégica** (tela nova) também tem a aba Amazon, com cobertura própria `commerce_amazon_data_quality_v1`. Decisões, ABC, Categorias e Problemas faltam. Por isso `commerce_dashboard_overview_v1` e `commerce_sales_report_no_sales_v1` continuam excluindo `AMAZON` (`m.code<>'AMAZON'`). Só tirar o filtro se a Amazon for levada ao fluxo de vendas da GA-019. Detalhes no [[MAPA-GA]].

## Cuidados ao mexer

- A view `commerce_current_sales_listing_daily_v1` alimenta **todas** as telas de vendas. Mudar nela afeta tudo; só com comparação antes/depois.
- Mudar a curva ABC exige comparar resultado antigo x novo em vários casos (já divergiu antes).
- Amazon na Curva ABC (01/12/2026): ABC do Dashboard e Evolução ABC aceitam `AMAZON` (migração `20261201230000`); a tela "Curva ABC dos anúncios" (`commerce_sales_abc_*`, snapshots) ainda não — é a Etapa B.
- Leituras do dashboard têm cache de 5 min (`src/ga/commerce-read-cache.js`); gravações zeram; `?fresh=1` ignora.
- Cache do banco (`cachedRpc`) é chaveado por `commerce_data_version_v1()`: ela inclui lotes de vendas confirmados, o dia, o nº de aliases de SKU e (desde 01/12/2026, migração `20261201260000`) as importações da Amazon. Fonte nova de dados que não entrar nessa versão aparece vazia na tela até o cache vencer.
- As leituras do GA saem em fila (máx. 3 ao mesmo tempo) em `src/ga/commerce-manager-fetch.js`; sem isso, logo após importar, o Dashboard estourava o limite de 8 s do banco.
- Função SQL nova: `_v1`, revogar de `public, anon, authenticated`, conceder a `service_role`. Função existente: ler a definição atual antes e mudar só o necessário.
- Apagar dados: mostrar contagem, pedir aprovação explícita e fazer backup antes. Backups `bak_*` só saem a pedido do Lucas.

## Limpeza

O back-end sem uso da antiga Comparação anual foi apagado em 05/11/2026 (11 funções SQL e as rotas/funções do store). Ainda sem tela: as rotas e tabelas de **famílias** (`families/*`, `commerce_annual_family_report_v1`); decidir à parte. Apagar dados: só com contagem, backup e aprovação. Detalhes no fim do [[MAPA-GA]].

## Ao terminar uma mudança no GA

Atualizar o [[MAPA-GA]] (seção 10 ou a correspondente) e esta nota, no mesmo PR. Fluxo de publicação: [[deploy]].
- "Pararam" não é mais aba: é o filtro "Vendia e parou" dentro de "Sem vendas". Regra no navegador (`stopBand` em `commerce-dashboard.jsx`): máximo 90 dias parado e, com 7/30/60/90, só a faixa N a N+6 dias (90 = só 90). Em 90 dias a lista costuma ficar vazia.

## GA-013 — Visão estratégica (PUBLICADA, 24/11/2026, PR #920, merge c1121d3)
Rota `/api/admin/commerce/strategic-view` (sem cache, só 3 contas), regras em `src/ga/commerce-strategic-logic.js`, tela `commerce-strategic-view.jsx`. Só unidades. Classificação só com cobertura GA-018 comprovada; histórico não verificado fica visível e marcado. Sem migração. Detalhes: `docs/MAPA-GA.md`.
Cobertura real hoje: 7 dias classifica; 30 dias só confirma "parou"; 60/90 e "sem venda" são candidatos (histórico não verificado). GA-014 a GA-017 só após validação visual do Lucas.

## GA-013A — Refino visual da Visão estratégica (PUBLICADA, 24/11/2026, PRs #922 e #923)
Tela reorganizada em 5 áreas (resumo, situação com filtros, gráfico atual x anterior diário/mensal, tabelas, qualidade expansível). Só apresentação; regras da GA-013 intactas; campo novo `listings.with_sales`. Ver `docs/MAPA-GA.md`.
Mensal real: `month` vem como `aaaa-mm-01` (normalizado para `aaaa-mm`). Dia sem informação = lacuna, nunca zero. Validado com dados reais nas 3 contas. GA-014 a GA-017 só com autorização do Lucas.

## GA-014 — função `commerce_decision_units_v1` (APLICADA em 25/11/2026)
Aplicada e validada no Supabase (versão registrada `20261125175917`): `SECURITY INVOKER`, só `service_role`, seis conciliações `CONCILIADA` (3 contas x 7 e 30 dias), no máximo 0,21 s e 286 KB, nenhuma outra função, view, tabela ou lote alterado. A Central (PR #926) passou a usá-la ao ser publicada. Reversão manual: `supabase/rollback/20261125120000_commerce_decision_units_v1.down.sql`. Detalhes na seção GA-014 de `MAPA-GA.md`.

## GA-014 — Central de decisões (PUBLICADA em 25/11/2026 pela PR #926)

**Decisão final do Atlas sobre os períodos (PR #926).** A janela de cada conta termina no **último dia completo comprovado pela GA-018**, nunca na última data importada (que pode ser parcial) e sem confundir "último dia com vendas" com "último dia completo": um dia completo sem vendas pode ser o fim da janela. A GA-018 só devolve contagens, então o servidor consulta um dia por vez, de ontem para trás (até 14 dias, ~0,4 s por consulta); sem nenhum dia completo, a janela termina no último dia importado (antes de hoje) e tudo fica como candidato. Atual e anterior têm o mesmo tamanho, são contíguos e não se sobrepõem. A tela informa a última data importada, o último dia completo comprovado, os dias deixados de fora e as datas efetivamente analisadas. O Dashboard deixou de definir períodos: a conciliação usa a fonte diária da GA-019 (`commerce_sales_daily_source_v2`, só unidades) e a divisão por SKU da GA-021, ambas nas datas exatas da Central, nunca totais de janelas diferentes. Na Shopee a GA-019 pode ter 1 a 4 un a mais que a view (vendas sem vínculo): só vale se a GA-021 explicar a diferença por completo. Bloqueio das classificações confirmadas com dois motivos distintos: **divergência** (as fontes foram lidas e não fecham) e **conferência indisponível** (não pôde ser feita nestas datas; agora também bloqueia, antes só avisava). A idade dos relatórios (limite de 14 dias) é medida a partir de **hoje**. Limiares 20/60, intervalo máximo de 35 dias e duração mínima de 5 dias mantidos. Sem alteração no banco: a #925 segue igual (46cc5ab).

**Correções antes da publicação (25/11).** A diferença entre a GA-019 e a view só é aceita quando a GA-021 a explica com resíduo **numérico igual a zero** (nulo, ausente ou texto não valem). Na busca do último dia completo, as datas devolvidas pela GA-018 (início, fim e "hoje") precisam ser exatamente as pedidas; qualquer diferença deixa a Central indisponível em vez de adivinhar a janela.

**Ajustes visuais (aprovados pelo Atlas).** Contagens das faixas em destaque (número grande no topo de cada aba, que continua sendo um botão clicável); estados cadastrais exibidos em português (Ativo, Inativo, Pausado, Removido; valor desconhecido aparece como veio; o dado bruto não muda); detalhe expandido sem repetição: unidades, variação e cobertura ficam só na tabela e no topo, o detalhe traz apenas fatos próprios do anúncio, hipóteses, o que é indisponível e o que conferir. Tabela compacta e conciliação expansível mantidas.
Amazon (01/12/2026): também na Central de decisões (só unidades, sem relatório de desempenho; migração `20261201210000`). Aplicação (PR #926) usa a função `commerce_decision_units_v1`, já aplicada e validada em produção (PR #925). Rota `/api/admin/commerce/decision-center`, regras em `commerce-decision-logic.js`, tela `commerce-decision-center.jsx`. Só unidades, 7 e 30 dias, conta + ID, perda percentual e absoluta (20/60), hipóteses separadas dos fatos, situação como último estado cadastrado. Só publicar após a função ser aprovada, aplicada e validada. GA-015 a GA-017 não iniciadas.
Revisão 25/11: perda exige cobertura dos dois períodos; divergência de conciliação bloqueia classificações confirmadas; Dashboard e relatórios validados antes de usar; impressões/visitas comparadas por dia. Último dia parcial = período atual não comprovado (nada confirmado até o dia fechar).

**Validação em produção da Central (25/11/2026, após o deploy da #926).** Último dia completo por conta: 23/11 (24/11 é parcial nas três contas, comprovado pela GA-018 dia a dia). Janelas: 7 dias = 17/11–23/11 contra 10/11–16/11; 30 dias = 25/10–23/11 contra 25/09–24/10. Conciliação da função nas seis combinações: `CONCILIADA`, resíduo 0 (Shopee 7d 1597/1990; 30d 6243/4948; ML Antigo 7d 476/538; 30d 1808/1510; ML Novo 7d 79/84; 30d 349/426). A rota autenticada da tela não foi chamada por mim (exige login do dono): a validação visual das prioridades fica com o Lucas.

## GA-015 — Evolução da Curva ABC por produto (etapa 1; função aplicada em produção)
Função `commerce_abc_units_monthly_v1` (aplicada) + regras puras `commerce-abc-logic.js`. Só unidades, por conta + SKU canônico; cortes 80/95 pelo acumulado anterior ao grupo, empates na mesma classe e posição competitiva; sem SKU fora do ranking; só 01/10 a 23/11/2026 tem cobertura comprovada; migração comprovada x relevante (100 un. na conta, 5/10 un. e 3 posições); conciliação GA-019/GA-021 com resíduo exatamente 0. Dashboard, Visão estratégica e Central intactos. Detalhes na seção GA-015 de `MAPA-GA.md`.

## GA-015 — etapa 2 (interface)
Rota `/abc-evolution` + `commerce-abc-store.js` + tela "Evolução ABC" (7d/30d/mensal/anual, três contas). Só unidades; bloqueios distintos (divergente x indisponível x cobertura não comprovada); nunca confundir ausência de dado com zero vendas. GA-015A, GA-016 e GA-017 não iniciadas.

## GA-015 — revisão técnica (resumo)
Ausência em período não comprovado = SEM_INFORMACAO (nunca zero); mês incompleto = "mês até aqui" (provisório, sem migração confirmada); código parecido entrando/saindo = identidade não comprovada; migração com empate na fronteira nunca é relevante confirmada; top 10 inclui todos os empatados na 10ª posição; histórico por SKU; nomes só com vínculo; linha do gráfico interrompida em meses sem dado; função SQL com validação estrita e lista completa; orçamento de 40 requisições (histórico que não couber fica não verificado). Migração ainda NÃO aplicada.

## GA-015 — ajustes finais
Nomes: função recebe a conta e, havendo ambiguidade (catálogo ou título de venda), mostra só o código — nunca LIMIT 1. Identidade: semelhança é só alerta; "entrou/saiu da curva", nunca produto novo/perdido. Meses fechados com durações diferentes: classe/participação comparam; relevância e crescimento usam ritmo por 30 dias, não a diferença absoluta. Migração ainda NÃO aplicada.

## GA-P01 — Evolução ABC: indicadores primeiro, histórico sob demanda
`/abc-evolution` entrega só indicadores (sem os 12 meses); `POST /abc-evolution/history` (somente leitura, SKUs no corpo, não invalida cache) traz histórico mensal e por SKU quando o usuário pede, recebendo último dia completo + `data_version` dos indicadores. Versão mudou no meio ⇒ `VERSAO_ALTERADA`/`IMPORTACAO_DURANTE_CONSULTA`, nunca mistura. Máx. 3 consultas simultâneas por operação (`commerce-concurrency.js`), orçamento 40 subrequisições, métricas por resposta (`metrics`, `x-ga-response-bytes`, linha de log `ga_abc`). Regras ABC inalteradas (`buildAbcHistory` + `buildAbcEvolution` compartilham o construtor de período). Sem migração. Meta de 4–8 s é estimativa, não garantia.
Limite da versão (`commerce_data_version_v1`): detecta importação/reversão de lote COMMITTED, virada do dia (SP) e mudança na QUANTIDADE de apelidos; não detecta edição de apelido existente, estado/vínculo de produto-anúncio nem nomes. Versão ilegível no começo ou no fim ⇒ `VERSAO_INDISPONIVEL`, nada é confirmado.
Medição real (26/11/2026, 7d): indicadores Shopee 4,7 s (antes 29–34 s), ML Antigo 4,1 s (antes ~17 s), ML Novo 1,2 s (antes 16–35 s), 0 falhas; histórico sob demanda 0,8–6,7 s; versão idêntica nos dois. Detalhes em MAPA-GA.

## GA-P02 — Visão estratégica (publicada; parcialmente aprovada, NÃO concluída)
Limitador de 3 consultas por operação, Dashboard primeiro e cobertura/divisão logo depois, `metrics` + log `ga_strategic`. Sem migração. Medido em 26/11/2026: Shopee 7 d 4,2 s sem falhas (antes ~8,5 s); ML Antigo 7 d 2,6 s/1,2 s e ML Novo 7 d 1,2 s (faixa anterior); Shopee 30/60/90 d 16–19 s com falha em cobertura (GA-018) e categorias (e divisão em 90 d). Falhas = estouro de 8 s do banco; o cache só grava cálculo que termina em 8 s, então 30/60 d nunca foram gravados. Interface não separada; Atlas abriu a GA-P02A (diagnóstico SQL só leitura: `commerce_data_quality_v1`, `commerce_categories_v2`, `commerce_shopee_sales_link_split_v1`). Nada de migração/índice/função/timeout sem nova aprovação. Detalhes em MAPA-GA. Pendência separada: check Supabase Preview vermelho (versões de migração remotas ausentes localmente), não corrigido.

## GA-P02A — Etapas 1 e 2 (PR rascunho; aguardando Atlas)
Etapa 1: largura da fila da Visão estratégica configurável (1/2/3, padrão 3, env `GA_STRATEGIC_PARALLEL`); `MAX_PARALLEL_DB` e ABC intactos; métricas separam `queue_wait_ms` e `call_ms`. Etapa 2: `commerce_categories_v3` só como candidata de teste (`test/db/fixtures/candidates/`), idêntica à v2 em 3 contas × 4 períodos + bordas; local 0,07–0,21 s contra 0,8–1,3 s da v2 e 5–40× menos páginas. v2 intacta. Dados do teste são fictícios (não cópia de produção). Nada aplicado em produção; migração, publicação e medição de concorrência dependem de aprovação do Atlas.

Medição 1 (27/11/2026, Shopee 30 d, concorrência 1): 12685 ms totais, 11 consultas, falha em `quality` (cobertura não comprovada), categorias e divisão OK; feita após um pedido de 7 d cancelado pelo navegador (sem isolamento garantido). Próximo: `GA_STRATEGIC_PARALLEL=2` (PR temporária).

Medição 2 (27/11/2026, Shopee 30 d, concorrência 2): `max_parallel` 2, 12047 ms totais (12685 com 1), `call_ms` 20952, `queue_wait_ms` 24531, 11 consultas, falha em `quality`; categorias e divisão OK. Atlas decidiu manter `GA_STRATEGIC_PARALLEL=2` provisoriamente. Investigação (logs + código, só leitura): o estouro de 8 s é dentro de `commerce_shopee_reconciliation_v1`, chamada por `commerce_data_quality_v1` (linha 128); pela ordem da fila a janela que falha é a HISTÓRICA (forte indício; o log não guarda parâmetros); atual e anterior devolveram 200. (Afirmação anterior de falha determinística REMOVIDA em 27/11/2026: medições posteriores não falharam.) Como tratar a cobertura histórica fica com o Atlas (ver MAPA-GA).

## GA-P02D (27/11/2026, PR rascunho)
Diagnóstico por janela de cobertura no Worker (`metrics.quality_windows`, `failed_windows`, motivo via `coverageUnprovenCause`; métricas antigas preservadas; sem dados comerciais nos logs) e função leve de cobertura candidata só em teste local (`commerce_data_quality_coverage_v1`: mesma cobertura, sem conciliação GA-011; idêntica em 62 combinações; local 157 ms x 8 ms em 1099 dias, GA-011 simulada). Nada aplicado em produção; conciliação GA-011 inalterada; Worker não usa a função leve. Ver MAPA-GA.

Medições 3 e 4 (27/11/2026, Shopee 30 d, conc. 2): sem falhas; cobertura NAO_COMPROVADA por conteúdo (24/11 parcial: arquivo gerado no mesmo dia; 5 dias 26–30/09 e histórico de 2025 só com registros, sem cobertura diária — a GA-019 cobre desde 01/10/2026). Recuperação = importar arquivo gerado depois pelo fluxo GA-019 (detalhes no MAPA-GA); nada executado.

## GA-016 — Visão estratégica, novo layout (padrão)
- Tela nova é a padrão; a antiga fica intocada e abre com `?layout=antigo`. Só apresentação: mesma rota e regras, sem SQL/migração/Worker.
- Manchete só afirma queda/alta/estável com `units.change_pct` (dois períodos comprovados); senão "Variação não calculada" + motivo. Selo de qualidade verde só com cobertura comprovada.
- Regras puras em `commerce-strategic-headline-logic.js`; tela em `commerce-strategic-new.jsx/.css` (`nsn-`). Testes: `test/commerce-strategic-headline-logic|new-ui.test.js` e `test-browser/strategic-view-new.mjs`.
- Barras das listas são em unidades, mas a ordem do servidor é por reais. Pendente: ordenar quedas por unidades (Atlas) e remover a tela antiga (fase 3). Detalhes em `docs/MAPA-GA.md` (seção GA-016).

## GA-017 — Nomes e ícones do menu
- Menu renomeado (só texto; ids e rotas iguais): Resumo de vendas, Vendas: subiu ou caiu?, O que fazer agora, Curva ABC dos anúncios, Lista de anúncios (antes Painel Comercial), Vendas por categoria; cada item tem ícone próprio. Tabela antes→depois em `docs/MAPA-GA.md` (GA-017). Teste: `test/commerce-menu-names.test.js`.

## GA-P03 — Aviso de período lento (Visão estratégica)
- Shopee 30/60/90 d mostra aviso "pode demorar/incompleto" (`slowPeriodNote`). Remover quando as migrações de cobertura (GA-P02A/D) forem aplicadas e o tempo cair. Proposta de resposta em duas etapas aguarda o Atlas (MAPA-GA, seção GA-P03).

Cache das telas pesadas (02/12/2026): Visão estratégica, Central de decisões e Evolução ABC (GET) têm cache de borda de 5 min, só para resposta completa (`isHealthyViewBody`); detalhes no MAPA-GA. Já feitos antes: Evolução ABC em duas etapas (#930) e limite de 3 consultas simultâneas na Visão estratégica (GA-P02A). Falta: GA-018 lenta por dentro (1–2 s por chamada), pré-aquecimento pós-importação, adiar blocos do Dashboard.

## GA — Data de criação da Amazon (02/12/2026, PR rascunho)
- Tabela de datas (`commerce_listing_creation_v1`) passa a aceitar AMAZON; coluna "Criado em" da Curva ABC passa a funcionar na Amazon (casa por ASIN). "Todas as plataformas" segue sem Amazon. Aba "Cadastros por mês" segue escondida na Amazon. Migração só estrutura; datas carregadas à parte no Supabase com aprovação. Detalhes em `docs/MAPA-GA.md`.

Cache das telas pesadas (02/12/2026): Visão estratégica, Central de decisões e Evolução ABC (GET) têm cache de borda de 5 min, só para resposta completa (`isHealthyViewBody`); detalhes no MAPA-GA. Já feitos antes: Evolução ABC em duas etapas (#930) e limite de 3 consultas simultâneas na Visão estratégica (GA-P02A). GA-018 leve (`commerce_data_quality_cover_v1`, 1,75 s → 23 ms na Shopee) usada por Estratégica, Decisões e ABC; Dashboard/Qualidade seguem na GA-018 completa (campo novo em `sales` que o coverageProven leia tem de entrar nas duas). Falta: pré-aquecimento pós-importação, adiar blocos do Dashboard, outras chamadas lentas (problems/*, price-signal, annual-coverage, cohorts).

## GA — Amazon no consolidado (02/12/2026, passo 1)
- "Todas as plataformas" agora inclui a Amazon nos gráficos, totais, pizza, tabela, "Em alta", sem vendas e parou (4 funções SQL ajustadas por migração com conferência). Curva ABC global, decisões e problemas ainda NÃO (passos 2 e 3). Plataforma isolada não mudou. Detalhes e limites em `docs/MAPA-GA.md`.

## GA — Amazon na ABC global (02/12/2026, passo 2)
- `commerce_dashboard_abc_v2` em `TODAS` inclui a Amazon (migração conferida; plataformas isoladas idênticas, consolidado = antigo + Amazon). Card ABC do Dashboard ganhou aba Amazon. Falta passo 3: problemas, sem vendas, diagnóstico, categorias, mês a mês.

## GA — Amazon nas telas restantes (02/12/2026, passo 3)
- Migração `20261202170000_commerce_amazon_telas_restantes_v1.sql` (aplicar à mão): `commerce_sales_report_no_sales_v1` aceita AMAZON e lista anúncios Amazon no TODAS; `commerce_platform_diagnosis_v1` e `commerce_problem_groups_v1` passam a enxergar a Amazon (anúncios e janela). Shopee/ML ficam idênticos (conferido por hash antes/depois).
- Tela: relatório "sem vendas", cartão Atenção/Problemas e resumo por plataforma mostram a Amazon. Comparação com o ano anterior fica desligada (a Amazon só tem vendas de 2026).
- Continuam SEM Amazon (sem fonte de dados ou histórico): Cadastros por mês (cohorts), `commerce_annual_compare_v1`, categorias, `commerce_shopee_why_stopped_v1`. Desempenho/visitas/conversão da Amazon existe desde 02/12/2026 (importação por nome, ver MAPA-GA).
- Defeito latente, só documentado: `commerce_dashboard_month_series_v1` no TODAS joga a Amazon no balde "ml" (sem tela que use).
- Para comparar com 2025 é preciso importar os pedidos Amazon de 2025.

## Armadilha: cache de 6 h dentro do banco (02/12/2026)
- Além do cache de 5 min da borda, `commerce_cached_read_v1` guarda no banco (`commerce_read_cache_v1`) as respostas de dashboard_v1, overview, series_v2, monthly, abc_v2, shipping_split, categories_v2 e categories_timeline por até 6 h. A chave troca só quando entram dados novos (`commerce_data_version_v1`), NÃO quando uma função é alterada.
- Migração que muda o resultado dessas funções deve, na mesma aplicação, vencer as linhas dela: `update public.commerce_read_cache_v1 set computed_at='2000-01-01' where split_part(cache_key,'|',1) in (...)`. Sem isso a tela segue mostrando o resultado antigo (aconteceu com a Amazon nos passos 1 e 2). Testar sempre pelo caminho `commerce_cached_read_v1`, não só chamando a função direto.

- Cache das vendas diárias (02/12/2026): `commerce_sales_daily_source_v2` agora lê `commerce_sales_daily_cache_v1` quando válido (gen = built_gen) e cai no `..._live_v2` senão. Se alterar essas 4 tabelas por SQL manual, rode `select commerce_sales_daily_cache_refresh_v1();` depois. Detalhes em MAPA-GA.

- View `commerce_current_sales_listing_daily_v1` (02/12/2026): anti-join agora usa `native_shopee_days`; resultado idêntico (provado no histórico inteiro). Mudar essa view afeta todas as telas de vendas: sempre comparar antiga x nova. Ver MAPA-GA.

- Funções `commerce_problem_groups_v1` e `commerce_platform_diagnosis_v1` (02/12/2026): leem a view de vendas uma só vez (CTE `cs`). Ao mexer, não voltar a ler a view duas vezes. Ver MAPA-GA.

- Coluna lateral (02/12/2026): ABC, Em alta e Muita visita pouca venda só no Dashboard; Lista de anúncios mantém só Vendas por mês. Ver MAPA-GA.

- Lista de anúncios (02/12/2026): sem coluna lateral; Vendas por mês e os demais cartões ficam só no Dashboard. Ver MAPA-GA.

- Tela "Anúncios: o que fazer" (GA-017, 02/12/2026): uma linha por anúncio+variação, função SQL `commerce_ads_actions_v1`, rota `/ads-actions`. Soma das variações nunca passa do total do anúncio (a view de vendas manda). Telas antigas seguem até o Lucas aprovar. Ver MAPA-GA.

- Anúncios: o que fazer, painel lateral (04/12/2026): tem "Histórico mês a mês" reaproveitando `MonthsPanelRow`; é por anúncio, não por variação. Ver MAPA-GA.

- Menu (04/12/2026): strategic e why escondidos do menu por HIDDEN_FROM_MENU; telas e atalhos seguem no código. Ver MAPA-GA.

- Menu (04/12/2026): 4 grupos (MENU_GROUPS) e nomes novos; frase por tela em VIEW_HINTS. Títulos internos de Central de decisões e Evolução ABC ainda com nome antigo (teste de preservação). Ver MAPA-GA.

- Visitas ML por relatório (04/12/2026): gaveta do Diagnóstico chama `/ads-actions/ml-funnel` → `commerce_ml_listing_funnel_v1`. Relatório ML é total do período: mês a mês exige um import por mês. Períodos >45 dias aparecem em cinza. Ver MAPA-GA.

- Visual Diagnóstico (04/12/2026): faixa de resumo, chips com cor, barra de situação por linha. Só CSS/JSX. Ver MAPA-GA (GA-020).

- Diagnóstico (04/12/2026): dois índices — Anúncios (`listings`, bate com Dashboard) e Variações (`rows`). Nunca somar um com o outro. Ver MAPA-GA (GA-021).

- Variações (04/12/2026): gaveta mostra dados e mês a mês de cada variação via `/ads-actions/variation-months`. `fetchCommercialManager` já devolve JSON: nunca chamar `.json()` no resultado (bug do painel ML corrigido). Janela/aviso do Diagnóstico ficam no ícone ⓘ. Ver MAPA-GA (GA-022).

- Histórico em páginas (04/12/2026): `MonthsPanelRow pageSize={6}` só na gaveta do Diagnóstico; outras telas sem página. Ver MAPA-GA (GA-023).

- Menu (04/12/2026): Curva ABC por produto (abcEvolution) escondida do menu; código e SQL intactos. Ver MAPA-GA (GA-024).

- Variação (04/12/2026): gaveta com lista clicável; clicar abre a página da variação (mês a mês próprio) e há "Voltar ao anúncio". Ver MAPA-GA (GA-025).

- Cabeçalho padrão (04/12/2026): `ScreenBar` (`commerce-screen-bar.jsx`) = período + dados até + seletores + barra de contas, sem título no corpo. Já em Central de decisões e Evolução ABC; demais telas pendentes. Ver MAPA-GA (GA-026).

- "O que mudou" (04/12/2026): `commerce-ads-changes-logic.js` + RPC `commerce_change_snapshot_v1` (tabela `commerce_change_snapshots_v1`, 10 importações por janela). Foto tirada na 1ª leitura do Diagnóstico após cada importação; falha vira `changes:null`. Migração `20261204190000` precisa ser aplicada à mão. Ver MAPA-GA (GA-031).
- Desempenho da Amazon aceita também o CSV do relatório comercial antigo (07/12/2026, GA-032, sem migração). Ver MAPA-GA, seção "Desempenho da Amazon".

- Importações (07/12/2026, GA-033): menu "Importações" = quadro plataforma × tipo (`commerce-import-status.jsx`, função SQL só leitura `commerce_import_status_v1`, migração `20261207140000` aplicada à mão) + histórico de vendas embaixo. Botão Importar abre a janela já na plataforma certa. Ver MAPA-GA (GA-033).
- GA-034: card Atenção do painel mostra novidades por plataforma (`/ads-actions?view=card`, `cardBlocks`); clique abre o anúncio via `focus` em `commerce-ads-actions.jsx`. Teste de navegador `platform-dashboard` já tinha falha intermitente local ('Última venda').


## Inteligência de Mercado — fase 1A (em desenvolvimento, não publicada)
`src/ga/commerce-market-intelligence.jsx` (+ CSS), lógica `commerce-market-intelligence-logic.js` e testes `test/commerce-market-intelligence.test.js`. Nova entrada em VENDAS. Recebe exclusivamente CSV agregado SINASC em memória local, sem enviar ao servidor. Valida cabeçalho, chaves duplicadas, mês/sexo, códigos de UF/município, situação da fonte e conciliação município → UF → Brasil por mês/sexo. Filtros por ano, mês, sexo e UF; ano incompleto exibe total indisponível. Reimportação substitui a base local; erro preserva a última base válida. Vendas e índice permanecem indisponíveis nesta etapa. Não persiste dados nem altera a view central de vendas. Próximas etapas: importador persistente com validação no servidor, vínculo de indicadores às categorias, leitura Shopee com cobertura comprovada; município de vendas só com origem validada. Não publicar antes dos testes completos e aprovação.


## Inteligência de Mercado — fase 1B (branch de desenvolvimento; não publicada)
- Interface `src/ga/commerce-market-intelligence.jsx`: conferência local do CSV, ação explícita para gravar Brasil/UF, consulta de base ativa por ano, seleção de sexo, mês e UF, vendas/índice nacional Shopee no mesmo período.
- Rotas administrativas sem cache: GET/POST `/api/admin/commerce/market-intelligence/births` e GET `/api/admin/commerce/market-intelligence/sales`. Store `commerce-market-intelligence-store.js` usa `commerceRpc` (mantém isolamento preview/live). POST depende de `COMMERCE_COMMIT_ENABLED`, valida 672 totais mensais (12 × 2 × 28), sem duplicidades e com conciliação Brasil ↔ UFs. Grava apenas agregados, não microdados nem municípios.
- SQL de preparação **não aplicado**: `docs/ga-market-intelligence-schema-draft.sql`. Quatro tabelas (fontes, indicadores, importações versionadas, observações), uma versão ativa por ano, reimportação idêntica não duplica nem reativa versão antiga, troca atômica. RLS e funções security invoker restritas ao service_role. Antes de publicação: converter rascunho em migração com CLI, testar em ambiente isolado, validar permissões e Advisors; não aplicar em produção sem aprovação.
- Vendas nacionais: `commerce_current_sales_listing_daily_v1`, Shopee, prefixos VACMNA/VACMNO, preservando vínculos revisados dos SKUs históricos. Não usar diretamente o prefixo em SKU de origem: há alias de caderneta Floral. Cobertura via GA-018 e `coverageProven`; quando não comprovada, o índice observado é rotulado referência histórica não verificada, sem classificação de oportunidade nem afirmação de mães atendidas. Dado ausente não é zero. Vendas por UF/cidade ainda não conectadas; não misturar anos.
- Validação local: cópia da lógica com hash Git idêntico à branch; 15 verificações com CSV real e casos negativos passaram. Arquivo não foi enviado ao repositório público. Testes de Node adicionados ao repositório. Suíte completa, build, smoke visual, execução de SQL e integração ponta a ponta não realizados: sem clone/CLI/banco local neste ambiente. Não abrir PR de publicação enquanto esses testes não passarem.
- Próximas etapas: persistência municipal em lotes; cobertura e conciliação geográfica de vendas; vínculo configurável indicador ↔ categoria/subcategoria (INEP e demais fontes depois). Nenhuma alteração em produção.


## Inteligência de Mercado — fase 1C (em desenvolvimento; não publicada)
- A consulta regional `commerce_market_shopee_regions_v1` no rascunho SQL segue o mesmo recorte de lotes e snapshots da view canônica (prioridade às linhas nativas, fallback por SKU), aplica vínculos revisados e cruza os extras com os totais por dia/SKU. UF com nome não reconhecido ou extra ausente/inconsistente fica sem destino identificado. A resposta exige soma das UFs + unidades não identificadas = total nacional; o store e a lógica rejeitam respostas divergentes.
- Interface mostra cobertura de destinos, vendas e índices observados por UF no mesmo período da natalidade. Não atribui zero a UF ausente sem cobertura temporal E geográfica comprovadas. Não classifica oportunidades automaticamente quando a cobertura não está comprovada. A cobertura geográfica da base importada não comprova completude no marketplace.
- Corpo da consulta SQL regional conferido em consultas SELECT no banco live para três recortes históricos. Nenhuma função/tabela criada no live. Testes puros executados a partir dos arquivos da branch com harness JS isolado, não a suíte npm. Teste transacional de importação e permissões preparado em `docs/ga-market-intelligence-smoke-draft.sql`, **não executado**. Não contém dados comerciais reais. Sem branch Supabase isolada disponível para GA; não usar outro projeto sem autorização. Não publicar até migração, testes completos e validação visual.


## Inteligência de Mercado — preparação de publicação
Migração definitiva: `supabase/migrations/20261205015045_commerce_market_intelligence_v1.sql`, nome gerado pelo CLI Supabase no CI. O workflow de validação testa diretamente a migração em PostgreSQL 17 descartável. PR #1001 em rascunho. Teste de navegador `test-browser/market-intelligence.mjs` com API simulada foi adicionado ao Browser Smoke. As RPCs deste módulo não estão disponíveis no sandbox comercial: o store bloqueia leitura e gravação em preview antes de qualquer acesso ao banco, inclusive à GA-018 live. Não habilitar o upload de preview antigo para esta branch sem sandbox próprio. Na publicação, confirmar todos os checks do commit final, aplicar a migração manualmente com aprovação, verificar permissões e consultar dados reais; só então mesclar. Não há integração INEP nem município nesta versão.


## Prévia isolada de Inteligência de Mercado
O workflow `Commerce Preview` atende branches `ga/inteligencia-mercado-*` com Chromium local, router real, adaptador RPC exclusivo de teste e PostgreSQL 17 descartável (`--network none`, sem credenciais reais). Usa a migração versionada e dados sintéticos, com GA-018 simulada. Testa gravação, reabertura, reimportação, filtros e destinos incompletos; captura imagens desktop/mobile como artefato de CI. Não publica Worker remoto nem habilita RPCs de produção no ambiente preview. Os fluxos antigos de preview permanecem inalterados. Este ambiente é uma prévia automatizada temporária, não um site de homologação permanente. Validar execução antes de liberar PR #1001.


## Inteligência de Mercado — painel estratégico aprovado
O desenho aprovado substitui a interface de importação por diagnóstico, indicadores, evolução mensal com escalas independentes, ranking e seleção de cadernetas e UFs. Fontes e qualidade ficam em área secundária, aberta quando não há base. A RPC de regiões da migração ainda não aplicada foi ampliada com detalhes por SKU canônico/mês e destinos conciliados; nome do cadastro apenas quando o vínculo é único no ano. O store valida a soma nacional/UF de cada detalhe contra a categoria; divergência bloqueia o detalhamento, não vira zero. Os dados de vendas são apenas Shopee e a natalidade usa o ano selecionado, sem extrapolar. Comparações mensais são observadas, não causais; hipóteses regionais não comprovam demanda. O teste Chromium cobre seleção de SKU, fontes, 27 UFs; preview isolado utiliza SQL real com catálogo sintético. Ainda não publicado, migração não aplicada; validar o novo commit e confirmar a publicação antes de alterar produção.


## Importação de indicadores no painel de importações
Por solicitação do operador, `Histórico de importações` ganhou as abas `Relatórios de vendas` (fluxo anterior) e `Indicadores de mercado` (SINASC). O componente `commerce-market-import.jsx` valida o CSV localmente, apresenta os totais por sexo do ano, exige confirmação manual e consulta a versão ativa após gravar. `Inteligência de Mercado` tornou-se somente leitura: consulta base salva, oferece atalho para importações quando falta base, e mostra fontes/qualidade sem upload. Navegação de ida e volta recarrega dados persistidos; testes Chromium e preview isolado exercitam as duas telas e reimportação idempotente. Nenhum dado real ou migração aplicada em produção nesta etapa.


## Compatibilidade com GA-033 (Importações)
Integração da versão principal atual na branch: a aba Indicadores de mercado está no quadro `commerce-import-status.jsx`, sem substituir a matriz de plataformas, os modais ou o histórico de vendas. O menu conserva o nome Importações. A tela de inteligência é somente leitura. Os testes usam o quadro atual, não a versão antiga.
- GA-035: chip 'Atualização' (Anúncios) vem de `changes` (GA-031) + `seen`; 'Marcar como visto' = POST /ads-actions/changes-seen → `commerce_change_seen_v1`. Migração 20261207180000 (aplicar antes de mesclar).
- GA-036: Inteligência de Mercado redesenhada (selo único, 'por mil nascimentos', gráfico de 1 escala, manchete só com 3+ modelos, modo noturno). Teste de navegador `market-intelligence.mjs` ajustado.
- GA-037: Inteligência de Mercado e Importações → Indicadores no padrão GA (ScreenBar, Dropdown, Panel/Icon exportados do dashboard, moldura `.ndb-root.nis-page`). Não usar `.ndb-root` puro em tela de rolagem normal: ela tem altura fixa e overflow oculto.
- GA-039: Inteligência de Mercado aceita ano SINASC parcial e filtra por plataforma (vendas do Brasil por plataforma; estado e caderneta só Shopee). Importe só meses fechados do SINASC: o último mês costuma vir incompleto.
- GA-040: vendas do Mercado Livre guardam o estado do comprador (`commerce_ml_uf_daily_v1`, só somas por dia/SKU); relatórios antigos precisam ser reimportados. Amazon passou a guardar o estado na GA-041 (`commerce_amazon_sales_lines_v1.uf`, vem do relatório "Todos os pedidos"); relatório antigo precisa ser reimportado.
- GA-042: tabela de regiões mostra 'Vs. média dos estados' (×) e marca 'base pequena' (<30 vendas); `rankRegions` na lógica de mercado. Sem SQL.
- GA-043: mercado mostra média móvel de 3 meses, acumulado do ano e aviso de cobertura baixa (`smoothMonthly`, `coverageWarning`). Sem SQL.
- GA-044: mercado ganhou o mapa do Brasil (por região/estado, nascimentos x vendas) no lugar do card 'O que os dados indicam'. `brazil-map.jsx`; sem SQL.
