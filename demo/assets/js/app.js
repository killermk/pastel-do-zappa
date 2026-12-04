/* App do cliente · PWA com pedidos, clube, Pastéis e perfil. */

(function () {
  "use strict";

  const { ready, params, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;
  let currentView = "home";
  let installPrompt = null;

  const myOrders = () => {
    const customer = Store.customer();
    if (!customer) return [];
    return Store.state.orders
      .filter((order) => order.customer.id === customer.id || (order.customer.phone && order.customer.phone === customer.phone))
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  };

  const activeOrder = () =>
    myOrders().find((order) => !["entregue", "retirado", "servido", "cancelado"].includes(order.status));

  const greeting = () => {
    const hour = new Date().getHours();
    const name = Store.customer()?.firstName || "cliente";
    return `${hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite"}, ${name}.`;
  };

  const orderButton = (order) =>
    `<a class="btn btn--ghost btn--sm" href="pedido.html?tenant=${encodeURIComponent(tenant.slug)}&code=${encodeURIComponent(order.code)}">Acompanhar</a>`;

  const reorder = (order) => {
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
        /* item indisponível */
      }
    });
    if (!added) {
      toast("Os itens não estão disponíveis agora.", "error");
      return;
    }
    location.href = `site.html?tenant=${encodeURIComponent(tenant.slug)}&cart=1`;
  };

  const viewHome = () => {
    const customer = Store.customer();
    const open = Store.state.settings.open && !Store.state.settings.paused;
    const active = activeOrder();
    const favorites = (() => {
      const counts = new Map();
      myOrders().slice(0, 8).forEach((order) => order.items.forEach((line) => counts.set(line.itemId, (counts.get(line.itemId) || 0) + line.qty)));
      const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => Store.item(id)).filter(Boolean);
      const fallback = Store.menu().filter((entry) => entry.featured).slice(0, 3);
      return (ranked.length ? ranked : fallback).filter((entry) => entry.available).slice(0, 3);
    })();
    const missions = Store.state.missions.filter((mission) => mission.status !== "resgatada").slice(0, 3);
    const nextReward = Store.state.rewards.filter((reward) => reward.currency === "pasteis").sort((a, b) => a.cost - b.cost).find((reward) => reward.cost > customer.pasteis) || Store.state.rewards.find((reward) => reward.currency === "pasteis");
    const progress = nextReward ? Math.min(100, Math.round((customer.pasteis / nextReward.cost) * 100)) : 100;
    const real = window.Zappa.hoursStatus(tenant);
    const openLabel = open ? (real.isOpen ? "Aberto agora" : "Aberto para demonstração") : "Fechado agora";
    return `<div class="app-cover">
      <img src="assets/img/produto-carne.webp" alt="Pastéis dourados sobre pano de mesa" width="1200" height="900">
      <div class="app-cover__copy">
        <span>Clube ${tenant.brand?.article || "do"} ${UI.escapeHTML(tenant.brand?.short || "Zappa")}</span>
        <h1 id="app-home-title">${UI.escapeHTML(greeting())}</h1>
        <p><span class="app-status" data-app-open>${openLabel}</span></p>
      </div>
    </div>
      <article class="app-card app-card--accent">
        <div class="app-balance-big"><div><span>Seu saldo</span><strong>${customer.pasteis}</strong></div><div style="text-align:right"><span>pontos</span><strong style="font-size:1.6rem">${customer.points}</strong></div></div>
        <div class="app-progress" aria-hidden="true"><div class="app-progress__bar" style="width:${progress}%"></div></div>
        <p class="small mt-2">${nextReward ? `${nextReward.cost - customer.pasteis > 0 ? `Faltam ${nextReward.cost - customer.pasteis} Pastéis para` : "Você já pode resgatar"} ${UI.escapeHTML(nextReward.title)}.` : "Resgate disponível."} <a href="#clube" data-nav="club" style="color:inherit;text-decoration:underline">Ver o clube</a></p>
      </article>
      ${active ? `<article class="app-card">
        <div class="app-card__head"><h2>Pedido em andamento</h2>${UI.statusTag(active.status, Store.orderStatusLabel(active))}</div>
        <div class="app-order"><div><strong>${UI.escapeHTML(active.code)}</strong><small>${active.items.reduce((sum, line) => sum + line.qty, 0)} itens · ${UI.money(active.total)}</small></div><div class="app-order__total">${UI.time(active.createdAt)}</div></div>
        <div class="app-order__actions">${orderButton(active)}<a class="btn btn--ghost btn--sm" href="site.html?tenant=${encodeURIComponent(tenant.slug)}">Pedir mais</a></div>
      </article>` : `<article class="app-card app-card--dark"><div class="app-card__head"><h2>Nenhum pedido em andamento</h2></div><p class="small">A chapa está livre. Escolha um sabor e acompanhe a produção por aqui.</p><a class="btn btn--light btn--sm mt-2" href="site.html?tenant=${encodeURIComponent(tenant.slug)}">Abrir o cardápio</a></article>`}
      <div class="app-section-title"><h2>Peça de novo</h2><span>seus favoritos</span></div>
      <article class="app-card">
        ${favorites.map((entry) => `<div class="app-favorite"><img class="app-favorite__photo" src="${UI.escapeHTML(entry.image || "assets/img/hero-pasteis.webp")}" alt="" width="44" height="44"><div><strong>${UI.escapeHTML(entry.name)}</strong><small>${UI.money(entry.price)} · ${UI.escapeHTML(entry.badge || "da casa")}</small></div><button class="app-favorite__add" type="button" data-add="${entry.id}">+ comanda</button></div>`).join("")}
        <a class="link-arrow mt-2" href="site.html?tenant=${encodeURIComponent(tenant.slug)}#cardapio">Ver cardápio completo ↗</a>
      </article>
      <div class="app-section-title"><h2>Missões</h2><span>${missions.length} em aberto</span></div>
      <article class="app-card">
        ${missions.length ? missions.map((mission, index) => `<div class="app-mission"><span class="app-mission__num">${String(index + 1).padStart(2, "0")}</span><div><strong>${UI.escapeHTML(mission.title)}</strong><small>${UI.escapeHTML(mission.desc)}</small></div><span class="app-mission__reward">${mission.rewardPasteis ? `+${mission.rewardPasteis} Pastéis` : `+${mission.rewardPoints} pts`}${mission.status === "concluida" ? '<br><button class="app-favorite__add" type="button" data-claim="' + mission.id + '">resgatar</button>' : ""}</span></div>`).join("") : '<p class="small">Todas as missões concluídas. Volte amanhã.</p>'}
      </article>
      <article class="app-card">
        <div class="app-card__head"><h2>Corrida ${tenant.brand?.article || "do"} ${UI.escapeHTML(tenant.brand?.short || "Zappa")}</h2><span class="tag tag--mustard">jogo</span></div>
        <p class="small">Jogue 60 segundos, desvie da chapa e colete pastéis. A pontuação vira Pastel validado no sistema.</p>
        <a class="btn btn--dark btn--sm mt-2" href="corrida.html?tenant=${encodeURIComponent(tenant.slug)}">Jogar agora</a>
      </article>`;
  };

  const viewOrders = () => {
    const orders = myOrders();
    return `<div class="app-greeting"><h2 id="app-orders-title">Seus pedidos.</h2><p>${orders.length} pedidos neste navegador · ${UI.escapeHTML(Store.customer()?.phone || "")}</p></div>
      <article class="app-card">
        ${orders.length ? orders.slice(0, 20).map((order) => `<div class="app-order"><div><strong>${UI.escapeHTML(order.code)}</strong><small>${UI.date(order.createdAt)} · ${UI.escapeHTML(UI.modeLabel(order.mode))} · ${order.items.length} itens</small></div><div class="app-order__total">${UI.money(order.total)}<br>${UI.statusTag(order.status, Store.orderStatusLabel(order))}</div><div class="app-order__actions">${orderButton(order)}<button class="btn btn--ghost btn--sm" type="button" data-reorder="${order.id}">Pedir de novo</button></div></div>`).join("") : UI.emptyState("Sem pedidos ainda", "Seu primeiro pastel começa no cardápio.")}
      </article>
      <a class="btn btn--primary btn--block" href="site.html?tenant=${encodeURIComponent(tenant.slug)}">Fazer um pedido</a>
      <p class="app-rules">Histórico deste cliente neste navegador. Pedidos feitos no balcão ficam na operação.</p>`;
  };

  const viewClub = () => {
    const customer = Store.customer();
    const rewards = Store.state.rewards.filter((reward) => reward.active);
    const ledger = Store.state.loyalty.ledger.filter((entry) => entry.customerId === customer.id).slice(0, 10);
    const coupons = Store.state.coupons.filter((coupon) => coupon.active && coupon.used < coupon.maxUses);
    const missions = Store.state.missions;
    const next = rewards.filter((reward) => reward.currency === "pasteis").sort((a, b) => a.cost - b.cost).find((reward) => reward.cost > customer.pasteis);
    return `<div class="app-greeting"><h2 id="app-club-title">Clube ${tenant.brand?.article || "do"} ${UI.escapeHTML(tenant.brand?.short || "Zappa")}.</h2><p>1 Pastel a cada R$ 5 · 1 ponto a cada R$ 1 · troca por pastel, combo e desconto</p></div>
      <article class="app-card app-card--accent">
        <div class="app-balance-big"><div><span>Saldo de Pastéis</span><strong>${customer.pasteis}</strong></div><div style="text-align:right"><span>pontos</span><strong style="font-size:1.6rem">${customer.points}</strong></div></div>
        <p class="small mt-2">${next ? `Faltam ${next.cost - customer.pasteis} Pastéis para ${UI.escapeHTML(next.title)}.` : "Você pode resgatar qualquer recompensa disponível."}</p>
      </article>
      <div class="app-section-title"><h2>Recompensas</h2><span>Pastéis e pontos</span></div>
      <article class="app-card">
        ${rewards.map((reward) => {
          const balance = Number(customer[reward.currency] || 0);
          const can = balance >= reward.cost;
          return `<div class="reward-mini"><div><strong>${UI.escapeHTML(reward.title)}</strong><small>${UI.escapeHTML(reward.desc)}</small></div><button class="app-favorite__add" type="button" data-redeem="${reward.id}" ${can ? "" : "disabled"}>${reward.cost} ${reward.currency === "pasteis" ? "Pastéis" : "pts"}</button></div>`;
        }).join("")}
      </article>
      <div class="app-section-title"><h2>Selos</h2><span>${customer.stamps % 10}/10</span></div>
      <article class="app-card"><p class="small">A cada 10 pedidos, um pastel clássico por conta da casa. O selo é registrado no pedido, não no aparelho.</p><div class="punch-row">${Array.from({ length: 10 }).map((_, index) => `<span class="punch ${index < customer.stamps % 10 || (customer.stamps > 0 && customer.stamps % 10 === 0) ? "is-filled" : ""}">${index + 1}</span>`).join("")}</div></article>
      <div class="app-section-title"><h2>Missões</h2><span>ganhe Pastéis</span></div>
      <article class="app-card">
        ${missions.map((mission) => `<div class="app-mission"><span class="app-mission__num">${mission.status === "resgatada" ? "✓" : mission.status === "concluida" ? "!" : "·"}</span><div><strong>${UI.escapeHTML(mission.title)}</strong><small>${UI.escapeHTML(mission.desc)}</small></div><span class="app-mission__reward">${mission.status === "concluida" ? `<button class="app-favorite__add" type="button" data-claim="${mission.id}">resgatar</button>` : mission.status === "resgatada" ? "resgatada" : `${mission.progress}/${mission.goal}`}</span></div>`).join("")}
      </article>
      <div class="app-section-title"><h2>Cupons</h2><span>uso único</span></div>
      <article class="app-card">
        ${coupons.length ? coupons.map((coupon) => `<div class="coupon-mini"><div><code>${UI.escapeHTML(coupon.code)}</code><small style="display:block;color:var(--ink-mute);font-size:.62rem">${UI.escapeHTML(coupon.label)} · mín. ${UI.money(coupon.min)}</small></div><button class="app-favorite__add" type="button" data-copy-coupon="${UI.escapeHTML(coupon.code)}">copiar</button></div>`).join("") : '<p class="small">Nenhum cupom ativo agora.</p>'}
      </article>
      <div class="app-section-title"><h2>Extrato</h2><span>últimos lançamentos</span></div>
      <article class="app-card"><div class="ledger-mini">${ledger.length ? ledger.map((entry) => `<div><div>${UI.escapeHTML(entry.note || entry.source)}<small>${UI.date(entry.at)} · ${entry.source}</small></div><span class="${entry.amount >= 0 ? "plus" : "minus"}">${entry.amount >= 0 ? "+" : ""}${entry.amount} ${entry.currency === "pasteis" ? "P" : "pts"}</span></div>`).join("") : '<p class="small">Sem lançamentos ainda.</p>'}</div></article>
      <p class="app-rules">Pastéis são créditos promocionais sem valor monetário, não transferíveis e não compráveis. Podem expirar em 90 dias. O saldo oficial é o do sistema; a pontuação do jogo enviada pelo aparelho não altera o saldo sem validação.</p>`;
  };

  const viewProfile = () => {
    const customer = Store.customer();
    const address = customer.address || {};
    const mine = myOrders();
    const spent = mine.reduce((sum, order) => sum + Number(order.total || 0), 0);
    return `<div class="app-greeting"><h2 id="app-profile-title">Seu perfil.</h2><p>Dados desta demonstração, salvos apenas neste navegador.</p></div>
      <article class="app-card">
        <div class="app-card__head"><h2>Conta</h2><span class="tag">demo</span></div>
        <div class="app-profile-row"><span>Nome</span><strong>${UI.escapeHTML(customer.name)}</strong></div>
        <div class="app-profile-row"><span>WhatsApp</span><strong>${UI.escapeHTML(customer.phone)}</strong></div>
        <div class="app-profile-row"><span>E-mail</span><strong>${UI.escapeHTML(customer.email || "não informado")}</strong></div>
        <div class="app-profile-row"><span>Pedidos</span><strong>${mine.length}</strong></div>
        <div class="app-profile-row"><span>Gasto acumulado</span><strong>${UI.money(spent)}</strong></div>
      </article>
      <article class="app-card">
        <div class="app-card__head"><h2>Endereço</h2></div>
        <p class="small">${UI.escapeHTML(address.street || "sem rua")}, ${UI.escapeHTML(address.number || "s/n")}${address.complement ? ` · ${UI.escapeHTML(address.complement)}` : ""}<br>${UI.escapeHTML(address.district || "")} · ${UI.escapeHTML(address.city || tenant.brand.city)}/${UI.escapeHTML(tenant.brand.state)}</p>
      </article>
      <article class="app-card">
        <div class="app-card__head"><h2>Comunicação</h2><span class="tag">LGPD</span></div>
        <label class="check"><input type="checkbox" data-consent="marketing" ${customer.consent.marketing ? "checked" : ""}> Receber promoções e novidades</label>
        <label class="check mt-2"><input type="checkbox" data-consent="whatsapp" ${customer.consent.whatsapp ? "checked" : ""}> Mensagens transacionais no WhatsApp</label>
        <label class="check mt-2"><input type="checkbox" data-consent="email" ${customer.consent.email ? "checked" : ""}> E-mail</label>
        <p class="app-rules mt-2">O consentimento é registrado com data. Mensagens promocionais respeitam o descadastramento e o limite de frequência.</p>
      </article>
      <article class="app-card">
        <div class="app-card__head"><h2>Seus dados</h2></div>
        <p class="small">Exporte os dados desta conta de demonstração ou recomece a vitrine do zero.</p>
        <div class="btn-row mt-2"><button class="btn btn--ghost btn--sm" type="button" data-export>Exportar JSON</button><button class="btn btn--ghost btn--sm" type="button" data-install>Instalar app</button><button class="btn btn--primary btn--sm" type="button" data-reset>Recomeçar demo</button></div>
      </article>
      <div class="btn-row">
        <a class="btn btn--dark btn--sm" href="site.html?tenant=${encodeURIComponent(tenant.slug)}">Abrir o site</a>
        <a class="btn btn--ghost btn--sm" href="${window.Zappa.dossierHref}">Ler o dossiê</a>
      </div>
      <p class="app-rules">Em produção, exclusão de conta e portabilidade teriam prazo, confirmação e registro de auditoria. Aqui, o botão recomeça a demonstração inteira.</p>`;
  };

  const render = () => {
    const customer = Store.customer();
    $$("[data-app-balance]").forEach((el) => (el.textContent = String(customer?.pasteis || 0)));
    const map = { home: viewHome, orders: viewOrders, club: viewClub, profile: viewProfile };
    $$("[data-view]").forEach((section) => {
      const view = section.dataset.view;
      const active = view === currentView;
      section.classList.toggle("hidden", !active);
      if (active) section.innerHTML = map[view]();
    });
    $$("[data-nav]").forEach((button) => {
      if (button.closest(".app-nav")) button.setAttribute("aria-current", button.dataset.nav === currentView ? "page" : "false");
    });
  };

  const bind = () => {
    document.addEventListener("click", async (event) => {
      const nav = event.target.closest("[data-nav]");
      if (nav) {
        event.preventDefault();
        currentView = nav.dataset.nav;
        render();
        $(".app-main").scrollTop = 0;
        return;
      }
      const add = event.target.closest("[data-add]");
      if (add) {
        const entry = Store.item(add.dataset.add);
        try {
          Store.addToCart(add.dataset.add, { qty: 1 });
          toast(`${entry.name} na comanda.`);
        } catch (error) {
          toast(error.message, "error");
        }
        return;
      }
      const reorderButton = event.target.closest("[data-reorder]");
      if (reorderButton) {
        const order = Store.orderById(reorderButton.dataset.reorder);
        if (order) reorder(order);
        return;
      }
      const redeem = event.target.closest("[data-redeem]");
      if (redeem) {
        const result = Store.redeemReward(redeem.dataset.redeem);
        if (!result.ok) toast(result.reason, "error");
        else toast(`${result.title}: cupom ${result.code} criado.`);
        return;
      }
      const claim = event.target.closest("[data-claim]");
      if (claim) {
        const result = Store.claimMission(claim.dataset.claim);
        if (!result.ok) toast(result.reason, "error");
        else toast(`Missão resgatada: +${result.pasteis || 0} Pastéis.`);
        return;
      }
      const copy = event.target.closest("[data-copy-coupon]");
      if (copy) {
        const ok = await UI.copyText(copy.dataset.copyCoupon);
        toast(ok ? "Cupom copiado." : "Não foi possível copiar.", ok ? "" : "error");
        return;
      }
      if (event.target.closest("[data-export]")) {
        const customer = Store.customer();
        const data = {
          customer,
          orders: myOrders(),
          ledger: Store.state.loyalty.ledger.filter((entry) => entry.customerId === customer.id)
        };
        UI.download(`zappa-meus-dados-${customer.id}.json`, JSON.stringify(data, null, 2), "application/json");
        toast("Dados exportados em JSON.");
        return;
      }
      if (event.target.closest("[data-reset]")) {
        const ok = await UI.confirmDialog({
          title: "Recomeçar demonstração",
          message: "Isso apaga pedidos, saldo, cupons e histórico deste navegador e recria os dados de exemplo.",
          confirmLabel: "Recomeçar",
          tone: "danger"
        });
        if (ok) {
          Store.resetDemo();
          toast("Demonstração recomeçada.");
          render();
        }
        return;
      }
      if (event.target.closest("[data-install]")) {
        if (installPrompt) {
          installPrompt.prompt();
          installPrompt = null;
        } else {
          toast("Use o menu do navegador > Instalar aplicativo.");
        }
      }
    });

    document.addEventListener("change", (event) => {
      const consent = event.target.closest("[data-consent]");
      if (consent) Store.toggleConsent(consent.dataset.consent);
    });
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    render();
    bind();
    Store.subscribe(() => render());
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      installPrompt = event;
    });
  });
})();
