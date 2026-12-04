/* Cozinha · KDS com fila, tempos, comanda e ações. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;
  let soundOn = localStorage.getItem("zappa:cozinha:sound") !== "off";
  let knownTickets = new Set();
  let audio = null;

  const elapsedMin = (order) => Math.max(0, Math.floor((Date.now() - new Date(order.createdAt).getTime()) / 60000));

  const beep = () => {
    if (!soundOn) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "square";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.035, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + 0.2);
    } catch (_error) {
      /* áudio bloqueado até a primeira interação */
    }
  };

  const sorted = (orders) =>
    orders.slice().sort((a, b) => {
      const priority = (order) => (order.priority === "alta" ? 1 : 0);
      return priority(b) - priority(a) || new Date(a.createdAt) - new Date(b.createdAt);
    });

  const seenTickets = new Set();

  const ticketHTML = (order) => {
    const minutes = elapsedMin(order);
    const eta = Number(order.eta || 30);
    const late = minutes > eta;
    const paymentTag =
      order.payment.status === "pago"
        ? '<span class="tag tag--chive">pago</span>'
        : order.payment.status === "a_receber"
        ? '<span class="tag tag--mustard">a receber</span>'
        : '<span class="tag tag--danger">pix pendente</span>';
    const items = order.items
      .map((line) => {
        const opts = [
          line.size ? line.size.name : "",
          ...(line.extras || []).map((extra) => `+ ${extra.name}`),
          ...(line.removed || []).map((name) => `sem ${name}`)
        ].filter(Boolean).join(" · ");
        const components = line.components?.length
          ? `<div class="kds-ticket__sub">${line.components.map((component) => `${component.qty}× ${UI.escapeHTML(Store.item(component.itemId)?.name || component.itemId)}`).join(" + ")}</div>`
          : "";
        return `<div class="kds-ticket__item"><span class="kds-ticket__qty">${line.qty}×</span><span>${UI.escapeHTML(line.name)}</span>${opts ? `<div class="kds-ticket__sub">${UI.escapeHTML(opts)}</div>` : ""}${components}${line.note ? `<div class="kds-ticket__sub">obs: ${UI.escapeHTML(line.note)}</div>` : ""}</div>`;
      })
      .join("");
    let actions = "";
    if (order.status === "recebido") {
      const blocked = order.payment.status === "pendente";
      actions = `<button class="kds-btn kds-btn--primary" type="button" data-action="accept" data-id="${order.id}" ${blocked ? "disabled" : ""}>Aceitar</button>
        <button class="kds-btn kds-btn--ghost" type="button" data-action="print" data-id="${order.id}">Comanda</button>
        <button class="kds-btn kds-btn--ghost" type="button" data-action="cancel" data-id="${order.id}">Cancelar</button>`;
    } else if (order.status === "confirmado") {
      actions = `<button class="kds-btn kds-btn--primary" type="button" data-action="start" data-id="${order.id}">Iniciar</button>
        <button class="kds-btn kds-btn--ghost" type="button" data-action="print" data-id="${order.id}">Comanda</button>
        <button class="kds-btn kds-btn--ghost" type="button" data-action="cancel" data-id="${order.id}">Cancelar</button>`;
    } else if (order.status === "producao") {
      actions = `<button class="kds-btn kds-btn--primary" type="button" data-action="ready" data-id="${order.id}">Pronto</button>
        <button class="kds-btn kds-btn--ghost" type="button" data-action="print" data-id="${order.id}">Comanda</button>
        <button class="kds-btn kds-btn--ghost" type="button" data-action="cancel" data-id="${order.id}">Cancelar</button>`;
    } else if (order.status === "pronto") {
      const final =
        order.mode === "entrega"
          ? `<button class="kds-btn kds-btn--primary" type="button" data-action="dispatch" data-id="${order.id}">Despachar</button>`
          : order.mode === "retirada"
          ? `<button class="kds-btn kds-btn--primary" type="button" data-action="pickup" data-id="${order.id}">Retirado</button>`
          : `<button class="kds-btn kds-btn--primary" type="button" data-action="serve" data-id="${order.id}">Servido</button>`;
      actions = `${final}<button class="kds-btn kds-btn--ghost" type="button" data-action="print" data-id="${order.id}">Comanda</button><button class="kds-btn kds-btn--ghost" type="button" data-action="cancel" data-id="${order.id}">Cancelar</button>`;
    }
    const isNew = !seenTickets.has(order.id);
    return `<article class="kds-ticket${late ? " is-late" : ""}${isNew ? " is-new" : ""}" data-order="${order.id}" data-priority="${UI.escapeHTML(order.priority || "normal")}">
      <div class="kds-ticket__top">
        <div><div class="kds-ticket__code">${UI.escapeHTML(order.code)}</div><div class="kds-ticket__meta">${UI.escapeHTML(UI.modeLabel(order.mode))}${order.table ? ` · mesa ${order.table}` : ""} · ${UI.escapeHTML(order.customer.name.split(" ")[0])}</div></div>
        <div class="kds-ticket__time${late ? " is-late" : ""}">${minutes} min<small>meta ${eta} min</small></div>
      </div>
      <div class="kds-ticket__items">${items}</div>
      <div class="kds-ticket__sla ${late ? "is-late" : minutes / eta > 0.7 ? "is-warn" : ""}" aria-hidden="true"><span style="--sla:${Math.min(100, Math.round((minutes / Math.max(1, eta)) * 100))}%"></span></div>
      ${order.notes ? `<div class="kds-ticket__note">${UI.escapeHTML(order.notes)}</div>` : ""}
      <div class="kds-ticket__flags">${paymentTag}${order.priority === "alta" ? '<span class="tag tag--danger">prioridade</span>' : ""}${order.printCount ? `<span class="tag">${order.printCount}ª via</span>` : ""}${late ? '<span class="tag tag--danger">atrasado</span>' : ""}</div>
      <div class="kds-ticket__foot">${actions}</div>
    </article>`;
  };

  const renderColumn = (key, orders) => {
    const list = $(`[data-list="${key}"]`);
    const count = $(`[data-count="${key}"]`);
    if (!list) return;
    if (count) count.textContent = String(orders.length);
    list.innerHTML = orders.length ? sorted(orders).map(ticketHTML).join("") : '<div class="kds-empty">Nada aqui agora.</div>';
    orders.forEach((order) => seenTickets.add(order.id));
  };

  const renderAllDay = () => {
    const holder = $("[data-allday]");
    if (!holder) return;
    const counts = new Map();
    Store.kitchenOrders()
      .filter((order) => ["confirmado", "producao"].includes(order.status))
      .forEach((order) => order.items.forEach((line) => {
        if (line.components?.length) {
          line.components.forEach((component) => {
            const name = Store.item(component.itemId)?.name || component.itemId;
            counts.set(name, (counts.get(name) || 0) + component.qty * line.qty);
          });
        } else {
          counts.set(line.name, (counts.get(line.name) || 0) + line.qty);
        }
      }));
    const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    holder.innerHTML = `<span class="kds-allday__label">Tudo na chapa</span>${rows.length ? rows.map(([name, qty]) => `<span class="kds-allday__item"><strong>${qty}</strong>${UI.escapeHTML(name)}</span>`).join("") : '<span class="kds-allday__item">Nenhum item em produção.</span>'}`;
  };

  const render = () => {
    const queue = Store.kitchenOrders().filter((order) => ["recebido", "confirmado"].includes(order.status));
    const cooking = Store.kitchenOrders().filter((order) => order.status === "producao");
    const ready = Store.kitchenOrders().filter((order) => order.status === "pronto");
    renderColumn("fila", queue);
    renderColumn("chapa", cooking);
    renderColumn("prontos", ready);
    renderAllDay();

    $("[data-kpi-queue]").textContent = String(queue.length);
    $("[data-kpi-cooking]").textContent = String(cooking.length);
    $("[data-kpi-ready]").textContent = String(ready.length);
    const late = [...queue, ...cooking, ...ready].filter((order) => elapsedMin(order) > Number(order.eta || 30));
    $("[data-kpi-late]").textContent = String(late.length);
    const lateCard = $("[data-kpi-late]")?.closest(".kpi");
    if (lateCard) {
      lateCard.classList.toggle("kpi--danger", late.length > 0);
      lateCard.classList.toggle("kpi--accent", late.length === 0);
    }
    const closed = Store.state.orders
      .filter((order) => order.readyAt && order.createdAt)
      .slice(0, 20)
      .map((order) => (new Date(order.readyAt).getTime() - new Date(order.createdAt).getTime()) / 60000);
    $("[data-kpi-avg]").textContent = closed.length ? `${Math.round(closed.reduce((sum, value) => sum + value, 0) / closed.length)} min` : ",";

    const capacity = Number(Store.state.settings.capacity) || 10;
    const pct = Math.min(100, Math.round((cooking.length / capacity) * 100));
    $("[data-capacity-text]").textContent = `${cooking.length} de ${capacity}`;
    $("[data-capacity-pct]").textContent = `${pct}%`;
    $("[data-capacity-fill]").style.width = `${pct}%`;
    $("[data-capacity-fill]").classList.toggle("is-high", pct >= 85);
    $("[data-capacity-label]").textContent = pct >= 85 ? "no limite" : pct >= 60 ? "atenção" : "saudável";
    $("[data-capacity-hint]").textContent = pct >= 85 ? "A chapa está no limite. Considere pausar novos pedidos ou alongar a estimativa." : pct >= 60 ? "Movimento forte. Acompanhe os tempos antes de prometer prazo curto." : "Capacidade saudável para o movimento atual.";

    const alerts = [];
    if (Store.state.settings.paused) alerts.push({ tone: "danger", text: `Pedidos pausados: ${Store.state.settings.pauseReason || "sem motivo informado"}.` });
    if (Store.state.orders.some((order) => order.status !== "cancelado" && order.payment.status === "pendente")) alerts.push({ tone: "warn", text: "Há Pix pendente. O pedido não entra na chapa até confirmar." });
    Store.lowStock().forEach((ingredient) => alerts.push({ tone: "warn", text: `${ingredient.name}: ${ingredient.stock} ${ingredient.unit} (mínimo ${ingredient.min}).` }));
    Store.state.orders.filter((order) => order.delivery?.status === "falhou").forEach((order) => alerts.push({ tone: "danger", text: `${order.code}: entrega falhou · ${order.delivery.failureReason}.` }));
    if (!alerts.length) alerts.push({ tone: "ok", text: "Nenhum alerta crítico agora." });
    const visibleAlerts = alerts.slice(0, 5);
    if (alerts.length > 5) visibleAlerts.push({ tone: "warn", text: `+${alerts.length - 5} alertas de estoque no painel de insumos.` });
    $("[data-alerts]").innerHTML = visibleAlerts
      .map((alert) => `<div class="kds-alert kds-alert--${alert.tone}"><span class="kds-alert__dot"></span><span>${UI.escapeHTML(alert.text)}</span></div>`)
      .join("");

    const printer = tenant.operation.printer || {};
    $("[data-printer-model]").textContent = `${printer.model || "Impressora"} · ${printer.connection || ""} · ${printer.status || ""}`;
    const prints = Store.state.audit.filter((entry) => entry.action === "cozinha.impressao").slice(0, 8);
    $("[data-print-log]").innerHTML = prints.length
      ? prints.map((entry) => `<div><span>${UI.time(entry.at)}</span><span>${UI.escapeHTML(entry.detail)}</span></div>`).join("")
      : '<p class="small">Nenhuma comanda impressa nesta sessão.</p>';
  };

  const confirmCancel = (order) => {
    const body = `<p class="small">Pedido ${UI.escapeHTML(order.code)} · ${UI.money(order.total)}. O cancelamento libera a reserva de estoque e, se houver pagamento, deixa o reembolso pendente para o financeiro.</p>
      <label class="field mt-2"><span class="field__label">Motivo</span><select class="select" id="cancel-reason"><option>Cliente desistiu</option><option>Item esgotado</option><option>Endereço fora da área</option><option>Pedido duplicado</option><option>Erro de lançamento</option></select></label>`;
    const modal = UI.openModal({ title: "Cancelar pedido", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Cancelar pedido</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const reason = modal.element.querySelector("#cancel-reason").value;
      const result = Store.transition(order.id, "cancel", { reason, by: "cozinha" });
      if (!result.ok) toast(result.reason, "error");
      else {
        toast(`Pedido ${order.code} cancelado.`);
        modal.close();
      }
    });
  };

  const openDispatch = (order) => {
    const couriers = Store.state.couriers.filter((courier) => courier.status === "online" || courier.id === order.delivery?.courierId);
    if (!couriers.length) {
      toast("Nenhum entregador online. Abra Entregas para liberar alguém.", "error");
      return;
    }
    const body = `<p class="small">Pedido ${UI.escapeHTML(order.code)} · ${UI.escapeHTML(order.address?.street || "")}, ${UI.escapeHTML(order.address?.number || "")} · ${UI.escapeHTML(order.zone?.name || "")}</p>
      <div class="stack mt-2">${couriers
        .map(
          (courier) => `<label class="payment-opt"><input type="radio" name="courier" value="${courier.id}" ${courier.currentOrderId && courier.currentOrderId !== order.id ? "disabled" : ""} ${courier === couriers.find((row) => !row.currentOrderId || row.currentOrderId === order.id) ? "checked" : ""}><span><strong>${UI.escapeHTML(courier.name)}</strong><small>${UI.escapeHTML(courier.vehicle)} · ${UI.escapeHTML(courier.zone)} · ${courier.currentOrderId && courier.currentOrderId !== order.id ? "ocupado" : "livre"}</small></span></label>`
        )
        .join("")}</div>
      <p class="hint mt-2">O cliente vê o código de confirmação no acompanhamento. O entregador não vê.</p>`;
    const modal = UI.openModal({ title: "Despachar entrega", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Despachar</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const selected = modal.element.querySelector('input[name="courier"]:checked')?.value;
      if (!selected) {
        toast("Escolha um entregador.", "error");
        return;
      }
      const assigned = Store.assignCourier(order.id, selected);
      if (!assigned.ok) {
        toast(assigned.reason, "error");
        return;
      }
      const result = Store.transition(order.id, "dispatch", { courierId: selected, by: "cozinha" });
      if (!result.ok) toast(result.reason, "error");
      else {
        toast(`Pedido ${order.code} saiu com ${assigned.courier.name}.`);
        modal.close();
      }
    });
  };

  const openPause = () => {
    if (Store.state.settings.paused) {
      Store.setPause(false);
      toast("Pedidos retomados.");
      return;
    }
    const body = `<p class="small">Pausar impede novos pedidos no site e no atendimento. A cozinha continua vendo e concluindo o que já existe.</p>
      <label class="field mt-2"><span class="field__label">Motivo</span><input class="input" id="pause-reason" maxlength="100" placeholder="Ex.: chapa em manutenção, fila no limite"></label>`;
    const modal = UI.openModal({ title: "Pausar pedidos", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Pausar</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      Store.setPause(true, modal.element.querySelector("#pause-reason").value);
      toast("Pedidos pausados.");
      modal.close();
    });
  };

  const bindActions = () => {
    document.addEventListener("click", (event) => {
      const button = event.target.closest("[data-action]");
      if (!button) return;
      const order = Store.orderById(button.dataset.id);
      if (!order) return;
      const action = button.dataset.action;
      if (action === "print") {
        Store.printOrder(order.id);
        UI.printTicket(Store.orderById(order.id), tenant);
        toast(`Comanda ${order.code} enviada para impressão${Number(order.printCount) > 0 ? " · reimpressão" : ""}.`);
        return;
      }
      if (action === "cancel") {
        confirmCancel(order);
        return;
      }
      if (action === "dispatch") {
        openDispatch(order);
        return;
      }
      const result = Store.transition(order.id, action, { by: "cozinha" });
      if (!result.ok) {
        toast(result.reason, "error");
      } else {
        const labels = { accept: "aceito", start: "na chapa", ready: "pronto", pickup: "retirado", serve: "servido" };
        toast(`Pedido ${order.code} ${labels[action] || "atualizado"}.`);
      }
    });
  };

  const testPrint = () => {
    const order = Store.state.orders[0];
    if (!order) {
      toast("Nenhum pedido para imprimir.", "error");
      return;
    }
    Store.printOrder(order.id);
    UI.printTicket(Store.orderById(order.id), tenant);
    toast("Teste de impressão enviado. Confira a janela do navegador.");
  };

  const updateConnection = () => {
    const offline = !navigator.onLine;
    document.body.classList.toggle("is-offline", offline);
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
    bindActions();
    $("[data-sound]").addEventListener("click", () => {
      soundOn = !soundOn;
      localStorage.setItem("zappa:cozinha:sound", soundOn ? "on" : "off");
      $("[data-sound]").textContent = `Som: ${soundOn ? "ligado" : "desligado"}`;
      if (soundOn) beep();
    });
    $("[data-sound]").textContent = `Som: ${soundOn ? "ligado" : "desligado"}`;
    $$("[data-test-print]").forEach((button) => button.addEventListener("click", testPrint));
    $("[data-pause]").addEventListener("click", openPause);
    $("[data-pause]").textContent = Store.state.settings.paused ? "Retomar pedidos" : "Pausar pedidos";
    $("[data-fullscreen]").addEventListener("click", () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      else document.exitFullscreen?.();
    });
    const tick = () => {
      $("[data-clock]").textContent = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date());
      const current = new Set(Store.kitchenOrders().map((order) => order.id));
      if (knownTickets.size) {
        const added = [...current].some((id) => !knownTickets.has(id));
        if (added) beep();
      }
      knownTickets = current;
      render();
      $("[data-pause]").textContent = Store.state.settings.paused ? "Retomar pedidos" : "Pausar pedidos";
    };
    tick();
    setInterval(tick, 15000);
    Store.subscribe(() => {
      render();
      $("[data-pause]").textContent = Store.state.settings.paused ? "Retomar pedidos" : "Pausar pedidos";
    });
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
  });
})();
