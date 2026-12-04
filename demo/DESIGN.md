# Vitrine · contrato visual e de interação

Sistema **Fogo Alto**. A vitrine é a operação vista de perto: comanda, chapa, carimbo, número grande. O dossiê é a mesma casa em modo leitura.

## Estrutura de páginas

| Página | Chrome | Papel | Contrato |
|---|---|---|---|
| `index.html` | sales | apresentação | vitrine, módulos, prova de conexão, roteiro |
| `site.html` | public | cliente | cardápio, item, carrinho, checkout, confirmação |
| `app.html` | public | cliente | PWA, pedidos, clube, perfil |
| `pedido.html` | public | cliente | rastreio, pagamento, código, recompra |
| `corrida.html` | sales | cliente | jogo, ranking, missão, recompensa |
| `cozinha.html` | ops | cozinha | fila, tempos, comanda, pausa |
| `atendimento.html` | ops | atendimento | busca, pedido manual, mesas, ações |
| `entregas.html` | ops | entregador | atribuição, rota, código, falha |
| `painel.html` | ops | gestão | operação, horário, cardápio, bairro, equipe |
| `estoque.html` | ops | gestão | insumo, ficha, movimento, compra |
| `financeiro.html` | ops | gestão | DRE, mix, fluxo, conciliação, despesa |
| `fidelidade.html` | ops | gestão | membro, extrato, cupom, missão, antifraude |
| `marketing.html` | ops | gestão | campanha, carrinho, consentimento, log |
| `bi.html` | ops | gestão | indicador, funil, produto, insight |
| `console.html` | ops | técnico | saúde, integração, job, backup, auditoria |
| `studio.html` | ops | white-label | cliente, tema, cardápio, prévia, publicação |

## Regras de interface

- `data-chrome="public"` remove a barra de demonstração; o cliente vê apenas a marca.
- `data-chrome="ops"` usa barra escura e papel `demo-bar--ops`.
- Toda página tem um único `h1`, link de pular, foco visível e título.
- Números usam `font-variant-numeric: tabular-nums`.
- Preço sempre em BRL com duas casas; KPI pode usar zero casas.
- Status nunca depende só de cor: ponto + texto.
- Ações destrutivas pedem confirmação e motivo; reset pede confirmação explícita.
- Toasts têm `role="status"`; erros usam borda tomate.
- O carrinho é drawer; o detalhe de pedido é drawer; cadastro/edição é modal.
- O jogo pausa quando a aba perde foco; som é opt-in; movimento reduzido é respeitado.
- A cozinha usa tema escuro, ticket claro e tempo grande; alvo de toque mínimo 44 px.

## Dados e estado

- `assets/js/shell.js` carrega tenant, aplica marca/tema, monta barra e service worker.
- `assets/js/store.js` é o núcleo: preço, cupom, frete, pedido, estoque, clube, jogo, financeiro, auditoria.
- `assets/js/ui.js` é a camada de interface: modal, drawer, toast, gráfico, QR, impressão.
- Estado em `localStorage` por slug e, em prévia, por rascunho `zappa:draft:<slug>`.
- Evento `storage` sincroniza abas; `subscribe` re-renderiza a página.
- O site é estático; nenhum dado sai do navegador, exceto a publicação explícita do Studio.

## Movimento

- Entrada de viewport: 14 px + fade, 420 ms.
- Botão: 120 ms, deslocamento de 2 px.
- Drawer: 200 ms.
- Atraso no KDS: contorno pulsante de 2,4 s; nunca pisca rápido.
- `prefers-reduced-motion`: desliga ticker, parallax e shake.

## Acessibilidade

Checklist mínimo por página: contraste AA, foco visível, navegação por teclado, rótulos, `aria` em modal/drawer, texto alternativo, sem armadilha de foco, sem dependência de hover. A auditoria formal com leitor de tela ainda é pendente.

## Responsivo

- 1440 px: layout completo.
- 900 px: barra compacta, grids de 2, KDS empilhado.
- 640 px: uma coluna, tabela com rolagem, botões full width quando necessário.
- Testado por script em 1440 e 390 px; sem overflow horizontal.

## Créditos

Fotos ilustrativas de terceiros com licença aberta; ver `CREDITS.md`. Não são do Pastel do Zappa.


## Edição Noturna (camada premium)

`assets/css/premium.css` é a camada final do sistema. Ela refina a mesma identidade, não cria outra:

- papel mais quente, tinta mais profunda, tomate acessível `#cf3521`, mostarda `#e7a72b` e verde-oliva;
- **Newsreader itálico** para a voz editorial, sem substituir Anton/Karla/Plex Mono;
- superfícies com sombra suave; o deslocamento duro fica reservado a ticket, carimbo e comanda;
- KPI de destaque passa a tinta escura; vermelho fica para alerta e resultado negativo;
- imagens em 4:3, mesma luz e mesmo grão, com legenda e crédito.

### Movimento

Uma assinatura, não uma coleção de efeitos:

1. a luz da chapa acompanha o ponteiro no hero;
2. a régua mostarda desenha sob os títulos quando entram na viewport;
3. o ticket do KDS entra como papel impresso;
4. o restante é feedback curto de estado (140-240 ms), com `prefers-reduced-motion` desligando o gesto e preservando a leitura.

## Comanda e mapas

O site deixou de tratar o cardápio como uma seção da rolagem. `site.html` abre superfícies próprias:

- **Comanda** (`#cardapio`): diálogo de tela cheia com picote, índice de categorias, busca, ordenação, esgotados, combos, sugestão da chapa, cupom de comanda e fechamento para o carrinho. Entra com mola espacial; linhas entram em sequência curta.
- **A casa** (`#acasa`): leitura com horário, endereço, contato, galeria, avaliações e mapa.
- **Clube** (`#clube`): extrato com saldo, regras e entrada para o app e o jogo.
- **Mapas**: Leaflet com tiles OpenStreetMap, pinos de comanda, zonas, rotas e popups. A pele é papel, tinta, tomate e mostarda, com controles em ticket. Não reutiliza o mapa de outro ecossistema.
- **Busca inteligente**: normaliza acento, entende sinônimo, tolera erro de digitação, lê "sem carne", "até R$ 20" e "até 10 min", aplica filtros rápidos com contagem e destaca o termo encontrado. O estado vazio sugere caminhos em vez de só dizer "nada encontrado".
- **Duas camadas de dado**: a vitrine pública lê a projeção `tenants/<slug>.json` e a projeção operacional versionada, com marca, cardápio, preço, pausa, esgotado, cupons e resumo de fidelidade sem PII. As telas de operação geram a base sintética no navegador. O Studio publica apenas a projeção pública.

Contratos: foco preso, `Esc` devolve ao gatilho, fundo com `inert`, alvos de 44 px, `aria-live` nos contadores, atalho `/` para a busca, deep links `#cardapio`, `#combos`, `#acasa` e `#clube`.

### Contratos alterados

- `site.html`: hero cinematográfico, barra de fulfillment, três assinaturas com foto, cardápio em lista tipográfica e galeria.
- `app.html`: capa fotográfica, cartão de saldo em brasa, navegação com ícones SVG.
- `cozinha.html`: faixa all day e barra de SLA.
- `painel.html`: briefing de decisões.
- `financeiro.html`: waterfall da venda ao resultado.
- `bi.html`: 10 KPIs em 5x2 e heatmap dia × hora.
- `dossiê`: capa editorial e pull quote.
