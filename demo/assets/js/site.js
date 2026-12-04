/* Site do cliente · cardápio, carrinho, checkout e confirmação. */

(function () {
  "use strict";

  const { ready, params, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  let tenant = null;
  let activeCategory = "all";
  let search = "";
  const quickFilters = new Set();
  let menuSort = "casa";
  let showSoldOut = true;
  let drawer = null;
  let checkoutCustomer = { name: "", phone: "" };
  let idempotencyKey = null;
  let lastConfirmSignature = "";
  let layerTrigger = null;

  const $ = UI.$;
  const $$ = UI.$$;

  const categoryName = (id) => Store.categories().find((entry) => entry.id === id)?.name || "Cardápio";
  const lastOrderKey = () => `zappa:${tenant?.slug || "zappa"}:last-order`;

  const normalizeText = (value) =>
    String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();

  const SEARCH_STOPWORDS = new Set(["a", "o", "as", "os", "um", "uma", "de", "da", "do", "das", "dos", "com", "e", "em", "na", "no", "para", "pra", "por", "que", "quero", "queria", "algo", "me", "comida", "comer", "fome", "vermelha"]);
  const SEARCH_SYNONYMS = {
    queijo: ["mussarela", "mucarela"],
    carne: ["bovina", "zappa"],
    zapa: ["zappa"],
    frango: ["catupiry", "desfiado"],
    camarao: ["camarao", "crustaceo"],
    doce: ["sobremesa", "goiabada", "banana", "romeu"],
    sobremesa: ["doce"],
    suco: ["laranjada"],
    bebida: ["suco", "laranjada", "refrigerante", "agua", "caldo"],
    combo: ["familia", "garagem", "dividir"],
    porcao: ["porcoes", "batata", "mandioca"],
    apimentado: ["picante", "calabresa"]
  };

  const levenshtein = (a, b) => {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
      const current = [i];
      for (let j = 1; j <= b.length; j += 1) {
        current[j] = Math.min(
          current[j - 1] + 1,
          previous[j] + 1,
          previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
        );
      }
      previous = current;
    }
    return previous[b.length];
  };

  const parseSearch = (raw) => {
    const normalized = normalizeText(raw);
    const maxPrepMatch = normalized.match(/(?:ate|menos de|abaixo de)?\s*(\d+)\s*(?:min|minutos)/);
    const withoutPrep = normalized.replace(/(?:ate|menos de|abaixo de)?\s*\d+\s*(?:min|minutos)/g, " ");
    const maxPriceMatch = withoutPrep.match(/(?:ate|menos de|abaixo de)\s*r?\$?\s*(\d+(?:[.,]\d+)?)/);
    const veggie = /\b(sem carne(?: vermelha)?|vegetariano|veggie)\b/.test(normalized);
    const groups = [];
    const words = normalized
      .replace(/(?:ate|menos de|abaixo de)\s*r?\$?\s*\d+(?:[.,]\d+)?/g, " ")
      .replace(/(?:ate|menos de|abaixo de)?\s*\d+\s*(?:min|minutos)/g, " ")
      .replace(/\b(sem carne(?: vermelha)?|vegetariano|veggie)\b/g, " ")
      .replace(/r\$|\breais\b|\bmin\b|\bminutos\b/g, " ")
      .split(/\s+/)
      .filter((word) => word && !SEARCH_STOPWORDS.has(word) && !/^\d+$/.test(word));
    words.forEach((word) => {
      const synonyms = Object.hasOwn(SEARCH_SYNONYMS, word) ? SEARCH_SYNONYMS[word] : [];
      const variants = [word, ...synonyms];
      groups.push([...new Set(variants.map(normalizeText).filter(Boolean))]);
    });
    return {
      raw,
      normalized,
      groups,
      veggie,
      maxPrice: maxPriceMatch ? Number(maxPriceMatch[1].replace(",", ".")) : null,
      maxPrep: maxPrepMatch ? Number(maxPrepMatch[1]) : null,
      terms: [...new Set(groups.flat())]
    };
  };

  const fieldScore = (text, term) => {
    const haystack = normalizeText(text);
    if (!haystack) return 0;
    if (haystack === term) return 40;
    if (haystack.startsWith(term)) return 28;
    if (new RegExp(`(^|\\s)${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(haystack)) return 20;
    if (haystack.includes(term)) return 12;
    if (term.length < 5) return 0;
    const tolerance = term.length >= 8 ? 2 : 1;
    return haystack.split(/\s+/).some((word) => levenshtein(word, term) <= tolerance) ? 7 : 0;
  };

  const scoreEntry = (entry, groups) => {
    if (!groups.length) return 0;
    const components = (entry.components || [])
      .map((component) => Store.item(component.itemId)?.name || "")
      .join(" ");
    const fields = [
      [entry.name, 2.4],
      [(entry.tags || []).join(" "), 1.8],
      [entry.category, 1.4],
      [entry.desc, 1],
      [components, 1.5]
    ];
    let total = 0;
    for (const group of groups) {
      let best = 0;
      for (const [text, weight] of fields) {
        for (const term of group) best = Math.max(best, fieldScore(text, term) * weight);
      }
      if (!best) return 0;
      total += best;
    }
    return total;
  };

  const highlightText = (text, terms) => {
    if (!terms.length) return UI.escapeHTML(text);
    return String(text)
      .split(/(\s+)/)
      .map((part) => {
        const normalized = normalizeText(part).replace(/[^a-z0-9]/g, "");
        if (!normalized) return UI.escapeHTML(part);
        const matched = terms.some((term) => {
          if (normalized === term || normalized.startsWith(term)) return true;
          if (term.length >= 4 && levenshtein(normalized, term) <= (term.length >= 7 ? 1 : 1)) return true;
          return false;
        });
        return matched ? `<mark class="menu-mark">${UI.escapeHTML(part)}</mark>` : UI.escapeHTML(part);
      })
      .join("");
  };

  const visibleLayer = () => $(".site-layer:not([hidden])");

  const layerFocusables = (layer) =>
    $$('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', layer)
      .filter((element) => element.offsetParent !== null && !element.hidden);

  const closeSiteLayer = (id, restoreFocus = true) => {
    const layer = id ? document.getElementById(id) : visibleLayer();
    if (!layer || layer.hidden) return;
    layer.classList.remove("is-open");
    layer.setAttribute("aria-hidden", "true");
    setTimeout(() => {
      if (!layer.classList.contains("is-open")) layer.hidden = true;
    }, 190);
    const remaining = $$(".site-layer").filter((element) => element !== layer && !element.hidden);
    if (!remaining.length) {
      document.body.classList.remove("layer-open");
      $$("body > header, body > main, body > footer, body > .mobile-cart").forEach((element) => element.removeAttribute("inert"));
    }
    if (location.hash && ["#cardapio", "#combos", "#acasa", "#clube"].includes(location.hash)) {
      history.replaceState(null, "", `${location.pathname}${location.search}`);
    }
    if (restoreFocus) {
      const target = layerTrigger && document.contains(layerTrigger) && layerTrigger.offsetParent ? layerTrigger : $("[data-menu-toggle]") || $(".shop-logo");
      target?.focus();
      layerTrigger = null;
    }
  };

  const openSiteLayer = (id, trigger) => {
    const layer = document.getElementById(id);
    if (!layer) return;
    $$(".site-layer").forEach((other) => {
      if (other !== layer && !other.hidden) closeSiteLayer(other.id, false);
    });
    layerTrigger = trigger || document.activeElement;
    layer.hidden = false;
    layer.setAttribute("aria-hidden", "false");
    document.body.classList.add("layer-open");
    $$("body > header, body > main, body > footer, body > .mobile-cart").forEach((element) => element.setAttribute("inert", ""));
    requestAnimationFrame(() => {
      layer.classList.add("is-open");
      const panel = layer.querySelector('[role="dialog"]');
      panel?.focus({ preventScroll: true });
    });
    if (id === "acasa") {
      setTimeout(() => {
        const map = $("[data-house-map]");
        if (map && window.ZappaMap) {
          window.ZappaMap.house(map, { brand: tenant.brand, zones: Store.state.settings.zones });
        }
      }, 180);
    }
  };

  const openMenu = (category = activeCategory, trigger) => {
    if (category) activeCategory = category;
    renderCategories();
    renderMenu();
    openSiteLayer("cardapio", trigger);
    setTimeout(() => {
      const scroll = $("[data-menu-scroll]");
      if (scroll) scroll.scrollTop = 0;
    }, 60);
  };

  const bindLayerEvents = () => {
    $$("[data-layer-close]").forEach((button) =>
      button.addEventListener("click", () => closeSiteLayer(button.closest(".site-layer")?.id, true))
    );
    $$(".site-layer").forEach((layer) => {
      layer.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeSiteLayer(layer.id, true);
          return;
        }
        if (event.key !== "Tab") return;
        const focusable = layerFocusables(layer);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!layer.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      });
    });
    const closeMobileNav = () => {
      $(".shop-nav")?.classList.remove("is-open");
      $("[data-menu-toggle]")?.setAttribute("aria-expanded", "false");
    };
    $$("[data-open-menu]").forEach((button) =>
      button.addEventListener("click", () => {
        closeMobileNav();
        openMenu(button.hasAttribute("data-menu-combos") ? "combos" : "all", button);
      })
    );
    $$("[data-open-house]").forEach((button) =>
      button.addEventListener("click", () => {
        closeMobileNav();
        openSiteLayer("acasa", button);
      })
    );
    $$("[data-open-club]").forEach((button) =>
      button.addEventListener("click", () => {
        closeMobileNav();
        openSiteLayer("clube", button);
      })
    );
    document.addEventListener("keydown", (event) => {
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
      if (event.key === "/" && !typing && !visibleLayer()) {
        event.preventDefault();
        openMenu(activeCategory);
        setTimeout(() => $("[data-search]")?.focus({ preventScroll: true }), 220);
      }
    });
    const openFromHash = () => {
      const hash = location.hash.replace("#", "");
      if (hash === "cardapio") openMenu("all");
      else if (hash === "combos") openMenu("combos");
      else if (hash === "acasa") openSiteLayer("acasa");
      else if (hash === "clube") openSiteLayer("clube");
    };
    window.addEventListener("hashchange", openFromHash);
    openFromHash();
  };

  const updateCounts = () => {
    const count = Store.cartCount();
    $$("[data-cart-count]").forEach((el) => (el.textContent = String(count)));
    $$(".mobile-cart").forEach((el) => (el.style.display = count > 0 ? "flex" : "none"));
    const customer = Store.customer();
    $$("[data-club-pasteis]").forEach((el) => (el.textContent = `${customer?.pasteis || 0} Pastéis`));
    renderMenuCart();
  };

  const updateStatus = () => {
    const state = Store.state;
    const open = state.settings.open && !state.settings.paused;
    const real = Store.hoursStatus();
    const cutoff = state.settings.acceptUntil ? ` · último pedido às ${state.settings.acceptUntil}` : "";
    const label = open ? (real.isOpen ? "Aberto agora" : "Aberto para demonstração") : "Fechado agora";
    const detail = open ? (real.isOpen ? `${real.detail}${cutoff}` : `fora do horário real · ${real.detail}${cutoff}`) : state.settings.paused ? "pedidos pausados" : "volte mais tarde";
    $$("[data-open-label]").forEach((el) => (el.textContent = label));
    $$("[data-open-detail]").forEach((el) => (el.textContent = detail));
    const banner = $("[data-closed-banner]");
    if (banner) {
      if (state.settings.paused) {
        banner.hidden = false;
        banner.classList.remove("hidden");
        banner.textContent = `Pedidos pausados pela operação${state.settings.pauseReason ? `: ${state.settings.pauseReason}` : "."} Você pode montar a comanda, mas não finalizar agora.`;
      } else if (!state.settings.open) {
        banner.hidden = false;
        banner.classList.remove("hidden");
        banner.textContent = "A casa está fechada para novos pedidos agora. O cardápio continua disponível para consulta.";
      } else {
        banner.classList.add("hidden");
      }
    }
  };

  const renderCategories = () => {
    const holder = $("[data-categories]");
    if (!holder) return;
    const all = Store.menu();
    const categories = [{ id: "all", name: "Tudo" }, ...Store.categories()];
    holder.innerHTML = categories
      .map((entry, index) => {
        const count = entry.id === "all" ? all.length : all.filter((item) => item.category === entry.id).length;
        return `<button class="category-tab" type="button" role="tab" aria-selected="${entry.id === activeCategory}" data-cat="${entry.id}">
          <span class="category-tab__num">${String(index).padStart(2, "0")}</span>
          <span>${UI.escapeHTML(entry.name)}</span>
          <span class="category-tab__count">${count}</span>
        </button>`;
      })
      .join("");
    holder.querySelectorAll("[data-cat]").forEach((button) =>
      button.addEventListener("click", () => {
        activeCategory = button.dataset.cat;
        renderCategories();
        renderMenu();
        holder.querySelector(`[data-cat="${activeCategory}"]`)?.focus({ preventScroll: true });
      })
    );
  };

  const signatureCard = (entry, index) => {
    if (!entry) return "";
    return `<button class="signature-card" type="button" data-open-item="${entry.id}" aria-label="Montar ${UI.escapeHTML(entry.name)}">
      <img src="${UI.escapeHTML(entry.image)}" alt="${UI.escapeHTML(entry.name)}" width="1200" height="900">
      <span class="signature-card__body">
        <span class="tag tag--mustard">${entry.badge ? UI.escapeHTML(entry.badge) : "da casa"}</span>
        <span class="signature-card__title">${UI.escapeHTML(entry.name)}</span>
        <span class="signature-card__desc">${UI.escapeHTML(entry.desc)}</span>
        <span class="signature-card__price">${UI.money(entry.price)} · ${entry.prepMin || 8} min na chapa</span>
      </span>
    </button>`;
  };

  const renderSignature = () => {
    const holder = $("[data-signature]");
    if (!holder) return;
    const featured = Store.menu().filter((entry) => entry.featured && entry.image).slice(0, 3);
    holder.innerHTML = featured.map(signatureCard).join("");
    holder.querySelectorAll("[data-open-item]").forEach((button) =>
      button.addEventListener("click", () => openItem(button.dataset.openItem))
    );
  };

  const renderTicker = () => {
    const track = $("[data-brand-ticker]");
    if (!track) return;
    const names = Store.menu()
      .filter((entry) => entry.available)
      .slice(0, 9)
      .map((entry) => entry.name);
    if (!names.length) return;
    const line = names.map((name) => `<span>${UI.escapeHTML(name)}</span>`).join("");
    track.innerHTML = line + line;
  };

  const menuRow = (entry, index, terms = []) => {
    const price = Number(entry.price);
    const tags = (entry.tags || []).slice(0, 2).map((tag) => UI.escapeHTML(tag)).join(" / ");
    return `<article class="menu-row${entry.available ? "" : " is-unavailable"}" data-dish="${entry.id}">
      <span class="menu-row__num">${String(index + 1).padStart(2, "0")}</span>
      <div class="menu-row__body">
        <h3>${highlightText(entry.name, terms)}</h3>
        <p>${highlightText(entry.desc, terms)}</p>
        <div class="menu-row__meta"><span>${entry.prepMin || 8} min</span>${tags ? `<span>${tags}</span>` : ""}${entry.allergens?.length ? `<span>alergênicos: ${UI.escapeHTML(entry.allergens.join(", "))}</span>` : ""}</div>
      </div>
      <span class="menu-row__price">${UI.money(price)}${entry.compareAt ? `<small>${UI.money(entry.compareAt)}</small>` : ""}</span>
      ${entry.available ? `<button class="menu-row__add" type="button" data-add="${entry.id}">Adicionar</button>` : `<span class="tag tag--danger">esgotado</span>`}
    </article>`;
  };

  const comboCard = (entry, terms = []) => {
    const parts = (entry.components || [])
      .map((component) => {
        const item = Store.item(component.itemId);
        return item ? `${component.qty}× ${item.name}` : "";
      })
      .filter(Boolean)
      .join(" + ");
    return `<article class="combo-card">
      <div class="combo-card__photo"><img src="${UI.escapeHTML(entry.image || "assets/img/galeria-2.webp")}" alt="${UI.escapeHTML(entry.name)}" width="1200" height="900"><span class="stamp">combo</span></div>
      <div class="combo-card__body">
        <span class="eyebrow">${UI.escapeHTML(entry.badge || "combo da casa")}</span>
        <h3>${highlightText(entry.name, terms)}</h3>
        <p>${UI.escapeHTML(entry.desc)}</p>
        <p class="small mono muted mt-1">${UI.escapeHTML(parts)}</p>
        <div class="dish__foot">
          <span class="dish__price">${UI.money(entry.price)}${entry.compareAt ? `<small>${UI.money(entry.compareAt)}</small>` : ""}</span>
          <button class="dish__add" type="button" data-add="${entry.id}">Montar combo +</button>
        </div>
      </div>
    </article>`;
  };

  const bindAdds = (root) => {
    root.querySelectorAll("[data-add]").forEach((button) =>
      button.addEventListener("click", () => openItem(button.dataset.add))
    );
  };

  const sortMenu = (list) => {
    const copy = list.slice();
    if (menuSort === "preco") copy.sort((a, b) => Number(a.price) - Number(b.price));
    else if (menuSort === "tempo") copy.sort((a, b) => Number(a.prepMin || 8) - Number(b.prepMin || 8));
    else if (menuSort === "nome") copy.sort((a, b) => String(a.name).localeCompare(String(b.name), "pt-BR"));
    else copy.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
    return copy;
  };

  const renderSpotlight = () => {
    const holder = $("[data-menu-spotlight]");
    if (!holder) return;
    const entry = Store.menu().find((item) => item.featured && item.image && item.available);
    if (!entry || activeCategory !== "all" || search || quickFilters.size) {
      holder.innerHTML = "";
      return;
    }
    holder.innerHTML = `<article class="spotlight">
      <div class="spotlight__photo"><img src="${UI.escapeHTML(entry.image)}" alt="${UI.escapeHTML(entry.name)}" width="1200" height="900"></div>
      <div class="spotlight__body">
        <p class="eyebrow eyebrow--light">O mais pedido da noite</p>
        <h3>${UI.escapeHTML(entry.name)}</h3>
        <p>${UI.escapeHTML(entry.desc)}</p>
        <div class="spotlight__foot">
          <span class="spotlight__price">${UI.money(entry.price)} · ${entry.prepMin || 8} min</span>
          <button class="btn btn--primary btn--sm" type="button" data-add="${entry.id}">Colocar na chapa <span aria-hidden="true">+</span></button>
        </div>
      </div>
    </article>`;
    bindAdds(holder);
  };

  const renderMenuCart = () => {
    const holder = $("[data-menu-cart]");
    if (!holder) return;
    const count = Store.cartCount();
    const totals = Store.cartTotals();
    const min = Number(totals.min || Store.state.settings.minOrder || 0);
    const progress = min > 0 ? Math.min(100, Math.round((totals.subtotal / min) * 100)) : 100;
    const missing = Math.max(0, min - totals.subtotal);
    holder.innerHTML = `<div class="menu-cart-stub__head"><span>Sua comanda</span><strong>${count} ${count === 1 ? "item" : "itens"}</strong></div>
      <span class="menu-cart-stub__total">${UI.money(totals.subtotal)}</span>
      <div class="menu-cart-stub__bar"><span style="--progress:${progress}%"></span></div>
      <p class="menu-cart-stub__note">${count ? missing > 0 ? `Faltam ${UI.money(missing)} para o mínimo.` : "Pedido mínimo atingido." : "A chapa espera o primeiro item."}</p>
      <button class="btn ${count ? "btn--primary" : "btn--ghost"}" type="button" data-cart-open>${count ? "Revisar comanda" : "Comanda vazia"}</button>`;
    holder.querySelector("[data-cart-open]")?.addEventListener("click", () => openCart(true));
    const totalTarget = $("[data-menu-total]");
    if (totalTarget) totalTarget.textContent = UI.money(totals.subtotal);
    const countTarget = $("[data-menu-count]");
    if (countTarget) countTarget.textContent = `${count} ${count === 1 ? "item" : "itens"}`;
  };

  const isVegetarian = (entry) => {
    if ((entry.tags || []).includes("vegetariano")) return true;
    const components = entry.components || [];
    return components.length > 0 && components.every((component) => (Store.item(component.itemId)?.tags || []).includes("vegetariano"));
  };

  const QUICK_FILTERS = [
    { id: "vegetariano", label: "Vegetariano", test: isVegetarian },
    { id: "rapido", label: "Até 10 min", test: (entry) => Number(entry.prepMin || 8) <= 10 },
    { id: "barato", label: "Até R$ 20", test: (entry) => Number(entry.price) <= 20 },
    { id: "combos", label: "Combos", test: (entry) => entry.category === "combos" },
    { id: "bebidas", label: "Bebidas", test: (entry) => entry.category === "bebidas" }
  ];

  const renderQuickFilters = () => {
    const holder = $("[data-quick-filters]");
    if (!holder) return;
    const all = Store.menu();
    const parsed = parseSearch(search);
    const natural = new Set();
    if (parsed.veggie) natural.add("vegetariano");
    if (parsed.maxPrice !== null && parsed.maxPrice <= 20) natural.add("barato");
    if (parsed.maxPrep !== null && parsed.maxPrep <= 10) natural.add("rapido");
    holder.innerHTML =
      QUICK_FILTERS.map((filter) => {
        const count = all.filter(filter.test).length;
        const pressed = quickFilters.has(filter.id) || natural.has(filter.id);
        return `<button class="menu-quick__chip" type="button" data-quick="${filter.id}" aria-pressed="${pressed}">${UI.escapeHTML(filter.label)} <span>${count}</span></button>`;
      }).join("") +
      (quickFilters.size
        ? `<button class="menu-quick__clear" type="button" data-clear-filters>limpar</button>`
        : "");
    holder.querySelectorAll("[data-quick]").forEach((button) =>
      button.addEventListener("click", () => {
        const key = button.dataset.quick;
        if (quickFilters.has(key)) quickFilters.delete(key);
        else quickFilters.add(key);
        activeCategory = "all";
        renderCategories();
        renderQuickFilters();
        renderMenu();
        holder.querySelector(`[data-quick="${key}"]`)?.focus({ preventScroll: true });
      })
    );
    holder.querySelector("[data-clear-filters]")?.addEventListener("click", () => {
      quickFilters.clear();
      renderQuickFilters();
      renderMenu();
      holder.querySelector("[data-quick]")?.focus({ preventScroll: true });
    });
  };

  const bindSuggestions = () => {
    $$("[data-suggest]").forEach((button) =>
      button.addEventListener("click", () => {
        search = button.dataset.suggest;
        quickFilters.clear();
        activeCategory = "all";
        showSoldOut = true;
        menuSort = "casa";
        const input = $("[data-search]");
        if (input) input.value = search;
        const soldout = $("[data-show-soldout]");
        if (soldout) soldout.checked = true;
        const sort = $("[data-menu-sort]");
        if (sort) sort.value = menuSort;
        renderCategories();
        renderQuickFilters();
        renderMenu();
        input?.focus({ preventScroll: true });
      })
    );
  };

  const renderMenu = () => {
    const grid = $("[data-menu-grid]");
    if (!grid) return;
    const all = Store.menu();
    const parsed = parseSearch(search);
    let list = all.slice();
    if (activeCategory !== "all") list = list.filter((entry) => entry.category === activeCategory);
    if (!showSoldOut) list = list.filter((entry) => entry.available);
    if (quickFilters.has("vegetariano") || parsed.veggie) list = list.filter(isVegetarian);
    if (quickFilters.has("rapido")) list = list.filter((entry) => Number(entry.prepMin || 8) <= 10);
    if (quickFilters.has("barato")) list = list.filter((entry) => Number(entry.price) <= 20);
    if (quickFilters.has("combos")) list = list.filter((entry) => entry.category === "combos");
    if (quickFilters.has("bebidas")) list = list.filter((entry) => entry.category === "bebidas");
    if (parsed.maxPrice) list = list.filter((entry) => Number(entry.price) <= parsed.maxPrice);
    if (parsed.maxPrep) list = list.filter((entry) => Number(entry.prepMin || 8) <= parsed.maxPrep);
    if (parsed.groups.length) {
      list = list
        .map((entry) => ({ entry, score: scoreEntry(entry, parsed.groups) }))
        .filter((row) => row.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((row) => row.entry);
      if (menuSort !== "casa") list = sortMenu(list);
    } else {
      list = sortMenu(list);
    }
    const comboView = activeCategory === "combos" || quickFilters.has("combos");
    const categoryLabel = activeCategory === "all" ? "Tudo" : categoryName(activeCategory);
    const result = $("[data-menu-result]");
    if (result) result.textContent = `${list.length} ${list.length === 1 ? "opção" : "opções"}`;
    const categoryTarget = $("[data-menu-category-label]");
    if (categoryTarget) categoryTarget.textContent = categoryLabel;
    const heading = $("[data-menu-heading]");
    const searchLabel = parsed.maxPrice !== null && !parsed.groups.length
      ? `até R$ ${parsed.maxPrice}`
      : parsed.maxPrep !== null && !parsed.groups.length
      ? `até ${parsed.maxPrep} min`
      : parsed.veggie && !parsed.groups.length
      ? "sem carne"
      : search;
    const quickLabels = QUICK_FILTERS.filter((filter) => quickFilters.has(filter.id)).map((filter) => filter.label).join(" + ");
    if (heading) heading.textContent = search ? `Busca: ${searchLabel}` : quickFilters.size ? quickLabels : categoryLabel;
    const kicker = $("[data-menu-kicker]");
    if (kicker) {
      kicker.textContent = search
        ? parsed.veggie
          ? "Sem carne, na chapa"
          : "Resultado na chapa"
        : quickFilters.size
        ? "Filtro rápido"
        : activeCategory === "all"
        ? "Da chapa"
        : categoryName(activeCategory);
    }
    grid.classList.toggle("menu-list--combos", comboView);
    renderSpotlight();
    if (!list.length) {
      const suggestions = ["queijo", "camarão", "doce", "caldo", "vegetariano"];
      grid.innerHTML = `<div class="menu-empty">
        <p class="eyebrow">Nada na chapa</p>
        <h4>Não achamos esse sabor.</h4>
        <p>Tente um ingrediente, uma ocasião ou um dos atalhos abaixo.</p>
        <div class="menu-empty__chips">${suggestions.map((suggestion) => `<button type="button" data-suggest="${suggestion}">${suggestion}</button>`).join("")}</div>
      </div>`;
      bindSuggestions();
      renderMenuCart();
      return;
    }
    grid.innerHTML = list
      .map((entry, index) => comboView ? comboCard(entry, parsed.terms) : menuRow(entry, index, parsed.terms))
      .join("");
    bindAdds(grid);
    renderMenuCart();
  };

  const openItem = (itemId) => {
    const entry = Store.item(itemId);
    if (!entry) return;
    if (!entry.available) {
      toast(`${entry.name} está esgotado agora.`, "error");
      return;
    }
    const sizes = entry.sizes || [];
    const extras = entry.extras || [];
    const removable = entry.removable || [];
    const body = `<div class="item-sheet">
      <div class="item-sheet__head">
        ${entry.image ? `<div class="item-sheet__photo"><img src="${UI.escapeHTML(entry.image)}" alt="${UI.escapeHTML(entry.name)}" width="1000" height="1000"></div>` : ""}
        <div>
          <span class="eyebrow">${UI.escapeHTML(categoryName(entry.category))}</span>
          <h3 class="mt-1">${UI.escapeHTML(entry.name)}</h3>
          <p class="small mt-1">${UI.escapeHTML(entry.desc)}</p>
          <p class="item-sheet__price" data-sheet-price>${UI.money(entry.price)}</p>
          ${entry.allergens?.length ? `<p class="hint mt-1">Alergênicos: ${UI.escapeHTML(entry.allergens.join(", "))}.</p>` : ""}
        </div>
      </div>
      ${sizes.length ? `<fieldset class="option-group"><legend class="option-group__title">Tamanho <small>obrigatório</small></legend>${sizes
        .map(
          (size, index) => `<label class="option-row"><span><input type="radio" name="sheet-size" value="${size.id}" ${index === 0 ? "checked" : ""}> ${UI.escapeHTML(size.name)}</span><span>${size.delta === 0 ? "incluso" : `${size.delta > 0 ? "+" : "−"} ${UI.money(Math.abs(size.delta))}`}</span></label>`
        )
        .join("")}</fieldset>` : ""}
      ${extras.length ? `<fieldset class="option-group"><legend class="option-group__title">Adicionais <small>opcional</small></legend>${extras
        .map(
          (extra) => `<label class="option-row"><span><input type="checkbox" name="sheet-extra" value="${extra.id}"> ${UI.escapeHTML(extra.name)}</span><span>+ ${UI.money(extra.price)}</span></label>`
        )
        .join("")}</fieldset>` : ""}
      ${removable.length ? `<fieldset class="option-group"><legend class="option-group__title">Remover <small>opcional</small></legend><div class="removable-row">${removable
        .map(
          (name) => `<label class="check" style="font-size:.82rem"><input type="checkbox" name="sheet-remove" value="${UI.escapeHTML(name)}"> sem ${UI.escapeHTML(name)}</label>`
        )
        .join("")}</div></fieldset>` : ""}
      <div class="option-group">
        <label class="field"><span class="field__label">Observação para a chapa</span><textarea class="textarea" data-sheet-note maxlength="120" placeholder="Ex.: bem passado, sem cebola, cortar ao meio"></textarea></label>
      </div>
      <div class="item-sheet__foot">
        <div class="qty-stepper"><button type="button" data-sheet-minus aria-label="Diminuir">−</button><span data-sheet-qty>1</span><button type="button" data-sheet-plus aria-label="Aumentar">+</button></div>
        <button class="btn btn--primary" type="button" data-sheet-add>Adicionar · <span data-sheet-total>${UI.money(entry.price)}</span></button>
      </div>
    </div>`;
    const modal = UI.openModal({ title: "Montar o pedido", body, wide: false });
    const el = modal.element;
    let qty = 1;
    const recalc = () => {
      const sizeId = el.querySelector('input[name="sheet-size"]:checked')?.value;
      const size = sizes.find((row) => row.id === sizeId);
      const extraIds = Array.from(el.querySelectorAll('input[name="sheet-extra"]:checked')).map((input) => input.value);
      const unit = Number(entry.price) + (size?.delta || 0) + extraIds.reduce((sum, id) => sum + Number(extras.find((row) => row.id === id)?.price || 0), 0);
      const total = unit * qty;
      el.querySelector("[data-sheet-price]").textContent = UI.money(unit);
      el.querySelector("[data-sheet-total]").textContent = UI.money(total);
      el.querySelector("[data-sheet-qty]").textContent = String(qty);
    };
    el.querySelector("[data-sheet-plus]").addEventListener("click", () => {
      qty = Math.min(20, qty + 1);
      recalc();
    });
    el.querySelector("[data-sheet-minus]").addEventListener("click", () => {
      qty = Math.max(1, qty - 1);
      recalc();
    });
    el.querySelectorAll('input[name="sheet-size"], input[name="sheet-extra"]').forEach((input) => input.addEventListener("change", recalc));
    el.querySelector("[data-sheet-add]").addEventListener("click", () => {
      const sizeId = el.querySelector('input[name="sheet-size"]:checked')?.value;
      const extraIds = Array.from(el.querySelectorAll('input[name="sheet-extra"]:checked')).map((input) => input.value);
      const removed = Array.from(el.querySelectorAll('input[name="sheet-remove"]:checked')).map((input) => input.value);
      const note = el.querySelector("[data-sheet-note]").value.trim();
      Store.addToCart(entry.id, { qty, sizeId, extras: extraIds, removed, note });
      modal.close();
      toast(`${qty}× ${entry.name} na comanda.`);
      renderMenuCart();
    });
  };

  const renderHours = () => {
    const table = $("[data-hours]");
    if (!table) return;
    const today = new Date().getDay();
    table.innerHTML = (Store.state.settings.hours || [])
      .map(
        (entry) => `<tr class="${Number(entry.day) === today ? "is-today" : ""}"><td>${UI.escapeHTML(entry.label)}</td><td>${entry.open ? `${entry.open}-${entry.close}` : "fechado"}</td></tr>`
      )
      .join("");
  };

  const renderReviews = () => {
    const holder = $("[data-reviews]");
    if (!holder) return;
    holder.innerHTML = (tenant.reviews || [])
      .map(
        (review) => `<article class="review-card"><div class="review-card__stars">${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}</div><p>${UI.escapeHTML(review.text)}</p><small>${UI.escapeHTML(review.name)} · ${UI.escapeHTML(review.source)}</small></article>`
      )
      .join("");
  };

  const zone = () => {
    const cart = Store.cart();
    return Store.state.settings.zones.find((entry) => entry.id === cart.zoneId) || Store.state.settings.zones[0];
  };

  const renderRail = () => {
    const cart = Store.cart();
    const zones = Store.state.settings.zones;
    const current = zones.find((entry) => entry.id === cart.zoneId) || zones[0];
    const select = $("[data-rail-zone]");
    if (select) {
      select.innerHTML = zones
        .map((entry) => `<option value="${entry.id}" ${entry.id === current?.id ? "selected" : ""}>${UI.escapeHTML(entry.name)} · ${UI.money(entry.fee)}</option>`)
        .join("");
      select.disabled = cart.mode !== "entrega";
    }
    $$("[data-rail-mode]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.railMode === cart.mode));
    });
    const totals = Store.cartTotals();
    const eta = cart.mode === "entrega" ? `${Math.max(30, totals.eta)} a ${Math.max(40, totals.eta + 10)} min` : `~${Math.max(15, totals.eta)} min`;
    $$("[data-rail-eta]").forEach((el) => (el.textContent = eta));
    $$("[data-rail-min]").forEach((el) => (el.textContent = UI.money(Math.max(Number(Store.state.settings.minOrder) || 0, cart.mode === "entrega" ? Number(current?.min) || 0 : 0))));
  };

  const openCart = (open = true) => {
    if (!open) {
      if (drawer) UI.closeLayer();
      drawer = null;
      return;
    }
    if (drawer && document.body.contains(drawer.element)) {
      renderCart();
      return;
    }
    drawer = UI.openDrawer({
      title: "Sua comanda",
      body: '<div id="cart-body"></div>',
      footer: '<div id="cart-foot"></div>',
      onMount: (element) => {
        element.addEventListener("click", (event) => {
          const mode = event.target.closest("[data-mode]");
          if (mode) {
            Store.setCart({ mode: mode.dataset.mode });
            return;
          }
          const qtyButton = event.target.closest("[data-qty]");
          if (qtyButton) {
            const lineId = qtyButton.dataset.qty;
            const action = qtyButton.dataset.qtyAction;
            Store.updateCartLine(lineId, Number(qtyButton.dataset.qtyValue));
            requestAnimationFrame(() => {
              document.querySelector(`[data-qty="${lineId}"][data-qty-action="${action}"]`)?.focus();
            });
            return;
          }
          const remove = event.target.closest("[data-remove]");
          if (remove) {
            Store.removeCartLine(remove.dataset.remove);
            requestAnimationFrame(() => {
              document.querySelector("#cart-body .cart-line__remove")?.focus();
            });
            return;
          }
          if (event.target.closest("[data-apply-coupon]")) {
            const input = element.querySelector("#cart-coupon");
            const code = input?.value.trim();
            if (!code) return;
            const totals = Store.cartTotals();
            const result = Store.validateCoupon(code, totals.subtotal, Store.cart().mode);
            if (!result.ok) {
              toast(result.reason, "error");
              return;
            }
            Store.setCart({ coupon: code.toUpperCase() });
            toast(`Cupom ${code.toUpperCase()} aplicado.`);
            return;
          }
          if (event.target.closest("[data-remove-coupon]")) {
            Store.setCart({ coupon: "" });
            return;
          }
          if (event.target.closest("[data-place]")) {
            placeOrderFlow();
          }
        });
        element.addEventListener("change", (event) => {
          const target = event.target;
          if (target.id === "cart-zone") {
            const nextZone = Store.state.settings.zones.find((entry) => entry.id === target.value);
            Store.setCart({
              zoneId: target.value,
              address: { ...Store.cart().address, district: nextZone?.name || Store.cart().address.district, city: tenant.brand.city }
            });
          }
          if (target.id === "cart-table") Store.setCart({ table: Number(target.value) }, true);
          if (target.name === "cart-payment") Store.setCart({ payment: target.value }, true);
          if (target.id === "cart-name") checkoutCustomer.name = target.value.trim();
          if (target.id === "cart-phone") checkoutCustomer.phone = target.value.trim();
          if (target.id === "cart-street") Store.setCart({ address: { ...Store.cart().address, street: target.value.trim() } }, true);
          if (target.id === "cart-number") Store.setCart({ address: { ...Store.cart().address, number: target.value.trim() } }, true);
          if (target.id === "cart-complement") Store.setCart({ address: { ...Store.cart().address, complement: target.value.trim() } }, true);
          if (target.id === "cart-notes") Store.setCart({ notes: target.value.slice(0, 240) }, true);
        });
      }
    });
    renderCart();
  };

  const cartLineHTML = (line) => {
    const options = [
      line.size ? line.size.name : "",
      ...(line.extras || []).map((extra) => `+ ${extra.name}`),
      ...(line.removed || []).map((name) => `sem ${name}`)
    ].filter(Boolean).join(" · ");
    return `<div class="cart-line">
      <div><div class="cart-line__name">${UI.escapeHTML(line.name)}</div>${options ? `<div class="cart-line__opts">${UI.escapeHTML(options)}</div>` : ""}${line.note ? `<div class="cart-line__opts">obs: ${UI.escapeHTML(line.note)}</div>` : ""}</div>
      <div class="cart-line__price">${UI.money(line.total)}</div>
      <div class="cart-line__actions">
        <div class="qty-stepper"><button type="button" data-qty="${line.lineId}" data-qty-action="minus" data-qty-value="${line.qty - 1}" aria-label="Diminuir ${UI.escapeHTML(line.name)}">−</button><span>${line.qty}</span><button type="button" data-qty="${line.lineId}" data-qty-action="plus" data-qty-value="${line.qty + 1}" aria-label="Aumentar ${UI.escapeHTML(line.name)}">+</button></div>
        <button class="cart-line__remove" type="button" data-remove="${line.lineId}">remover</button>
      </div>
    </div>`;
  };

  const renderCart = () => {
    const body = $("#cart-body");
    const foot = $("#cart-foot");
    if (!body || !foot) return;
    const cart = Store.cart();
    const totals = Store.cartTotals();
    const state = Store.state;
    const blocked = !state.settings.open || state.settings.paused;
    const address = cart.address || {};
    const zones = state.settings.zones;
    const currentZone = zones.find((entry) => entry.id === cart.zoneId) || zones[0];
    const paymentOptions = state.settings.payments;
    const couponCodes = state.coupons
      .filter((coupon) => coupon.active && Number(coupon.used || 0) < Number(coupon.maxUses || 0))
      .map((coupon) => coupon.code)
      .slice(0, 4);
    const couponInvalid = cart.coupon && totals.coupon?.ok === false;

    if (!cart.lines.length) {
      body.innerHTML = `<div class="cart-empty">
        <p class="eyebrow">Sua comanda</p>
        <h3>Nada na chapa ainda.</h3>
        <p class="small">Escolha um pastel, um combo ou um caldo para começar. O pedido mínimo e a entrega aparecem quando houver item.</p>
        <button class="btn btn--primary btn--block mt-2" type="button" data-empty-menu>Abrir a comanda</button>
      </div>`;
      foot.innerHTML = `<div class="cart-total__row cart-total__row--sum"><span>Total</span><span>R$ 0,00</span></div>
        <button class="btn btn--primary btn--block mt-2" type="button" disabled>Comanda vazia</button>
        <p class="hint mt-1 center">Adicione um item para liberar o checkout.</p>`;
      body.querySelector("[data-empty-menu]")?.addEventListener("click", () => {
        if (drawer) {
          UI.closeLayer();
          drawer = null;
        }
        setTimeout(() => openMenu(activeCategory), 240);
      });
      return;
    }

    body.innerHTML = `
      ${blocked ? `<div class="closed-banner">${state.settings.paused ? `Pedidos pausados${state.settings.pauseReason ? `: ${UI.escapeHTML(state.settings.pauseReason)}` : "."}` : "A casa está fechada. Você pode consultar, mas não finalizar agora."}</div>` : ""}
      <div class="mode-tabs" role="group" aria-label="Como você quer receber">
        ${state.settings.modes
          .map(
            (mode) => `<button class="mode-tab" type="button" data-mode="${mode.id}" aria-pressed="${cart.mode === mode.id}">${UI.escapeHTML(mode.label)}<small>${UI.escapeHTML(mode.hint)}</small></button>`
          )
          .join("")}
      </div>

      ${cart.lines.length ? cart.lines.map(cartLineHTML).join("") : UI.emptyState("Comanda vazia", "Escolha um pastel no cardápio para começar.")}

      ${cart.mode === "entrega" ? `<div class="option-group">
        <div class="field"><label for="cart-zone">Bairro de entrega</label><select class="select" id="cart-zone">${zones
          .map((entry) => `<option value="${entry.id}" ${entry.id === currentZone?.id ? "selected" : ""}>${UI.escapeHTML(entry.name)} · ${UI.money(entry.fee)} · ~${entry.eta} min</option>`)
          .join("")}</select></div>
        <div class="field-row mt-2">
          <div class="field"><label for="cart-street">Rua</label><input class="input" id="cart-street" value="${UI.escapeHTML(address.street || "")}" autocomplete="address-line1"></div>
          <div class="field"><label for="cart-number">Número</label><input class="input" id="cart-number" value="${UI.escapeHTML(address.number || "")}" autocomplete="address-line2"></div>
        </div>
        <div class="field mt-2"><label for="cart-complement">Complemento</label><input class="input" id="cart-complement" value="${UI.escapeHTML(address.complement || "")}" placeholder="apto, casa, referência" autocomplete="address-line3"></div>
        <p class="hint mt-1">${UI.escapeHTML(currentZone?.name || "")} · ${UI.escapeHTML(tenant.brand.city)}/${UI.escapeHTML(tenant.brand.state)} · frete grátis acima de ${UI.money(state.settings.freeDeliveryAbove)}</p>
      </div>` : ""}

      ${cart.mode === "mesa" ? `<div class="option-group"><div class="field"><label for="cart-table">Mesa</label><select class="select" id="cart-table"><option value="">Escolha a mesa</option>${state.settings.tables
        .map((table) => `<option value="${table.number}" ${Number(cart.table) === Number(table.number) ? "selected" : ""}>Mesa ${table.number} · ${table.seats} lugares · ${UI.escapeHTML(table.area)}</option>`)
        .join("")}</select></div><p class="hint mt-1">O pedido cai na cozinha e o atendimento leva até a mesa.</p></div>` : ""}

      ${cart.mode === "retirada" ? `<div class="option-group"><p class="small"><strong>Retirada no balcão</strong><br>${UI.escapeHTML(tenant.brand.address)} · ${UI.escapeHTML(tenant.brand.district)} · ${UI.escapeHTML(tenant.brand.city)}/${UI.escapeHTML(tenant.brand.state)}</p><p class="hint mt-1">Sem taxa. A cozinha avisa quando estiver pronto.</p></div>` : ""}

      <div class="option-group">
        <div class="field-row">
          <div class="field"><label for="cart-name">Seu nome</label><input class="input" id="cart-name" value="${UI.escapeHTML(checkoutCustomer.name)}" autocomplete="name"></div>
          <div class="field"><label for="cart-phone">WhatsApp</label><input class="input" id="cart-phone" value="${UI.escapeHTML(checkoutCustomer.phone)}" inputmode="tel" autocomplete="tel" placeholder="(12) 99999-9999"></div>
        </div>
        <p class="hint mt-1">Dados de demonstração. Nada é enviado para fora deste navegador.</p>
      </div>

      <div class="option-group">
        <span class="field__label">Cupom</span>
        ${cart.coupon ? `<div class="row row--between mt-1"><span class="coupon-ok">${UI.escapeHTML(cart.coupon)} ${totals.coupon?.ok ? `· −${UI.money(totals.discount)}` : "· inválido"}</span><button class="cart-line__remove" type="button" data-remove-coupon>remover</button></div>${couponInvalid ? `<p class="error-text">${UI.escapeHTML(totals.coupon?.reason || "Cupom inválido.")}</p>` : ""}` : `<div class="coupon-row mt-1"><input class="input" id="cart-coupon" placeholder="${UI.escapeHTML(couponCodes[0] || "CUPOM")}" autocomplete="off"><button class="btn btn--ghost btn--sm" type="button" data-apply-coupon>Aplicar</button></div><p class="hint mt-1">Cupons de demonstração: ${UI.escapeHTML(couponCodes.join(", ") || "nenhum ativo")}.</p>`}
      </div>

      <div class="option-group">
        <label class="field"><span class="field__label">Observação do pedido</span><textarea class="textarea" id="cart-notes" maxlength="240" placeholder="Ex.: entregar na portaria, troco para R$ 100">${UI.escapeHTML(cart.notes || "")}</textarea></label>
      </div>

      <div class="option-group">
        <span class="field__label">Pagamento</span>
        <div class="payment-options mt-1">
          ${paymentOptions
            .map(
              (option) => `<label class="payment-opt" for="cart-payment-${option.id}"><input type="radio" name="cart-payment" id="cart-payment-${option.id}" value="${option.id}" ${cart.payment === option.id ? "checked" : ""}><span><strong>${UI.escapeHTML(option.label)}</strong><small>${UI.escapeHTML(option.hint)}</small></span></label>`
            )
            .join("")}
        </div>
      </div>

      <div class="cart-total">
        <div class="cart-total__row"><span>Subtotal</span><span>${UI.money(totals.subtotal)}</span></div>
        ${totals.discount ? `<div class="cart-total__row"><span>Desconto</span><span>−${UI.money(totals.discount)}</span></div>` : ""}
        ${totals.fee ? `<div class="cart-total__row"><span>Entrega · ${UI.escapeHTML(currentZone?.name || "")}</span><span>${UI.money(totals.fee)}</span></div>` : cart.mode === "entrega" ? `<div class="cart-total__row"><span>Entrega</span><span>grátis</span></div>` : ""}
        <div class="cart-total__row"><span>Taxa de serviço</span><span>R$ 0,00</span></div>
        ${totals.shortfall > 0 ? `<p class="error-text">Faltam ${UI.money(totals.shortfall)} para o mínimo de ${UI.money(totals.min)}.</p>` : ""}
        <p class="eta-note">Previsão ${cart.mode === "entrega" ? `de ${totals.eta}-${totals.eta + 10} min` : `de ~${Math.max(15, totals.eta)} min`} · o tempo para no pico</p>
      </div>`;

    foot.innerHTML = `<div class="cart-total__row cart-total__row--sum"><span>Total</span><span>${UI.money(totals.total)}</span></div>
      <button class="btn btn--primary btn--block mt-2" type="button" data-place ${blocked || !cart.lines.length || totals.shortfall > 0 ? "disabled" : ""}>${blocked ? "Pedidos pausados" : cart.lines.length ? "Fazer pedido" : "Comanda vazia"}</button>
      <p class="hint mt-1 center">Demonstração · nenhum pagamento real.</p>`;
  };

  const placeOrderFlow = () => {
    const cart = Store.cart();
    const totals = Store.cartTotals();
    if (!cart.lines.length) return;
    if (!Store.state.settings.open) {
      toast("A casa está fechada agora.", "error");
      return;
    }
    if (Store.state.settings.paused) {
      toast("Os pedidos estão pausados pela operação.", "error");
      return;
    }
    if (totals.shortfall > 0) {
      toast(`Faltam ${UI.money(totals.shortfall)} para o pedido mínimo.`, "error");
      return;
    }
    if (String(checkoutCustomer.name).trim().length < 2) {
      toast("Informe seu nome.", "error");
      return;
    }
    if (checkoutCustomer.phone.replace(/\D/g, "").length < 10) {
      toast("Informe um WhatsApp com DDD.", "error");
      return;
    }
    if (cart.mode === "entrega") {
      const address = cart.address || {};
      if (!String(address.street || "").trim() || !String(address.number || "").trim()) {
        toast("Informe rua e número para a entrega.", "error");
        return;
      }
    }
    if (cart.mode === "mesa" && !cart.table) {
      toast("Escolha a mesa.", "error");
      return;
    }
    idempotencyKey = idempotencyKey || `chk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const summary = `<div class="stack">
      <div class="row row--between"><span class="mono small">${UI.escapeHTML(UI.modeLabel(cart.mode))}</span><strong>${UI.money(totals.total)}</strong></div>
      <div class="dashed" style="padding-top:.7rem">${cart.lines.map((line) => `<p class="small">${line.qty}× ${UI.escapeHTML(line.name)}${line.extras?.length ? ` · ${line.extras.map((extra) => UI.escapeHTML(extra.name)).join(", ")}` : ""}</p>`).join("")}</div>
      <p class="small muted">${UI.escapeHTML(checkoutCustomer.name)} · ${UI.escapeHTML(checkoutCustomer.phone)}</p>
      <p class="small muted">Pagamento: ${UI.escapeHTML(UI.paymentLabel(cart.payment))}${cart.mode === "entrega" ? ` · ${UI.escapeHTML(cart.address?.street || "")}, ${UI.escapeHTML(cart.address?.number || "")}` : cart.mode === "mesa" ? ` · mesa ${cart.table}` : " · retirada"}</p>
      <p class="hint">Ao confirmar, o pedido entra na cozinha desta demonstração. ${cart.payment === "pix" ? "O Pix será simulado na próxima tela." : "O pagamento fica registrado como a receber."}</p>
    </div>`;
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    const back = document.createElement("button");
    back.type = "button";
    back.className = "btn btn--ghost btn--sm";
    back.textContent = "Voltar";
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = "btn btn--primary btn--sm";
    confirm.textContent = "Confirmar pedido";
    foot.append(back, confirm);
    const modal = UI.openModal({ title: "Confirmar comanda", body: summary, footer: foot });
    back.addEventListener("click", modal.close);
    confirm.addEventListener("click", () => {
      confirm.disabled = true;
      try {
        const order = Store.placeOrder({
          customer: {
            name: checkoutCustomer.name,
            phone: checkoutCustomer.phone,
            address: cart.mode === "entrega" ? cart.address : null
          },
          mode: cart.mode,
          zoneId: cart.zoneId,
          address: cart.address,
          table: cart.table,
          payment: cart.payment,
          couponCode: cart.coupon,
          notes: cart.notes,
          idempotencyKey,
          channel: "site"
        });
        idempotencyKey = null;
        closeSiteLayer("cardapio", false);
        modal.close();
        openCart(false);
        showConfirmation(order.code);
      } catch (error) {
        confirm.disabled = false;
        toast(error.message || "Não foi possível concluir o pedido.", "error");
      }
    });
  };

  const showConfirmation = (code, options = {}) => {
    const order = Store.findOrder(code);
    if (!order) return;
    const signature = `${order.code}|${order.status}|${order.payment.status}|${order.payment.refundedAmount}|${order.printCount}`;
    if (signature === lastConfirmSignature) return;
    lastConfirmSignature = signature;
    try {
      localStorage.setItem(lastOrderKey(), order.code);
    } catch (_error) {
      /* armazenamento bloqueado: a confirmação segue em memória */
    }
    const section = $("#confirmacao");
    const box = $("[data-confirm-box]");
    const pending = order.payment.status === "pendente";
    const paid = order.payment.status === "pago";
    section.classList.remove("hidden");
    section.hidden = false;
    section.setAttribute("tabindex", "-1");
    box.innerHTML = `<p class="eyebrow">Pedido ${paid ? "confirmado" : pending ? "aguardando Pix" : "registrado"}</p>
      <div class="row row--between mt-2" style="align-items:flex-start">
        <div><div class="confirm__code">${UI.escapeHTML(order.code)}</div><p class="small muted">${UI.escapeHTML(order.customer.name)} · ${UI.escapeHTML(UI.modeLabel(order.mode))} · ${UI.time(order.createdAt)}</p></div>
        <div style="text-align:right"><div class="kpi__value" style="font-size:2rem">${UI.money(order.total)}</div>${UI.statusTag(order.payment.status)}</div>
      </div>
      <div class="dashed mt-2" style="padding-top:1rem">
        ${order.items.map((line) => `<p class="small">${line.qty}× ${UI.escapeHTML(line.name)}${line.size ? ` · ${UI.escapeHTML(line.size.name)}` : ""} <span class="mono">${UI.money(line.total)}</span></p>`).join("")}
      </div>
      ${pending ? `<div class="pix-box"><div><div class="qr-holder" id="pix-qr"></div></div><div><strong>Pague com Pix para liberar a chapa.</strong><p class="small mt-1">Este QR é demonstrativo. Nenhuma cobrança é feita. O pedido só entra na produção depois da confirmação.</p><div class="pix-code" id="pix-code">${UI.escapeHTML(Store.pixPayload(order))}</div><div class="btn-row mt-2"><button class="btn btn--primary btn--sm" type="button" data-pay>Simular pagamento</button><button class="btn btn--ghost btn--sm" type="button" data-copy>Copiar código</button></div></div></div>` : `<div class="eta-note">${paid ? "Pagamento confirmado." : "Pagamento registrado como a receber."} A cozinha já pode aceitar o pedido.</div>`}
      <div class="btn-row mt-3">
        <a class="btn btn--dark" href="pedido.html?tenant=${encodeURIComponent(tenant.slug)}&code=${encodeURIComponent(order.code)}">Acompanhar pedido</a>
        <a class="btn btn--ghost" href="cozinha.html?tenant=${encodeURIComponent(tenant.slug)}">Ver na cozinha (demo)</a>
        <button class="btn btn--ghost" type="button" data-new-order>Fazer outro pedido</button>
      </div>
      <p class="hint mt-2">Demonstração · nenhum pagamento, impressão ou entrega real. O código e o QR são sintéticos.</p>`;
    if (pending) {
      UI.qr($("#pix-qr"), Store.pixPayload(order), 170);
      box.querySelector("[data-pay]")?.addEventListener("click", () => {
        try {
          Store.payOrder(order.id);
          toast("Pix simulado confirmado. O pedido entrou na cozinha.");
          showConfirmation(order.code);
        } catch (error) {
          toast(error.message || "Não foi possível confirmar o Pix.", "error");
        }
      });
      box.querySelector("[data-copy]")?.addEventListener("click", async () => {
        const ok = await UI.copyText(Store.pixPayload(order));
        toast(ok ? "Código Pix copiado." : "Não foi possível copiar.", ok ? "" : "error");
      });
    }
    box.querySelector("[data-new-order]")?.addEventListener("click", () => {
      if (!Store.cartCount()) {
        order.items.forEach((line) => {
          try {
            Store.addToCart(line.itemId, {
              qty: line.qty,
              sizeId: line.size?.id,
              extras: (line.extras || []).map((extra) => extra.id),
              removed: line.removed || [],
              note: line.note || ""
            });
          } catch (_error) {
            /* item pode ter saído do cardápio */
          }
        });
        if (Store.cartCount()) toast("Itens do pedido voltaram para a comanda.");
      }
      section.classList.add("hidden");
      section.hidden = true;
      openMenu("all");
    });
    if (options.scroll !== false) {
      section.scrollIntoView({ behavior: "smooth", block: "start" });
      section.focus({ preventScroll: true });
    }
  };

  const openTracking = () => {
    let last = "";
    try {
      last = localStorage.getItem(lastOrderKey()) || "";
    } catch (_error) {
      last = "";
    }
    const body = `<div class="stack">
      <p class="small">Informe o código do pedido (ex.: ZP-1042) para ver o status, o pagamento e o código de entrega.</p>
      <label class="field"><span class="field__label">Código do pedido</span><input class="input" id="track-code" value="${UI.escapeHTML(last)}" placeholder="ZP-0000" autocomplete="off"></label>
      <p class="error-text hidden" id="track-error"></p>
      <a class="link-arrow" href="app.html?tenant=${encodeURIComponent(tenant.slug)}">Ver meus pedidos no app ↗</a>
    </div>`;
    const modal = UI.openModal({ title: "Acompanhar pedido", body });
    const input = modal.element.querySelector("#track-code");
    input.focus();
    const submit = () => {
      const code = input.value.trim();
      const order = Store.findOrder(code);
      if (!order) {
        const error = modal.element.querySelector("#track-error");
        error.textContent = "Pedido não encontrado. Confira o código.";
        error.classList.remove("hidden");
        return;
      }
      location.href = `pedido.html?tenant=${encodeURIComponent(tenant.slug)}&code=${encodeURIComponent(order.code)}`;
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") submit();
    });
    modal.element.querySelector(".modal__body").insertAdjacentHTML(
      "beforeend",
      '<button class="btn btn--primary btn--block mt-2" type="button" id="track-submit">Buscar pedido</button>'
    );
    modal.element.querySelector("#track-submit").addEventListener("click", submit);
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    checkoutCustomer = { name: "", phone: "" };
    renderCategories();
    renderQuickFilters();
    renderMenu();
    renderTicker();
    renderSignature();
    renderHours();
    renderReviews();
    renderRail();
    updateCounts();
    updateStatus();
    bindLayerEvents();
    const footnote = $("[data-menu-footnote]");
    if (footnote && tenant.demo?.menuDisclaimer) footnote.textContent = tenant.demo.menuDisclaimer;
    $$("[data-rail-mode]").forEach((button) =>
      button.addEventListener("click", () => {
        Store.setCart({ mode: button.dataset.railMode });
        renderRail();
      })
    );
    $("[data-rail-zone]")?.addEventListener("change", (event) => {
      const nextZone = Store.state.settings.zones.find((entry) => entry.id === event.target.value);
      Store.setCart({
        zoneId: event.target.value,
        address: {
          ...Store.cart().address,
          district: nextZone?.name || Store.cart().address.district,
          city: tenant.brand.city
        }
      });
      renderRail();
    });
    const menuToggle = $("[data-menu-toggle]");
    const shopNav = $("[data-shop-nav]");
    const navLinks = shopNav ? Array.from(shopNav.querySelectorAll("a, button")) : [];
    const closeMenu = (restoreFocus = false) => {
      menuToggle?.closest(".shop-nav")?.classList.remove("is-open");
      menuToggle?.setAttribute("aria-expanded", "false");
      if (restoreFocus) menuToggle?.focus();
    };
    menuToggle?.addEventListener("click", () => {
      const shell = menuToggle.closest(".shop-nav");
      const open = shell?.classList.toggle("is-open");
      menuToggle.setAttribute("aria-expanded", String(Boolean(open)));
      if (open) setTimeout(() => navLinks[0]?.focus(), 60);
    });
    navLinks.forEach((link) => link.addEventListener("click", () => closeMenu(false)));
    shopNav?.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
        return;
      }
      if (event.key !== "Tab" || navLinks.length < 2) return;
      const first = navLinks[0];
      const last = navLinks[navLinks.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeMenu(false);
    });
    document.addEventListener("click", (event) => {
      if (!menuToggle?.closest(".shop-nav")?.classList.contains("is-open")) return;
      if (!menuToggle.closest(".shop-nav").contains(event.target)) closeMenu(false);
    });
    $$("[data-cart-open]").forEach((button) => button.addEventListener("click", () => openCart(true)));
    $$("[data-track-open]").forEach((button) => button.addEventListener("click", openTracking));
    $("[data-search]")?.addEventListener(
      "input",
      UI.debounce((event) => {
        search = event.target.value.trim();
        renderQuickFilters();
        renderMenu();
      }, 160)
    );
    $("[data-menu-sort]")?.addEventListener("change", (event) => {
      menuSort = event.target.value;
      renderMenu();
    });
    $("[data-show-soldout]")?.addEventListener("change", (event) => {
      showSoldOut = event.target.checked;
      renderMenu();
    });
    const lastOrder = params.get("order");
    if (lastOrder) showConfirmation(lastOrder);
    if (params.get("cart") === "1" && Store.cartCount() > 0) {
      setTimeout(() => openCart(true), 250);
    }
    const publicSignature = () => JSON.stringify({
      open: Store.state.settings.open,
      paused: Store.state.settings.paused,
      hours: Store.state.settings.hours,
      acceptUntil: Store.state.settings.acceptUntil,
      minOrder: Store.state.settings.minOrder,
      freeDeliveryAbove: Store.state.settings.freeDeliveryAbove,
      zones: Store.state.settings.zones,
      payments: Store.state.settings.payments,
      menu: Store.state.menu.items.map((item) => [item.id, item.price, item.available]),
      coupons: Store.state.coupons,
      reviews: Store.state.reviews
    });
    let lastPublicSignature = publicSignature();
    Store.subscribe(() => {
      const nextSignature = publicSignature();
      if (nextSignature !== lastPublicSignature) {
        lastPublicSignature = nextSignature;
        renderCategories();
        renderQuickFilters();
        renderMenu();
        renderTicker();
        renderSignature();
        renderHours();
        renderReviews();
      }
      updateCounts();
      updateStatus();
      renderRail();
      if (drawer && document.body.contains(drawer.element)) renderCart();
      if (!$("#confirmacao").classList.contains("hidden")) {
        const current = $("[data-confirm-box] .confirm__code")?.textContent;
        if (current) {
          const order = Store.findOrder(current);
          if (order) showConfirmation(order.code, { scroll: false });
        }
      }
    });
  });
})();
