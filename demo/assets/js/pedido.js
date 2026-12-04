/* Acompanhamento do pedido · status, pagamento, código e recompra. */

(function () {
  "use strict";

  const { ready, params, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;
  const root = document.querySelector("[data-track-root]");
  let tenant = null;
  const lastOrderKey = () => `zappa:${tenant?.slug || params.get("tenant") || "zappa"}:last-order`;
  const readLastOrder = () => {
    try {
      return localStorage.getItem(lastOrderKey()) || "";
    } catch (_error) {
      return "";
    }
  };
  let currentCode = params.get("code") || readLastOrder() || "";

  const formHTML = (error = "") => `<div class="track-form">
    <p class="eyebrow" style="justify-content:center">Acompanhamento</p>
    <h1>Cadê meu pastel?</h1>
    <p class="lede" style="margin-inline:auto">Informe o código do pedido para ver a produção, o pagamento e o código de entrega.</p>
    ${error ? `<p class="error-text mt-2">${UI.escapeHTML(error)}</p>` : ""}
    <form data-track-form>
      <input class="input" name="code" placeholder="${Store.orderPrefix()}-0000" aria-label="Código do pedido" value="${UI.escapeHTML(currentCode)}" autocomplete="off" required>
      <button class="btn btn--primary" type="submit">Buscar</button>
    </form>
    <p class="hint mt-2">O código aparece na confirmação do pedido e no app.</p>
  </div>`;

  const bindForm = () => {
    const form = root.querySelector("[data-track-form]");
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      const code = String(new FormData(form).get("code") || "").trim().toUpperCase();
      const order = Store.findOrder(code);
      if (!order) {
        root.innerHTML = formHTML("Pedido não encontrado. Confira o código.");
        bindForm();
        return;
      }
      currentCode = order.code;
      history.replaceState(null, "", `pedido.html?tenant=${encodeURIComponent(tenant.slug)}&code=${encodeURIComponent(order.code)}`);
      render(order.code);
    });
  };

  const etaText = (order) => {
    if (["entregue", "retirado", "servido"].includes(order.status)) {
      const at = order.delivery?.deliveredAt || order.closedAt;
      return `Concluído${at ? ` às ${UI.time(at)}` : ""}`;
    }
    if (order.status === "cancelado") return "Cancelado";
    const expected = new Date(new Date(order.createdAt).getTime() + Number(order.eta || 35) * 60000);
    const late = Date.now() > expected.getTime();
    return late ? `Previsão ${UI.time(expected.toISOString())} · pode atrasar` : `Previsão ${UI.time(expected.toISOString())}`;
  };

  const render = (code) => {
    const order = Store.findOrder(code);
    if (!order) {
      root.innerHTML = formHTML("Pedido não encontrado.");
      bindForm();
      return;
    }
    currentCode = order.code;
    try {
      localStorage.setItem(lastOrderKey(), order.code);
    } catch (_error) {
      /* armazenamento bloqueado: o código segue na URL */
    }
    const steps = Store.orderSteps(order);
    const currentIndex = steps.findIndex((step) => step.key === order.status);
    const history = order.statusHistory || [];
    const stepTime = (key) => history.find((entry) => entry.status === key)?.at;
    const pending = order.payment.status === "pendente";
    const cancelled = order.status === "cancelado";
    const canCancel = ["recebido", "confirmado"].includes(order.status);
    const showCode = order.mode === "entrega" && ["pronto", "entrega"].includes(order.status);
    const paymentLabel = order.payment.status === "pago" ? "Pago" : order.payment.status === "a_receber" ? "A receber na entrega/retirada" : order.payment.status === "pendente" ? "Pix pendente" : order.payment.status === "reembolso_pendente" ? "Reembolso pendente" : order.payment.status;
    const trackTitle = cancelled
      ? "Pedido cancelado."
      : order.status === "entregue"
      ? "Chegou. Bom apetite."
      : order.status === "retirado"
      ? "Retirado no balcão."
      : order.status === "servido"
      ? "Servido na mesa."
      : order.status === "entrega"
      ? "Saiu para entrega."
      : order.status === "pronto"
      ? order.mode === "retirada" ? "Pronto no balcão." : order.mode === "mesa" ? "Pronto para servir." : "Pronto para sair."
      : order.status === "producao"
      ? "A chapa está trabalhando."
      : "Pedido recebido.";
    root.innerHTML = `<div class="track__head">
      <div><p class="eyebrow">Pedido</p><h1>${trackTitle}</h1></div>
      <div class="row">${UI.statusTag(order.status, Store.orderStatusLabel(order))}<a class="btn btn--ghost btn--sm" href="app.html?tenant=${encodeURIComponent(tenant.slug)}">Abrir no app</a></div>
    </div>
    <article class="track-card">
      <div class="track-card__top">
        <div><div class="track-code">${UI.escapeHTML(order.code)}</div><p class="track-meta">${UI.escapeHTML(order.customer.name)} · ${UI.escapeHTML(UI.modeLabel(order.mode))}${order.table ? ` · mesa ${order.table}` : ""} · ${UI.time(order.createdAt)}</p></div>
        <div class="track-eta"><strong>${UI.money(order.total)}</strong><span>${UI.escapeHTML(paymentLabel)}</span></div>
      </div>
      ${cancelled ? `<div class="track-cancelled mt-2"><strong>Cancelado:</strong> ${UI.escapeHTML(order.cancelReason || "motivo não informado")} ${order.payment.status === "reembolso_pendente" ? "· reembolso pendente no financeiro" : order.payment.status === "reembolsado" ? "· pagamento reembolsado" : ""}</div>` : `
      <div class="track-steps" aria-label="Etapas do pedido">
        ${steps.map((step, index) => `<div class="track-step ${index < currentIndex ? "is-done" : ""} ${index === currentIndex ? "is-current" : ""}"><strong>${UI.escapeHTML(step.label)}</strong><small>${stepTime(step.key) ? UI.time(stepTime(step.key)) : "aguardando"}</small></div>`).join("")}
      </div>
      <div class="row row--between">
        <p class="small"><strong>${UI.escapeHTML(etaText(order))}</strong></p>
        <p class="small muted">${order.items.reduce((sum, line) => sum + line.qty, 0)} itens · ${UI.escapeHTML(UI.paymentLabel(order.payment.method))}</p>
      </div>`}
      ${order.mode === "entrega" ? `<div class="track-map" data-track-map role="application" aria-label="Mapa funcional do pedido ${UI.escapeHTML(order.code)}"></div><p class="hint">Mapa demonstrativo por bairro. A posição do entregador não é GPS real.</p>` : ""}
      <div class="track-grid">
        <div>
          <h2 style="font-size:1.3rem">Comanda</h2>
          <div class="track-items">
            ${order.items.map((line) => `<div class="track-item"><span class="mono">${line.qty}×</span><span>${UI.escapeHTML(line.name)}${line.size ? ` <small class="muted">(${UI.escapeHTML(line.size.name)})</small>` : ""}</span><span class="mono">${UI.money(line.total)}</span>${line.extras?.length || line.removed?.length || line.note || line.components?.length ? `<div class="track-item__opts">${[...(line.extras || []).map((extra) => `+ ${UI.escapeHTML(extra.name)}`), ...(line.removed || []).map((name) => `sem ${UI.escapeHTML(name)}`), ...(line.components || []).map((component) => `${component.qty}× ${UI.escapeHTML(Store.item(component.itemId)?.name || component.itemId)}`), line.note ? `obs: ${UI.escapeHTML(line.note)}` : ""].filter(Boolean).join(" · ")}</div>` : ""}</div>`).join("")}
          </div>
          <div class="cart-total mt-2">
            <div class="cart-total__row"><span>Subtotal</span><span>${UI.money(order.subtotal)}</span></div>
            ${order.discount ? `<div class="cart-total__row"><span>Desconto ${order.coupon ? `· ${UI.escapeHTML(order.coupon.code)}` : ""}</span><span>−${UI.money(order.discount)}</span></div>` : ""}
            ${order.deliveryFee ? `<div class="cart-total__row"><span>Entrega</span><span>${UI.money(order.deliveryFee)}</span></div>` : ""}
            <div class="cart-total__row"><span>Total</span><span>${UI.money(order.total)}</span></div>
          </div>
          <div class="btn-row mt-2">
            ${pending ? '<button class="btn btn--primary btn--sm" type="button" data-pay>Pagar Pix agora</button>' : ""}
            ${canCancel ? '<button class="btn btn--ghost btn--sm" type="button" data-cancel>Cancelar pedido</button>' : ""}
            <button class="btn btn--dark btn--sm" type="button" data-reorder>Pedir de novo</button>
            <a class="btn btn--ghost btn--sm" href="https://wa.me/${UI.escapeHTML(tenant.brand.whatsapp)}?text=${encodeURIComponent(`Oi! Sobre o pedido ${order.code}`)}" target="_blank" rel="noopener">Falar com a casa</a>
          </div>
          ${order.notes ? `<p class="hint mt-2">Observação: ${UI.escapeHTML(order.notes)}</p>` : ""}
        </div>
        <aside class="track-side">
          ${showCode ? `<div class="delivery-code"><strong>${UI.escapeHTML(order.delivery.code)}</strong><span>código de entrega · informe apenas ao entregador</span></div>` : ""}
          <div class="track-help">
            <strong>${order.mode === "entrega" ? "Entrega" : order.mode === "mesa" ? "Na mesa" : "Retirada"}</strong>
            <p class="small mt-1">${order.mode === "entrega" ? `${UI.escapeHTML(order.address?.street || "")}, ${UI.escapeHTML(order.address?.number || "")}${order.address?.complement ? ` · ${UI.escapeHTML(order.address.complement)}` : ""}<br>${UI.escapeHTML(order.address?.district || "")} · ${UI.escapeHTML(order.zone?.name || "")}` : order.mode === "mesa" ? `Mesa ${order.table}` : `${UI.escapeHTML(tenant.brand.address)} · ${UI.escapeHTML(tenant.brand.district)}`}</p>
            ${order.mode === "entrega" ? `<p class="small mt-2"><strong>Entregador:</strong> ${order.delivery?.courierId ? UI.escapeHTML(Store.state.couriers.find((entry) => entry.id === order.delivery.courierId)?.name || "atribuído") : "ainda não atribuído"}</p>` : ""}
          </div>
          <div class="track-help">
            <strong>Pagamento</strong>
            <p class="small mt-1">${UI.escapeHTML(UI.paymentLabel(order.payment.method))} · ${UI.escapeHTML(paymentLabel)}${order.payment.refundedAmount ? `<br>Reembolsado: ${UI.money(order.payment.refundedAmount)}` : ""}</p>
            ${order.payment.txid ? `<p class="hint mt-1 mono">${UI.escapeHTML(order.payment.txid)}</p>` : ""}
          </div>
          <div class="track-help">
            <strong>Precisa de ajuda?</strong>
            <p class="small mt-1">Chame a casa no WhatsApp com o código <strong>${UI.escapeHTML(order.code)}</strong>. Em produção, o atendimento consegue ver o mesmo estado.</p>
            <a class="link-arrow mt-1" href="https://wa.me/${UI.escapeHTML(tenant.brand.whatsapp)}?text=${encodeURIComponent(`Oi! Preciso de ajuda com o pedido ${order.code}`)}" target="_blank" rel="noopener">Abrir WhatsApp ↗</a>
          </div>
        </aside>
      </div>
    </article>
    <p class="hint mt-2 center">Demonstração · o status muda quando a cozinha e a entrega agem. Abra a cozinha em outra aba para ver ao vivo.</p>`;

    root.querySelector("[data-track-form]")?.addEventListener("submit", (event) => event.preventDefault());
    if (order.mode === "entrega" && window.ZappaMap) {
      setTimeout(() => {
        const map = root.querySelector("[data-track-map]");
        if (map) {
          window.ZappaMap.tracking(map, {
            brand: tenant.brand,
            zones: Store.state.settings.zones,
            order,
            couriers: Store.state.couriers,
            slug: tenant.slug
          });
        }
      }, 100);
    }
    root.querySelector("[data-pay]")?.addEventListener("click", () => openPix(order));
    root.querySelector("[data-cancel]")?.addEventListener("click", async () => {
      const ok = await UI.confirmDialog({
        title: "Cancelar pedido",
        message: `Cancelar o pedido ${order.code}? Se o pagamento foi feito, o reembolso ficará pendente para o financeiro.`,
        confirmLabel: "Cancelar pedido",
        cancelLabel: "Manter pedido",
        tone: "danger"
      });
      if (!ok) return;
      const result = Store.transition(order.id, "cancel", { reason: "Cliente cancelou pelo acompanhamento", by: "cliente" });
      if (!result.ok) toast(result.reason, "error");
      else toast(`Pedido ${order.code} cancelado.`);
    });
    root.querySelector("[data-reorder]")?.addEventListener("click", () => {
      let added = 0;
      order.items.forEach((line) => {
        try {
          Store.addToCart(line.itemId, {
            qty: line.qty,
            sizeId: line.size?.id,
            extras: (line.extras || []).map((extra) => extra.id),
            removed: line.removed || [],
            note: line.note || ""
          });
          added += line.qty;
        } catch (_error) {
          /* item pode ter saído do cardápio */
        }
      });
      if (!added) {
        toast("Os itens deste pedido não estão disponíveis agora.", "error");
        return;
      }
      location.href = `site.html?tenant=${encodeURIComponent(tenant.slug)}&cart=1`;
    });
  };

  const openPix = (order) => {
    const body = `<p class="small">Pague o Pix demonstrativo para liberar a produção do pedido <strong>${UI.escapeHTML(order.code)}</strong>.</p>
      <div class="pix-box"><div><div class="qr-holder" id="pix-qr"></div></div><div><p class="small">QR e código sintéticos. Nenhuma cobrança é feita.</p><div class="pix-code">${UI.escapeHTML(Store.pixPayload(order))}</div><div class="btn-row mt-2"><button class="btn btn--primary btn--sm" type="button" data-confirm-pix>Simular pagamento</button><button class="btn btn--ghost btn--sm" type="button" data-copy-pix>Copiar código</button></div></div></div>`;
    const modal = UI.openModal({ title: "Pagar com Pix", body });
    UI.qr(modal.element.querySelector("#pix-qr"), Store.pixPayload(order), 170);
    modal.element.querySelector("[data-copy-pix]").addEventListener("click", async () => {
      const ok = await UI.copyText(Store.pixPayload(order));
      toast(ok ? "Código copiado." : "Não foi possível copiar.", ok ? "" : "error");
    });
    modal.element.querySelector("[data-confirm-pix]").addEventListener("click", () => {
      try {
        Store.payOrder(order.id);
        toast("Pix simulado confirmado.");
        modal.close();
      } catch (error) {
        toast(error.message || "Não foi possível confirmar o Pix.", "error");
      }
      render(order.code);
    });
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    if (currentCode) render(currentCode);
    else {
      root.innerHTML = formHTML();
      bindForm();
    }
    Store.subscribe(() => {
      if (!currentCode) return;
      const order = Store.findOrder(currentCode);
      if (!order) return;
      const section = root.querySelector(".track-card");
      if (!section) return;
      render(currentCode);
    });
    setInterval(() => {
      if (currentCode && Store.findOrder(currentCode)) render(currentCode);
    }, 30000);
  });
})();
