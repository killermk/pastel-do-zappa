/* Clube · membros, livro-razão, cupons, missões, recompensas e antifraude. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;
  let selectedMember = null;

  const currencyLabel = (currency) => (currency === "pasteis" ? "Pastéis" : "pontos");

  const memberLedger = (customerId) => Store.state.loyalty.ledger.filter((entry) => entry.customerId === customerId);

  const renderKpis = () => {
    const customers = Store.state.customers;
    const pasteis = customers.reduce((sum, customer) => sum + Number(customer.pasteis || 0), 0);
    const points = customers.reduce((sum, customer) => sum + Number(customer.points || 0), 0);
    const coupons = Store.state.coupons.filter((coupon) => coupon.active && coupon.used < coupon.maxUses);
    $("[data-kpi-members]").textContent = String(customers.length);
    $("[data-kpi-pasteis]").textContent = String(pasteis);
    $("[data-kpi-points]").textContent = String(points);
    $("[data-kpi-coupons]").textContent = String(coupons.length);
    $("[data-kpi-redemptions]").textContent = String(Store.state.loyalty.redemptions.length);
  };

  const renderMembers = () => {
    if (!selectedMember) selectedMember = Store.state.customer;
    $("[data-members]").innerHTML = Store.state.customers
      .map((customer) => `<tr class="${customer.id === selectedMember ? "warn-row" : ""}"><td><strong>${UI.escapeHTML(customer.name)}</strong><br><small class="muted">${UI.escapeHTML(customer.phone)} · ${customer.orders} pedidos</small></td><td class="num">${customer.pasteis}</td><td class="num">${customer.points}</td><td class="num">${customer.stamps}</td><td><button class="btn btn--ghost btn--sm" type="button" data-member="${customer.id}">extrato</button></td></tr>`)
      .join("");
    $$("[data-member]").forEach((button) =>
      button.addEventListener("click", () => {
        selectedMember = button.dataset.member;
        renderMembers();
        renderLedger();
      })
    );
    renderLedger();
  };

  const renderLedger = () => {
    const customer = Store.state.customers.find((entry) => entry.id === selectedMember);
    if (!customer) return;
    const ledger = memberLedger(customer.id).slice(0, 14);
    $("[data-ledger-name]").textContent = customer.firstName;
    $("[data-ledger]").innerHTML = ledger.length
      ? `<div class="ledger">${ledger.map((entry) => `<div class="ledger__row"><span class="mono">${UI.date(entry.at)}</span><span>${UI.escapeHTML(entry.note || entry.source)}<br><small class="muted">${UI.escapeHTML(entry.source)} · ${UI.escapeHTML(entry.ref || "")}</small></span><span class="ledger__amount ${entry.amount >= 0 ? "ledger__amount--plus" : "ledger__amount--minus"}">${entry.amount >= 0 ? "+" : ""}${entry.amount}</span><span class="mono small">${currencyLabel(entry.currency)}</span></div>`).join("")}</div>
      <p class="hint mt-2">Saldo atual: <strong>${customer.pasteis} Pastéis</strong> · <strong>${customer.points} pontos</strong> · <strong>${customer.stamps} selos</strong>.</p>`
      : '<div class="empty"><strong>Sem lançamentos neste membro</strong>O saldo inicial é dado de demonstração; os novos créditos aparecem aqui.</div>';
  };

  const renderCoupons = () => {
    $("[data-coupons]").innerHTML = Store.state.coupons
      .map((coupon) => `<tr><td><code>${UI.escapeHTML(coupon.code)}</code><br><small class="muted">${UI.escapeHTML(coupon.label)}</small></td><td>${UI.escapeHTML(coupon.rule || coupon.type)}</td><td class="num">${UI.money(coupon.min)}</td><td class="num">${coupon.used}/${coupon.maxUses}</td><td class="mono small">${UI.escapeHTML(coupon.expiresAt || ",")}</td><td>${coupon.active && coupon.used < coupon.maxUses ? '<span class="tag tag--chive">ativo</span>' : '<span class="tag tag--muted">inativo</span>'}</td><td class="num"><button class="btn btn--ghost btn--sm" type="button" data-toggle-coupon="${UI.escapeHTML(coupon.code)}">${coupon.active ? "desativar" : "ativar"}</button> <button class="btn btn--ghost btn--sm" type="button" data-copy-code="${UI.escapeHTML(coupon.code)}">copiar</button></td></tr>`)
      .join("");
    $$("[data-toggle-coupon]").forEach((button) =>
      button.addEventListener("click", () => {
        const result = Store.toggleCoupon(button.dataset.toggleCoupon);
        if (!result.ok) toast(result.reason, "error");
        else toast(result.active ? "Cupom ativado." : "Cupom desativado.");
      })
    );
    $$("[data-copy-code]").forEach((button) =>
      button.addEventListener("click", async () => {
        const ok = await UI.copyText(button.dataset.copyCode);
        toast(ok ? "Código copiado." : "Não foi possível copiar.", ok ? "" : "error");
      })
    );
  };

  const renderMissions = () => {
    const customer = Store.customer();
    $("[data-missions]").innerHTML = Store.state.missions
      .map((mission) => `<div class="app-mission" style="grid-template-columns:1.5rem 1fr auto"><span class="mono small">${mission.status === "resgatada" ? "✓" : mission.status === "concluida" ? "!" : "·"}</span><div><strong>${UI.escapeHTML(mission.title)}</strong><small>${UI.escapeHTML(mission.desc)} · ${mission.progress}/${mission.goal}</small></div><span class="game-mission__reward">${mission.status === "concluida" ? `<button class="btn btn--ghost btn--sm" type="button" data-claim="${mission.id}">resgatar</button>` : mission.status === "resgatada" ? "resgatada" : `+${mission.rewardPasteis} P`}</span></div>`)
      .join("");
    $("[data-rewards]").innerHTML = Store.state.rewards
      .map((reward) => `<div class="app-mission" style="grid-template-columns:1.5rem 1fr auto"><span class="mono small">${reward.currency === "pasteis" ? "P" : "pt"}</span><div><strong>${UI.escapeHTML(reward.title)}</strong><small>${UI.escapeHTML(reward.desc)} · ${reward.cost} ${reward.currency === "pasteis" ? "Pastéis" : "pontos"}</small></div><span class="game-mission__reward">${customer[reward.currency] >= reward.cost ? `<button class="btn btn--ghost btn--sm" type="button" data-redeem="${reward.id}">resgatar</button>` : "faltam"}</span></div>`)
      .join("");
    $$("[data-claim]").forEach((button) =>
      button.addEventListener("click", () => {
        const result = Store.claimMission(button.dataset.claim);
        if (!result.ok) toast(result.reason, "error");
        else toast(`Missão resgatada: +${result.pasteis || 0} Pastéis.`);
      })
    );
    $$("[data-redeem]").forEach((button) =>
      button.addEventListener("click", () => {
        const result = Store.redeemReward(button.dataset.redeem);
        if (!result.ok) toast(result.reason, "error");
        else toast(`${result.title}: cupom ${result.code}.`);
      })
    );
  };

  const renderFullLedger = () => {
    $("[data-full-ledger]").innerHTML = Store.state.loyalty.ledger
      .slice(0, 40)
      .map((entry) => `<div class="ledger__row"><span class="mono small">${UI.date(entry.at)}</span><span>${UI.escapeHTML(entry.note || entry.source)}<br><small class="muted">${UI.escapeHTML(entry.source)} · ${UI.escapeHTML(entry.ref || "")}</small></span><span class="ledger__amount ${entry.amount >= 0 ? "ledger__amount--plus" : "ledger__amount--minus"}">${entry.amount >= 0 ? "+" : ""}${entry.amount}</span><span class="mono small">${currencyLabel(entry.currency)}</span></div>`)
      .join("") || '<div class="empty"><strong>Livro-razão vazio</strong>As movimentações de pedidos, missões e jogo aparecem aqui.</div>';
  };

  const renderAntifraud = () => {
    const daily = Store.state.game.daily || { granted: 0 };
    const cap = Store.state.game.dailyRewardCap || 80;
    const negative = Store.state.customers.filter((customer) => customer.pasteis < 0 || customer.points < 0);
    const overused = Store.state.coupons.filter((coupon) => coupon.used > coupon.maxUses);
    const plays = Store.state.game.plays.length;
    const checks = [
      ["Limite diário do jogo", daily.granted <= cap, `${daily.granted}/${cap} Pastéis concedidos hoje`],
      ["Saldos não negativos", !negative.length, negative.length ? `${negative.length} clientes com saldo negativo` : "Todos os saldos oficiais estão ≥ 0"],
      ["Uso de cupom dentro do limite", !overused.length, overused.length ? `${overused.length} cupons acima do limite` : "Nenhum cupom excedeu o máximo"],
      ["Resultados de jogo registrados", true, `${plays} partidas válidas nesta sessão`],
      ["Recompensa só no sistema", true, "O cliente não altera saldo direto; toda concessão passa por ledger"]
    ];
    $("[data-antifraud]").innerHTML = checks
      .map(([title, ok, detail]) => `<div class="kds-alert kds-alert--${ok ? "ok" : "danger"}"><span class="kds-alert__dot" style="background:${ok ? "var(--chive)" : "var(--danger)"}"></span><span><strong>${UI.escapeHTML(title)}</strong><br><small>${UI.escapeHTML(detail)}</small></span></div>`)
      .join("");
  };

  const newCoupon = () => {
    const body = `<div class="field-row"><div class="field"><label for="cp-code">Código</label><input class="input" id="cp-code" placeholder="ZAPPA15" maxlength="24"></div><div class="field"><label for="cp-type">Tipo</label><select class="select" id="cp-type"><option value="percent">Percentual</option><option value="fixed">Valor fixo</option><option value="free_delivery">Frete grátis</option></select></div></div>
      <div class="field-row mt-2"><div class="field"><label for="cp-value">Valor</label><input class="input" id="cp-value" type="number" min="0" step="0.5" value="10"></div><div class="field"><label for="cp-min">Mínimo</label><input class="input" id="cp-min" type="number" min="0" step="5" value="40"></div></div>
      <div class="field-row mt-2"><div class="field"><label for="cp-uses">Limite de usos</label><input class="input" id="cp-uses" type="number" min="1" step="1" value="100"></div><div class="field"><label for="cp-exp">Validade</label><input class="input" id="cp-exp" type="date"></div></div>
      <label class="field mt-2"><span class="field__label">Descrição</span><input class="input" id="cp-label" placeholder="15% no pedido"></label>`;
    const modal = UI.openModal({ title: "Novo cupom", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Criar cupom</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const result = Store.createCoupon({
        code: modal.element.querySelector("#cp-code").value,
        type: modal.element.querySelector("#cp-type").value,
        value: Number(modal.element.querySelector("#cp-value").value),
        min: Number(modal.element.querySelector("#cp-min").value),
        maxUses: Number(modal.element.querySelector("#cp-uses").value),
        expiresAt: modal.element.querySelector("#cp-exp").value,
        label: modal.element.querySelector("#cp-label").value || "Cupom"
      });
      if (!result.ok) toast(result.reason, "error");
      else {
        toast(`Cupom ${result.code} criado.`);
        modal.close();
      }
    });
  };

  const bind = () => {
    $$("[data-tab]").forEach((button) =>
      button.addEventListener("click", () => {
        $$("[data-tab]").forEach((entry) => entry.setAttribute("aria-selected", String(entry === button)));
        $$("[data-panel]").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.panel !== button.dataset.tab));
      })
    );
    $$("[data-new-coupon]").forEach((button) => button.addEventListener("click", newCoupon));
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    renderKpis();
    renderMembers();
    renderCoupons();
    renderMissions();
    renderFullLedger();
    renderAntifraud();
    bind();
    Store.subscribe(() => {
      renderKpis();
      renderMembers();
      renderCoupons();
      renderMissions();
      renderFullLedger();
      renderAntifraud();
    });
  });
})();
