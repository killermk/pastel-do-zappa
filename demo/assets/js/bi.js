/* BI · indicadores, funil, produtos e sugestões com aprovação. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;
  let period = 14;

  const localKey = (value) => {
    const date = value instanceof Date ? value : new Date(value);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };

  const decisionsKey = () => `zappa:${tenant?.slug || "zappa"}:bi-decisions`;

  const decisions = () => {
    try {
      return JSON.parse(localStorage.getItem(decisionsKey()) || "{}");
    } catch (_error) {
      return {};
    }
  };

  const saveDecision = (id, value) => {
    const current = decisions();
    current[id] = value;
    try {
      localStorage.setItem(decisionsKey(), JSON.stringify(current));
    } catch (_error) {
      /* armazenamento bloqueado: a decisão vale nesta sessão */
    }
  };

  const weekday = (date) => ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][new Date(date).getDay()];

  const buildMetrics = () => {
    const all = Store.ordersInPeriod(period);
    const valid = all.filter((order) => order.status !== "cancelado");
    const sales = valid.reduce((sum, order) => sum + order.total, 0);
    const summary = Store.financeSummary(period);
    const sessions = Math.max(valid.length, Math.round(valid.length * 5.4 + 48));
    const prep = valid.filter((order) => order.readyAt).map((order) => (new Date(order.readyAt) - new Date(order.createdAt)) / 60000);
    const delays = valid.filter((order) => {
      if (!order.delivery?.deliveredAt) return false;
      const minutes = (new Date(order.delivery.deliveredAt) - new Date(order.createdAt)) / 60000;
      return minutes > Number(order.eta || 40);
    });
    const repeat = Store.state.customers.filter((customer) => Number(customer.orders) >= 2).length;
    return {
      all,
      valid,
      sales,
      orders: valid.length,
      ticket: valid.length ? sales / valid.length : 0,
      conversion: sessions ? (valid.length / sessions) * 100 : 0,
      sessions,
      margin: summary.gross ? (summary.contribution / summary.gross) * 100 : 0,
      prep: prep.length ? prep.reduce((sum, value) => sum + value, 0) / prep.length : 0,
      delays: delays.length,
      cancellations: all.filter((order) => order.status === "cancelado").length,
      repeat: Store.state.customers.length ? (repeat / Store.state.customers.length) * 100 : 0,
      cmv: summary.cmvRate
    };
  };

  const renderKpis = (metrics) => {
    $("[data-kpi-sales]").textContent = UI.money(metrics.sales);
    $("[data-kpi-orders]").textContent = String(metrics.orders);
    $("[data-kpi-ticket]").textContent = UI.money(metrics.ticket);
    $("[data-kpi-conversion]").textContent = `${metrics.conversion.toFixed(1)}%`;
    $("[data-kpi-margin]").textContent = `${metrics.margin.toFixed(1)}%`;
    $("[data-kpi-cmv]").textContent = `${metrics.cmv.toFixed(1)}%`;
    $("[data-kpi-prep]").textContent = `${metrics.prep.toFixed(0)} min`;
    $("[data-kpi-late]").textContent = String(metrics.delays);
    $("[data-kpi-cancel]").textContent = `${((metrics.cancellations / Math.max(1, metrics.all.length)) * 100).toFixed(1)}%`;
    $("[data-kpi-repeat]").textContent = `${metrics.repeat.toFixed(0)}%`;
    $("[data-period-label]").textContent = `${period} dias`;
    const lateCard = $("[data-kpi-late]")?.closest(".kpi");
    if (lateCard) lateCard.classList.toggle("kpi--danger", metrics.delays > 0);
    const cancelCard = $("[data-kpi-cancel]")?.closest(".kpi");
    if (cancelCard) cancelCard.classList.toggle("kpi--danger", metrics.cancellations > 0);
  };

  const renderCharts = (metrics) => {
    const daily = [];
    for (let day = period - 1; day >= 0; day -= 1) {
      const date = new Date();
      date.setDate(date.getDate() - day);
      const key = localKey(date);
      const value = metrics.valid.filter((order) => localKey(order.createdAt) === key).reduce((sum, order) => sum + order.total, 0);
      daily.push({ label: `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`, value });
    }
    UI.barChart($("[data-chart-daily]"), daily, { formatValue: (value) => UI.money(value, 0), formatY: (value) => UI.money(value, 0), label: "Vendas por dia" });

    const hours = [];
    for (let hour = 17; hour <= 23; hour += 1) {
      hours.push({ label: `${hour}h`, value: metrics.valid.filter((order) => new Date(order.createdAt).getHours() === hour).length });
    }
    UI.barChart($("[data-chart-hour]"), hours, { label: "Pedidos por hora", formatValue: (value) => `${value} pedidos` });

    const products = new Map();
    metrics.valid.forEach((order) => order.items.forEach((line) => {
      const current = products.get(line.itemId) || { qty: 0, revenue: 0, name: line.name };
      current.qty += line.qty;
      current.revenue += line.total;
      products.set(line.itemId, current);
    }));
    const ranked = [...products.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 8);
    const max = Math.max(1, ...ranked.map((row) => row.revenue));
    $("[data-top-products]").innerHTML = ranked.map((row) => `<div class="bar-list__row"><span>${UI.escapeHTML(row.name)}</span><div class="bar-list__track"><div class="bar-list__fill" style="width:${(row.revenue / max) * 100}%"></div></div><span class="bar-list__value">${row.qty}× · ${UI.money(row.revenue, 0)}</span></div>`).join("");

    const menuViews = Math.round(metrics.sessions * 0.62);
    const carts = Math.round(metrics.valid.length * 1.28 + 12);
    const paid = metrics.valid.filter((order) => ["pago", "reembolsado"].includes(order.payment.status)).length;
    const funnel = [
      ["Sessões", metrics.sessions],
      ["Viram o cardápio", menuViews],
      ["Carrinhos", carts],
      ["Pedidos", metrics.valid.length],
      ["Pagos", paid]
    ];
    const funnelMax = funnel[0][1] || 1;
    $("[data-funnel]").innerHTML = funnel.map(([label, value], index) => `<div class="bar-list__row"><span>${label}</span><div class="bar-list__track"><div class="bar-list__fill" style="width:${(value / funnelMax) * 100}%;background:${index === 0 ? "var(--line-strong)" : index === 4 ? "var(--chive)" : "var(--tomato)"}"></div></div><span class="bar-list__value">${value}</span></div>`).join("");

    const channels = {};
    metrics.valid.forEach((order) => (channels[order.channel] = (channels[order.channel] || 0) + 1));
    const channelRows = Object.entries(channels).map(([label, value]) => ({ label, value }));
    UI.donut($("[data-channel-chart]"), channelRows.length ? channelRows : [{ label: "Sem dados", value: 1 }], { colors: ["var(--tomato)", "var(--mustard)", "var(--chive)", "var(--info)"] });
    const colors = ["var(--tomato)", "var(--mustard)", "var(--chive)", "var(--info)"];
    $("[data-channel-legend]").innerHTML = channelRows.map((row, index) => `<span><i style="background:${colors[index % colors.length]}"></i>${UI.escapeHTML(row.label)} · ${row.value}</span>`).join("");
  };

  const insightsFor = (metrics) => {
    const list = [];
    const low = Store.lowStock();
    const cheese = low.find((ingredient) => ingredient.id === "queijo");
    if (cheese) {
      list.push({
        id: "queijo-minimo",
        title: "Mussarela abaixo do mínimo antes do pico",
        body: `O estoque está em ${cheese.stock} kg (mínimo ${cheese.min} kg). Mussarela aparece nos produtos de maior saída. Comprar antes das 19h evita ruptura.`,
        evidence: `Estoque ${cheese.stock} kg · mínimo ${cheese.min} kg · ${metrics.orders} pedidos no período`,
        confidence: "Confirmado no dado local",
        limit: "Não considera entrega do fornecedor nem consumo fora dos pedidos.",
        action: "Abrir estoque"
      });
    }
    const weekdaySales = new Map();
    metrics.valid.forEach((order) => {
      const key = weekday(order.createdAt);
      weekdaySales.set(key, (weekdaySales.get(key) || 0) + order.total);
    });
    const rankedWeekdays = [...weekdaySales.entries()].sort((a, b) => b[1] - a[1]);
    if (rankedWeekdays.length) {
      const [topDay, topValue] = rankedWeekdays[0];
      const share = metrics.sales ? (topValue / metrics.sales) * 100 : 0;
      if (share >= 25) {
        list.push({
          id: "pico-semana",
          title: `${topDay[0].toUpperCase() + topDay.slice(1)} concentra ${share.toFixed(0)}% das vendas`,
          body: `O dia ${topDay} puxa o faturamento. Reforçar a chapa e a entrega nesse dia protege o tempo prometido.`,
          evidence: `${UI.money(topValue)} em ${topDay} · ${metrics.orders} pedidos no recorte`,
          confidence: "Hipótese baseada no histórico sintético",
          limit: "A amostra é de demonstração; não prova causalidade.",
          action: "Abrir painel"
        });
      }
    }
    if (metrics.prep) {
      list.push({
        id: "preparo",
        title: `Preparo médio de ${metrics.prep.toFixed(0)} minutos`,
        body: `O tempo real de produção está ${metrics.prep > 22 ? "acima" : "dentro"} da base configurada (18 min). ${metrics.delays} entregas passaram do ETA no período.`,
        evidence: `${metrics.delays} atrasos · ${metrics.valid.length} pedidos válidos`,
        confidence: "Calculado a partir de readyAt e createdAt",
        limit: "Pedidos antigos sem timestamp completo ficam fora da média.",
        action: "Ajustar estimativa"
      });
    }
    const cancellations = metrics.all.filter((order) => order.status === "cancelado");
    if (cancellations.length) {
      list.push({
        id: "cancelamento",
        title: `${cancellations.length} cancelamentos no período`,
        body: "O cancelamento mexe em estoque, pagamento e pontos. Revisar o motivo mais frequente reduz retrabalho e reembolso.",
        evidence: cancellations.slice(0, 3).map((order) => `${order.code}: ${order.cancelReason || "sem motivo"}`).join(" · "),
        confidence: "Confirmado no histórico local",
        limit: "Motivos são categorias fixas da demonstração.",
        action: "Ver pedidos"
      });
    }
    list.push({
      id: "margem",
      title: "Margem de contribuição versus preço",
      body: `A margem estimada é ${metrics.margin.toFixed(1)}%. Antes de promover combo, compare o CMV da ficha com o desconto aplicado.`,
      evidence: `Vendas ${UI.money(metrics.sales)} · CMV ${UI.money(Store.financeSummary(period).cmv)} · taxas ${UI.money(Store.financeSummary(period).fees)}`,
      confidence: "Proposta gerencial",
      limit: "Não inclui rateio completo de aluguel, folha ou impostos.",
      action: "Abrir financeiro"
    });
    return list;
  };

  const renderInsights = (metrics) => {
    const state = decisions();
    const insights = insightsFor(metrics);
    $("[data-insights]").innerHTML = insights
      .map((insight) => {
        const decision = state[insight.id];
        return `<div class="insight">
          <span class="insight__num">${decision === "aprovada" ? "✓" : decision === "ignorada" ? "×" : "→"}</span>
          <div><strong>${UI.escapeHTML(insight.title)}</strong><p>${UI.escapeHTML(insight.body)}</p>
          <div class="insight__meta"><span>${UI.escapeHTML(insight.confidence)}</span><span>${UI.escapeHTML(insight.limit)}</span><span>${UI.escapeHTML(insight.evidence)}</span></div>
          <div class="btn-row mt-1">${decision ? `<span class="tag">${decision === "aprovada" ? "aprovada" : "ignorada"}</span>` : `<button class="btn btn--ghost btn--sm" type="button" data-insight="${insight.id}" data-decision="aprovar">Aprovar</button><button class="btn btn--ghost btn--sm" type="button" data-insight="${insight.id}" data-decision="ignorar">Ignorar</button>`}<a class="btn btn--ghost btn--sm" href="${insight.id === "queijo-minimo" ? "estoque.html?tenant=" + encodeURIComponent(tenant.slug) : insight.id === "margem" ? "financeiro.html?tenant=" + encodeURIComponent(tenant.slug) : insight.id === "pico-semana" || insight.id === "preparo" ? "painel.html?tenant=" + encodeURIComponent(tenant.slug) : "atendimento.html?tenant=" + encodeURIComponent(tenant.slug)}">${UI.escapeHTML(insight.action)}</a></div></div>
        </div>`;
      })
      .join("");
    $$("[data-insight]").forEach((button) =>
      button.addEventListener("click", () => {
        saveDecision(button.dataset.insight, button.dataset.decision === "aprovar" ? "aprovada" : "ignorada");
        toast("Decisão registrada. Nenhuma ação foi executada automaticamente.");
        renderInsights(metrics);
      })
    );
  };

  const renderHeatmap = (metrics) => {
    const holder = $("[data-heatmap]");
    if (!holder) return;
    const days = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
    const hours = [17, 18, 19, 20, 21, 22, 23];
    const grid = new Map();
    metrics.valid.forEach((order) => {
      const date = new Date(order.createdAt);
      const key = `${date.getDay()}-${date.getHours()}`;
      grid.set(key, (grid.get(key) || 0) + 1);
    });
    const max = Math.max(1, ...grid.values());
    holder.innerHTML = `<span class="heatmap__head"></span>${hours.map((hour) => `<span class="heatmap__head">${hour}h</span>`).join("")}${days
      .map((day, index) => `<span class="heatmap__label">${day}</span>${hours.map((hour) => {
        const value = grid.get(`${index}-${hour}`) || 0;
        const alpha = value ? 0.12 + (value / max) * 0.8 : 0.02;
        return `<span class="heatmap__cell" title="${day} ${hour}h: ${value} pedidos" style="background:rgba(207,53,33,${alpha.toFixed(2)})"></span>`;
      }).join("")}`)
      .join("")}`;
  };

  const renderQuality = (metrics) => {
    $("[data-quality]").innerHTML = [
      ["Amostra", metrics.valid.length >= 30, `${metrics.valid.length} pedidos válidos em ${period} dias`],
      ["Timestamps de preparo", metrics.valid.filter((order) => order.readyAt).length >= Math.min(10, metrics.valid.length * 0.5), "Histórico sintético tem readyAt; pedidos antigos podem faltar"],
      ["Receita conciliada", Store.reconciliation().length === 0, `${Store.reconciliation().length} divergências abertas`],
      ["Sessões de navegação", false, "Estimativa de demonstração, não medição real de analytics"],
      ["Fiscal e banco", false, "Fora deste recorte: não há NFC-e nem extrato bancário reais"],
      ["Período", true, `Atualizado agora · ${period} dias`]
    ].map(([title, ok, detail]) => `<div class="kds-alert kds-alert--${ok ? "ok" : "warn"}"><span class="kds-alert__dot" style="background:${ok ? "var(--chive)" : "var(--mustard)"}"></span><span><strong>${UI.escapeHTML(title)}</strong><br><small>${UI.escapeHTML(detail)}</small></span></div>`).join("");
  };

  const render = () => {
    const metrics = buildMetrics();
    renderKpis(metrics);
    renderCharts(metrics);
    renderHeatmap(metrics);
    renderInsights(metrics);
    renderQuality(metrics);
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    render();
    $$("[data-period]").forEach((button) =>
      button.addEventListener("click", () => {
        period = Number(button.dataset.period);
        $$("[data-period]").forEach((entry) => entry.classList.toggle("is-active", entry === button));
        render();
      })
    );
    $("[data-export]").addEventListener("click", () => {
      UI.download(`${Store.slug}-bi-pedidos-${Store.todayKey}.csv`, Store.exportOrdersCSV(), "text/csv;charset=utf-8");
      toast("Base de pedidos exportada.");
    });
    Store.subscribe(render);
  });
})();
