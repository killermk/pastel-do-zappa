/* Painel · operação, horários, cardápio, bairros, equipe e auditoria. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;
  let menuSearch = "";

  const isToday = (iso) => {
    const date = new Date(iso);
    const now = new Date();
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  };

  const renderBriefing = () => {
    const holder = $("[data-briefing]");
    if (!holder) return;
    const late = Store.activeOrders().filter((order) => Store.isLate(order));
    const pending = Store.state.orders.filter((order) => order.status !== "cancelado" && order.payment.status === "pendente");
    const low = Store.lowStock();
    const paused = Store.state.settings.paused;
    const items = [
      { label: "Pedidos atrasados", value: late.length, detail: late.length ? `${late[0].code} está acima do ETA` : "Nenhum agora", href: "cozinha.html?tenant=" + tenant.slug, alert: late.length > 0 },
      { label: "Pix pendente", value: pending.length, detail: pending.length ? `${UI.money(pending.reduce((sum, order) => sum + order.total, 0))} a confirmar` : "Caixa em dia", href: "financeiro.html?tenant=" + tenant.slug, alert: pending.length > 0 },
      { label: "Insumos em alerta", value: low.length, detail: low.length ? `${low[0].name} em ${low[0].stock} ${low[0].unit}` : "Estoque saudável", href: "estoque.html?tenant=" + tenant.slug, alert: low.length > 0 },
      { label: "Operação", value: paused ? "Pausada" : "Aberta", detail: paused ? "Liberar para voltar a vender" : "Recebendo pedidos", href: "painel.html?tenant=" + tenant.slug, alert: paused }
    ];
    holder.innerHTML = items
      .map((item) => `<a class="brief${item.alert ? " brief--alert" : ""}" href="${item.href}"><span class="brief__label">${UI.escapeHTML(item.label)}</span><strong>${item.value}</strong><span>${UI.escapeHTML(item.detail)}</span></a>`)
      .join("");
  };

  const renderStatus = () => {
    const state = Store.state;
    const open = state.settings.open && !state.settings.paused;
    $("[data-open]").checked = state.settings.open;
    $("[data-open-tag]").textContent = state.settings.paused ? "pausada" : state.settings.open ? "aberta" : "fechada";
    $("[data-open-tag]").className = `tag ${open ? "tag--chive" : "tag--danger"}`;
    $("[data-status-title]").textContent = state.settings.paused ? "Operação pausada." : state.settings.open ? "Operação aberta." : "Operação fechada.";
    $("[data-status-text]").textContent = state.settings.paused ? state.settings.pauseReason || "Pedidos bloqueados até liberar." : state.settings.open ? "Pedidos liberados no site e no atendimento." : "O cardápio continua visível; novos pedidos estão bloqueados.";
    $("[data-status-banner]").className = `ops-callout ${open ? "ops-callout--ok" : "ops-callout--warn"}`;
    const paused = state.settings.paused;
    $("[data-pause]").textContent = paused ? "Retomar pedidos" : "Pausar por 30 min";
    $("[data-pause-indef]").style.display = paused ? "none" : "inline-flex";
  };

  const renderKpis = () => {
    const todays = Store.state.orders.filter((order) => isToday(order.createdAt));
    const kitchen = Store.kitchenOrders().filter((order) => ["confirmado", "producao"].includes(order.status));
    const capacity = Number(Store.state.settings.capacity) || 10;
    $("[data-kpi-orders]").textContent = String(todays.length);
    $("[data-kpi-kitchen]").textContent = String(kitchen.length);
    const lowCount = Store.lowStock().length;
    const capacityPct = Math.min(100, Math.round((kitchen.length / capacity) * 100));
    $("[data-kpi-low]").textContent = String(lowCount);
    $("[data-kpi-capacity]").textContent = `${capacityPct}%`;
    const lowCard = $("[data-kpi-low]")?.closest(".kpi");
    if (lowCard) lowCard.classList.toggle("kpi--danger", lowCount > 0);
    const capacityCard = $("[data-kpi-capacity]")?.closest(".kpi");
    if (capacityCard) {
      capacityCard.classList.toggle("kpi--danger", capacityPct >= 85);
      capacityCard.classList.toggle("kpi--accent", capacityPct < 85);
    }
  };

  const renderAlerts = () => {
    const alerts = [];
    if (Store.state.settings.paused) alerts.push(["warn", `Pedidos pausados: ${Store.state.settings.pauseReason || "sem motivo"}.`]);
    if (Store.state.orders.some((order) => order.status !== "cancelado" && order.payment.status === "pendente")) alerts.push(["warn", "Pix pendente aguardando confirmação."]);
    Store.lowStock().slice(0, 4).forEach((ingredient) => alerts.push(["warn", `${ingredient.name}: ${ingredient.stock} ${ingredient.unit} (mín. ${ingredient.min}).`]));
    if (!Store.state.couriers.some((courier) => courier.status === "online")) alerts.push(["danger", "Nenhum entregador online."]);
    const late = Store.activeOrders().filter((order) => Store.isLate(order));
    if (late.length) alerts.push(["danger", `${late.length} pedidos acima do tempo prometido.`]);
    if (!alerts.length) alerts.push(["ok", "Nenhum alerta crítico agora."]);
    $("[data-alerts]").innerHTML = alerts
      .map(([tone, text]) => `<div class="kds-alert kds-alert--${tone}" style="color:${tone === "danger" ? "var(--danger)" : tone === "ok" ? "var(--success)" : "var(--warning)"}"><span class="kds-alert__dot" style="background:currentColor"></span><span>${UI.escapeHTML(text)}</span></div>`)
      .join("");
  };

  const renderHours = () => {
    const tbody = $("[data-hours]");
    tbody.innerHTML = Store.state.settings.hours
      .map(
        (entry) => `<tr><td><strong>${UI.escapeHTML(entry.label)}</strong></td><td><input class="input" type="time" value="${entry.open || ""}" data-hour-open="${entry.day}" aria-label="Abre, ${UI.escapeHTML(entry.label)}" ${entry.open ? "" : "disabled"}></td><td><input class="input" type="time" value="${entry.close || ""}" data-hour-close="${entry.day}" aria-label="Fecha, ${UI.escapeHTML(entry.label)}" ${entry.close ? "" : "disabled"}></td><td><label class="switch"><input type="checkbox" data-hour-active="${entry.day}" ${entry.open ? "checked" : ""}><span class="switch__track"></span><span class="small">${entry.open ? "aberto" : "fechado"}</span></label></td></tr>`
      )
      .join("");
    $$("[data-hour-active]").forEach((input) =>
      input.addEventListener("change", () => {
        const day = Number(input.dataset.hourActive);
        const entry = Store.state.settings.hours.find((row) => Number(row.day) === day);
        if (input.checked) Store.updateHours(day, entry?.open || "17:00", entry?.close || "23:30");
        else Store.updateHours(day, null, null);
        renderHours();
      })
    );
  };

  const saveHours = () => {
    let changed = 0;
    Store.state.settings.hours.forEach((entry) => {
      const openInput = $(`[data-hour-open="${entry.day}"]`);
      const closeInput = $(`[data-hour-close="${entry.day}"]`);
      if (!openInput || openInput.disabled) return;
      const open = openInput.value;
      const close = closeInput.value;
      if ((open && close) && (open !== entry.open || close !== entry.close)) {
        Store.updateHours(entry.day, open, close);
        changed += 1;
      }
    });
    toast(changed ? `${changed} horário(s) atualizado(s).` : "Nenhuma alteração de horário.");
  };

  const renderMenu = () => {
    const holder = $("[data-menu-editor]");
    const query = menuSearch.toLowerCase();
    const items = Store.menu().filter((entry) => !query || `${entry.name} ${entry.category}`.toLowerCase().includes(query));
    holder.innerHTML = items
      .map((entry) => {
        const cost = Store.recipeCost(entry.id);
        const margin = entry.price ? ((entry.price - cost) / entry.price) * 100 : 0;
        return `<div class="item-editor" data-item="${entry.id}">
          <span class="mono small">${UI.escapeHTML(String(entry.id).slice(0, 2).toUpperCase())}</span>
          <span class="item-editor__name">${UI.escapeHTML(entry.name)}<span class="item-editor__meta">${UI.escapeHTML(entry.category)} · CMV ${cost ? UI.money(cost) : ","} · margem ${cost ? `${margin.toFixed(0)}%` : ","}</span></span>
          <label class="field"><span class="sr-only">Preço de ${UI.escapeHTML(entry.name)}</span><input class="input" type="number" min="0" step="0.5" value="${Number(entry.price).toFixed(2)}" data-price="${entry.id}"></label>
          <label class="switch"><input type="checkbox" data-available="${entry.id}" ${entry.available ? "checked" : ""}><span class="switch__track"></span>${entry.available ? "disponível" : "esgotado"}</label>
          <a class="link-arrow" href="estoque.html?tenant=${encodeURIComponent(tenant.slug)}&item=${entry.id}" style="font-size:.55rem">ficha</a>
        </div>`;
      })
      .join("");
    $("[data-menu-count]").textContent = `${items.length} itens`;
    $$("[data-price]").forEach((input) =>
      input.addEventListener("change", () => {
        const result = Store.setItemPrice(input.dataset.price, Number(input.value));
        if (!result.ok) toast(result.reason, "error");
        else toast("Preço atualizado com auditoria.");
      })
    );
    $$("[data-available]").forEach((input) =>
      input.addEventListener("change", () => {
        Store.setItemAvailability(input.dataset.available, input.checked);
        toast(input.checked ? "Item liberado." : "Item esgotado.");
      })
    );
  };

  const renderZones = () => {
    $("[data-zones]").innerHTML = Store.state.settings.zones
      .map(
        (zone) => `<tr><td>${UI.escapeHTML(zone.name)}</td><td><input class="input" type="number" min="0" step="1" value="${zone.fee}" data-zone-fee="${zone.id}" aria-label="Taxa de entrega, ${UI.escapeHTML(zone.name)}" style="min-width:80px"></td><td><input class="input" type="number" min="0" step="5" value="${zone.min}" data-zone-min="${zone.id}" aria-label="Pedido mínimo, ${UI.escapeHTML(zone.name)}" style="min-width:80px"></td><td><input class="input" type="number" min="5" step="1" value="${zone.eta}" data-zone-eta="${zone.id}" aria-label="Tempo estimado em minutos, ${UI.escapeHTML(zone.name)}" style="min-width:70px"></td><td><button class="btn btn--ghost btn--sm" type="button" data-zone-save="${zone.id}" aria-label="Salvar ${UI.escapeHTML(zone.name)}">salvar</button></td></tr>`
      )
      .join("");
    $$("[data-zone-save]").forEach((button) =>
      button.addEventListener("click", () => {
        const id = button.dataset.zoneSave;
        Store.updateZone(id, {
          fee: Number($(`[data-zone-fee="${id}"]`).value),
          min: Number($(`[data-zone-min="${id}"]`).value),
          eta: Number($(`[data-zone-eta="${id}"]`).value)
        });
        toast("Bairro atualizado.");
      })
    );
  };

  const renderTeam = () => {
    $("[data-team]").innerHTML = Store.state.staff
      .map(
        (member) => `<div class="courier-card ${member.status !== "ativo" ? "" : ""}" style="padding:.6rem">
          <div class="courier-card__head"><div class="row"><span class="courier-card__avatar">${UI.initials(member.name)}</span><div><h3>${UI.escapeHTML(member.name)}</h3><p>${UI.escapeHTML(member.role)} · ${member.permissions.join(", ")}</p></div></div>${UI.statusTag(member.status)}</div>
          <p>${UI.escapeHTML(member.note)}</p>
          <button class="btn btn--ghost btn--sm" type="button" data-staff="${member.id}" data-status="${member.status === "ativo" ? "inativo" : "ativo"}">${member.status === "ativo" ? "Revogar acesso" : "Reativar acesso"}</button>
        </div>`
      )
      .join("");
    $$("[data-staff]").forEach((button) =>
      button.addEventListener("click", () => {
        const result = Store.setStaffStatus(button.dataset.staff, button.dataset.status);
        if (!result.ok) toast(result.reason, "error");
        else toast("Acesso atualizado.");
      })
    );
  };

  const renderAudit = () => {
    $("[data-audit]").innerHTML = Store.state.audit
      .slice(0, 6)
      .map((entry) => `<div class="kds-alert"><span class="kds-alert__dot" style="background:var(--info)"></span><span><strong>${UI.escapeHTML(entry.action)}</strong><br><small>${UI.escapeHTML(entry.detail)} · ${UI.time(entry.at)} · ${UI.escapeHTML(entry.actor)}</small></span></div>`)
      .join("");
  };

  const fillOperation = () => {
    const state = Store.state;
    $("[data-field='capacity']").value = state.settings.capacity;
    $("[data-field='prepBaseMin']").value = state.settings.prepBaseMin;
    $("[data-field='deliveryBaseMin']").value = state.settings.deliveryBaseMin;
    $("[data-field='minOrder']").value = state.settings.minOrder;
    $("[data-field='freeDeliveryAbove']").value = state.settings.freeDeliveryAbove;
    $("[data-field='acceptUntil']").value = state.settings.acceptUntil || tenant.operation.acceptUntil || "23:00";
  };

  const bind = () => {
    $("[data-open]").addEventListener("change", (event) => {
      Store.setOpen(event.target.checked);
      toast(event.target.checked ? "Casa aberta para pedidos." : "Casa fechada para pedidos.");
    });
    $("[data-pause]").addEventListener("click", () => {
      if (Store.state.settings.paused) {
        Store.setPause(false);
        toast("Pedidos retomados.");
        return;
      }
      Store.setPause(true, "Pausa pela gestão");
      toast("Pedidos pausados até liberação manual.");
    });
    $("[data-pause-indef]").addEventListener("click", () => {
      const body = `<label class="field"><span class="field__label">Motivo</span><input class="input" id="pause-reason" placeholder="Ex.: chapa em manutenção"></label>`;
      const modal = UI.openModal({ title: "Pausar pedidos", body });
      const foot = document.createElement("div");
      foot.className = "btn-row";
      foot.style.justifyContent = "flex-end";
      foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Pausar</button>';
      modal.element.querySelector(".modal__body").appendChild(foot);
      foot.querySelector("[data-close]").addEventListener("click", modal.close);
      foot.querySelector("[data-confirm]").addEventListener("click", () => {
        Store.setPause(true, modal.element.querySelector("#pause-reason").value);
        modal.close();
        toast("Pedidos pausados até liberação.");
      });
    });
    $("[data-save-operation]").addEventListener("click", () => {
      const read = (field) => $(`[data-field='${field}']`).value;
      Store.setSettings({
        capacity: Number(read("capacity")) || 10,
        prepBaseMin: Number(read("prepBaseMin")) || 18,
        deliveryBaseMin: Number(read("deliveryBaseMin")) || 42,
        minOrder: Number(read("minOrder")) || 0,
        freeDeliveryAbove: Number(read("freeDeliveryAbove")) || 0,
        acceptUntil: read("acceptUntil") || "23:00"
      });
      toast("Operação salva. O site reflete os novos limites.");
      renderKpis();
    });
    $("[data-menu-search]").addEventListener(
      "input",
      UI.debounce((event) => {
        menuSearch = event.target.value.trim();
        renderMenu();
      }, 160)
    );
    $("[data-save-hours]")?.addEventListener("click", saveHours);
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    fillOperation();
    renderStatus();
    renderBriefing();
    renderKpis();
    renderAlerts();
    renderHours();
    renderMenu();
    renderZones();
    renderTeam();
    renderAudit();
    bind();
    Store.subscribe(() => {
      renderStatus();
      renderBriefing();
      renderKpis();
      renderAlerts();
      renderMenu();
      renderTeam();
      renderAudit();
    });
  });
})();
