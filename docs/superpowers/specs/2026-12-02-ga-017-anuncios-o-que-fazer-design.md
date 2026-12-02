# GA-017 — Tela "Anúncios: o que fazer" (design)

Mockup aprovado por Lucas em 02/12/2026 (artefato "GA — Anúncios: o que fazer (proposta de tela única)", quadros A, B e C).

## Intenção
Lucas quer UMA tela que una "Vendas: subiu ou caiu?", "Lista de anúncios" e "Anúncios com problema": uma linha por anúncio + variação, com o que importa para saber **o que fazer** e **como o anúncio está indo**, sem poluição.

## Metas
- Linha por anúncio+variação: vendas, variação vs base, faturamento, visitas/conversão e ação sugerida com motivo em uma frase.
- Botões de situação (Precisa de ação, Parou, Em queda, Converte mal, Nunca vendeu, Subindo, Todos) com contagem.
- Ordenar por "dinheiro em jogo"; busca; período 30/60/90; plataforma; agrupar por anúncio; exportar CSV; ocultar valores.
- Painel lateral ao clicar: ação, vendas por semana, funil, variações, o que conferir.

## Fora do escopo (agora)
- Marcar como resolvido/adiar (exige tabela nova).
- Abas Finanças, Ads e Pós-venda do painel (continuam na "Lista de anúncios" atual; o painel terá link para ela).
- Remover as 3 telas antigas do menu: só depois que Lucas testar e aprovar.
- Mudar a curva ABC, a view `commerce_current_sales_listing_daily_v1` ou importações.

## Regras (uma só "queda" para a tela)
Mesma régua de "Anúncios com problema" (já em produção): base = 3 meses cheios antes da janela; queda = unidades ≤ 70% da base escalada e base ≥ 10 unidades; parou = vendeu antes e 0 na janela; converte mal = Shopee, impressões ≥ 1000, visitas ≥ 100 e conversão < 50% da loja; nunca vendeu = Shopee, 0 vendas e anúncio visto há mais de 90 dias; subindo = unidades ≥ 130% da base escalada com base ≥ 10.
Ações: Parou → "Checar urgente"; Em queda e Converte mal → "Melhorar anúncio"; Nunca vendeu → "Desativar?"; Subindo → "Escalar"; resto → "Manter".
Dinheiro em jogo = receita da base escalada − receita da janela, só para Parou e Em queda (os demais 0; desempate por visitas).
Avisos de 10.10/11.11/Black Friday reaproveitam `windowWarning` de `commerce-problems-logic.js`.

## Limites de dados (dizer na tela)
Visitas, impressões e conversão existem só por anúncio (relatório de desempenho Shopee); variações herdam o número do anúncio. Vendas por variação vêm de `commerce_shopee_sales_sku_daily_v1` + `commerce_shopee_sku_owner_reviewed_v1`. Vendas sem vínculo a variação ficam numa linha "sem variação identificada" do anúncio (nunca descartadas). Outras plataformas: uma linha por anúncio, sem funil.

## Abordagens consideradas
1. **Evoluir a "Lista de anúncios"** (1036 linhas, várias fontes de venda): reaproveita muito, mas herda complexidade e lentidão.
2. **Tela nova com uma função SQL própria (escolhida)**: dados já prontos por linha, uma única consulta com cache de 6 h, as 3 telas antigas seguem intactas até Lucas aprovar. Custo: um componente novo.
3. Juntar no front os 3 endpoints existentes: sem nível de variação e com 3+ consultas pesadas.

## Velocidade
Uma chamada (`commerce_cached_read_v1`, 6 h) devolve todas as linhas; filtros, busca, ordenação e agrupamento rodam no navegador. Carrega só a janela escolhida.
