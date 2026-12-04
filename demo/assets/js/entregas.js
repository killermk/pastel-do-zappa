/* Entregas · atribuição, rota, confirmação e ocorrências. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;

  const isToday = (iso) => {
    const date = new Date(iso);
    const now = new Date();
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  };

  const courierFor = (order) => Store.state.couriers.find((courier) => courier.id === order.delivery?.courierId) || null;

  const cardHTML = (order) => {
    const courier = courierFor(order);
    const late = order.status === "entrega" && Store.isLate(order);
    const failed = order.delivery?.status === "falhou";
    const actions = [];
    if (order.status === "pronto" && !courier) actions.push(`<button class="btn btn--primary btn--sm" type="button" data-assign="${order.id}">Atribuir entregador</button>`);
    if (order.status === "pronto" && courier) actions.push(`<button class="btn btn--primary btn--sm" type="button" data-dispatch="${order.id}">Despachar</button>`);
    if (order.status === "entrega" && !failed) actions.push(`<button class="btn btn--primary btn--sm" type="button" data-deliver="${order.id}">Confirmar entrega</button>`, `<button class="btn btn--ghost btn--sm" type="button" data-fail="${order.id}">Registrar falha</button>`);
    if (order.status === "entrega" && order.delivery?.codeLocked) actions.push(`<button class="btn btn--ghost btn--sm" type="button" data-reset-code="${order.id}">Liberar código</button>`);
    if (failed) actions.push(`<button class="btn btn--primary btn--sm" type="button" data-redispatch="${order.id}">Reatribuir</button>`, `<button class="btn btn--ghost btn--sm" type="button" data-cancel="${order.id}">Cancelar com estorno</button>`);
    actions.push(`<a class="btn btn--ghost btn--sm" href="https://wa.me/${UI.escapeHTML(order.customer.phone.replace(/\D/g, "").replace(/^/, "55"))}?text=${encodeURIComponent(`Oi! Sobre a entrega ${order.code}`)}" target="_blank" rel="noopener">WhatsApp</a>`);
    actions.push(`<a class="btn btn--ghost btn--sm" href="pedido.html?tenant=${encodeURIComponent(tenant.slug)}&code=${encodeURIComponent(order.code)}">Acompanhamento</a>`);
    return `<article class="delivery-card ${failed ? "is-failed" : order.status === "pronto" ? "is-ready" : late ? "is-late" : ""}">
      <div class="delivery-card__head">
        <div><span class="delivery-card__code">${UI.escapeHTML(order.code)}</span><h3>${UI.escapeHTML(order.customer.name.split(" ")[0])}</h3></div>
        <div style="text-align:right">${UI.statusTag(order.status, Store.orderStatusLabel(order))}<div class="mono small mt-1">${UI.money(order.total)}</div></div>
      </div>
      <p>${UI.escapeHTML(order.address?.street || "")}, ${UI.escapeHTML(order.address?.number || "")}${order.address?.complement ? ` · ${UI.escapeHTML(order.address.complement)}` : ""}<br>${UI.escapeHTML(order.zone?.name || "")} · ${UI.escapeHTML(UI.paymentLabel(order.payment.method))} · ${UI.escapeHTML(UI.statusLabel(order.payment.status))}</p>
      <p class="mono small">${courier ? `Entregador: ${UI.escapeHTML(courier.name)} · ${UI.escapeHTML(courier.vehicle)}` : "Sem entregador"} · ETA ${order.eta} min ${late ? "· atrasado" : ""}</p>
      ${failed ? `<p class="error-text">Falha: ${UI.escapeHTML(order.delivery.failureReason || "não informada")}</p>` : ""}
      <div class="delivery-card__actions">${actions.join("")}</div>
    </article>`;
  };

  const render = () => {
    const deliveryOrders = Store.state.orders.filter((order) => order.mode === "entrega" && order.status !== "cancelado");
    const queue = deliveryOrders.filter((order) => order.status === "pronto" && order.delivery?.status !== "falhou");
    const route = deliveryOrders.filter((order) => order.status === "entrega" && order.delivery?.status !== "falhou");
    const failed = deliveryOrders.filter((order) => order.delivery?.status === "falhou");
    const done = deliveryOrders.filter((order) => order.status === "entregue" && isToday(order.delivery?.deliveredAt || order.closedAt));
    const online = Store.state.couriers.filter((courier) => courier.status === "online");

    $("[data-kpi-active]").textContent = String(queue.length + route.length);
    $("[data-kpi-queue]").textContent = String(queue.length);
    $("[data-kpi-route]").textContent = String(route.length);
    $("[data-kpi-failed]").textContent = String(failed.length);
    $("[data-kpi-online]").textContent = String(online.length);
    $("[data-queue-label]").textContent = `${queue.length} na fila`;
    $("[data-done-label]").textContent = `${done.length} concluídas`;

    $("[data-queue]").innerHTML = queue.length ? queue.map(cardHTML).join("") : UI.emptyState("Nada na fila", "Os pedidos prontos para entrega aparecem aqui.");
    $("[data-route]").innerHTML = route.length ? route.map(cardHTML).join("") : UI.emptyState("Nenhuma rota ativa", "Atribua um entregador e despache um pedido.");
    $("[data-failed]").innerHTML = failed.length ? failed.map(cardHTML).join("") : UI.emptyState("Sem falhas", "Ocorrências de entrega ficam registradas aqui.");

    const doneWrap = $("[data-done-wrap]");
    const doneEmpty = $("[data-done-empty]");
    if (doneWrap) doneWrap.style.display = done.length ? "" : "none";
    if (doneEmpty) doneEmpty.innerHTML = done.length ? "" : UI.emptyState("Nenhuma entrega concluída hoje", "O histórico do dia aparece aqui.");
    $("[data-done]").innerHTML = done.length
      ? done.map((order) => `<tr><td class="mono">${UI.escapeHTML(order.code)}</td><td>${UI.escapeHTML(order.customer.name)}</td><td>${UI.escapeHTML(courierFor(order)?.name || ",")}</td><td>${UI.escapeHTML(order.zone?.name || "")}</td><td>${UI.time(order.delivery?.deliveredAt || order.closedAt)}</td><td class="num">${UI.money(order.total)}</td></tr>`).join("")
      : "";

    $("[data-couriers]").innerHTML = Store.state.couriers
      .map((courier) => `<div class="courier-card ${courier.currentOrderId ? "is-busy" : ""}">
        <div class="courier-card__head"><div class="row"><span class="courier-card__avatar">${UI.initials(courier.name)}</span><div><h3>${UI.escapeHTML(courier.name)}</h3><p>${UI.escapeHTML(courier.vehicle)} · ${UI.escapeHTML(courier.zone)}</p></div></div>${UI.statusTag(courier.status)}</div>
        <p>★ ${courier.rating} · ${courier.deliveries} entregas${courier.currentOrderId ? ` · pedido ${UI.escapeHTML(Store.orderById(courier.currentOrderId)?.code || "")}` : ""}</p>
        <div class="row"><button class="btn btn--ghost btn--sm" type="button" data-courier="${courier.id}" data-status="${courier.status === "online" ? "offline" : "online"}">${courier.status === "online" ? "Ficar offline" : "Ficar online"}</button>${courier.currentOrderId ? `<a class="btn btn--ghost btn--sm" href="pedido.html?tenant=${encodeURIComponent(tenant.slug)}&code=${encodeURIComponent(Store.orderById(courier.currentOrderId)?.code || "")}">Ver pedido</a>` : ""}</div>
      </div>`)
      .join("");

    renderMap(queue.concat(route));

    $$("[data-assign], [data-redispatch]").forEach((button) =>
      button.addEventListener("click", () => openCourier(Store.orderById(button.dataset.assign || button.dataset.redispatch), button.dataset.redispatch ? "redispatch" : "assign"))
    );
    $$("[data-dispatch]").forEach((button) =>
      button.addEventListener("click", () => {
        const order = Store.orderById(button.dataset.dispatch);
        const result = Store.transition(order.id, "dispatch", { by: "entregas" });
        if (!result.ok) toast(result.reason, "error");
        else toast(`Pedido ${order.code} saiu para entrega.`);
      })
    );
    $$("[data-deliver]").forEach((button) => button.addEventListener("click", () => openDeliver(Store.orderById(button.dataset.deliver))));
    $$("[data-reset-code]").forEach((button) =>
      button.addEventListener("click", async () => {
        const order = Store.orderById(button.dataset.resetCode);
        if (!order) return;
        const ok = await UI.confirmDialog({
          title: "Liberar código de entrega",
          message: `Liberar novas tentativas para ${order.code}? A ação fica registrada na auditoria.`,
          confirmLabel: "Liberar código",
          cancelLabel: "Voltar"
        });
        if (!ok) return;
        const result = Store.resetDeliveryCode(order.id, "liberação manual na gestão");
        if (!result.ok) toast(result.reason, "error");
        else toast(`Código de ${order.code} liberado.`);
      })
    );
    $$("[data-fail]").forEach((button) => button.addEventListener("click", () => openFail(Store.orderById(button.dataset.fail))));
    $$("[data-cancel]").forEach((button) => button.addEventListener("click", () => openCancel(Store.orderById(button.dataset.cancel))));
    $$("[data-courier]").forEach((button) =>
      button.addEventListener("click", () => {
        const result = Store.setCourierStatus(button.dataset.courier, button.dataset.status);
        if (!result.ok) toast(result.reason, "error");
        else toast(`${result.courier.name} está ${result.courier.status}.`);
      })
    );
  };

  const renderMap = (orders) => {
    const holder = $("[data-delivery-map]");
    if (!holder || !window.ZappaMap) return;
    const zones = Store.state.settings.zones || [];
    window.ZappaMap.delivery(holder, {
      brand: tenant.brand,
      zones,
      orders: orders.filter((order) => ["pronto", "entrega"].includes(order.status)),
      couriers: Store.state.couriers,
      slug: tenant.slug
    });
    const chips = $("[data-map-zone-list]");
    if (chips) {
      chips.innerHTML = zones
        .map((zone) => `<button type="button" data-map-zone="${UI.escapeHTML(zone.id)}">${UI.escapeHTML(zone.name)} <span>${UI.money(zone.fee)}</span></button>`)
        .join("");
      chips.querySelectorAll("[data-map-zone]").forEach((button) =>
        button.addEventListener("click", () => window.ZappaMap.focusZone(holder, button.dataset.mapZone))
      );
    }
  };

  const openCourier = (order, action) => {
    if (!order) return;
    const couriers = Store.state.couriers.filter((courier) => courier.status === "online" || courier.id === order.delivery?.courierId);
    if (!couriers.length) {
      toast("Nenhum entregador online.", "error");
      return;
    }
    const body = `<p class="small">${UI.escapeHTML(order.code)} · ${UI.escapeHTML(order.address?.street || "")}, ${UI.escapeHTML(order.address?.number || "")} · ${UI.escapeHTML(order.zone?.name || "")}</p><div class="stack mt-2">${couriers.map((courier) => `<label class="payment-opt"><input type="radio" name="courier" value="${courier.id}" ${courier.currentOrderId && courier.currentOrderId !== order.id ? "disabled" : ""} ${courier === couriers.find((row) => !row.currentOrderId || row.currentOrderId === order.id) ? "checked" : ""}><span><strong>${UI.escapeHTML(courier.name)}</strong><small>${UI.escapeHTML(courier.vehicle)} · ${courier.currentOrderId && courier.currentOrderId !== order.id ? "ocupado" : "livre"}</small></span></label>`).join("")}</div>`;
    const modal = UI.openModal({ title: action === "redispatch" ? "Reatribuir entrega" : "Atribuir entregador", body });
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
      if (action === "redispatch") {
        const result = Store.redispatch(order.id, courierId);
        if (!result.ok) toast(result.reason, "error");
        else toast(`${order.code} reatribuído.`);
      } else {
        const result = Store.assignCourier(order.id, courierId);
        if (!result.ok) toast(result.reason, "error");
        else toast(`Entregador atribuído a ${order.code}.`);
      }
      modal.close();
    });
  };

  const openDeliver = (order) => {
    const body = `<p class="small">Peça o código de quatro dígitos ao cliente. Ele aparece no acompanhamento do pedido, não nesta tela.</p>
      <label class="field mt-2"><span class="field__label">Código</span><input class="input" id="deliver-code" inputmode="numeric" maxlength="4" placeholder="0000"></label>
      <p class="hint mt-1">Demonstração: use o acompanhamento para ver o código. Tentativas ${order.delivery.attempts}/5.</p>`;
    const modal = UI.openModal({ title: "Confirmar entrega", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Confirmar</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const result = Store.confirmDeliveryCode(order.id, modal.element.querySelector("#deliver-code").value.trim());
      if (!result.ok) toast(result.reason, "error");
      else {
        toast(`Entrega ${order.code} confirmada.`);
        modal.close();
      }
    });
  };

  const openFail = (order) => {
    const body = `<label class="field"><span class="field__label">Motivo</span><select class="select" id="fail-reason"><option>Cliente ausente</option><option>Endereço incorreto</option><option>Sem acesso ao local</option><option>Recusou o pedido</option></select></label>`;
    const modal = UI.openModal({ title: "Registrar falha", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Registrar</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const result = Store.failDelivery(order.id, modal.element.querySelector("#fail-reason").value);
      if (!result.ok) toast(result.reason, "error");
      else toast("Falha registrada.");
      modal.close();
    });
  };

  const openCancel = (order) => {
    const body = `<p class="small">Cancelar ${UI.escapeHTML(order.code)} com estorno pendente. O estoque já consumido será estornado e o financeiro receberá o caso.</p>
      <label class="field mt-2"><span class="field__label">Motivo</span><select class="select" id="cancel-reason"><option>Cliente ausente</option><option>Endereço incorreto</option><option>Recusou o pedido</option></select></label>`;
    const modal = UI.openModal({ title: "Cancelar entrega", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Cancelar pedido</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const result = Store.transition(order.id, "cancel", { reason: modal.element.querySelector("#cancel-reason").value, by: "entregas" });
      if (!result.ok) toast(result.reason, "error");
      else toast(`Pedido ${order.code} cancelado com reembolso pendente.`);
      modal.close();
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
    render();
    updateConnection();
    Store.subscribe(render);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    setInterval(render, 30000);
  });
})();
