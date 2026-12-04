/* Studio white-label · cliente, tema, cardápio, prévia e publicação. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  const OWNER = "killermk";
  const REPO = "pastel-do-zappa-demos";
  const API = `https://api.github.com/repos/${OWNER}/${REPO}/contents`;
  const slugPattern = /^[a-z0-9-]{1,48}$/;
  const PUBLIC_KEYS = ["slug", "status", "vertical", "theme", "dataVersion", "brand", "seo", "operation", "menu", "coupons", "missions", "rewards", "game", "reviews", "demo"];
  let tenant = null;
  let current = null;
  let published = [];
  let dirty = false;

  const tokenStore = {
    get() {
      try {
        return sessionStorage.getItem("zappa:studio:token") || "";
      } catch (_error) {
        return "";
      }
    },
    set(value) {
      try {
        sessionStorage.setItem("zappa:studio:token", value);
      } catch (_error) {
        /* sessão sem storage: o token vale no campo */
      }
    },
    clear() {
      try {
        sessionStorage.removeItem("zappa:studio:token");
      } catch (_error) {
        /* ignore */
      }
      try {
        localStorage.removeItem("zappa:studio:token");
      } catch (_error) {
        /* ignore */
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
    const invalidIds = [
      ...(copy.menu?.items || []),
      ...(copy.menu?.categories || []),
      ...(copy.operation?.zones || []),
      ...(copy.operation?.modes || []),
      ...(copy.operation?.payments || [])
    ].some((row) => row?.id && !slugPattern.test(String(row.id)));
    if (invalidIds) throw new Error("Identificador inválido no cliente. Use minúsculas, números e hífen.");
    return copy;
  };

  const scrubIdentity = (entry) => {
    entry.brand.whatsapp = "";
    entry.brand.instagram = "";
    entry.brand.mapsUrl = "";
    entry.brand.coords = null;
    entry.brand.orderPrefix = "";
    entry.brand.rating = 0;
    entry.brand.reviews = 0;
    entry.brand.article = "do";
    entry.brand.publicNote = "";
    entry.brand.mark = String(entry.brand.name || "N").trim().charAt(0).toUpperCase() || "N";
    entry.reviews = [];
    entry.coupons = [];
    entry.missions = [];
    entry.rewards = [];
    entry.operation.zones = [{ id: "centro", name: "Centro", fee: 0, eta: 30, min: 0, coords: null, radius: 300 }];
    entry.operation.tables = [1, 2, 3, 4].map((number) => ({ number, seats: 4, area: "salão" }));
    entry.operation.modes = [
      { id: "entrega", label: "Entrega", hint: "Na região" },
      { id: "retirada", label: "Retirada", hint: "No balcão" },
      { id: "mesa", label: "Na mesa", hint: "No salão" }
    ];
    entry.operation.payments = [
      { id: "pix", label: "Pix", hint: "Confirmação na hora" },
      { id: "cartao", label: "Cartão na entrega", hint: "Crédito ou débito" },
      { id: "dinheiro", label: "Dinheiro", hint: "Informe o troco" }
    ];
    entry.operation.pause = { active: false, reason: "" };
    entry.operation.demoOpen = true;
    if (entry.menu?.items) {
      entry.menu.items = entry.menu.items.map((item) => ({
        ...item,
        name: String(item.name || "").replaceAll("Zappa", "Pastel"),
        desc: String(item.desc || "").replaceAll("Zappa", "Pastel")
      }));
    }
    if (entry.game) {
      entry.game.leaderboard = [];
      entry.game.missions = [];
    }
    entry.demo = {
      note: "Demonstração funcional com dados sintéticos. Nenhum pagamento, impressão, mensagem ou entrega é real.",
      menuDisclaimer: "Cardápio e preços demonstrativos. Confirme o cardápio real com a casa.",
      highlights: []
    };
    return entry;
  };

  const assertSlug = (slug) => {
    if (!slugPattern.test(String(slug || ""))) throw new Error("Slug inválido. Use minúsculas, números e hífen, até 48 caracteres.");
  };

  const slugify = (value) =>
    String(value || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);

  const fetchJSON = async (url) => {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  };

  const draftKey = (slug) => `zappa:draft:${slug}`;
  const getDrafts = () => {
    const drafts = [];
    try {
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (!key || !key.startsWith("zappa:draft:")) continue;
        try {
          const draft = JSON.parse(localStorage.getItem(key));
          if (draft?.slug) drafts.push(draft);
        } catch (_error) {
          /* rascunho inválido */
        }
      }
    } catch (_error) {
      return drafts;
    }
    return drafts;
  };

  const loadTenant = async (slug) => {
    const draft = getDrafts().find((entry) => entry.slug === slug);
    if (draft) return draft;
    const [local, remote] = await Promise.allSettled([
      fetchJSON(`assets/data/tenants/${encodeURIComponent(slug)}.json`),
      fetchJSON(`https://raw.githubusercontent.com/${OWNER}/${REPO}/main/tenants/${encodeURIComponent(slug)}.json`)
    ]);
    const localTenant = local.status === "fulfilled" ? local.value : null;
    const remoteTenant = remote.status === "fulfilled" ? remote.value : null;
    if (!localTenant && !remoteTenant) throw new Error("Cliente indisponível");
    if (!localTenant) return remoteTenant;
    if (!remoteTenant) return localTenant;
    return Number(remoteTenant.dataVersion || 0) > Number(localTenant.dataVersion || 0) ? remoteTenant : localTenant;
  };

  const summary = (entry) => ({
    slug: entry.slug,
    name: entry.brand.name,
    city: entry.brand.city,
    state: entry.brand.state,
    theme: entry.theme,
    accent: entry.brand.accent,
    status: entry.status,
    dataVersion: Number(entry.dataVersion || 0),
    role: entry.status === "draft" ? "Rascunho no Studio" : "Publicado",
    tagline: entry.brand.tagline,
    descriptor: entry.brand.descriptor
  });

  const renderClients = () => {
    const all = new Map();
    published.forEach((entry) => all.set(entry.slug, { ...entry, origin: entry.status === "draft" ? "rascunho" : "publicado" }));
    getDrafts().forEach((entry) => all.set(entry.slug, { ...summary(entry), origin: "rascunho" }));
    const list = [...all.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    $("[data-count]").textContent = `${list.length} clientes`;
    $("[data-clients]").innerHTML = list
      .map((entry) => `<button class="client-item${entry.slug === current?.slug ? " is-active" : ""}" type="button" data-client="${UI.escapeHTML(entry.slug)}">
        <span class="client-dot" style="background:${UI.escapeHTML(entry.accent || "#d63b26")}"></span>
        <span><strong>${UI.escapeHTML(entry.name)}</strong><span>${UI.escapeHTML(entry.city || "")}${entry.state ? `, ${UI.escapeHTML(entry.state)}` : ""}</span></span>
        <small>${UI.escapeHTML(entry.origin)}</small>
      </button>`)
      .join("");
    $$("[data-client]").forEach((button) => button.addEventListener("click", () => selectClient(button.dataset.client)));
  };

  const renderSwatches = () => {
    const options = [
      ["fogo", "#d63b26"],
      ["mare", "#176b7a"],
      ["serra", "#4f6b3a"],
      ["urbano", "#c2410c"]
    ];
    $("[data-swatches]").innerHTML = options
      .map(([theme, accent]) => `<button class="theme-swatch${current?.theme === theme ? " is-active" : ""}" type="button" style="background:${accent}" data-swatch="${theme}" aria-label="Tema ${theme}"></button>`)
      .join("");
    $$("[data-swatch]").forEach((button) =>
      button.addEventListener("click", () => {
        const option = options.find(([theme]) => theme === button.dataset.swatch);
        $("#f-theme").value = option[0];
        $("#f-accent").value = option[1];
        renderSwatches();
      })
    );
  };

  const populate = (entry) => {
    current = entry;
    dirty = false;
    $("#f-name").value = entry.brand.name || "";
    $("#f-slug").value = entry.slug;
    $("#f-descriptor").value = entry.brand.descriptor || "";
    $("#f-tagline").value = entry.brand.tagline || "";
    $("#f-phone").value = entry.brand.phone || "";
    $("#f-address").value = entry.brand.address || "";
    $("#f-district").value = entry.brand.district || "";
    $("#f-city").value = entry.brand.city || "";
    $("#f-state").value = entry.brand.state || "SP";
    $("#f-theme").value = entry.theme || "fogo";
    $("#f-accent").value = entry.brand.accent || "#d63b26";
    $("#f-min").value = entry.operation?.minOrder || 25;
    $("#f-free").value = entry.operation?.freeDeliveryAbove || 90;
    $("#f-prep").value = entry.operation?.prepBaseMin || 18;
    $("#f-eta").value = entry.operation?.deliveryBaseMin || 42;
    $("#f-open").checked = entry.operation?.demoOpen !== false;
    $("[data-editor-title]").textContent = entry.brand.name || "Cliente";
    $("[data-editor-slug]").textContent = entry.slug;
    $("#f-token").value = tokenStore.get();
    $("#f-remember").checked = Boolean(tokenStore.get());
    try {
      localStorage.removeItem("zappa:studio:token");
    } catch (_error) {
      /* ignore */
    }
    renderSwatches();
    renderMenuEditor();
    $("[data-status-tag]").textContent = entry.status === "draft" ? "rascunho" : "publicado";
    $("[data-status-body]").innerHTML = `<p class="small"><strong>${UI.escapeHTML(entry.brand.name)}</strong><br>${UI.escapeHTML(entry.brand.city)}/${UI.escapeHTML(entry.brand.state)} · ${UI.escapeHTML(entry.slug)}</p><p class="small mt-2">Status: <strong>${UI.escapeHTML(entry.status)}</strong> · ${entry.menu?.items?.length || 0} itens · ${entry.operation?.zones?.length || 0} bairros</p><p class="hint mt-2">Salvar mantém local. Publicar envia para o repositório de dados e atualiza o índice.</p>`;
    const frame = $("iframe[data-preview]");
    if (frame) frame.src = `site.html?tenant=${encodeURIComponent(entry.slug)}&preview=1&v=${Date.now()}`;
  };

  const renderMenuEditor = () => {
    const holder = $("[data-menu-editor]");
    if (!holder || !current) return;
    holder.innerHTML = current.menu.items
      .filter((item) => /^[a-z0-9-]{1,40}$/.test(String(item.id)))
      .map((item) => `<div class="item-editor" data-item="${UI.escapeHTML(item.id)}">
        <span class="mono small">${UI.escapeHTML(String(item.id).slice(0, 2).toUpperCase())}</span>
        <span class="item-editor__name">${UI.escapeHTML(item.name)}<span class="item-editor__meta">${UI.escapeHTML(item.category)}</span></span>
        <input class="input" type="number" min="0" step="0.5" value="${Number(item.price).toFixed(2)}" data-edit-price="${UI.escapeHTML(item.id)}" aria-label="Preço de ${UI.escapeHTML(item.name)}">
        <label class="switch"><input type="checkbox" data-edit-available="${UI.escapeHTML(item.id)}" ${item.available ? "checked" : ""}><span class="switch__track"></span>${item.available ? "ativo" : "esgotado"}</label>
        <span class="mono small">${UI.money(Store.recipeCost(item.id))}</span>
      </div>`)
      .join("");
  };

  const collect = () => {
    if (!current) return null;
    const copy = JSON.parse(JSON.stringify(current));
    copy.brand.name = $("#f-name").value.trim() || "Novo cliente";
    copy.brand.descriptor = $("#f-descriptor").value.trim();
    copy.brand.tagline = $("#f-tagline").value.trim();
    copy.brand.phone = $("#f-phone").value.trim();
    copy.brand.address = $("#f-address").value.trim();
    copy.brand.district = $("#f-district").value.trim();
    copy.brand.city = $("#f-city").value.trim();
    copy.brand.state = $("#f-state").value.trim().toUpperCase();
    copy.theme = $("#f-theme").value;
    copy.brand.accent = $("#f-accent").value;
    copy.operation.minOrder = Number($("#f-min").value) || 0;
    copy.operation.freeDeliveryAbove = Number($("#f-free").value) || 0;
    copy.operation.prepBaseMin = Number($("#f-prep").value) || 18;
    copy.operation.deliveryBaseMin = Number($("#f-eta").value) || 42;
    copy.operation.demoOpen = $("#f-open").checked;
    copy.seo.title = `${copy.brand.name} · ${copy.brand.descriptor} em ${copy.brand.city}`;
    copy.seo.description = copy.brand.tagline;
    copy.menu.items = copy.menu.items.map((item) => {
      const price = $(`[data-edit-price="${item.id}"]`)?.value;
      const available = $(`[data-edit-available="${item.id}"]`)?.checked;
      return { ...item, price: Number(price) || item.price, available: available !== false };
    });
    current = copy;
    return copy;
  };

  const saveDraft = () => {
    const entry = collect();
    if (!entry) return;
    entry.status = "draft";
    try {
      localStorage.setItem(draftKey(entry.slug), JSON.stringify(entry));
      dirty = false;
      toast("Rascunho salvo neste navegador.");
      renderClients();
      $("[data-status-tag]").textContent = "rascunho";
    } catch (_error) {
      toast("Sem espaço para salvar o rascunho.", "error");
    }
  };

  const preview = () => {
    saveDraft();
    const src = `site.html?tenant=${encodeURIComponent(current.slug)}&preview=1&v=${Date.now()}`;
    $("[data-preview]").src = src;
    window.open(src, "_blank", "noopener");
    toast("Prévia aberta. O rascunho local alimenta esta prévia.");
  };

  const exportJSON = () => {
    const entry = collect();
    UI.download(`tenant-${entry.slug}.json`, JSON.stringify(entry, null, 2), "application/json");
    toast("JSON exportado.");
  };

  const confirmDiscard = async (action) => {
    if (!dirty) return true;
    return UI.confirmDialog({
      title: "Alterações não salvas",
      message: `Você tem alterações não salvas. ${action} descarta essas alterações.`,
      confirmLabel: "Descartar e continuar",
      cancelLabel: "Continuar editando"
    });
  };

  const newClient = async () => {
    if (!(await confirmDiscard("Criar outro cliente"))) return;
    const base = publicProjection(JSON.parse(JSON.stringify(tenant)));
    const slug = `cliente-${Date.now().toString(36).slice(-4)}`;
    base.slug = slug;
    base.status = "draft";
    base.brand = {
      ...base.brand,
      name: "Novo cliente",
      short: "Novo",
      descriptor: "Pastelaria",
      tagline: "Uma nova casa na mesma base",
      subtagline: "Marca, cardápio e operação configurados no Studio.",
      phone: "(00) 00000-0000",
      address: "Rua do cliente",
      district: "Centro",
      city: "Cidade",
      state: "SP",
      mark: "N",
      accent: "#d63b26"
    };
    base.seo = { title: "Novo cliente · Pastelaria", description: base.brand.tagline };
    base.operation.demoOpen = true;
    base.operation.pause = { active: false, reason: "" };
    scrubIdentity(base);
    localStorage.setItem(draftKey(slug), JSON.stringify(base));
    current = base;
    populate(base);
    renderClients();
    toast(`Cliente ${slug} criado como rascunho.`);
  };

  const duplicate = async () => {
    if (!current) return;
    if (!(await confirmDiscard("Duplicar o cliente"))) return;
    const base = publicProjection(collect());
    const suffix = `-copia-${Date.now().toString(36).slice(-3)}`;
    const slug = `${base.slug.slice(0, Math.max(1, 48 - suffix.length))}${suffix}`;
    base.slug = slug;
    base.status = "draft";
    base.brand.name = `${base.brand.name} (cópia)`;
    base.brand.phone = "(00) 00000-0000";
    base.brand.address = "Rua do cliente";
    base.brand.district = "Centro";
    base.brand.city = "Cidade";
    base.brand.state = "SP";
    base.seo.title = `${base.brand.name} · ${base.brand.descriptor}`;
    scrubIdentity(base);
    localStorage.setItem(draftKey(slug), JSON.stringify(base));
    current = base;
    populate(base);
    renderClients();
    toast("Cliente duplicado como rascunho.");
  };

  const selectClient = async (slug) => {
    if (!(await confirmDiscard("Trocar de cliente"))) return;
    try {
      const entry = await loadTenant(slug);
      populate(entry);
      renderClients();
    } catch (_error) {
      toast("Não foi possível carregar o cliente.", "error");
    }
  };

  const b64 = (text) => {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
    return btoa(binary);
  };

  const github = async (path, options = {}) => {
    const token = $("#f-token").value.trim() || tokenStore.get();
    if (!token) throw new Error("Informe um token fine-grained com Contents: Read and write.");
    const response = await fetch(path, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(options.headers || {})
      }
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.message || `GitHub HTTP ${response.status}`);
    }
    return response.json();
  };

  const publish = async () => {
    const entry = collect();
    if (!entry) return;
    const status = $("[data-publish-status]");
    const checks = [
      ["Nome", String(entry.brand.name || "").trim().length >= 2],
      ["Endereço", String(entry.brand.address || "").trim().length >= 2],
      ["Cardápio", entry.menu.items.length > 0],
      ["Preços", entry.menu.items.every((item) => Number(item.price) > 0)],
      ["Bairros", entry.operation.zones.length > 0]
    ];
    const failed = checks.filter(([, ok]) => !ok).map(([label]) => label);
    if (failed.length) {
      status.textContent = `Checagem: ajuste ${failed.join(", ")} antes de publicar.`;
      toast(`Ajuste antes de publicar: ${failed.join(", ")}.`, "error");
      return;
    }
    const token = $("#f-token").value.trim();
    if (!token) {
      status.textContent = "Falta o token. O rascunho continua salvo localmente.";
      toast("Informe o token para publicar.", "error");
      return;
    }
    if ($("#f-remember").checked) tokenStore.set(token);
    else tokenStore.clear();
    status.textContent = "Publicando cliente…";
    try {
      assertSlug(entry.slug);
      entry.status = "published";
      entry.dataVersion = Number(entry.dataVersion || 0) + 1;
      const publicEntry = publicProjection(entry);
      const path = `${API}/tenants/${entry.slug}.json`;
      const existing = await fetch(path, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
      let sha;
      if (existing.ok) {
        const payload = await existing.json();
        sha = payload.sha;
      }
      const body = {
        message: `Atualiza cliente ${entry.slug} pelo Studio`,
        content: b64(JSON.stringify(publicEntry, null, 2)),
        branch: "main",
        ...(sha ? { sha } : {})
      };
      await github(path, { method: "PUT", body: JSON.stringify(body) });

      /* atualiza o índice */
      const indexPath = `${API}/tenants/index.json`;
      const indexResponse = await fetch(indexPath, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
      if (indexResponse.ok) {
        const indexPayload = await indexResponse.json();
        const indexBytes = Uint8Array.from(atob(indexPayload.content.replace(/\n/g, "")), (char) => char.charCodeAt(0));
        const indexJSON = JSON.parse(new TextDecoder().decode(indexBytes));
        const nextEntry = summary({ ...entry, status: "published" });
        const nextIndex = Array.isArray(indexJSON) ? indexJSON.filter((row) => row.slug !== entry.slug).concat(nextEntry) : [nextEntry];
        await github(indexPath, { method: "PUT", body: JSON.stringify({ message: "Atualiza índice de clientes", content: b64(JSON.stringify(nextIndex, null, 2)), branch: "main", sha: indexPayload.sha }) });
      }
      entry.status = "published";
      localStorage.removeItem(draftKey(entry.slug));
      current.status = "published";
      dirty = false;
      published = published.filter((row) => row.slug !== entry.slug).concat(summary(entry));
      renderClients();
      status.textContent = `Publicado: ${entry.slug}.json · ${new Date().toLocaleTimeString("pt-BR")}`;
      toast("Cliente publicado no repositório de dados.");
    } catch (error) {
      status.textContent = `Falha: ${error.message}`;
      toast(error.message, "error");
    }
  };

  const unpublish = async () => {
    const entry = collect();
    if (!entry) return;
    const status = $("[data-publish-status]");
    const token = $("#f-token").value.trim() || tokenStore.get();
    if (!token) {
      status.textContent = "Falta o token para despublicar.";
      toast("Informe o token para despublicar.", "error");
      return;
    }
    entry.status = "draft";
    status.textContent = "Despublicando cliente…";
    try {
      assertSlug(entry.slug);
      const path = `${API}/tenants/${entry.slug}.json`;
      const existing = await fetch(path, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
      let sha;
      if (existing.ok) {
        const payload = await existing.json();
        sha = payload.sha;
      }
      if (sha) {
        await github(path, {
          method: "DELETE",
          body: JSON.stringify({
            message: `Despublica cliente ${entry.slug} pelo Studio`,
            sha,
            branch: "main"
          })
        });
      }
      const indexPath = `${API}/tenants/index.json`;
      const indexResponse = await fetch(indexPath, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
      if (indexResponse.ok) {
        const indexPayload = await indexResponse.json();
        const indexBytes = Uint8Array.from(atob(indexPayload.content.replace(/\n/g, "")), (char) => char.charCodeAt(0));
        const indexJSON = JSON.parse(new TextDecoder().decode(indexBytes));
        const nextIndex = Array.isArray(indexJSON)
          ? indexJSON.filter((row) => row.slug !== entry.slug)
          : [];
        await github(indexPath, {
          method: "PUT",
          body: JSON.stringify({ message: "Remove cliente despublicado do índice", content: b64(JSON.stringify(nextIndex, null, 2)), branch: "main", sha: indexPayload.sha })
        });
      }
      localStorage.setItem(draftKey(entry.slug), JSON.stringify(entry));
      current.status = "draft";
      dirty = false;
      published = published.filter((row) => row.slug !== entry.slug);
      renderClients();
      $("[data-status-tag]").textContent = "rascunho";
      status.textContent = `Despublicado: ${entry.slug} · arquivo removido do repositório · ${new Date().toLocaleTimeString("pt-BR")}`;
      toast("Cliente despublicado; o arquivo saiu do ar e o rascunho continua local.");
    } catch (error) {
      status.textContent = `Falha: ${error.message}`;
      toast(error.message, "error");
    }
  };

  const bind = () => {
    $("[data-new]").addEventListener("click", newClient);
    $("[data-duplicate]").addEventListener("click", duplicate);
    $("[data-save]").addEventListener("click", saveDraft);
    $("[data-preview-open]").addEventListener("click", preview);
    $("[data-export]").addEventListener("click", exportJSON);
    $("[data-publish]").addEventListener("click", publish);
    $("[data-unpublish]").addEventListener("click", unpublish);
    const markDirty = (event) => {
      if (event.target.closest("#f-token, #f-remember")) return;
      dirty = true;
    };
    document.addEventListener("input", markDirty);
    document.addEventListener("change", markDirty);
    $$("[data-device]").forEach((button) =>
      button.addEventListener("click", () => {
        $$("[data-device]").forEach((entry) => entry.classList.toggle("is-active", entry === button));
        document.querySelector(".studio-preview")?.classList.toggle("is-mobile", button.dataset.device === "mobile");
      })
    );
    $("#f-theme").addEventListener("change", () => {
      const accents = { fogo: "#d63b26", mare: "#176b7a", serra: "#4f6b3a", urbano: "#c2410c" };
      $("#f-accent").value = accents[$("#f-theme").value] || "#d63b26";
      renderSwatches();
    });
  };

  ready.then(async ({ tenant: loaded, tenants }) => {
    tenant = loaded;
    await Store.ready;
    published = tenants;
    const studioParams = new URLSearchParams(location.search);
    const requested = studioParams.get("client") || studioParams.get("tenant") || loaded.slug;
    try {
      const entry = await loadTenant(requested);
      const indexEntry = tenants.find((row) => row.slug === entry.slug);
      if (indexEntry?.status) entry.status = indexEntry.status;
      populate(entry);
    } catch (_error) {
      populate(tenant);
    }
    renderClients();
    bind();
    $("[data-preview]").src = `site.html?tenant=${encodeURIComponent(current.slug)}&preview=1&v=${Date.now()}`;
  });
})();
