/* Marketing · campanhas, carrinhos, consentimento e mensagens. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;

  const renderKpis = () => {
    const marketing = Store.state.marketing;
    const open = (marketing.abandoned || []).filter((cart) => cart.status !== "recuperado");
    const recovered = (marketing.abandoned || []).filter((cart) => cart.status === "recuperado");
    const active = (marketing.campaigns || []).filter((campaign) => campaign.status === "ativa");
    const optIn = Store.state.customers.filter((customer) => customer.consent?.marketing).length;
    const optOut = Store.state.customers.filter((customer) => customer.consent && !customer.consent.marketing).length;
    $("[data-kpi-optin]").textContent = String(marketing.consent?.optIn ?? optIn);
    $("[data-kpi-optout]").textContent = String(marketing.consent?.optOut ?? optOut);
    $("[data-kpi-carts]").textContent = String(open.length);
    $("[data-kpi-recovered]").textContent = String(recovered.length);
    $("[data-kpi-campaigns]").textContent = String(active.length);
    $("[data-carts-note]").textContent = `${open.length} abertos · ${recovered.length} recuperados`;
  };

  const renderCampaigns = () => {
    $("[data-campaigns]").innerHTML = Store.state.marketing.campaigns
      .map((campaign) => `<tr><td><strong>${UI.escapeHTML(campaign.name)}</strong><br><small class="muted">${UI.escapeHTML(campaign.rule)}</small></td><td>${UI.escapeHTML(campaign.channel)}</td><td class="num">${campaign.audience}</td><td class="num">${campaign.sent}</td><td class="num">${campaign.converted}</td><td class="num">${UI.money(campaign.revenue)}</td><td>${campaign.status === "ativa" ? '<span class="tag tag--chive">ativa</span>' : '<span class="tag tag--mustard">pausada</span>'}</td><td class="num"><button class="btn btn--ghost btn--sm" type="button" data-campaign="${campaign.id}" data-action="toggle">${campaign.status === "ativa" ? "pausar" : "ativar"}</button> <button class="btn btn--ghost btn--sm" type="button" data-campaign="${campaign.id}" data-action="send" ${campaign.status !== "ativa" ? "disabled" : ""}>enviar</button></td></tr>`)
      .join("");
    $$("[data-campaign]").forEach((button) =>
      button.addEventListener("click", () => {
        const campaign = Store.state.marketing.campaigns.find((entry) => entry.id === button.dataset.campaign);
        if (button.dataset.action === "toggle") {
          Store.toggleCampaign(campaign.id);
          toast(campaign.status === "ativa" ? "Campanha ativada." : "Campanha pausada.");
        } else {
          const result = Store.sendCampaign(campaign.id);
          if (!result.ok) toast(result.reason, "error");
          else toast(`Campanha enviada para ${campaign.audience} clientes.`);
        }
      })
    );
  };

  const renderCarts = () => {
    const carts = Store.state.marketing.abandoned || [];
    $("[data-carts]").innerHTML = carts.length
      ? carts.map((cart) => `<article class="delivery-card ${cart.status === "recuperado" ? "" : "is-ready"}">
        <div class="delivery-card__head"><div><span class="delivery-card__code">${UI.escapeHTML(cart.id)}</span><h3>${UI.escapeHTML(cart.customer)}</h3></div><div style="text-align:right">${cart.status === "recuperado" ? '<span class="tag tag--chive">recuperado</span>' : '<span class="tag tag--mustard">aberto</span>'}<div class="mono small mt-1">${UI.money(cart.value)}</div></div></div>
        <p>${UI.escapeHTML(cart.items)}<br>${UI.escapeHTML(cart.phone || "sem telefone")} · ${UI.time(cart.at)} · ${UI.escapeHTML(cart.channel)}</p>
        ${cart.recoveredAt ? `<p class="small"><strong>Recuperado:</strong> ${UI.time(cart.recoveredAt)}</p>` : ""}
        <div class="delivery-card__actions">
          ${cart.status !== "recuperado" ? `<button class="btn btn--primary btn--sm" type="button" data-recover="${cart.id}">Enviar recuperação</button>` : ""}
          <a class="btn btn--ghost btn--sm" href="atendimento.html?tenant=${encodeURIComponent(tenant.slug)}">Abrir atendimento</a>
        </div>
      </article>`).join("")
      : UI.emptyState("Sem carrinhos", "Carrinhos com intenção de compra aparecem aqui.");
    $$("[data-recover]").forEach((button) =>
      button.addEventListener("click", () => {
        const result = Store.recoverAbandoned(button.dataset.recover);
        if (!result.ok) toast(result.reason, "error");
        else toast(`Mensagem enviada com o cupom ${result.code}.`);
      })
    );
  };

  const renderConsent = () => {
    const marketing = Store.state.marketing;
    const consent = marketing.consent || { optIn: 0, optOut: 0, unknown: 0 };
    const total = consent.optIn + consent.optOut + consent.unknown || 1;
    const customer = Store.customer();
    $("[data-consent]").innerHTML = `<div class="bar-list">
      <div class="bar-list__row"><span>Opt-in</span><div class="bar-list__track"><div class="bar-list__fill" style="width:${Math.round((consent.optIn / total) * 100)}%;background:var(--chive)"></div></div><span class="bar-list__value">${consent.optIn}</span></div>
      <div class="bar-list__row"><span>Opt-out</span><div class="bar-list__track"><div class="bar-list__fill" style="width:${Math.round((consent.optOut / total) * 100)}%;background:var(--tomato)"></div></div><span class="bar-list__value">${consent.optOut}</span></div>
      <div class="bar-list__row"><span>Sem informação</span><div class="bar-list__track"><div class="bar-list__fill" style="width:${Math.round((consent.unknown / total) * 100)}%;background:var(--line-strong)"></div></div><span class="bar-list__value">${consent.unknown}</span></div>
    </div>
    <p class="hint mt-2">Base de demonstração. A contagem agregada não expõe dados pessoais.</p>
    <div class="dashed mt-2" style="padding-top:.7rem"><span class="field__label">Cliente demo · ${UI.escapeHTML(customer.name)}</span>
      <label class="check mt-1"><input type="checkbox" data-consent-toggle="marketing" ${customer.consent.marketing ? "checked" : ""}> Promoções e novidades</label>
      <label class="check mt-1"><input type="checkbox" data-consent-toggle="whatsapp" ${customer.consent.whatsapp ? "checked" : ""}> WhatsApp transacional</label>
      <label class="check mt-1"><input type="checkbox" data-consent-toggle="email" ${customer.consent.email ? "checked" : ""}> E-mail</label>
    </div>`;
    $$("[data-consent-toggle]").forEach((input) =>
      input.addEventListener("change", () => {
        Store.toggleConsent(input.dataset.consentToggle);
        toast("Consentimento atualizado.");
      })
    );
  };

  const renderMessages = () => {
    $("[data-messages]").innerHTML = Store.state.marketing.messages
      .slice(0, 12)
      .map((message) => `<div class="kds-alert"><span class="kds-alert__dot" style="background:${message.type === "transacional" ? "var(--chive)" : "var(--mustard)"}"></span><span><strong>${UI.escapeHTML(message.type)} · ${UI.escapeHTML(message.channel)}</strong><br><small>${UI.escapeHTML(message.to)} · ${UI.time(message.at)} · ${UI.escapeHTML(message.status)}</small><br><span class="small">${UI.escapeHTML(message.text)}</span></span></div>`)
      .join("") || '<div class="empty"><strong>Sem mensagens</strong>O log aparece quando uma campanha ou recuperação é enviada.</div>';
  };

  const bind = () => {
    $$("[data-tab]").forEach((button) =>
      button.addEventListener("click", () => {
        $$("[data-tab]").forEach((entry) => entry.setAttribute("aria-selected", String(entry === button)));
        $$("[data-panel]").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.panel !== button.dataset.tab));
      })
    );
  };

  const render = () => {
    renderKpis();
    renderCampaigns();
    renderCarts();
    renderConsent();
    renderMessages();
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    render();
    bind();
    Store.subscribe(render);
  });
})();
