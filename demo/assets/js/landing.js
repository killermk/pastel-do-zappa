/* Pastel do Zappa · apresentação do ecossistema. */

(function () {
  "use strict";

  const { ready } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const scriptSteps = [
    ["site.html", "Faça um pedido no site", "Adicione dois pastéis, escolha entrega e pague com Pix simulado."],
    ["cozinha.html", "Aceite e produz na cozinha", "O pedido cai na fila com tempo, prioridade e comanda."],
    ["entregas.html", "Atribua e confirme a entrega", "O entregador usa o código de quatro dígitos."],
    ["financeiro.html", "Feche o caixa", "Vendas, taxas, CMV, estorno e conciliação no mesmo dado."],
    ["fidelidade.html", "Veja o clube", "Pontos e Pastéis creditados, cupom e recompensa."]
  ];

  const renderModules = (tenant) => {
    const modules = [
      ["01", "site.html", "Cliente", "Site e pedidos", "Cardápio, carrinho, entrega ou retirada, Pix e acompanhamento."],
      ["02", "app.html", "Cliente", "App do cliente", "PWA com pedidos, clube, Pastéis, missões e perfil."],
      ["03", "corrida.html", "Cliente", "Corrida do Zappa", "Jogo jogável, ranking e recompensa validada."],
      ["04", "pedido.html", "Cliente", "Rastreio do pedido", "Linha do tempo, código de entrega e suporte."],
      ["05", "cozinha.html", "Equipe", "Cozinha · KDS", "Fila, tempos, prioridade, comanda e reimpressão."],
      ["06", "atendimento.html", "Equipe", "Atendimento e mesas", "Pedido manual, mesas, cancelamento e caixa."],
      ["07", "entregas.html", "Equipe", "Entregas", "Entregadores, rotas, ETA, falha e código."],
      ["08", "painel.html", "Gestão", "Painel da operação", "Abrir, pausar, cardápio, preços, horários e equipe."],
      ["09", "estoque.html", "Gestão", "Estoque e fichas", "Insumos, receitas, consumo, perda e compras."],
      ["10", "financeiro.html", "Gestão", "Financeiro", "DRE, taxas, CMV, estornos e conciliação."],
      ["11", "fidelidade.html", "Gestão", "Clube e Pastéis", "Pontos, moeda virtual, cupons, missões e antifraude."],
      ["12", "marketing.html", "Gestão", "Marketing", "Campanhas, carrinhos abandonados e consentimento."],
      ["13", "bi.html", "Gestão", "BI e IA", "Indicadores, evidências e sugestões que pedem aprovação."],
      ["14", "console.html", "Técnico", "Console técnico", "Saúde, logs, webhooks, jobs, backup e auditoria."],
      ["15", "studio.html", "White-label", "Studio", "Novo cliente, tema, cardápio e publicação sem fork."]
    ];
    const grid = document.querySelector("[data-modules]");
    if (!grid) return;
    grid.innerHTML = modules
      .map(
        ([num, href, tag, title, text]) => `<a class="module-card" href="${href}?tenant=${encodeURIComponent(tenant.slug)}">
          <span class="module-card__num">${num}</span>
          <span class="module-card__tag">${UI.escapeHTML(tag)}</span>
          <h3>${UI.escapeHTML(title)}</h3>
          <p>${UI.escapeHTML(text)}</p>
          <span class="module-card__open">Abrir 1:1 <span aria-hidden="true">↗</span></span>
        </a>`
      )
      .join("");
  };

  const renderHero = (tenant) => {
    const state = Store.state;
    const today = Store.ordersInPeriod(1);
    const valid = today.filter((order) => order.status !== "cancelado");
    const revenue = valid.reduce((sum, order) => sum + order.total, 0);
    const active = Store.activeOrders().length;
    const queue = Store.kitchenOrders().filter((order) => ["confirmado", "producao"].includes(order.status)).length;
    const pasteis = state.loyalty.ledger
      .filter((entry) => entry.currency === "pasteis" && entry.amount > 0)
      .reduce((sum, entry) => sum + entry.amount, 0);
    const set = (selector, value) => {
      const el = document.querySelector(selector);
      if (el) el.textContent = value;
    };
    set("[data-hero-orders]", Store.state.orders.length);
    set("[data-hero-revenue]", UI.money(revenue, 0));
    set("[data-hero-queue]", queue);
    set("[data-hero-active]", active);
    set("[data-hero-pasteis]", pasteis);
    set("[data-hero-menu]", state.menu.items.length);
    set("[data-hero-customers]", state.customers.length);
    const status = window.Zappa.hoursStatus(tenant);
    const demoOpen = state.settings.open && !state.settings.paused;
    document.querySelectorAll("[data-open-label]").forEach((el) => (el.textContent = demoOpen ? (status.isOpen ? "Aberto agora" : "Demonstração aberta") : "Fechada"));
    document.querySelectorAll("[data-open-detail]").forEach((el) => (el.textContent = demoOpen ? (status.isOpen ? status.detail : `horário real: ${status.detail}`) : "pedidos pausados"));
    document.querySelectorAll("[data-open-state]").forEach((el) => el.classList.toggle("is-closed", !demoOpen));
  };

  const renderEvents = () => {
    const feed = document.querySelector("[data-live-events]");
    if (!feed) return;
    const events = Store.state.events.slice(0, 6);
    feed.innerHTML = events
      .map(
        (event) => `<div class="flow-event">
          <span class="flow-event__dot flow-event__dot--${UI.escapeHTML(event.tone || "info")}" aria-hidden="true"></span>
          <span class="flow-event__module">${UI.escapeHTML(event.module)}</span>
          <span class="flow-event__title">${UI.escapeHTML(event.title)}</span>
          <span class="flow-event__detail">${UI.escapeHTML(event.detail)}</span>
          <time class="flow-event__time mono">${UI.time(event.at)}</time>
        </div>`
      )
      .join("");
  };

  const renderTenants = (tenant, tenants) => {
    const grid = document.querySelector("[data-tenants]");
    if (!grid) return;
    grid.innerHTML = tenants
      .filter((entry) => entry.status !== "draft")
      .map(
        (entry) => `<a class="tenant-card${entry.slug === tenant.slug ? " is-current" : ""}" href="site.html?tenant=${encodeURIComponent(entry.slug)}">
          <span class="tenant-card__dot" style="background:${UI.escapeHTML(entry.accent)}"></span>
          <span class="tenant-card__name">${UI.escapeHTML(entry.name)}</span>
          <span class="tenant-card__meta">${UI.escapeHTML(entry.city)}, ${UI.escapeHTML(entry.state)} · ${UI.escapeHTML(entry.role)}</span>
          <span class="tenant-card__tag">${UI.escapeHTML(entry.descriptor)}</span>
        </a>`
      )
      .join("");
  };

  const renderScript = (tenant) => {
    const list = document.querySelector("[data-script]");
    if (!list) return;
    const done = JSON.parse(localStorage.getItem("zappa:script") || "[]");
    list.innerHTML = scriptSteps
      .map(
        ([href, title, text], index) => `<li class="script-step${done.includes(index) ? " is-done" : ""}" data-step="${index}">
          <label class="script-step__check">
            <input type="checkbox" ${done.includes(index) ? "checked" : ""} aria-label="Concluir: ${UI.escapeHTML(title)}">
            <span class="script-step__num mono">${String(index + 1).padStart(2, "0")}</span>
          </label>
          <div class="script-step__body">
            <a href="${href}?tenant=${encodeURIComponent(tenant.slug)}">${UI.escapeHTML(title)}</a>
            <p>${UI.escapeHTML(text)}</p>
          </div>
        </li>`
      )
      .join("");
    list.querySelectorAll("input[type=checkbox]").forEach((input) =>
      input.addEventListener("change", () => {
        const index = Number(input.closest("[data-step]").dataset.step);
        const current = JSON.parse(localStorage.getItem("zappa:script") || "[]");
        const next = input.checked ? Array.from(new Set([...current, index])) : current.filter((item) => item !== index);
        localStorage.setItem("zappa:script", JSON.stringify(next));
        input.closest("[data-step]").classList.toggle("is-done", input.checked);
      })
    );
  };

  ready.then(async ({ tenant, tenants }) => {
    await Store.ready;
    renderModules(tenant);
    renderHero(tenant);
    renderEvents();
    renderTenants(tenant, tenants);
    renderScript(tenant);
    Store.subscribe(() => {
      renderHero(tenant);
      renderEvents();
    });
    setInterval(() => renderHero(tenant), 30000);
  });
})();
