/* Pastel do Zappa · shell compartilhado da vitrine.
   Carrega o tenant, aplica marca e tema, monta a barra de demonstração,
   registra o service worker e expõe utilidades. Sem backend: o JSON local
   é a primeira fonte; o repositório de dados é o fallback. */

(function () {
  "use strict";

  document.documentElement.classList.add("js");

  const params = new URLSearchParams(location.search);
  const slugPattern = /^[a-z0-9-]{1,48}$/;
  const requestedSlug = (() => {
    const raw = params.get("tenant");
    return raw && slugPattern.test(raw) ? raw : null;
  })();
  const isPreview = params.get("preview") === "1";
  const currentPage = location.pathname.split("/").pop() || "index.html";
  const chrome = document.body.dataset.chrome || "sales";
  const role = document.body.dataset.role || "";
  const inDemoFolder = location.pathname.includes("/demo/");
  const useOps = chrome === "ops";
  const publicBase = "assets/data/tenants";
  const remoteTenants = "https://raw.githubusercontent.com/killermk/pastel-do-zappa-demos/main/tenants";
  const dataVersion = String(Date.now());
  const dossierHref = inDemoFolder ? "../index.html" : "../site/index.html";
  const PUBLIC_KEYS = ["slug", "status", "vertical", "theme", "dataVersion", "brand", "seo", "operation", "menu", "coupons", "missions", "rewards", "game", "reviews", "demo"];
  const ID_PATTERN = /^[a-z0-9-]{1,40}$/;

  const validateTenantIds = (entry) => {
    const lists = [
      entry.menu?.categories,
      entry.menu?.items,
      entry.operation?.zones,
      entry.operation?.modes,
      entry.operation?.payments
    ];
    for (const list of lists) {
      for (const row of list || []) {
        if (row?.id && !ID_PATTERN.test(String(row.id))) {
          throw new Error("Identificador inválido no cliente.");
        }
      }
    }
  };

  const publicProjection = (entry) => {
    const copy = {};
    PUBLIC_KEYS.forEach((key) => {
      if (entry[key] !== undefined) copy[key] = JSON.parse(JSON.stringify(entry[key]));
    });
    if (copy.operation) {
      delete copy.operation.printer;
      delete copy.operation.kitchenDisplay;
    }
    (copy.menu?.items || []).forEach((item) => delete item.recipeId);
    return copy;
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const escapeHTML = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");

  const formatBRL = (value, digits = 2) =>
    new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    }).format(Number(value) || 0);

  const formatNumber = (value) =>
    new Intl.NumberFormat("pt-BR").format(Number(value) || 0);

  const timeLabel = (iso) => {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
    } catch (_error) {
      return "";
    }
  };

  const dateLabel = (iso) => {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(new Date(iso));
    } catch (_error) {
      return "";
    }
  };

  const relative = (iso) => {
    if (!iso) return "";
    const diff = Math.max(0, Date.now() - new Date(iso).getTime());
    const min = Math.floor(diff / 60000);
    if (min < 1) return "agora";
    if (min < 60) return `há ${min} min`;
    const hours = Math.floor(min / 60);
    if (hours < 24) return `há ${hours} h`;
    return `há ${Math.floor(hours / 24)} d`;
  };

  const fetchJSON = async (url, timeout = 6000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  };

  const loadIndex = async () => {
    const [local, remote] = await Promise.allSettled([
      fetchJSON(`${publicBase}/index.json?v=${dataVersion}`),
      fetchJSON(`${remoteTenants}/index.json?v=${dataVersion}`)
    ]);
    const localList = local.status === "fulfilled" && Array.isArray(local.value) ? local.value : [];
    const remoteList = remote.status === "fulfilled" && Array.isArray(remote.value) ? remote.value : [];
    if (!localList.length && !remoteList.length) throw new Error("Índice indisponível");
    if (remoteList.length) return remoteList;
    return localList;
  };

  const loadTenant = async (slug) => {
    if (!slugPattern.test(String(slug || ""))) throw new Error("Slug inválido");
    if (isPreview) {
      let draft = null;
      try {
        draft = localStorage.getItem(`zappa:draft:${slug}`);
      } catch (_error) {
        draft = null;
      }
      if (draft) {
        try {
          const parsed = JSON.parse(draft);
          validateTenantIds(parsed);
          return useOps ? parsed : publicProjection(parsed);
        } catch (_error) {
          /* segue para o JSON publicado */
        }
      }
    }
    const [local, remote] = await Promise.allSettled([
      fetchJSON(`${publicBase}/${encodeURIComponent(slug)}.json?v=${dataVersion}`),
      fetchJSON(`${remoteTenants}/${encodeURIComponent(slug)}.json?v=${dataVersion}`)
    ]);
    const localTenant = local.status === "fulfilled" ? local.value : null;
    const remoteTenant = remote.status === "fulfilled" ? remote.value : null;
    if (!localTenant && !remoteTenant) throw new Error("Cliente indisponível");
    const chosen = !localTenant
      ? remoteTenant
      : !remoteTenant
      ? localTenant
      : Number(remoteTenant.dataVersion || 0) > Number(localTenant.dataVersion || 0)
      ? remoteTenant
      : localTenant;
    if (!isPreview && !useOps && chosen.status === "draft") throw new Error("Cliente não publicado");
    validateTenantIds(chosen);
    return publicProjection(chosen);
  };

  const STATUS = {
    recebido: "Recebido",
    aguardando_pagamento: "Aguardando Pix",
    confirmado: "Confirmado",
    producao: "Na chapa",
    pronto: "Pronto",
    entrega: "Saiu para entrega",
    entregue: "Entregue",
    retirado: "Retirado",
    servido: "Servido na mesa",
    cancelado: "Cancelado",
    pendente: "Pendente",
    pago: "Pago",
    a_receber: "A receber",
    recusado: "Recusado",
    reembolsado: "Reembolsado",
    reembolso_pendente: "Reembolso pendente",
    aberto: "Aberto",
    atribuida: "Atribuída",
    em_rota: "Em rota",
    falhou: "Falhou",
    ativa: "Ativa",
    pausada: "Pausada",
    concluida: "Concluída",
    online: "Online",
    offline: "Offline"
  };

  const statusLabel = (value) => STATUS[value] || String(value || "");

  const DAY_LABELS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

  const hoursStatus = (tenant) => {
    const op = tenant.operation || {};
    const now = new Date();
    const day = now.getDay();
    const entry = (op.hours || []).find((item) => Number(item.day) === day);
    const minutes = now.getHours() * 60 + now.getMinutes();
    const toMin = (text) => {
      if (!text) return null;
      const [h, m] = String(text).split(":").map(Number);
      return h * 60 + (m || 0);
    };
    const open = entry ? toMin(entry.open) : null;
    const close = entry ? toMin(entry.close) : null;
    let isOpen = open !== null && close !== null && minutes >= open && minutes <= close;
    let next = "";
    if (open !== null && close !== null && minutes < open) next = `abre hoje às ${entry.open}`;
    else if (open !== null && close !== null && minutes > close) {
      const tomorrow = (op.hours || []).find((item) => Number(item.day) === (day + 1) % 7);
      next = tomorrow?.open ? `abre amanhã às ${tomorrow.open}` : "fecha hoje";
    } else if (open === null) {
      const tomorrow = (op.hours || []).find((item) => Number(item.day) === (day + 1) % 7);
      next = tomorrow?.open ? `abre amanhã às ${tomorrow.open}` : "fechado";
    }
    if (op.demoOpen === false) isOpen = false;
    return {
      isOpen,
      label: isOpen ? "Aberto agora" : "Fechado agora",
      detail: isOpen ? (entry?.close ? `até ${entry.close}` : "") : next,
      today: entry || null
    };
  };

  const applyTenant = (tenant) => {
    document.documentElement.dataset.theme = tenant.theme || "fogo";
    document.documentElement.style.setProperty("--accent", tenant.brand?.accent || "#d63b26");
    document.documentElement.style.setProperty("--accent-2", tenant.brand?.accent2 || "#e3a12a");
    const baseTitle = document.body.dataset.title || tenant.seo?.title || `${tenant.brand?.name || "Pastel do Zappa"} · vitrine`;
    const article = tenant.brand?.article || "do";
    document.title = String(baseTitle)
      .replaceAll("Pastel do Zappa", tenant.brand?.name || "Pastel do Zappa")
      .replaceAll("Corrida do Zappa", `Corrida ${article} ${tenant.brand?.short || "Zappa"}`)
      .replaceAll("Clube do Zappa", `Clube ${article} ${tenant.brand?.short || "Zappa"}`);
    const description = tenant.seo?.description;
    if (description) {
      let meta = document.querySelector('meta[name="description"]');
      if (!meta) {
        meta = document.createElement("meta");
        meta.name = "description";
        document.head.appendChild(meta);
      }
      meta.content = description;
    }
    $$("[data-brand-name]").forEach((el) => (el.textContent = tenant.brand?.name || "Pastel do Zappa"));
    $$("[data-brand-article]").forEach((el) => (el.textContent = article));
    $$("[data-brand-club-prefix]").forEach((el) => (el.textContent = `Clube ${article}`));
    $$("[data-brand-race-prefix]").forEach((el) => (el.textContent = `Corrida ${article}`));
    $$(".shop-logo").forEach((el) => el.setAttribute("aria-label", `${tenant.brand?.name || "Pastel do Zappa"}, início`));
    $$("canvas[data-canvas]").forEach(
      (el) => el.setAttribute("aria-label", `Jogo Corrida ${article} ${tenant.brand?.short || "Zappa"}. Use espaço ou toque para pular.`)
    );
    $$("[data-brand-short]").forEach((el) => (el.textContent = tenant.brand?.short || "Zappa"));
    $$("[data-brand-descriptor]").forEach((el) => (el.textContent = tenant.brand?.descriptor || ""));
    $$("[data-brand-tagline]").forEach((el) => (el.textContent = tenant.brand?.tagline || ""));
    $$("[data-brand-subtagline]").forEach((el) => (el.textContent = tenant.brand?.subtagline || ""));
    const brandMarkSvg = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5.5 5h13L7.5 19h12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" stroke-linejoin="miter"/><circle cx="19.6" cy="5.4" r="1.4" fill="currentColor"/></svg>';
    $$("[data-brand-mark]").forEach((el) => {
      if (tenant.slug === "zappa" || tenant.brand?.mark === "Z") {
        el.classList.add("brand-mark-svg");
        el.innerHTML = brandMarkSvg;
      } else {
        el.textContent = tenant.brand?.mark || "Z";
      }
    });
    $$("[data-brand-address]").forEach(
      (el) => (el.textContent = `${tenant.brand?.address || ""} · ${tenant.brand?.district || ""} · ${tenant.brand?.city || ""}/${tenant.brand?.state || ""}`)
    );
    $$("[data-brand-place]").forEach(
      (el) => (el.textContent = `${tenant.brand?.city || ""} · ${tenant.brand?.district || ""}`)
    );
    $$("[data-brand-district]").forEach((el) => (el.textContent = tenant.brand?.district || ""));
    $$("[data-brand-maps]").forEach((el) => {
      const query = encodeURIComponent(`${tenant.brand?.name || "A casa"} ${tenant.brand?.city || ""}`);
      el.setAttribute("href", tenant.brand?.mapsUrl || `https://www.google.com/maps/search/?api=1&query=${query}`);
    });
    $$("[data-brand-phone]").forEach((el) => {
      el.textContent = tenant.brand?.phone || "";
      const digits = String(tenant.brand?.phone || "").replace(/\D/g, "");
      if (el.tagName === "A") {
        if (digits) {
          el.setAttribute("href", `tel:+${digits}`);
          el.hidden = false;
        } else {
          el.removeAttribute("href");
          el.hidden = true;
        }
      }
    });
    const instagram = String(tenant.brand?.instagram || "")
      .replace(/^@/, "")
      .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
      .replace(/\/+$/, "");
    $$("[data-brand-instagram]").forEach((el) => {
      el.textContent = tenant.brand?.instagram || "";
      if (el.tagName === "A") {
        if (instagram) {
          el.setAttribute("href", `https://instagram.com/${instagram}`);
          el.hidden = false;
        } else {
          el.removeAttribute("href");
          el.hidden = true;
        }
      }
    });
    $$("[data-brand-rating-block]").forEach((el) => {
      el.hidden = !Number(tenant.brand?.reviews || 0);
    });
    $$("[data-brand-rating]").forEach((el) => (el.textContent = String(tenant.brand?.rating || "4,8").replace(".", ",")));
    $$("[data-brand-reviews]").forEach((el) => (el.textContent = formatNumber(tenant.brand?.reviews || 0)));
    $$("[data-year]").forEach((el) => (el.textContent = String(new Date().getFullYear())));
    if (tenant.slug !== "zappa" && currentPage !== "index.html") {
      $$('a[href*="tenant=zappa"]').forEach((link) => {
        const raw = link.getAttribute("href") || "";
        const [base, hash] = raw.split("#");
        let next = base.replaceAll("tenant=zappa", `tenant=${encodeURIComponent(tenant.slug)}`);
        if (isPreview && !next.includes("preview=1")) next += `${next.includes("?") ? "&" : "?"}preview=1`;
        link.setAttribute("href", next + (hash ? `#${hash}` : ""));
      });
    }
    const status = hoursStatus(tenant);
    $$("[data-open-label]").forEach((el) => (el.textContent = status.label));
    $$("[data-open-detail]").forEach((el) => (el.textContent = status.detail));
    $$("[data-open-state]").forEach((el) => el.classList.toggle("is-closed", !status.isOpen));
  };

  const roleLabel = (value) =>
    ({
      cozinha: "Cozinha",
      atendimento: "Atendimento",
      gestao: "Gestão",
      diretoria: "Diretoria",
      entregador: "Entregador",
      cliente: "Cliente"
    }[value] || value);

  const linkTo = (page, label, tenant) =>
    `<a class="demo-bar__link" href="${page}?tenant=${encodeURIComponent(tenant.slug)}${
      isPreview ? "&preview=1" : ""
    }"${page === currentPage ? ' aria-current="page"' : ""}>${label}</a>`;

  const buildBar = (tenant, kind) => {
    if ($(".demo-bar")) return;
    const bar = document.createElement("header");
    bar.className = `demo-bar${kind === "ops" ? " demo-bar--ops" : ""}`;
    bar.setAttribute("aria-label", kind === "ops" ? "Operação da pastelaria" : "Mesa de apresentação");
    const salesLinks = [
      ["index.html", "Apresentação"],
      ["site.html", "Site"],
      ["app.html", "App"],
      ["corrida.html", "Jogo"],
      ["cozinha.html", "Cozinha"],
      ["painel.html", "Painel"],
      ["financeiro.html", "Financeiro"],
      ["studio.html", "Studio"]
    ];
    const opsLinks = [
      ["painel.html", "Painel"],
      ["cozinha.html", "Cozinha"],
      ["atendimento.html", "Atendimento"],
      ["entregas.html", "Entregas"],
      ["estoque.html", "Estoque"],
      ["financeiro.html", "Financeiro"],
      ["fidelidade.html", "Clube"],
      ["bi.html", "BI"],
      ["console.html", "Console"]
    ];
    const links = kind === "ops" ? opsLinks : salesLinks;
    const label = kind === "ops" ? "Operação" : "Mesa de apresentação";
    bar.innerHTML = `<div class="container demo-bar__inner">
      <a class="demo-bar__brand" href="${kind === "ops" ? "painel.html" : "index.html"}?tenant=${encodeURIComponent(
      tenant.slug
    )}">${escapeHTML(label)}<small>${escapeHTML(tenant.brand?.short || "Zappa")} · demonstração</small></a>
      <span class="demo-bar__client">${escapeHTML(tenant.brand?.name || "")}</span>
      <nav class="demo-bar__links" aria-label="Módulos">${links.map(([page, text]) => linkTo(page, text, tenant)).join("")}</nav>
      <details class="demo-bar__more">
        <summary>Módulos</summary>
        <div class="demo-bar__more-list">${links.map(([page, text]) => linkTo(page, text, tenant)).join("")}</div>
      </details>
      <span class="demo-bar__demo">Demo</span>
      ${role ? `<span class="demo-bar__role">${escapeHTML(roleLabel(role))}</span>` : ""}
      <button class="demo-bar__back" type="button" id="reset-demo">Recomeçar</button>
      <a class="demo-bar__back" href="${dossierHref}">Dossiê</a>
    </div>`;
    const slot = $(".demo-bar-slot");
    if (slot) slot.replaceWith(bar);
    else document.body.prepend(bar);
    const skipLink = $(".skip-link");
    if (skipLink) bar.prepend(skipLink);
    $("#reset-demo")?.addEventListener("click", async () => {
      const ok = window.ZappaUI?.confirmDialog
        ? await window.ZappaUI.confirmDialog({
            title: "Recomeçar a demonstração",
            message: "Isso apaga pedidos, saldo, cupons, configurações, rascunhos do Studio e o token deste navegador.",
            detail: "A página será recarregada com os dados de exemplo.",
            confirmLabel: "Apagar e recomeçar",
            cancelLabel: "Cancelar",
            tone: "danger"
          })
        : true;
      if (!ok) return;
      try {
        Object.keys(localStorage)
          .filter((key) => key.startsWith("zappa:"))
          .forEach((key) => localStorage.removeItem(key));
        localStorage.setItem(`zappa:reset:v9:${tenant?.slug || "zappa"}`, String(Date.now()));
        localStorage.removeItem("zappa:studio:token");
        sessionStorage.removeItem("zappa:studio:token");
      } catch (_error) {
        /* ignore */
      }
      location.reload();
    });
  };

  const renderChrome = (tenant) => {
    if (chrome === "public") {
      $(".demo-bar-slot")?.remove();
      return;
    }
    buildBar(tenant, chrome === "ops" ? "ops" : "sales");
  };

  let toastTimer;
  const toast = (message, tone = "") => {
    let element = $(".toast");
    if (!element) {
      element = document.createElement("div");
      element.className = "toast";
      element.setAttribute("role", "status");
      element.setAttribute("aria-live", "polite");
      document.body.appendChild(element);
    }
    element.className = `toast${tone === "error" ? " toast--error" : ""}`;
    element.textContent = message;
    requestAnimationFrame(() => element.classList.add("is-visible"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("is-visible"), 3600);
  };

  const reveal = () => {
    const items = $$("[data-reveal]");
    if (!("IntersectionObserver" in window) || !items.length) {
      items.forEach((item) => item.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.05 }
    );
    items.forEach((item) => observer.observe(item));
  };

  const showAll = () => document.documentElement.classList.remove("js");
  window.addEventListener("error", showAll);
  window.addEventListener("unhandledrejection", showAll);

  const renderMissingTenant = (slug) => {
    document.title = "Cliente indisponível · Pastel do Zappa";
    document.body.innerHTML = `<main class="container section" style="min-height:70vh;display:grid;align-content:center;gap:1rem">
      <p class="eyebrow">Cliente indisponível</p>
      <h1>Este cliente não está publicado.</h1>
      <p class="lede">O link <strong>${escapeHTML(slug)}</strong> não corresponde a um cliente publicado agora. Volte à apresentação para escolher outro cliente.</p>
      <div class="btn-row"><a class="btn btn--primary" href="index.html">Voltar à apresentação</a><a class="btn btn--ghost" href="site.html">Abrir o site padrão</a></div>
    </main>`;
  };

  const ready = (async () => {
    const rawTenant = params.get("tenant");
    if (rawTenant && !slugPattern.test(rawTenant)) {
      renderMissingTenant(rawTenant);
      throw new Error("Cliente indisponível");
    }
    const tenants = await loadIndex();
    const published = tenants.filter((item) => item.status !== "draft" || isPreview);
    const fallback = published[0] || tenants[0];
    const allowDraft = isPreview || useOps;
    if (requestedSlug && !allowDraft && !published.some((item) => item.slug === requestedSlug)) {
      renderMissingTenant(requestedSlug);
      throw new Error("Cliente indisponível");
    }
    const requested = requestedSlug && (allowDraft || published.some((item) => item.slug === requestedSlug));
    const slug = requested ? requestedSlug : fallback?.slug;
    let tenant;
    try {
      tenant = await loadTenant(slug);
    } catch (error) {
      if (requestedSlug) {
        renderMissingTenant(requestedSlug);
        throw error;
      }
      tenant = await loadTenant(fallback.slug);
    }
    applyTenant(tenant);
    renderChrome(tenant);
    $$("[data-dossier-link]").forEach((link) => (link.href = dossierHref));
    reveal();
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      const scope = location.pathname.replace(/[^/]*$/, "");
      navigator.serviceWorker.register(`${scope}sw.js`).catch(() => {
        /* demonstração funciona sem cache offline */
      });
    }
    return { tenant, tenants, isPreview };
  })();

  let scrollEnhanceTimer;
  const enhanceScrollers = () => {
    $$(".table-wrap, .chart-scroll, .waterfall, .kds-allday").forEach((el) => {
      const scrollable = el.scrollWidth > el.clientWidth + 2;
      if (scrollable) {
        if (el.tabIndex !== 0) el.tabIndex = 0;
        if (!el.hasAttribute("role")) el.setAttribute("role", "region");
        if (!el.hasAttribute("aria-label")) el.setAttribute("aria-label", "Conteúdo com rolagem horizontal");
      } else if (el.getAttribute("tabindex") === "0") {
        el.removeAttribute("tabindex");
        if (el.getAttribute("role") === "region") el.removeAttribute("role");
        if (el.getAttribute("aria-label") === "Conteúdo com rolagem horizontal") el.removeAttribute("aria-label");
      }
    });
  };
  const scheduleScrollers = () => {
    clearTimeout(scrollEnhanceTimer);
    scrollEnhanceTimer = setTimeout(enhanceScrollers, 180);
  };

  document.addEventListener("keydown", (event) => {
    const tab = event.target.closest?.('[role="tab"]');
    if (!tab) return;
    const list = tab.closest('[role="tablist"]');
    if (!list) return;
    const tabs = Array.from(list.querySelectorAll('[role="tab"]'));
    const index = tabs.indexOf(tab);
    if (index < 0) return;
    let next = null;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    if (next === null) return;
    event.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  });

  window.Zappa = {
    ready,
    tenant: null,
    tenants: [],
    isPreview,
    surface: useOps ? "ops" : "public",
    params,
    toast,
    formatBRL,
    formatNumber,
    escapeHTML,
    timeLabel,
    dateLabel,
    relative,
    statusLabel,
    hoursStatus,
    roleLabel,
    dossierHref,
    currentPage,
    $,
    $$
  };

  ready
    .then((result) => {
      window.Zappa.tenant = result.tenant;
      window.Zappa.tenants = result.tenants;
      document.dispatchEvent(new CustomEvent("zappa:ready", { detail: result }));
      scheduleScrollers();
      new MutationObserver(scheduleScrollers).observe(document.body, { childList: true, subtree: true });
      window.addEventListener("resize", scheduleScrollers, { passive: true });
    })
    .catch((error) => {
      console.error(error);
      showAll();
      toast("Não foi possível carregar a demonstração.", "error");
    });
})();
