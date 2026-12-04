# Vitrine demonstrativa · Pastel do Zappa

Demonstração white-label do ecossistema, centrada no **Pastel do Zappa**, em Guaratinguetá-SP. O cliente navega pelo site e pelo app; a equipe opera cozinha, atendimento, entregas, estoque, financeiro e clube. Tudo compartilha o mesmo estado no navegador.

**Link público:** https://killermk.github.io/pastel-do-zappa/demo/  
**Dossiê:** https://killermk.github.io/pastel-do-zappa/  
**Dados:** https://github.com/killermk/pastel-do-zappa-demos

## Como abrir

```powershell
python -m http.server 8041 --directory showcase
```

Abra `http://127.0.0.1:8041/index.html`. Para celular, abra `app.html` no aparelho ou use a moldura de PWA no desktop.

## Páginas

### Público

- `site.html` , cardápio, item, carrinho, entrega/retirada/mesa, Pix e confirmação.
- `app.html` , PWA com pedidos, clube, Pastéis, missões e perfil.
- `pedido.html` , acompanhamento, pagamento, código e recompra.
- `corrida.html` , jogo jogável, ranking e recompensa validada.

### Equipe

- `cozinha.html` , KDS, tempos, prioridade, comanda e pausa.
- `atendimento.html` , pedido manual, mesas, busca e ações.
- `entregas.html` , entregadores, rota, código e falha.
- `painel.html` , abertura, horário, cardápio, preços, bairros e equipe.
- `estoque.html` , insumos, fichas, movimentos e compras.
- `financeiro.html` , DRE, mix, fluxo, conciliação e despesas.
- `fidelidade.html` , membros, livro-razão, cupons, missões e antifraude.
- `marketing.html` , campanhas, carrinhos e consentimento.
- `bi.html` , indicadores, funil, produtos e sugestões.
- `console.html` , saúde, integrações, jobs, backup e auditoria.
- `studio.html` , white-label: criar, editar, prévia e publicar.

### Apresentação

- `index.html` , hub, módulos, prova de conexão e roteiro.

## Dados e estado

`assets/js/shell.js` carrega o JSON local e, se falhar, o remoto. `assets/js/store.js` mantém o estado por tenant no `localStorage` (`zappa:state:v8:<slug>`) e sincroniza abas via evento `storage`.

O que muda de módulo para módulo é o mesmo dado: pedido do site aparece na cozinha, na entrega, no app e no financeiro; pontos e Pastéis são creditados ao concluir; estoque reserva e consome; o jogo valida a pontuação.

Para recomeçar, use **Recomeçar** na barra de demonstração ou limpe o `localStorage`.

## White-label

- `assets/data/tenants/index.json` lista clientes.
- Cada cliente tem marca, tema, operação, cardápio, estoque, clientes, equipe, cupons e jogo.
- O Studio publica e despublica `tenants/<slug>.json`, atualizando o índice no repositório de dados.
- Token fine-grained fica no navegador se “lembrar” for marcado; nunca no repositório.

## Limites

- Dados sintéticos; nenhum pagamento, impressão, mensagem ou entrega real.
- Cardápio e preços demonstrativos; dados públicos do Zappa marcados no dossiê.
- O jogo concede Pastéis simulados.
- A validação de preço, estoque, saldo e recompensa ocorre no navegador; em produção pertence ao servidor.
- Fotos ilustrativas com licença aberta; ver `CREDITS.md`.
