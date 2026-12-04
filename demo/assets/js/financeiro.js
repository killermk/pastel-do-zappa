/* Financeiro · DRE, mix, fluxo, conciliação e despesas. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;
  let period = 1;

  const localKey = (value) => {
    const date = value instanceof Date ? value : new Date(value);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };

  const periodLabel = () => (period === 1 ? "24h" : `${period} dias`);

  const renderWaterfall = (summary) => {
    const holder = $("[data-waterfall]");
    if (!holder) return;
    const rows = [
      { label: "Receita", value: summary.gross, tone: "pos" },
      { label: "Descontos", value: -summary.discounts, tone: "neg" },
      { label: "Taxas", value: -summary.fees, tone: "neg" },
      { label: "CMV", value: -summary.cmv, tone: "neg" },
      { label: "Despesas", value: -summary.expenses, tone: "neg" },
      { label: "Resultado", value: summary.result, tone: "total" }
    ];
    let running = 0;
    const steps = rows.map((row) => {
      const start = row.tone === "total" ? 0 : running;
      const end = row.tone === "total" ? row.value : running + row.value;
      if (row.tone !== "total") running = end;
      return { ...row, start, end };
    });
    const values = steps.flatMap((step) => [step.start, step.end, 0]);
    const max = Math.max(1, ...values);
    const min = Math.min(0, ...values);
    const span = max - min || 1;
    const pos = (value) => ((max - value) / span) * 100;
    const zero = pos(0);
    holder.innerHTML = steps
      .map((step) => {
        const top = pos(Math.max(step.start, step.end));
        const height = Math.max(1.5, Math.abs(pos(step.start) - pos(step.end)));
        const cls = step.tone === "total" ? "total" : step.end < step.start ? "neg" : "pos";
        const up = step.end >= step.start;
        const valueTop = up ? Math.max(0, top - 7) : Math.min(91, top + height + 1);
        return `<div class="waterfall__col waterfall__col--${cls}">
          <div class="waterfall__plot">
            <span class="waterfall__zero" style="top:${zero}%"></span>
            <span class="waterfall__bar" style="top:${top}%;height:${height}%"></span>
            <span class="waterfall__value" style="top:${valueTop}%">${step.value < 0 ? "−" : ""}${UI.money(Math.abs(step.value), 0)}</span>
          </div>
          <span class="waterfall__label">${step.label}</span>
        </div>`;
      })
      .join("");
  };

  const render = () => {
    const summary = Store.financeSummary(period);
    $("[data-period-label]").textContent = periodLabel();
    $("[data-kpi-gross]").textContent = UI.money(summary.gross);
    $("[data-kpi-received]").textContent = UI.money(summary.received);
    $("[data-kpi-receivable]").textContent = UI.money(summary.receivable);
    $("[data-kpi-cmv]").textContent = `${summary.cmvRate.toFixed(1)}%`;
    $("[data-kpi-result]").textContent = UI.money(summary.result);
    const resultCard = $("[data-kpi-result]")?.closest(".kpi");
    if (resultCard) {
      resultCard.classList.toggle("kpi--danger", summary.result < 0);
      resultCard.classList.toggle("kpi--accent", summary.result >= 0);
    }
    $("[data-waterfall-label]").textContent = periodLabel();
    renderWaterfall(summary);

    $("[data-dre]").innerHTML = [
      ["Receita bruta", summary.gross, ""],
      ["Descontos e cupons", -summary.discounts, "desconto"],
      ["Taxas de entrega", summary.deliveryFees, ""],
      ["Taxas de pagamento", -summary.fees, "taxa"],
      ["CMV", -summary.cmv, "custo"],
      ["Estornos", -summary.refunds, "estorno"],
      ["Margem de contribuição", summary.contribution, "subtotal"],
      ["Despesas do período", -summary.expenses, "despesa"],
      ["Resultado estimado", summary.result, "total"]
    ]
      .map(([label, value, tone]) => `<tr class="${tone === "total" ? "warn-row" : ""}"><td>${label}</td><td class="num ${value < 0 ? "muted" : ""}">${value < 0 ? "−" : ""}${UI.money(Math.abs(value))}</td></tr>`)
      .join("") + `<tr><td>Pedidos válidos</td><td class="num">${summary.valid}</td></tr><tr><td>Ticket médio</td><td class="num">${UI.money(summary.ticket)}</td></tr>`;

    const orders = Store.ordersInPeriod(period).filter((order) => order.status !== "cancelado");
    const methods = ["pix", "cartao", "dinheiro"];
    const mix = methods.map((method) => ({ label: UI.paymentLabel(method), value: orders.filter((order) => order.payment.method === method).length })).filter((row) => row.value);
    UI.donut($("[data-pay-chart]"), mix.length ? mix : [{ label: "Sem vendas", value: 1 }], { colors: ["var(--tomato)", "var(--mustard)", "var(--chive)"] });
    $("[data-pay-legend]").innerHTML = mix.length ? mix.map((row, index) => `<span><i style="background:${["var(--tomato)", "var(--mustard)", "var(--chive)"][index]}"></i>${UI.escapeHTML(row.label)} · ${row.value}</span>`).join("") : "<span>sem dados</span>";

    const flow = [];
    if (period === 1) {
      const nowHour = new Date().getHours();
      for (let offset = 6; offset >= 0; offset -= 1) {
        const hour = (nowHour - offset + 24) % 24;
        const value = orders.filter((order) => new Date(order.createdAt).getHours() === hour).reduce((sum, order) => sum + order.total, 0);
        flow.push({ label: `${String(hour).padStart(2, "0")}h`, value });
      }
    } else {
      for (let day = period - 1; day >= 0; day -= 1) {
        const date = new Date();
        date.setDate(date.getDate() - day);
        const key = localKey(date);
        const value = orders.filter((order) => localKey(order.createdAt) === key).reduce((sum, order) => sum + order.total, 0);
        flow.push({ label: `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`, value });
      }
    }
    UI.barChart($("[data-flow-chart]"), flow, { formatValue: (value) => UI.money(value, 0), formatY: (value) => UI.money(value, 0), label: "Fluxo de vendas" });
    $("[data-flow-label]").textContent = `${flow.length} ${period === 1 ? "faixas" : "dias"}`;

    const divergences = Store.reconciliation();
    $("[data-div-count]").textContent = `${divergences.length} divergências`;
    $("[data-divergences]").innerHTML = divergences.length
      ? divergences.map((divergence) => `<tr><td class="mono">${UI.escapeHTML(divergence.code)}</td><td>${UI.escapeHTML(divergence.title)}</td><td>${UI.escapeHTML(divergence.detail)}</td><td class="num">${UI.money(divergence.difference)}</td><td><button class="btn btn--ghost btn--sm" type="button" data-div="${UI.escapeHTML(divergence.id)}" data-action="${divergence.action}">${divergence.action === "estornar" ? "Estornar" : "Ajustar"}</button></td></tr>`).join("")
      : `<tr><td colspan="5"><div class="empty"><strong>Nada divergente</strong>Pedidos, pagamentos e reembolsos conferem neste recorte.</div></td></tr>`;
    $$("[data-div]").forEach((button) =>
      button.addEventListener("click", () => {
        const divergence = Store.reconciliation().find((row) => row.id === button.dataset.div);
        if (!divergence) return;
        const result = Store.resolveDivergence(divergence, button.dataset.action);
        if (!result.ok) toast(result.reason, "error");
        else toast(button.dataset.action === "estornar" ? "Estorno registrado." : "Valor ajustado com auditoria.");
        render();
      })
    );

    const transactions = [];
    Store.ordersInPeriod(period).forEach((order) => {
      if (["pago", "reembolsado", "reembolso_pendente"].includes(order.payment.status)) {
        transactions.push({ at: order.payment.paidAt || order.createdAt, type: "Pagamento", ref: order.code, detail: `${UI.paymentLabel(order.payment.method)} · ${order.customer.name}`, value: order.payment.amount, status: order.payment.status });
      } else if (["a_receber", "pendente"].includes(order.payment.status)) {
        transactions.push({ at: order.createdAt, type: "A receber", ref: order.code, detail: `${UI.paymentLabel(order.payment.method)} · ${order.customer.name}`, value: order.payment.amount, status: order.payment.status });
      }
      if (order.payment.refundedAmount) {
        transactions.push({ at: order.closedAt || order.updatedAt, type: "Estorno", ref: order.code, detail: order.cancelReason || "Estorno", value: -order.payment.refundedAmount, status: "reembolsado" });
      }
    });
    Store.state.finance.expenses.filter((expense) => new Date(expense.at).getTime() >= Date.now() - period * 86400000).forEach((expense) => transactions.push({ at: expense.at, type: "Despesa", ref: expense.category, detail: expense.description, value: -expense.amount, status: expense.status }));
    transactions.sort((a, b) => new Date(b.at) - new Date(a.at));
    $("[data-transactions-note]").textContent = `${transactions.length} lançamentos`;
    $("[data-transactions]").innerHTML = transactions.length
      ? transactions.slice(0, 40).map((entry) => `<tr><td class="mono small">${UI.date(entry.at)} ${UI.time(entry.at)}</td><td>${UI.escapeHTML(entry.type)}</td><td class="mono">${UI.escapeHTML(entry.ref)}</td><td>${UI.escapeHTML(entry.detail)}</td><td class="num ${entry.value < 0 ? "muted" : ""}">${entry.value < 0 ? "−" : ""}${UI.money(Math.abs(entry.value))}</td><td>${UI.statusTag(entry.status)}</td></tr>`).join("")
      : `<tr><td colspan="6"><div class="empty"><strong>Sem lançamentos</strong>Ajuste o período.</div></td></tr>`;

    $("[data-expenses]").innerHTML = Store.state.finance.expenses
      .filter((expense) => new Date(expense.at).getTime() >= Date.now() - period * 86400000)
      .map((expense) => `<tr><td class="mono small">${UI.date(expense.at)}</td><td>${UI.escapeHTML(expense.category)}</td><td>${UI.escapeHTML(expense.description)}</td><td>${UI.escapeHTML(expense.by)}</td><td class="num">${UI.money(expense.amount)}</td></tr>`)
      .join("") || `<tr><td colspan="5"><div class="empty"><strong>Sem despesas</strong>Lance uma despesa para completar o resultado.</div></td></tr>`;
  };

  const addExpense = () => {
    const body = `<div class="field-row"><div class="field"><label for="exp-category">Categoria</label><select class="select" id="exp-category"><option>insumos</option><option>embalagens</option><option>energia</option><option>manutenção</option><option>marketing</option><option>outros</option></select></div><div class="field"><label for="exp-amount">Valor</label><input class="input" id="exp-amount" type="number" min="0.01" step="0.01" placeholder="0,00"></div></div>
      <label class="field mt-2"><span class="field__label">Descrição</span><input class="input" id="exp-description" placeholder="Compra de embalagens"></label>`;
    const modal = UI.openModal({ title: "Lançar despesa", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Lançar</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const result = Store.addExpense({
        category: modal.element.querySelector("#exp-category").value,
        description: modal.element.querySelector("#exp-description").value,
        amount: Number(modal.element.querySelector("#exp-amount").value),
        by: "gestão"
      });
      if (!result.ok) toast(result.reason, "error");
      else toast("Despesa lançada.");
      modal.close();
    });
  };

  const bind = () => {
    $$("[data-period]").forEach((button) =>
      button.addEventListener("click", () => {
        period = Number(button.dataset.period);
        $$("[data-period]").forEach((entry) => entry.classList.toggle("is-active", entry === button));
        render();
      })
    );
    $$("[data-add-expense]").forEach((button) => button.addEventListener("click", addExpense));
    $("[data-export]").addEventListener("click", () => {
      UI.download(`${Store.slug}-pedidos-${Store.todayKey}.csv`, Store.exportOrdersCSV(), "text/csv;charset=utf-8");
      toast("CSV de pedidos exportado.");
    });
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    render();
    bind();
    Store.subscribe(render);
  });
})();
