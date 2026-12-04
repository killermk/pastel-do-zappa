/* Atendimento · lista de pedidos, mesas, pedido manual e ações de balcão. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;
  let filter = "ativos";
  let search = "";
  let detailDrawer = null;
  let currentOrderId = null;
  let posModal = null;
  let pos = null;
  let posKey = null;

  const today = () => {
    const now = new Date();
    return (order) => {
      const date = new Date(order.createdAt);
      return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    };
  };

  const filteredOrders = () => {
    const isToday = today();
    let list = Store.state.orders.slice();
    if (filter === "ativos") list = list.filter((order) => !Store.finalStatuses.includes(order.status));
    if (filter === "hoje") list = list.filter(isToday);
    if (search) {
      const query = search.toLowerCase();
      list = list.filter((order) =>
        [order.code, order.customer.name, order.customer.phone].join(" ").toLowerCase().includes(query)
      );
    }
    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  };

  const renderList = () => {
    const list = filteredOrders();
    const tbody = $("[data-orders]");
    tbody.innerHTML = list.length
      ? list.map((order) => `<tr data-order="${order.id}" tabindex="0">
          <td><strong class="mono">${UI.escapeHTML(order.code)}</strong></td>
          <td>${UI.escapeHTML(order.customer.name)}<br><small class="muted">${UI.escapeHTML(order.customer.phone)}</small></td>
          <td>${UI.escapeHTML(UI.modeLabel(order.mode))}${order.table ? ` · ${order.table}` : ""}</td>
          <td>${UI.statusTag(order.status, Store.orderStatusLabel(order))}</td>
          <td>${UI.statusTag(order.payment.status, UI.paymentLabel(order.payment.method) + " · " + UI.statusLabel(order.payment.status))}</td>
          <td class="num">${UI.money(order.total)}</td>
          <td class="num">${UI.time(order.createdAt)}</td>
        </tr>`).join("")
      : `<tr><td colspan="7"><div class="empty"><strong>Nenhum pedido</strong>Ajuste o filtro ou lance um pedido manual.</div></td></tr>`;
    $("[data-count-label]").textContent = `${list.length} pedidos`;
    tbody.querySelectorAll("[data-order]").forEach((row) => {
      row.addEventListener("click", () => openDetail(row.dataset.order));
      row.addEventListener("keydown", (event) => {
        if (event.key === "Enter") openDetail(row.dataset.order);
      });
    });
  };

  const renderSummary = () => {
    const isToday = today();
    const todays = Store.state.orders.filter(isToday);
    const open = Store.activeOrders();
    const receivable = Store.state.orders
      .filter((order) => order.status !== "cancelado" && ["pendente", "a_receber"].includes(order.payment.status))
      .reduce((sum, order) => sum + order.total, 0);
    const tables = Store.tables();
    const occupied = tables.filter((table) => table.order).length;
    $("[data-kpi-orders]").textContent = String(todays.length);
    $("[data-kpi-open]").textContent = String(open.length);
    $("[data-kpi-receivable]").textContent = UI.money(receivable);
    $("[data-kpi-tables]").textContent = String(occupied);
    $("[data-tables-note]").textContent = `${occupied} de ${tables.length} ocupadas`;

    $("[data-tables]").innerHTML = tables
      .map((table) => `<button class="table-card ${table.order ? "is-occupied" : ""}" type="button" data-table="${table.number}">
        <strong>Mesa ${table.number}</strong>
        <span>${table.seats} lugares · ${UI.escapeHTML(table.area)}</span>
        <span>${table.order ? `${UI.escapeHTML(table.order.code)} · ${UI.money(table.order.total)}` : "livre"}</span>
      </button>`)
      .join("");
    $$("[data-table]").forEach((button) =>
      button.addEventListener("click", () => {
        const table = Store.tables().find((entry) => Number(entry.number) === Number(button.dataset.table));
        if (table?.order) openDetail(table.order.id);
        else openPos({ mode: "mesa", table: Number(button.dataset.table) });
      })
    );

    const sales = todays.filter((order) => order.status !== "cancelado").reduce((sum, order) => sum + order.total, 0);
    const cancelled = todays.filter((order) => order.status === "cancelado").length;
    const pending = todays.filter((order) => order.status !== "cancelado" && order.payment.status === "pendente").length;
    const ticket = todays.length ? sales / todays.filter((order) => order.status !== "cancelado").length : 0;
    $("[data-shift]").innerHTML = `<div class="ledger">
      <div class="ledger__row"><span class="mono">01</span><span>Vendas de hoje</span><span class="ledger__amount">${UI.money(sales)}</span><span></span></div>
      <div class="ledger__row"><span class="mono">02</span><span>Ticket médio</span><span class="ledger__amount">${UI.money(ticket || 0)}</span><span></span></div>
      <div class="ledger__row"><span class="mono">03</span><span>Pix pendentes</span><span class="ledger__amount">${pending}</span><span></span></div>
      <div class="ledger__row"><span class="mono">04</span><span>Cancelamentos</span><span class="ledger__amount">${cancelled}</span><span></span></div>
    </div>
    <p class="hint mt-2">Vendas incluem pedidos ainda não pagos. O caixa separa recebido, a receber e estorno.</p>`;
  };

  const detailBody = (order) => {
    const steps = Store.orderSteps(order);
    const current = steps.findIndex((step) => step.key === order.status);
    const paid = order.payment.status === "pago";
    const pendingPix = order.payment.status === "pendente";
    const receivable = order.payment.status === "a_receber";
    const actions = [];
    if (order.status === "recebido") {
      actions.push(`<button class="btn btn--primary btn--sm" type="button" data-action="accept" ${pendingPix ? "disabled" : ""}>Aceitar pedido</button>`);
      if (pendingPix) actions.push('<button class="btn btn--dark btn--sm" type="button" data-pay>Confirmar Pix (demo)</button>');
    }
    if (order.status === "confirmado") actions.push('<button class="btn btn--primary btn--sm" type="button" data-action="start">Iniciar produção</button>');
    if (order.status === "producao") actions.push('<button class="btn btn--primary btn--sm" type="button" data-action="ready">Marcar pronto</button>');
    if (order.status === "pronto" && order.mode === "entrega") actions.push('<button class="btn btn--primary btn--sm" type="button" data-dispatch>Despachar entrega</button>');
    if (order.status === "pronto" && order.mode === "retirada") actions.push('<button class="btn btn--primary btn--sm" type="button" data-action="pickup">Entregar no balcão</button>');
    if (order.status === "pronto" && order.mode === "mesa") actions.push('<button class="btn btn--primary btn--sm" type="button" data-action="serve">Servir na mesa</button>');
    if (order.status === "entrega") actions.push('<button class="btn btn--primary btn--sm" type="button" data-deliver>Confirmar entrega</button>', '<button class="btn btn--ghost btn--sm" type="button" data-fail>Registrar falha</button>');
    if (!Store.finalStatuses.includes(order.status)) actions.push('<button class="btn btn--ghost btn--sm" type="button" data-cancel>Cancelar</button>');
    if (paid) actions.push('<button class="btn btn--ghost btn--sm" type="button" data-refund>Estornar</button>');
    actions.push('<button class="btn btn--ghost btn--sm" type="button" data-print>Imprimir comanda</button>');
    if (order.public) actions.push(`<a class="btn btn--ghost btn--sm" href="pedido.html?tenant=${encodeURIComponent(tenant.slug)}&code=${encodeURIComponent(order.code)}">Ver acompanhamento</a>`);

    return `<div class="order-detail">
      <div class="order-detail__head">
        <div><div class="order-detail__code">${UI.escapeHTML(order.code)}</div><p class="mono small mt-1">${UI.escapeHTML(order.customer.name)} · ${UI.escapeHTML(order.customer.phone)}<br>${UI.escapeHTML(UI.modeLabel(order.mode))}${order.table ? ` · mesa ${order.table}` : ""} · ${UI.time(order.createdAt)} · ${UI.escapeHTML(order.channel)}</p></div>
        <div style="text-align:right">${UI.statusTag(order.status, Store.orderStatusLabel(order))}<div class="order-detail__code" style="font-size:1.6rem;margin-top:.3rem">${UI.money(order.total)}</div>${UI.statusTag(order.payment.status, UI.paymentLabel(order.payment.method) + " · " + UI.statusLabel(order.payment.status))}</div>
      </div>
      <div class="order-detail__items">
        ${order.items.map((line) => `<div class="order-detail__item"><span class="mono">${line.qty}×</span><span>${UI.escapeHTML(line.name)}${line.size ? ` · ${UI.escapeHTML(line.size.name)}` : ""}</span><span class="mono">${UI.money(line.total)}</span>${line.extras?.length || line.removed?.length || line.note || line.components?.length ? `<div class="order-detail__opts">${[...(line.extras || []).map((extra) => `+ ${UI.escapeHTML(extra.name)}`), ...(line.removed || []).map((name) => `sem ${UI.escapeHTML(name)}`), ...(line.components || []).map((component) => `${component.qty}× ${UI.escapeHTML(Store.item(component.itemId)?.name || component.itemId)}`), line.note ? `obs: ${UI.escapeHTML(line.note)}` : ""].filter(Boolean).join(" · ")}</div>` : ""}</div>`).join("")}
      </div>
      <div class="row row--between small"><span>Subtotal ${UI.money(order.subtotal)}</span><span>Desconto ${UI.money(order.discount)}</span><span>Entrega ${UI.money(order.deliveryFee)}</span></div>
      ${order.address ? `<p class="small mt-2"><strong>Endereço:</strong> ${UI.escapeHTML(order.address.street)}, ${UI.escapeHTML(order.address.number)} · ${UI.escapeHTML(order.address.district)}</p>` : ""}
      ${order.notes ? `<p class="small mt-1"><strong>Observação:</strong> ${UI.escapeHTML(order.notes)}</p>` : ""}
      ${order.delivery ? `<p class="small mt-2"><strong>Entrega:</strong> ${UI.escapeHTML(UI.statusLabel(order.delivery.status))}${order.delivery.courierId ? ` · ${UI.escapeHTML(Store.state.couriers.find((entry) => entry.id === order.delivery.courierId)?.name || "")}` : ""} · <span class="tag">demo</span> código ${UI.escapeHTML(order.delivery.code)}</p>` : ""}
      <div class="mt-2"><span class="field__label">Linha do tempo</span><div class="timeline mt-1">${(order.statusHistory || []).map((entry) => `<div class="timeline__step is-done"><strong>${UI.escapeHTML(Store.orderStatusLabel(entry))}</strong><span>${UI.time(entry.at)} · ${UI.escapeHTML(entry.by || "")}${entry.note ? ` · ${UI.escapeHTML(entry.note)}` : ""}</span></div>`).join("")}</div></div>
      <div class="order-actions">${actions.join("")}</div>
    </div>`;
  };

  const renderDetail = () => {
    const order = Store.orderById(currentOrderId);
    if (!order) return;
    const target = $("#detail-body");
    if (target) target.innerHTML = detailBody(order);
  };

  const openDetail = (orderId) => {
    const order = Store.orderById(orderId);
    if (!order) return;
    currentOrderId = orderId;
    if (detailDrawer && document.body.contains(detailDrawer.element)) UI.closeLayer();
    detailDrawer = UI.openDrawer({
      title: `Pedido ${order.code}`,
      body: '<div id="detail-body"></div>',
      onMount: (element) => {
        element.addEventListener("click", (event) => handleDetailClick(event, element));
      }
    });
    renderDetail();
  };

  const handleDetailClick = async (event, element) => {
    const order = Store.orderById(currentOrderId);
    if (!order) return;
    const actionButton = event.target.closest("[data-action]");
    if (actionButton) {
      const result = Store.transition(order.id, actionButton.dataset.action, { by: "atendimento" });
      if (!result.ok) toast(result.reason, "error");
      else toast(`Pedido ${order.code} atualizado.`);
      renderDetail();
      return;
    }
    if (event.target.closest("[data-pay]")) {
      Store.payOrder(order.id);
      toast(`Pix de ${order.code} confirmado (simulado).`);
      renderDetail();
      return;
    }
    if (event.target.closest("[data-print]")) {
      Store.printOrder(order.id);
      UI.printTicket(Store.orderById(order.id), tenant);
      toast(`Comanda ${order.code} enviada.`);
      return;
    }
    if (event.target.closest("[data-dispatch]")) {
      openCourier(order, true);
      return;
    }
    if (event.target.closest("[data-deliver]")) {
      openDeliver(order);
      return;
    }
    if (event.target.closest("[data-fail]")) {
      openFail(order);
      return;
    }
    if (event.target.closest("[data-cancel]")) {
      openCancel(order);
      return;
    }
    if (event.target.closest("[data-refund]")) {
      openRefund(order);
      return;
    }
  };

  const openCourier = (order, dispatch) => {
    const couriers = Store.state.couriers.filter((courier) => courier.status === "online" || courier.currentOrderId === order.id);
    if (!couriers.length) {
      toast("Nenhum entregador online.", "error");
      return;
    }
    const body = `<p class="small">Pedido ${UI.escapeHTML(order.code)} · ${UI.escapeHTML(order.address?.street || "")}, ${UI.escapeHTML(order.address?.number || "")} · ${UI.escapeHTML(order.zone?.name || "")}</p>
      <div class="stack mt-2">${couriers.map((courier) => `<label class="payment-opt"><input type="radio" name="courier" value="${courier.id}" ${courier.currentOrderId && courier.currentOrderId !== order.id ? "disabled" : ""}><span><strong>${UI.escapeHTML(courier.name)}</strong><small>${UI.escapeHTML(courier.vehicle)} · ${UI.escapeHTML(courier.zone)} · ${courier.currentOrderId === order.id ? "neste pedido" : courier.currentOrderId ? "ocupado" : "livre"}</small></span></label>`).join("")}</div>`;
    const modal = UI.openModal({ title: dispatch ? "Despachar entrega" : "Atribuir entregador", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Confirmar</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const courierId = modal.element.querySelector('input[name="courier"]:checked')?.value;
      if (!courierId) {
        toast("Escolha um entregador.", "error");
        return;
      }
      const assigned = Store.assignCourier(order.id, courierId);
      if (!assigned.ok) {
        toast(assigned.reason, "error");
        return;
      }
      if (dispatch) {
        const result = Store.transition(order.id, "dispatch", { courierId, by: "atendimento" });
        if (!result.ok) {
          toast(result.reason, "error");
          return;
        }
      }
      toast(`Entregador atribuído a ${order.code}.`);
      modal.close();
      renderDetail();
    });
  };

  const openDeliver = (order) => {
    const body = `<p class="small">Confirme o código informado pelo cliente. O código de demonstração está no acompanhamento do pedido.</p>
      <label class="field mt-2"><span class="field__label">Código de 4 dígitos</span><input class="input" id="deliver-code" inputmode="numeric" maxlength="4" placeholder="0000"></label>
      <p class="hint mt-1">Código desta demo: <strong>${UI.escapeHTML(order.delivery.code)}</strong> · tentativas ${order.delivery.attempts}/5</p>`;
    const modal = UI.openModal({ title: "Confirmar entrega", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Confirmar</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const code = modal.element.querySelector("#deliver-code").value.trim();
      const result = Store.confirmDeliveryCode(order.id, code);
      if (!result.ok) {
        toast(result.reason, "error");
        return;
      }
      toast(`Entrega ${order.code} confirmada.`);
      modal.close();
      renderDetail();
    });
  };

  const openFail = (order) => {
    const body = `<label class="field"><span class="field__label">Motivo da falha</span><select class="select" id="fail-reason"><option>Cliente ausente</option><option>Endereço incorreto</option><option>Sem acesso ao local</option><option>Recusou o pedido</option></select></label>`;
    const modal = UI.openModal({ title: "Registrar falha na entrega", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Registrar</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const result = Store.failDelivery(order.id, modal.element.querySelector("#fail-reason").value);
      if (!result.ok) toast(result.reason, "error");
      else toast("Falha registrada. Reatribua ou cancele com estorno.");
      modal.close();
      renderDetail();
    });
  };

  const openCancel = (order) => {
    const body = `<p class="small">Cancelar ${UI.escapeHTML(order.code)} · ${UI.money(order.total)}. Se houver pagamento, o estorno fica pendente para o financeiro.</p>
      <label class="field mt-2"><span class="field__label">Motivo</span><select class="select" id="cancel-reason"><option>Cliente desistiu</option><option>Item esgotado</option><option>Pedido duplicado</option><option>Erro de lançamento</option><option>Endereço fora da área</option></select></label>`;
    const modal = UI.openModal({ title: "Cancelar pedido", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Cancelar pedido</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const result = Store.transition(order.id, "cancel", { reason: modal.element.querySelector("#cancel-reason").value, by: "atendimento" });
      if (!result.ok) toast(result.reason, "error");
      else toast(`Pedido ${order.code} cancelado.`);
      modal.close();
      renderDetail();
    });
  };

  const openRefund = (order) => {
    const max = order.total - Number(order.payment.refundedAmount || 0);
    const body = `<p class="small">Pedido ${UI.escapeHTML(order.code)} · pago ${UI.money(order.payment.amount)} · já estornado ${UI.money(order.payment.refundedAmount || 0)}.</p>
      <div class="field-row mt-2"><div class="field"><label for="refund-amount">Valor</label><input class="input" id="refund-amount" type="number" min="0.01" max="${max}" step="0.01" value="${max.toFixed(2)}"></div><div class="field"><label for="refund-reason">Motivo</label><input class="input" id="refund-reason" placeholder="Pedido incorreto"></div></div>`;
    const modal = UI.openModal({ title: "Estornar pagamento", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Estornar</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const amount = Number(modal.element.querySelector("#refund-amount").value);
      const reason = modal.element.querySelector("#refund-reason").value;
      const result = Store.refundOrder(order.id, amount, reason);
      if (!result.ok) toast(result.reason, "error");
      else toast(`Estorno de ${UI.money(result.amount)} registrado.`);
      modal.close();
      renderDetail();
    });
  };

  /* ---------- pedido manual ---------- */

  const openPos = (config = {}) => {
    pos = {
      items: [],
      mode: config.mode || "retirada",
      table: config.table || null,
      zoneId: Store.state.settings.zones[0]?.id || "",
      payment: "dinheiro",
      name: "Balcão",
      phone: "(12) 90000-0000",
      street: "",
      number: "",
      notes: ""
    };
    posKey = `pos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (posModal && document.body.contains(posModal.element)) UI.closeLayer();
    posModal = UI.openModal({
      title: "Novo pedido no balcão",
      wide: true,
      body: '<div id="pos-body"></div>',
      footer: '<div class="row row--between" style="width:100%"><span class="mono" data-pos-total>R$ 0,00</span><button class="btn btn--primary btn--sm" type="button" data-pos-confirm>Lançar pedido</button></div>',
      onMount: (element) => {
        element.addEventListener("click", (event) => handlePosClick(event, element));
        element.addEventListener("change", (event) => handlePosChange(event));
      }
    });
    renderPos();
  };

  const posTotal = () => pos.items.reduce((sum, line) => sum + Number(Store.item(line.itemId)?.price || 0) * line.qty, 0);

  const renderPos = () => {
    const body = $("#pos-body");
    if (!body) return;
    const menus = Store.menu().filter((entry) => entry.available);
    body.innerHTML = `<div class="grid-2" style="align-items:start">
      <div>
        <span class="field__label">Cardápio</span>
        <div class="table-wrap mt-1" style="max-height:360px;overflow:auto">
          <table class="table" style="min-width:0"><tbody>${menus.map((entry) => `<tr><td><strong>${UI.escapeHTML(entry.name)}</strong><br><small class="muted">${UI.escapeHTML(entry.category)}</small></td><td class="num">${UI.money(entry.price)}</td><td class="num"><button class="btn btn--ghost btn--sm" type="button" data-pos-add="${entry.id}">+</button></td></tr>`).join("")}</tbody></table>
        </div>
      </div>
      <div>
        <span class="field__label">Comanda</span>
        <div class="mt-1">${pos.items.length ? pos.items.map((line) => `<div class="cart-line"><div><div class="cart-line__name">${UI.escapeHTML(Store.item(line.itemId)?.name)}</div></div><div class="cart-line__price">${UI.money(Store.item(line.itemId)?.price * line.qty)}</div><div class="cart-line__actions"><div class="qty-stepper"><button type="button" data-pos-qty="${line.itemId}" data-value="${line.qty - 1}">−</button><span>${line.qty}</span><button type="button" data-pos-qty="${line.itemId}" data-value="${line.qty + 1}">+</button></div><button class="cart-line__remove" type="button" data-pos-remove="${line.itemId}">remover</button></div></div>`).join("") : '<p class="hint">Nenhum item. Adicione pelo cardápio ao lado.</p>'}</div>
        <div class="option-group mt-2">
          <div class="mode-tabs">${Store.state.settings.modes.map((mode) => `<button class="mode-tab" type="button" data-pos-mode="${mode.id}" aria-pressed="${pos.mode === mode.id}">${UI.escapeHTML(mode.label)}</button>`).join("")}</div>
          ${pos.mode === "mesa" ? `<label class="field mt-2"><span class="field__label">Mesa</span><select class="select" id="pos-table">${Store.state.settings.tables.map((table) => `<option value="${table.number}" ${Number(pos.table) === Number(table.number) ? "selected" : ""}>Mesa ${table.number} · ${table.seats} lugares</option>`).join("")}</select></label>` : ""}
          ${pos.mode === "entrega" ? `<div class="field-row mt-2"><div class="field"><label>Rua</label><input class="input" id="pos-street" value="${UI.escapeHTML(pos.street)}"></div><div class="field"><label>Número</label><input class="input" id="pos-number" value="${UI.escapeHTML(pos.number)}"></div></div><label class="field mt-2"><span class="field__label">Bairro</span><select class="select" id="pos-zone">${Store.state.settings.zones.map((zone) => `<option value="${zone.id}" ${pos.zoneId === zone.id ? "selected" : ""}>${UI.escapeHTML(zone.name)} · ${UI.money(zone.fee)}</option>`).join("")}</select></label>` : ""}
          <div class="field-row mt-2"><div class="field"><label>Nome</label><input class="input" id="pos-name" value="${UI.escapeHTML(pos.name)}"></div><div class="field"><label>Telefone</label><input class="input" id="pos-phone" value="${UI.escapeHTML(pos.phone)}"></div></div>
          <label class="field mt-2"><span class="field__label">Pagamento</span><select class="select" id="pos-payment">${Store.state.settings.payments.map((payment) => `<option value="${payment.id}" ${pos.payment === payment.id ? "selected" : ""}>${UI.escapeHTML(payment.label)}</option>`).join("")}</select></label>
          <label class="field mt-2"><span class="field__label">Observação</span><input class="input" id="pos-notes" value="${UI.escapeHTML(pos.notes)}"></label>
        </div>
      </div>
    </div>`;
    const total = posTotal();
    const foot = document.querySelector("[data-pos-total]");
    if (foot) foot.textContent = UI.money(total);
  };

  const handlePosClick = (event, element) => {
    const add = event.target.closest("[data-pos-add]");
    if (add) {
      const existing = pos.items.find((line) => line.itemId === add.dataset.posAdd);
      if (existing) existing.qty += 1;
      else pos.items.push({ itemId: add.dataset.posAdd, qty: 1 });
      renderPos();
      return;
    }
    const qty = event.target.closest("[data-pos-qty]");
    if (qty) {
      const line = pos.items.find((entry) => entry.itemId === qty.dataset.posQty);
      if (line) {
        line.qty = Number(qty.dataset.value);
        if (line.qty <= 0) pos.items = pos.items.filter((entry) => entry !== line);
      }
      renderPos();
      return;
    }
    const remove = event.target.closest("[data-pos-remove]");
    if (remove) {
      pos.items = pos.items.filter((entry) => entry.itemId !== remove.dataset.posRemove);
      renderPos();
      return;
    }
    const mode = event.target.closest("[data-pos-mode]");
    if (mode) {
      pos.mode = mode.dataset.posMode;
      renderPos();
      return;
    }
    if (event.target.closest("[data-pos-confirm]")) {
      if (!pos.items.length) {
        toast("Adicione ao menos um item.", "error");
        return;
      }
      if (pos.mode === "mesa" && !pos.table) {
        toast("Escolha a mesa.", "error");
        return;
      }
      try {
        const order = Store.placeOrder({
          items: pos.items,
          customer: { name: pos.name, phone: pos.phone, address: pos.mode === "entrega" ? { street: pos.street, number: pos.number, district: Store.state.settings.zones.find((zone) => zone.id === pos.zoneId)?.name, city: tenant.brand.city } : null },
          mode: pos.mode,
          table: pos.table,
          zoneId: pos.zoneId,
          address: pos.mode === "entrega" ? { street: pos.street, number: pos.number, district: Store.state.settings.zones.find((zone) => zone.id === pos.zoneId)?.name, city: tenant.brand.city } : null,
          payment: pos.payment,
          notes: pos.notes,
          channel: "balcao",
          by: "atendimento",
          allowBelowMin: true,
          idempotencyKey: posKey
        });
        if (pos.payment !== "pix") Store.payOrder(order.id);
        toast(`Pedido ${order.code} lançado no balcão.`);
        posModal.close();
        openDetail(order.id);
      } catch (error) {
        toast(error.message, "error");
      }
    }
  };

  const handlePosChange = (event) => {
    const target = event.target;
    if (target.id === "pos-table") pos.table = Number(target.value);
    if (target.id === "pos-name") pos.name = target.value;
    if (target.id === "pos-phone") pos.phone = target.value;
    if (target.id === "pos-payment") pos.payment = target.value;
    if (target.id === "pos-notes") pos.notes = target.value;
    if (target.id === "pos-street") pos.street = target.value;
    if (target.id === "pos-number") pos.number = target.value;
    if (target.id === "pos-zone") pos.zoneId = target.value;
  };

  const bind = () => {
    document.addEventListener("click", (event) => {
      if (event.target.closest("[data-new-order]")) openPos();
    });
    $("[data-search]").addEventListener(
      "input",
      UI.debounce((event) => {
        search = event.target.value.trim();
        renderList();
      }, 180)
    );
    $$("[data-filter]").forEach((button) =>
      button.addEventListener("click", () => {
        filter = button.dataset.filter;
        $$("[data-filter]").forEach((entry) => entry.classList.toggle("is-active", entry === button));
        renderList();
      })
    );
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && detailDrawer && document.body.contains(detailDrawer.element)) {
        /* UI fecha pelo próprio listener */
      }
    });
  };

  const updateConnection = () => {
    const offline = !navigator.onLine;
    const el = $("[data-connection]");
    if (el) {
      el.textContent = offline ? "offline" : "conectado";
      el.classList.toggle("is-offline", offline);
    }
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    renderList();
    renderSummary();
    bind();
    updateConnection();
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    Store.subscribe(() => {
      renderList();
      renderSummary();
      if (detailDrawer && document.body.contains(detailDrawer.element)) renderDetail();
    });
  });
})();
