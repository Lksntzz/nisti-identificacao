# GA-016 — Visão estratégica: novo layout (desenho aprovado em 28/11/2026)

Resumo do desenho aprovado pelo dono (Lucas). O plano de execução está em `docs/superpowers/plans/2026-11-28-ga-016-visao-estrategica-novo-layout.md`. Sem dados de negócio neste arquivo.

## Intenção
A tela antiga da Visão estratégica é difícil de entender ("muito bagunçada, com vários dados que não são simples"). A tela nova responde, em poucos segundos, se a conta está vendendo mais ou menos que antes e o que subiu e caiu.

## Objetivos
- Manchete em linguagem simples + 3 números (atuais, anteriores, variação).
- Quedas e crescimentos lado a lado, os maiores primeiro.
- Detalhe técnico (cobertura, conciliação, tabelas) recolhido, nunca removido.
- Barra de conta/período e avisos sempre visíveis (sem ficarem sob o cabeçalho).

## Não-objetivos
- Não mudar `coverageProven`, classificação, limites de lista, SQL, migrações nem o Worker.
- Não mexer no menu lateral nem no cabeçalho geral do GA.
- Não resolver a cobertura dos dias antigos (recuperação GA-019, separada).

## Anti-objetivos
- Afirmar queda, alta ou zero sem dado comprovado.
- Um selo verde de qualidade que não reflita `coverageProven`.
- Perder aviso essencial que existe hoje.

## Restrições
Só apresentação; só unidades; dado não comprovado = "—"/"não calculado" com motivo; só planos gratuitos; repositório público; fluxo do `CLAUDE.md`; `GA_STRATEGIC_PARALLEL=2`; PRs #937 e #941 em rascunho.

## Abordagem escolhida (pelo dono)
Tela nova atrás de `?layout=novo`, antiga como padrão até a comparação com dados reais; depois PR própria troca o padrão. Alternativas descartadas: trocar de uma vez (risco de descobrir problema só em produção) e só ajustar a tela antiga (não entrega o desenho pedido).

## Desenho
Barra → faixa de avisos → manchete (QUEDA / ALTA / ESTÁVEL / NÃO CALCULADA / SEM INFORMAÇÃO) → situação dos anúncios (4 botões) → maiores quedas e maiores crescimentos → evolução → categorias, coleções e anúncios mais vendidos → qualidade recolhida com selo.

## Decisões padrão adotadas (podem ser corrigidas)
- Visitas, impressões e conversão ficam em "Ver todos" (tirar é mais difícil de desfazer que esconder).
- Lista de quedas mantém a ordem do servidor (valor perdido em reais), sem barra proporcional, com aviso. Ordenar por unidades exige aprovação do Atlas.
- O botão "Sem vendas registradas" passa a "Nunca venderam (histórico importado)".
- Datas em dd/mm/aaaa; cores sempre com sinal e seta.

## Fases
1. Componente novo + `?layout=novo` + testes + MAPA/cérebro (esta PR).
2. Trocar o padrão (PR própria, depois da comparação com dados reais).
3. Remover a tela antiga (opcional).

## Riscos
Manchete frequentemente "não calculada" até recuperar os dias antigos; testes de Chromium dependem de `data-testid`.
