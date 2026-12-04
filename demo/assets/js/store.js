/* Pastel do Zappa · núcleo de demonstração.
   Um único estado por tenant no localStorage. Pedido, cozinha, entrega,
   estoque, fidelidade, Pastéis, jogo e financeiro leem e escrevem aqui.
   Sem backend: as regras são aplicadas no navegador e cada mutação é
   auditada. Em produção, estas mesmas regras pertencem ao servidor. */

(function () {
  "use strict";

  const VERSION = 9;
  const FINAL = ["entregue", "retirado", "servido", "cancelado"];
  const ACTIVE = ["recebido", "confirmado", "producao", "pronto", "entrega"];
  const listeners = new Set();
  let tenant = null;
  let slug = null;
  let state = null;
  let isPreview = false;
  let initPromise = null;

  const storage = {
    get(key) {
      try {
        return localStorage.getItem(key);
      } catch (_error) {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value);
        return true;
      } catch (_error) {
        return false;
      }
    },
    remove(key) {
      try {
        localStorage.removeItem(key);
      } catch (_error) {
        /* ignore */
      }
    }
  };

  const surface = window.Zappa?.surface || "public";
  const opsSurface = surface === "ops";

  const now = () => new Date().toISOString();
  const round = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const uid = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const digits = (value) => String(value || "").replace(/\D/g, "");
  const localDateKey = (value) => {
    const d = value instanceof Date ? value : new Date(value);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const todayKey = () => localDateKey(new Date());
  const orderPrefix = () => {
    const custom = String(tenant?.brand?.orderPrefix || "").replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase();
    if (custom) return custom;
    const fromSlug = String(tenant?.slug || "zp").replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase();
    return fromSlug || "ZP";
  };
  const hash = (value) => {
    let h = 2166136261;
    for (const char of String(value)) {
      h ^= char.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  };
  const timeAgo = (iso) => {
    const diff = Math.max(0, Date.now() - new Date(iso).getTime());
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return "agora";
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  };

  const stateKey = () => `zappa:state:v${VERSION}:${surface}:${slug}${isPreview ? ":preview" : ""}`;
  const cartKey = () => `zappa:cart:v${VERSION}:${surface}:${slug}${isPreview ? ":preview" : ""}`;
  const ordersKey = () => `zappa:orders:v${VERSION}:${slug}${isPreview ? ":preview" : ""}`;
  const publicKey = () => `zappa:public:v${VERSION}:${slug}${isPreview ? ":preview" : ""}`;
  const publicWritesKey = () => `zappa:publicwrites:v${VERSION}:${slug}${isPreview ? ":preview" : ""}`;
  const counterKey = () => `zappa:counter:v${VERSION}:${slug}${isPreview ? ":preview" : ""}`;
  const resetKey = () => `zappa:reset:v${VERSION}:${slug}`;

  const emit = () => {
    listeners.forEach((listener) => {
      try {
        listener(state);
      } catch (error) {
        console.error(error);
      }
    });
  };

  const save = () => {
    if (!slug || !state) return false;
    return storage.set(stateKey(), JSON.stringify(state));
  };

  const mergeSharedOrders = () => {
    if (!state) return;
    const raw = storage.get(ordersKey());
    if (raw) {
      try {
        const shared = JSON.parse(raw);
        if (Array.isArray(shared)) {
          const byId = new Map(state.orders.map((order) => [order.id, order]));
          shared.forEach((order) => {
            if (!order?.id || !order.public) return;
            const local = byId.get(order.id);
            const localAt = new Date(local?.updatedAt || 0).getTime();
            const sharedAt = new Date(order.updatedAt || 0).getTime();
            if (!local || sharedAt >= localAt) byId.set(order.id, order);
            if (order.customer?.id && !state.customers.some((entry) => entry.id === order.customer.id)) {
              state.customers.push({
                id: order.customer.id,
                name: order.customer.name || "Cliente",
                firstName: String(order.customer.name || "Cliente").split(" ")[0],
                phone: order.customer.phone || "",
                whatsapp: "",
                email: order.customer.email || "",
                birthday: "",
                address: order.address || null,
                orders: 0,
                spent: 0,
                points: 0,
                pasteis: 0,
                stamps: 0,
                consent: { marketing: false, whatsapp: false, email: false },
                createdAt: order.createdAt || now(),
                updatedAt: order.updatedAt || order.createdAt || now(),
                notes: ""
              });
            }
          });
          state.orders = [...byId.values()];
        }
      } catch (_error) {
        /* payload inválido é ignorado */
      }
    }
    const maxCode = state.orders.reduce((max, order) => {
      const match = String(order.code || "").match(/(\d+)(?:-[A-Z0-9]+)?$/);
      return Math.max(max, Number(match?.[1] || 0));
    }, 0);
    state.counters.order = Math.max(
      Number(state.counters.order || 1045),
      maxCode + 1,
      Number(storage.get(counterKey()) || 0)
    );
  };

  const publicProjection = () => {
    if (!state) return null;
    const publicCustomerIds = new Set(
      [state.customer, ...(state.orders || []).filter((order) => order.public).map((order) => order.customer?.id)].filter(Boolean)
    );
    const loyaltyByCustomer = {};
    (state.customers || []).forEach((customer) => {
      if (!publicCustomerIds.has(customer.id)) return;
      loyaltyByCustomer[customer.id] = {
        points: Number(customer.points || 0),
        pasteis: Number(customer.pasteis || 0),
        stamps: Number(customer.stamps || 0),
        orders: Number(customer.orders || 0),
        spent: Number(customer.spent || 0),
        updatedAt: customer.updatedAt || ""
      };
    });
    const settings = clone(state.settings);
    delete settings.fees;
    const menu = clone(state.menu);
    (menu.items || []).forEach((item) => delete item.recipeId);
    return {
      version: VERSION,
      updatedAt: now(),
      settings,
      menu,
      coupons: clone(state.coupons),
      missions: clone(state.missions),
      rewards: clone(state.rewards),
      loyaltyByCustomer,
      loyaltyLedger: (state.loyalty?.ledger || [])
        .filter((entry) => publicCustomerIds.has(entry.customerId))
        .slice(0, 200)
        .map((entry) => ({
          id: entry.id,
          at: entry.at,
          customerId: entry.customerId,
          currency: entry.currency,
          amount: entry.amount,
          source: entry.source,
          ref: entry.ref
        }))
    };
  };

  const publishPublicState = () => {
    if (!opsSurface || !state) return;
    const projection = publicProjection();
    if (projection) storage.set(publicKey(), JSON.stringify(projection));
  };

  const mergePublicState = () => {
    if (opsSurface || !state) return;
    const raw = storage.get(publicKey());
    if (!raw) return;
    try {
      const projection = JSON.parse(raw);
      if (Number(projection.version) !== VERSION) return;
      if (projection.settings) state.settings = { ...state.settings, ...projection.settings };
      if (projection.menu) {
        state.menu = clone(projection.menu);
        state.cart.lines = (state.cart.lines || []).map((line) => {
          try {
            return normalizeLine(line);
          } catch (_error) {
            return line;
          }
        });
      }
      if (Array.isArray(projection.coupons)) {
        const byCode = new Map((state.coupons || []).map((coupon) => [coupon.code, coupon]));
        projection.coupons.forEach((coupon) => {
          const local = byCode.get(coupon.code);
          if (local) {
            local.used = Math.max(Number(local.used || 0), Number(coupon.used || 0));
            local.active = coupon.active !== false;
            local.maxUses = Number(coupon.maxUses || local.maxUses || 0);
            local.value = Number(coupon.value ?? local.value ?? 0);
            local.min = Number(coupon.min ?? local.min ?? 0);
            local.type = coupon.type || local.type;
            local.label = coupon.label ?? local.label;
            local.rule = coupon.rule ?? local.rule;
            local.expiresAt = coupon.expiresAt ?? local.expiresAt;
          } else {
            byCode.set(coupon.code, coupon);
          }
        });
        state.coupons = [...byCode.values()];
      }
      if (Array.isArray(projection.missions)) {
        const byId = new Map((state.missions || []).map((mission) => [mission.id, mission]));
        projection.missions.forEach((remote) => {
          const local = byId.get(remote.id);
          if (!local) {
            byId.set(remote.id, remote);
            return;
          }
          if (local.claimedAt && !remote.claimedAt) return;
          if (remote.claimedAt && (!local.claimedAt || remote.claimedAt >= local.claimedAt)) {
            local.claimedAt = remote.claimedAt;
            local.status = "resgatada";
          }
          local.progress = Math.max(Number(local.progress || 0), Number(remote.progress || 0));
        });
        state.missions = [...byId.values()];
      }
      if (Array.isArray(projection.rewards)) state.rewards = clone(projection.rewards);
      const loyalty = projection.loyaltyByCustomer || {};
      state.customers = (state.customers || []).map((customer) => {
        const remote = loyalty[customer.id];
        if (!remote) return customer;
        const remoteAt = new Date(remote.updatedAt || 0).getTime();
        const localAt = new Date(customer.updatedAt || 0).getTime();
        if (remoteAt && remoteAt < localAt) return customer;
        return {
          ...customer,
          points: Number(remote.points || 0),
          pasteis: Number(remote.pasteis || 0),
          stamps: Number(remote.stamps || 0),
          orders: Number(remote.orders || 0),
          spent: Number(remote.spent || 0),
          updatedAt: remote.updatedAt || customer.updatedAt
        };
      });
      if (Array.isArray(projection.loyaltyLedger)) {
        const byId = new Map((state.loyalty?.ledger || []).map((entry) => [entry.id, entry]));
        projection.loyaltyLedger.forEach((entry) => byId.set(entry.id, entry));
        state.loyalty.ledger = [...byId.values()].slice(0, 300);
      }
    } catch (_error) {
      /* projeção inválida é ignorada */
    }
  };

  const publishPublicWrites = () => {
    if (opsSurface || !state) return;
    storage.set(
      publicWritesKey(),
      JSON.stringify({
        version: VERSION,
        updatedAt: now(),
        coupons: clone(state.coupons || []),
        missions: clone(state.missions || []),
        customers: (state.customers || []).map((customer) => ({
          id: customer.id,
          points: Number(customer.points || 0),
          pasteis: Number(customer.pasteis || 0),
          stamps: Number(customer.stamps || 0),
          orders: Number(customer.orders || 0),
          spent: Number(customer.spent || 0),
          updatedAt: customer.updatedAt || ""
        })),
        loyaltyLedger: (state.loyalty?.ledger || []).slice(0, 200).map((entry) => ({
          id: entry.id,
          at: entry.at,
          customerId: entry.customerId,
          currency: entry.currency,
          amount: entry.amount,
          source: entry.source,
          ref: entry.ref
        }))
      })
    );
  };

  const mergePublicWrites = () => {
    if (!opsSurface || !state) return;
    const raw = storage.get(publicWritesKey());
    if (!raw) return;
    try {
      const payload = JSON.parse(raw);
      if (Number(payload.version) !== VERSION) return;
      const byCode = new Map((state.coupons || []).map((coupon) => [coupon.code, coupon]));
      (payload.coupons || []).forEach((coupon) => {
        const local = byCode.get(coupon.code);
        if (local) {
          local.used = Math.max(Number(local.used || 0), Number(coupon.used || 0));
          local.reserved = Math.max(Number(local.reserved || 0), Number(coupon.reserved || 0));
        } else if (coupon.code) {
          byCode.set(coupon.code, { ...coupon });
        }
      });
      state.coupons = [...byCode.values()];
      (payload.missions || []).forEach((remote) => {
        const local = state.missions.find((mission) => mission.id === remote.id);
        if (!local) return;
        if (remote.claimedAt && (!local.claimedAt || remote.claimedAt >= local.claimedAt)) {
          local.claimedAt = remote.claimedAt;
          local.status = "resgatada";
        }
      });
      (payload.customers || []).forEach((remote) => {
        const local = state.customers.find((customer) => customer.id === remote.id);
        if (!local) return;
        const remoteAt = new Date(remote.updatedAt || 0).getTime();
        const localAt = new Date(local.updatedAt || 0).getTime();
        if (remoteAt && remoteAt < localAt) return;
        local.points = Number(remote.points || 0);
        local.pasteis = Number(remote.pasteis || 0);
        local.stamps = Number(remote.stamps || 0);
        local.orders = Number(remote.orders || 0);
        local.spent = Number(remote.spent || 0);
        local.updatedAt = remote.updatedAt || local.updatedAt;
      });
      const byId = new Map((state.loyalty?.ledger || []).map((entry) => [entry.id, entry]));
      (payload.loyaltyLedger || []).forEach((entry) => byId.set(entry.id, entry));
      state.loyalty.ledger = [...byId.values()].slice(0, 300);
    } catch (_error) {
      /* payload inválido é ignorado */
    }
  };

  const publishSharedOrders = () => {
    if (!state) return;
    const shared = state.orders.filter((order) => order.public);
    if (shared.length) storage.set(ordersKey(), JSON.stringify(shared));
  };

  const commit = (silent = false) => {
    if (state) state.updatedAt = now();
    const saved = save();
    if (!saved) throw new Error("Não foi possível gravar o estado deste navegador. Verifique o espaço e tente novamente.");
    publishSharedOrders();
    if (opsSurface) publishPublicState();
    else publishPublicWrites();
    if (!silent) emit();
  };

  const addAudit = (action, detail, actor = "sistema", ref = "") => {
    state.audit.unshift({
      id: uid("aud"),
      at: now(),
      action,
      detail,
      actor,
      ref,
      tone: "info"
    });
    state.audit = state.audit.slice(0, 260);
  };

  const logSystem = (action, detail, ref = "") => {
    addAudit(action, detail, "sistema", ref);
    addEvent("console", action, detail, ref, "info");
    commit();
  };

  const addEvent = (module, title, detail, code = "", tone = "info") => {
    state.events.unshift({
      id: uid("ev"),
      at: now(),
      module,
      title,
      detail,
      code,
      tone
    });
    state.events = state.events.slice(0, 120);
  };

  /* ------------------------------------------------------------------ */
  /* cardápio, linhas e totais                                          */
  /* ------------------------------------------------------------------ */

  const menu = () => state.menu.items;
  const categories = () => state.menu.categories;
  const item = (id) => state.menu.items.find((entry) => entry.id === id) || null;

  const recipeFor = (itemId) => (state.inventory?.recipes || []).find((recipe) => recipe.itemId === itemId) || null;

  const recipeCost = (itemId, seen = new Set()) => {
    if (seen.has(itemId)) return 0;
    seen.add(itemId);
    const entry = item(itemId);
    if (!entry) return 0;
    if (entry.components?.length) {
      return entry.components.reduce((sum, component) => sum + recipeCost(component.itemId, seen) * component.qty, 0);
    }
    const recipe = recipeFor(itemId);
    if (!recipe) return 0;
    return recipe.components.reduce((sum, component) => {
      const ingredient = (state.inventory?.ingredients || []).find((row) => row.id === component.ingredientId);
      return sum + (ingredient ? ingredient.avgCost * component.qty : 0);
    }, 0);
  };

  const recipeComponents = (itemId, multiplier = 1, seen = new Set()) => {
    if (seen.has(itemId)) return [];
    const entry = item(itemId);
    if (!entry) return [];
    if (entry.components?.length) {
      seen.add(itemId);
      return entry.components.flatMap((component) =>
        recipeComponents(component.itemId, component.qty * multiplier, seen)
      );
    }
    const recipe = recipeFor(itemId);
    if (!recipe) return [];
    return recipe.components.map((component) => ({
      ingredientId: component.ingredientId,
      qty: component.qty * multiplier
    }));
  };

  const EXTRA_INGREDIENTS = {
    queijo: { id: "queijo", qty: 0.03 },
    catupiry: { id: "catupiry", qty: 0.03 },
    ovo: { id: "ovo", qty: 1 },
    milho: { id: "milho", qty: 0.03 },
    goiabada: { id: "goiabada", qty: 0.04 },
    presunto: { id: "presunto", qty: 0.03 },
    calabresa: { id: "calabresa", qty: 0.03 }
  };

  const REMOVED_INGREDIENTS = {
    azeitona: "azeitona",
    cebola: "cebola",
    ovo: "ovo",
    "cheiro verde": "cebola",
    tomate: "tomate",
    "oregano": "oregano",
    "orégano": "oregano"
  };

  const lineComponents = (line) => {
    const merged = new Map();
    const add = (ingredientId, qty) => {
      if (!ingredientId || !qty) return;
      merged.set(ingredientId, round((merged.get(ingredientId) || 0) + qty));
    };
    const sizeFactor = line.size?.id === "mini" ? 0.7 : 1;
    recipeComponents(line.itemId, line.qty * sizeFactor).forEach((component) => add(component.ingredientId, component.qty));
    (line.extras || []).forEach((extra) => {
      const spec = EXTRA_INGREDIENTS[extra.id];
      if (spec) add(spec.id, spec.qty * line.qty);
    });
    (line.removed || []).forEach((name) => {
      const ingredientId = REMOVED_INGREDIENTS[String(name || "").toLowerCase()];
      if (ingredientId) add(ingredientId, -line.qty);
    });
    return [...merged.entries()]
      .map(([ingredientId, qty]) => ({ ingredientId, qty: round(qty) }))
      .filter((component) => component.qty > 0.0001);
  };

  const lineCost = (line) =>
    lineComponents(line).reduce((sum, component) => {
      const ingredient = (state.inventory?.ingredients || []).find((entry) => entry.id === component.ingredientId);
      return sum + (ingredient ? Number(ingredient.avgCost || 0) * component.qty : 0);
    }, 0);

  const sizeOf = (entry, sizeId) =>
    entry?.sizes?.length ? entry.sizes.find((size) => size.id === sizeId) || entry.sizes[0] : null;

  const extraOf = (entry, extraId) => entry?.extras?.find((extra) => extra.id === extraId) || null;

  const normalizeLine = (raw) => {
    const entry = item(raw.itemId);
    if (!entry) throw new Error("Item não encontrado.");
    if (!entry.available) throw new Error(`${entry.name} está indisponível agora.`);
    const qty = clamp(Number(raw.qty) || 1, 1, 20);
    const size = sizeOf(entry, raw.sizeId || raw.size?.id);
    const extras = (raw.extras || [])
      .map((extra) => (typeof extra === "string" ? extra : extra?.id))
      .map((id) => extraOf(entry, id))
      .filter(Boolean);
    const unitPrice = round(Number(entry.price) + (size?.delta || 0) + extras.reduce((sum, extra) => sum + extra.price, 0));
    return {
      lineId: raw.lineId || uid("ln"),
      itemId: entry.id,
      name: entry.name,
      qty,
      size: size ? { id: size.id, name: size.name, delta: size.delta } : null,
      extras: extras.map((extra) => ({ id: extra.id, name: extra.name, price: extra.price })),
      removed: Array.isArray(raw.removed) ? raw.removed.slice(0, 8) : [],
      note: String(raw.note || "").slice(0, 120),
      unitPrice,
      total: round(unitPrice * qty),
      components: entry.components ? clone(entry.components) : null,
      category: entry.category
    };
  };

  const validateCoupon = (code, subtotal, mode) => {
    const normalized = String(code || "").trim().toUpperCase();
    if (!normalized) return { ok: false, reason: "Informe um cupom." };
    const coupon = state.coupons.find((entry) => entry.code === normalized);
    if (!coupon) return { ok: false, reason: "Cupom não encontrado." };
    if (!coupon.active) return { ok: false, reason: "Cupom desativado." };
    if (coupon.expiresAt && coupon.expiresAt < todayKey()) return { ok: false, reason: "Cupom expirado." };
    if (Number(coupon.used || 0) + Number(coupon.reserved || 0) >= coupon.maxUses) return { ok: false, reason: "Cupom esgotado." };
    if (Number(coupon.min) > subtotal) {
      return { ok: false, reason: `Cupom válido a partir de ${money(coupon.min)}.` };
    }
    if (coupon.type === "free_delivery" && mode !== "entrega") {
      return { ok: false, reason: "Frete grátis vale apenas para entrega." };
    }
    let discount = 0;
    if (coupon.type === "percent") discount = round((subtotal * Number(coupon.value)) / 100);
    if (coupon.type === "fixed") discount = Math.min(Number(coupon.value), subtotal);
    return { ok: true, coupon, discount: Math.min(discount, subtotal), freeDelivery: coupon.type === "free_delivery" };
  };

  const totalsFor = (lines, mode, zone, couponCode) => {
    const subtotal = round(lines.reduce((sum, line) => sum + line.total, 0));
    const isCartEmpty = lines.length === 0;
    let fee = 0;
    if (!isCartEmpty && mode === "entrega" && zone) fee = Number(zone.fee) || 0;
    if (!isCartEmpty && mode === "entrega" && subtotal >= Number(state.settings.freeDeliveryAbove || 0)) fee = 0;
    const couponResult = couponCode ? validateCoupon(couponCode, subtotal, mode) : { ok: false };
    let discount = couponResult.ok ? couponResult.discount : 0;
    if (couponResult.ok && couponResult.freeDelivery) fee = 0;
    discount = Math.min(discount, subtotal);
    const total = round(subtotal - discount + fee);
    const prep = Math.max(0, ...lines.map((line) => Number(item(line.itemId)?.prepMin) || 8));
    const queue = activeOrders().length;
    const base = Number(state.settings.prepBaseMin) || 18;
    const modeMin = mode === "entrega" ? Number(zone?.eta || state.settings.deliveryBaseMin || 42) : 6;
    const eta = Math.round(base + prep + modeMin + queue * 1.6);
    const minOrder = isCartEmpty ? 0 : Math.max(
      Number(state.settings.minOrder) || 0,
      mode === "entrega" ? Number(zone?.min) || 0 : 0
    );
    return {
      subtotal,
      discount,
      fee,
      total,
      coupon: couponResult,
      min: minOrder,
      shortfall: isCartEmpty ? 0 : Math.max(0, minOrder - subtotal),
      eta,
      count: lines.reduce((sum, line) => sum + line.qty, 0)
    };
  };

  const cartTotals = () => {
    const cart = state.cart;
    const zone = state.settings.zones.find((entry) => entry.id === cart.zoneId) || state.settings.zones[0];
    return totalsFor(cart.lines, cart.mode, zone, cart.coupon);
  };

  const cartCount = () => state.cart.lines.reduce((sum, line) => sum + line.qty, 0);

  /* ------------------------------------------------------------------ */
  /* carrinho                                                           */
  /* ------------------------------------------------------------------ */

  const addToCart = (itemId, options = {}) => {
    const line = normalizeLine({ ...options, itemId, qty: options.qty || 1 });
    const signature = JSON.stringify([line.itemId, line.size?.id, line.extras.map((e) => e.id).sort(), line.removed.slice().sort(), line.note]);
    const existing = state.cart.lines.find(
      (entry) => JSON.stringify([entry.itemId, entry.size?.id, entry.extras.map((e) => e.id).sort(), entry.removed.slice().sort(), entry.note]) === signature
    );
    if (existing) {
      existing.qty = clamp(existing.qty + line.qty, 1, 20);
      existing.total = round(existing.unitPrice * existing.qty);
    } else {
      state.cart.lines.push(line);
    }
    state.cart.updatedAt = now();
    if (!state.cart.createdAt) state.cart.createdAt = now();
    commit();
    return line;
  };

  const updateCartLine = (lineId, qty) => {
    const line = state.cart.lines.find((entry) => entry.lineId === lineId);
    if (!line) return;
    if (qty <= 0) {
      state.cart.lines = state.cart.lines.filter((entry) => entry.lineId !== lineId);
    } else {
      line.qty = clamp(qty, 1, 20);
      line.total = round(line.unitPrice * line.qty);
    }
    state.cart.updatedAt = now();
    commit();
  };

  const removeCartLine = (lineId) => {
    state.cart.lines = state.cart.lines.filter((entry) => entry.lineId !== lineId);
    state.cart.updatedAt = now();
    commit();
  };

  const setCart = (patch, silent = false) => {
    Object.assign(state.cart, patch);
    state.cart.updatedAt = now();
    commit(silent);
  };

  const clearCart = () => {
    const profile = state.customers.find((entry) => entry.id === state.customer) || state.customers[0];
    state.cart = {
      lines: [],
      mode: "entrega",
      zoneId: state.settings.zones[0]?.id || "",
      payment: "pix",
      coupon: "",
      notes: "",
      address: profile?.address ? clone(profile.address) : { street: "", number: "", complement: "", district: "", city: state.tenantCity || "", zip: "" },
      table: null,
      createdAt: null,
      updatedAt: now()
    };
    commit();
  };

  /* ------------------------------------------------------------------ */
  /* pedidos                                                            */
  /* ------------------------------------------------------------------ */

  const findOrder = (code) => {
    const normalized = String(code || "").trim().toUpperCase().replace(/\s+/g, "");
    return state.orders.find((order) => order.code.replace(/\s+/g, "") === normalized) || null;
  };

  const orderById = (id) => state.orders.find((order) => order.id === id) || null;
  const activeOrders = () => state.orders.filter((order) => ACTIVE.includes(order.status));
  const kitchenOrders = () => activeOrders().filter((order) => ["recebido", "confirmado", "producao", "pronto"].includes(order.status));
  const deliveryOrders = () => state.orders.filter((order) => order.mode === "entrega" && order.status !== "cancelado");

  const isLate = (order) => {
    const target = Number(order.eta || 40);
    const elapsed = (Date.now() - new Date(order.createdAt).getTime()) / 60000;
    return elapsed > target;
  };

  const orderProgress = (order) => {
    if (order.status === "cancelado") return 100;
    const steps = order.mode === "entrega"
      ? ["recebido", "confirmado", "producao", "pronto", "entrega", "entregue"]
      : order.mode === "retirada"
      ? ["recebido", "confirmado", "producao", "pronto", "retirado"]
      : ["recebido", "confirmado", "producao", "pronto", "servido"];
    const index = steps.indexOf(order.status);
    return index < 0 ? 0 : Math.round((index / (steps.length - 1)) * 100);
  };

  const orderSteps = (order) => {
    if (order.mode === "entrega") {
      return [
        { key: "recebido", label: "Pedido recebido" },
        { key: "confirmado", label: "Confirmado" },
        { key: "producao", label: "Na chapa" },
        { key: "pronto", label: "Embalado" },
        { key: "entrega", label: "Saiu para entrega" },
        { key: "entregue", label: "Entregue" }
      ];
    }
    if (order.mode === "retirada") {
      return [
        { key: "recebido", label: "Pedido recebido" },
        { key: "confirmado", label: "Confirmado" },
        { key: "producao", label: "Na chapa" },
        { key: "pronto", label: "Pronto para retirada" },
        { key: "retirado", label: "Retirado" }
      ];
    }
    return [
      { key: "recebido", label: "Pedido recebido" },
      { key: "confirmado", label: "Confirmado" },
      { key: "producao", label: "Na chapa" },
      { key: "pronto", label: "Pronto" },
      { key: "servido", label: "Servido na mesa" }
    ];
  };

  const orderStatusLabel = (order) => {
    if (order.status === "recebido" && order.payment?.status === "pendente") return "Aguardando Pix";
    return window.Zappa?.statusLabel(order.status) || order.status;
  };

  const logStatus = (order, status, by = "sistema", note = "") => {
    order.status = status;
    order.updatedAt = now();
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({ status, at: now(), by, note });
    if (status === "confirmado") order.acceptedAt = order.acceptedAt || now();
    if (status === "producao") order.startedAt = order.startedAt || now();
    if (status === "pronto") order.readyAt = order.readyAt || now();
    if (status === "entrega") order.dispatchedAt = order.dispatchedAt || now();
    if (FINAL.includes(status)) order.closedAt = order.closedAt || now();
  };

  const stockShortagesForOrder = (order) => {
    const need = new Map();
    order.items.forEach((line) => {
      lineComponents(line).forEach((component) => {
        need.set(component.ingredientId, (need.get(component.ingredientId) || 0) + component.qty);
      });
    });
    const shortages = [];
    need.forEach((qty, ingredientId) => {
      const ingredient = (state.inventory?.ingredients || []).find((entry) => entry.id === ingredientId);
      if (!ingredient) return;
      const available = Number(ingredient.stock) - Number(ingredient.reserved || 0);
      if (qty > available + 0.0001) {
        shortages.push({
          ingredientId,
          name: ingredient.name,
          need: round(qty),
          available: round(available),
          unit: ingredient.unit
        });
      }
    });
    return shortages;
  };

  const reserveStock = (order) => {
    if (order.stock?.reserved || order.stock?.consumed) return;
    if (!state.inventory?.ingredients) {
      order.stock = { reserved: false, consumed: false };
      return;
    }
    const need = new Map();
    order.items.forEach((line) => {
      lineComponents(line).forEach((component) => {
        need.set(component.ingredientId, (need.get(component.ingredientId) || 0) + component.qty);
      });
    });
    need.forEach((qty, ingredientId) => {
      const ingredient = (state.inventory?.ingredients || []).find((entry) => entry.id === ingredientId);
      if (ingredient) ingredient.reserved = round((Number(ingredient.reserved) || 0) + qty);
    });
    order.stock = { reserved: true, consumed: false };
  };

  const releaseStock = (order) => {
    if (!order.stock?.reserved || order.stock?.consumed) return;
    order.items.forEach((line) => {
      lineComponents(line).forEach((component) => {
        const ingredient = (state.inventory?.ingredients || []).find((entry) => entry.id === component.ingredientId);
        if (ingredient) ingredient.reserved = round(Math.max(0, Number(ingredient.reserved) - component.qty));
      });
    });
    order.stock.reserved = false;
  };

  const consumeStock = (order) => {
    if (order.stock?.consumed) return true;
    if (!state.inventory?.ingredients) {
      order.stock = { reserved: false, consumed: true };
      return true;
    }
    const need = new Map();
    order.items.forEach((line) => {
      lineComponents(line).forEach((component) => {
        need.set(component.ingredientId, (need.get(component.ingredientId) || 0) + component.qty);
      });
    });
    for (const [ingredientId, qty] of need.entries()) {
      const ingredient = state.inventory.ingredients.find((entry) => entry.id === ingredientId);
      if (!ingredient) continue;
      if (Number(ingredient.stock) + 0.0001 < qty) return false;
    }
    if (order.stock?.reserved) releaseStock(order);
    order.items.forEach((line) => {
      lineComponents(line).forEach((component) => {
        const ingredient = state.inventory.ingredients.find((entry) => entry.id === component.ingredientId);
        if (!ingredient) return;
        const before = Number(ingredient.stock);
        const after = round(before - component.qty);
        ingredient.stock = after;
        state.inventory.movements.unshift({
          id: uid("mv"),
          at: now(),
          type: "saida",
          ingredientId: ingredient.id,
          qty: round(component.qty),
          unitCost: ingredient.avgCost,
          note: `Consumo do pedido ${order.code}`,
          by: "cozinha",
          before,
          after
        });
      });
    });
    order.stock = { reserved: false, consumed: true };
    state.inventory.movements = state.inventory.movements.slice(0, 400);
    return true;
  };

  const restoreStock = (order) => {
    if (!order.stock?.consumed) {
      releaseStock(order);
      return;
    }
    if (!state.inventory?.ingredients) {
      order.stock = { reserved: false, consumed: false };
      return;
    }
    order.items.forEach((line) => {
      lineComponents(line).forEach((component) => {
        const ingredient = state.inventory.ingredients.find((entry) => entry.id === component.ingredientId);
        if (!ingredient) return;
        ingredient.stock = round(Number(ingredient.stock) + component.qty);
        state.inventory.movements.unshift({
          id: uid("mv"),
          at: now(),
          type: "estorno",
          ingredientId: ingredient.id,
          qty: round(component.qty),
          unitCost: ingredient.avgCost,
          note: `Cancelamento do pedido ${order.code}`,
          by: "sistema"
        });
      });
    });
    order.stock = { reserved: false, consumed: false };
  };

  const customerFor = (input) => {
    if (typeof input === "string") {
      const found = state.customers.find((entry) => entry.id === input);
      if (found) return found;
      input = { name: "Cliente" };
    }
    const phone = digits(input?.phone);
    let customer = state.customers.find(
      (entry) => (input?.id && entry.id === input.id) || (phone && digits(entry.phone) === phone)
    );
    if (!customer) {
      customer = {
        id: uid("cus"),
        name: String(input.name || "Cliente").slice(0, 80),
        firstName: String(input.name || "Cliente").split(" ")[0],
        phone: String(input.phone || "").slice(0, 20),
        whatsapp: phone ? `55${phone}` : "",
        email: String(input.email || "").slice(0, 80),
        address: input.address ? clone(input.address) : null,
        orders: 0,
        spent: 0,
        points: 0,
        pasteis: 0,
        stamps: 0,
        consent: { marketing: false, whatsapp: false, email: false },
        createdAt: now(),
        updatedAt: now(),
        notes: ""
      };
      state.customers.push(customer);
    }
    return customer;
  };

  const nextOrderCode = () => {
    let sequence = Math.max(1045, Number(storage.get(counterKey()) || 0), Number(state.counters.order || 1045));
    let code = "";
    do {
      const suffix = Math.random().toString(36).slice(2, 4).toUpperCase();
      code = `${orderPrefix()}-${sequence}-${suffix}`;
      sequence += 1;
    } while (state.orders.some((order) => order.code === code));
    state.counters.order = sequence;
    storage.set(counterKey(), String(sequence));
    return code;
  };

  const consumeCoupon = (order) => {
    if (!order.coupon?.code || order.couponConsumed) return true;
    const coupon = state.coupons.find((entry) => entry.code === order.coupon.code);
    if (!coupon || !coupon.active || Number(coupon.used || 0) >= Number(coupon.maxUses || 0)) return false;
    if (order.couponReserved) {
      coupon.reserved = Math.max(0, Number(coupon.reserved || 0) - 1);
      order.couponReserved = false;
    }
    coupon.used = Number(coupon.used || 0) + 1;
    order.couponConsumed = true;
    return true;
  };

  const releaseCouponReservation = (order) => {
    if (!order.couponReserved || order.couponConsumed) return;
    const coupon = state.coupons.find((entry) => entry.code === order.coupon?.code);
    if (coupon) coupon.reserved = Math.max(0, Number(coupon.reserved || 0) - 1);
    order.couponReserved = false;
  };

  const placeOrder = (input = {}) => {
    if (input.idempotencyKey && state.idempotency[input.idempotencyKey]) {
      const existing = orderById(state.idempotency[input.idempotencyKey]);
      if (existing) return existing;
      delete state.idempotency[input.idempotencyKey];
    }
    const snapshot = clone(state);
    if (state.settings.paused) throw new Error("Pedidos pausados pela operação. Tente novamente em instantes.");
    if (!state.settings.open) throw new Error("A casa está fechada para novos pedidos.");
    const rawLines = input.items?.length ? input.items : state.cart.lines;
    if (!rawLines.length) throw new Error("Seu carrinho está vazio.");
    const lines = rawLines.map(normalizeLine);
    if (opsSurface && state.inventory?.ingredients?.length) {
      const shortages = stockShortagesForOrder({ items: lines });
      if (shortages.length) {
        throw new Error(`Sem estoque: ${shortages.map((row) => `${row.name} (${row.available} ${row.unit})`).join(", ")}.`);
      }
    }
    const mode = input.mode || state.cart.mode || "entrega";
    const zone = state.settings.zones.find((entry) => entry.id === (input.zoneId || state.cart.zoneId)) || state.settings.zones[0];
    if (mode === "entrega" && !zone) throw new Error("Escolha um bairro de entrega.");
    const totals = totalsFor(lines, mode, zone, input.couponCode ?? state.cart.coupon);
    if (totals.coupon?.ok === false && (input.couponCode ?? state.cart.coupon)) {
      throw new Error(totals.coupon.reason || "Cupom inválido.");
    }
    if (!input.allowBelowMin && totals.subtotal < Number(totals.min || 0)) {
      throw new Error(`Pedido mínimo de ${money(totals.min)}. Faltam ${money(totals.shortfall)}.`);
    }
    const customerInput = input.customer || state.customers.find((entry) => entry.id === state.customer) || state.customers[0];
    if (!customerInput || String(customerInput.name || "").trim().length < 2) throw new Error("Informe seu nome.");
    if (digits(customerInput.phone).length < 10) throw new Error("Informe um telefone com DDD.");
    let address = null;
    if (mode === "entrega") {
      address = input.address || state.cart.address;
      if (!address || String(address.street || "").trim().length < 2 || !String(address.number || "").trim()) {
        throw new Error("Informe rua e número para a entrega.");
      }
      address = { ...clone(address), district: address.district || zone.name, city: address.city || state.tenantCity || "" };
    }
    let table = null;
    if (mode === "mesa") {
      table = Number(input.table || state.cart.table);
      if (!table) throw new Error("Escolha a mesa.");
    }
    const paymentMethod = input.payment || state.cart.payment || "pix";
    if (!state.settings.payments.some((entry) => entry.id === paymentMethod)) throw new Error("Forma de pagamento inválida.");
    const customer = customerFor(customerInput);
    state.customer = customer.id;
    const code = nextOrderCode();
    const feeRate = Number(state.settings.fees[paymentMethod] || 0);
    const order = {
      id: uid("ord"),
      code,
      createdAt: now(),
      updatedAt: now(),
      channel: input.channel || "site",
      public: surface === "public" && !isPreview,
      operator: input.by || "cliente",
      status: "recebido",
      payment: {
        method: paymentMethod,
        status: paymentMethod === "pix" ? "pendente" : "a_receber",
        amount: totals.total,
        paidAt: null,
        txid: "",
        fee: round(totals.total * feeRate),
        refundedAmount: 0,
        brand: input.cardBrand || ""
      },
      mode,
      table,
      zone: mode === "entrega" ? { id: zone.id, name: zone.name, fee: totals.fee } : null,
      address,
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        email: customer.email
      },
      items: lines,
      subtotal: totals.subtotal,
      discount: totals.discount,
      deliveryFee: totals.fee,
      total: totals.total,
      coupon: totals.coupon?.ok ? { code: totals.coupon.coupon.code, discount: totals.discount } : null,
      notes: String(input.notes ?? state.cart.notes ?? "").slice(0, 240),
      eta: totals.eta,
      priority: input.priority || "normal",
      delivery: mode === "entrega"
        ? {
            status: "aguardando",
            courierId: null,
            assignedAt: null,
            dispatchedAt: null,
            deliveredAt: null,
            failureReason: "",
            attempts: 0,
            code: String(Math.floor(1000 + Math.random() * 9000)),
            codeHash: "",
            codeLocked: false
          }
        : null,
      stock: { reserved: false, consumed: false },
      loyalty: null,
      refundPending: false,
      statusHistory: [{ status: "recebido", at: now(), by: input.by || "cliente", note: "" }],
      printCount: 0
    };
    if (order.delivery) order.delivery.codeHash = hash(order.delivery.code);
    if (order.coupon?.code) {
      const coupon = state.coupons.find((entry) => entry.code === order.coupon.code);
      if (coupon) {
        coupon.reserved = Number(coupon.reserved || 0) + 1;
        order.couponReserved = true;
      }
    }
    state.orders.unshift(order);
    if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = order.id;
    state.idempotency = Object.fromEntries(Object.entries(state.idempotency).slice(-40));
    if (!input.keepCart) {
      state.cart.lines = [];
      state.cart.coupon = "";
      state.cart.notes = "";
      state.cart.updatedAt = now();
    }
    addEvent("site", "Novo pedido recebido", `${order.customer.name} · ${order.items.length} itens · ${money(order.total)}`, order.code, "ok");
    addAudit("pedido.criado", `${order.code} criado por ${order.channel} · ${money(order.total)}`, order.operator, order.code);
    if (paymentMethod !== "pix") {
      addAudit("pagamento.a_receber", `${order.code} · ${paymentMethod} na entrega/retirada`, "sistema", order.code);
    }
    try {
      commit();
    } catch (error) {
      state = snapshot;
      emit();
      throw error;
    }
    return order;
  };

  const pixPayload = (order) => {
    const clean = (value, size) => String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9 ]/g, "")
      .toUpperCase()
      .slice(0, size);
    const merchant = clean(tenant?.brand?.name || "DEMO", 25) || "DEMO";
    const city = clean(tenant?.brand?.city || "CIDADE", 15) || "CIDADE";
    const key = clean(`${tenant?.slug || "demo"}-${order.code}`, 36) || "DEMO";
    const gui = `0014BR.GOV.BCB.PIX01${String(key.length).padStart(2, "0")}${key}`;
    const amount = Number(order.total || 0).toFixed(2);
    return `00020126${String(gui.length).padStart(2, "0")}${gui}520400005303986540${String(amount.length).padStart(2, "0")}${amount}5802BR59${String(merchant.length).padStart(2, "0")}${merchant}60${String(city.length).padStart(2, "0")}${city}62070503***6304DEMO`;
  };

  const payOrder = (orderId, options = {}) => {
    const order = orderById(orderId);
    if (!order) throw new Error("Pedido não encontrado.");
    if (order.payment.status === "pago") return order;
    if (!order.stock?.reserved) {
      const shortages = stockShortagesForOrder(order);
      if (shortages.length) {
        throw new Error(`Sem estoque para confirmar: ${shortages.map((row) => `${row.name} (${row.available} ${row.unit})`).join(", ")}.`);
      }
    }
    if (!consumeCoupon(order)) {
      releaseCouponReservation(order);
      throw new Error("Cupom esgotado ou desativado. Remova o cupom e tente novamente.");
    }
    order.payment.status = "pago";
    order.payment.paidAt = now();
    order.payment.txid = options.txid || `PIX-SIM-${Date.now().toString(36).toUpperCase()}`;
    consumeCoupon(order);
    order.payment.fee = round(order.total * Number(state.settings.fees[order.payment.method] || 0));
    addEvent("pagamento", "Pagamento confirmado", `${order.code} · ${order.payment.method} · ${money(order.total)}`, order.code, "ok");
    addAudit("pagamento.confirmado", `${order.code} · ${order.payment.method} · ${order.payment.txid}`, "gateway-simulado", order.code);
    if (order.status === "recebido") {
      logStatus(order, "confirmado", "pagamento", "Pagamento confirmado");
      reserveStock(order);
    }
    commit();
    return order;
  };

  const settleOnCompletion = (order) => {
    if (order.payment.status !== "a_receber") return;
    order.payment.status = "pago";
    order.payment.paidAt = now();
    addEvent("financeiro", "Recebimento confirmado", `${order.code} · ${money(order.total)} na conclusão`, order.code, "ok");
    addAudit("pagamento.recebido", `${order.code} · ${order.payment.method} na conclusão`, "operação", order.code);
  };

  const transition = (orderId, action, payload = {}) => {
    const order = orderById(orderId);
    if (!order) throw new Error("Pedido não encontrado.");
    const result = { ok: false, reason: "" };
    const fail = (reason) => {
      result.reason = reason;
      return result;
    };
    if (FINAL.includes(order.status)) return fail("Pedido já encerrado.");
    const paidOk = ["pago", "a_receber"].includes(order.payment.status);
    if (action === "accept") {
      if (order.status !== "recebido") return fail("Só é possível aceitar um pedido recém-recebido.");
      if (!paidOk) return fail(order.payment.status === "pendente" ? "Aguardando confirmação do Pix." : "Pagamento não aprovado.");
      const shortages = stockShortagesForOrder(order);
      if (shortages.length) {
        return fail(`Sem estoque: ${shortages.map((row) => `${row.name} (${row.available} ${row.unit})`).join(", ")}.`);
      }
      reserveStock(order);
      if (!consumeCoupon(order)) {
        releaseCouponReservation(order);
        return fail("Cupom esgotado ou desativado.");
      }
      logStatus(order, "confirmado", payload.by || "atendimento", "Pedido aceito");
      addEvent("cozinha", "Pedido aceito", `${order.code} entrou na fila de produção`, order.code, "info");
    } else if (action === "start") {
      if (order.status !== "confirmado") return fail("O pedido precisa estar confirmado.");
      logStatus(order, "producao", payload.by || "cozinha", "Iniciou a produção");
      addEvent("cozinha", "Na chapa", `${order.code} começou a produção`, order.code, "info");
    } else if (action === "ready") {
      if (order.status !== "producao") return fail("O pedido precisa estar na chapa.");
      if (!consumeStock(order)) return fail("Estoque insuficiente para finalizar o pedido.");
      logStatus(order, "pronto", payload.by || "cozinha", "Pedido pronto");
      addEvent("cozinha", "Pedido pronto", `${order.code} embalado e identificado`, order.code, "ok");
    } else if (action === "dispatch") {
      if (order.status !== "pronto") return fail("O pedido precisa estar pronto.");
      if (order.mode !== "entrega") return fail("Este pedido não é de entrega.");
      const courierId = payload.courierId || order.delivery?.courierId;
      if (!courierId) return fail("Atribua um entregador antes de despachar.");
      const courier = state.couriers.find((entry) => entry.id === courierId);
      if (!courier) return fail("Entregador não encontrado.");
      order.delivery.courierId = courier.id;
      order.delivery.status = "em_rota";
      order.delivery.dispatchedAt = now();
      courier.currentOrderId = order.id;
      courier.status = "online";
      logStatus(order, "entrega", courier.name, `Saiu com ${courier.name}`);
      addEvent("entregas", "Saiu para entrega", `${order.code} · ${courier.name} · ${courier.vehicle}`, order.code, "info");
    } else if (action === "deliver") {
      if (order.status !== "entrega") return fail("O pedido não está em rota.");
      const code = String(payload.code || "").replace(/\D/g, "");
      if (!code) return fail("Informe o código de quatro dígitos para confirmar a entrega.");
      if (order.delivery.codeLocked) return fail("Código bloqueado por tentativas. Use a contingência.");
      if (hash(code) !== order.delivery.codeHash) {
        order.delivery.attempts = Number(order.delivery.attempts || 0) + 1;
        if (order.delivery.attempts >= 5) order.delivery.codeLocked = true;
        commit();
        return fail("Código de confirmação incorreto. Confira com o cliente.");
      }
      order.delivery.status = "entregue";
      order.delivery.deliveredAt = now();
      const courier = state.couriers.find((entry) => entry.id === order.delivery.courierId);
      if (courier) {
        courier.currentOrderId = null;
        courier.deliveries = Number(courier.deliveries || 0) + 1;
      }
      logStatus(order, "entregue", payload.by || "entregador", "Entrega confirmada");
      settleOnCompletion(order);
      creditLoyalty(order);
      addEvent("entregas", "Entrega confirmada", `${order.code} · ${order.customer.name}`, order.code, "ok");
    } else if (action === "pickup") {
      if (order.status !== "pronto") return fail("O pedido precisa estar pronto.");
      if (order.mode !== "retirada") return fail("Este pedido não é de retirada.");
      logStatus(order, "retirado", payload.by || "atendimento", "Retirado no balcão");
      settleOnCompletion(order);
      creditLoyalty(order);
      addEvent("atendimento", "Pedido retirado", `${order.code} · ${order.customer.name}`, order.code, "ok");
    } else if (action === "serve") {
      if (order.status !== "pronto") return fail("O pedido precisa estar pronto.");
      if (order.mode !== "mesa") return fail("Este pedido não é de mesa.");
      logStatus(order, "servido", payload.by || "atendimento", `Servido na mesa ${order.table}`);
      settleOnCompletion(order);
      creditLoyalty(order);
      addEvent("atendimento", "Servido na mesa", `${order.code} · mesa ${order.table}`, order.code, "ok");
    } else if (action === "cancel") {
      const reason = String(payload.reason || "").trim();
      if (reason.length < 3) return fail("Informe o motivo do cancelamento.");
      const wasPaid = order.payment.status === "pago";
      restoreStock(order);
      if (order.coupon?.code && !order.couponReleased) {
        if (order.couponConsumed) {
          const coupon = state.coupons.find((entry) => entry.code === order.coupon.code);
          if (coupon) coupon.used = Math.max(0, Number(coupon.used || 0) - 1);
        } else if (order.couponReserved) {
          releaseCouponReservation(order);
        }
        order.couponReleased = true;
      }
      if (order.delivery?.courierId) {
        const courier = state.couriers.find((entry) => entry.id === order.delivery.courierId);
        if (courier && courier.currentOrderId === order.id) courier.currentOrderId = null;
        order.delivery.status = "cancelado";
      }
      logStatus(order, "cancelado", payload.by || "gestão", reason);
      order.cancelReason = reason;
      if (wasPaid) {
        order.payment.status = "reembolso_pendente";
        order.refundPending = true;
        addEvent("financeiro", "Reembolso pendente", `${order.code} · ${money(order.total)} · ${reason}`, order.code, "warn");
      } else if (["pendente", "a_receber"].includes(order.payment.status)) {
        order.payment.status = "recusado";
        order.refundPending = false;
      }
      addEvent("pedidos", "Pedido cancelado", `${order.code} · ${reason}`, order.code, "warn");
      addAudit("pedido.cancelado", `${order.code} · ${reason}`, payload.by || "gestão", order.code);
    } else {
      return fail("Ação desconhecida.");
    }
    addAudit(`pedido.${action}`, `${order.code} · ${window.Zappa?.statusLabel(order.status) || order.status}`, payload.by || "sistema", order.code);
    commit();
    result.ok = true;
    return result;
  };

  const assignCourier = (orderId, courierId) => {    const order = orderById(orderId);
    const courier = state.couriers.find((entry) => entry.id === courierId);
    if (!order || !courier) return { ok: false, reason: "Pedido ou entregador não encontrado." };
    if (order.mode !== "entrega") return { ok: false, reason: "Pedido não é de entrega." };
    if (!["pronto", "entrega"].includes(order.status)) return { ok: false, reason: "Pedido ainda não está pronto." };
    if (courier.currentOrderId && courier.currentOrderId !== order.id) {
      return { ok: false, reason: `${courier.name} já está com outra entrega.` };
    }
    if (order.delivery.courierId && order.delivery.courierId !== courierId) {
      const previous = state.couriers.find((entry) => entry.id === order.delivery.courierId);
      if (previous) previous.currentOrderId = null;
    }
    order.delivery.courierId = courier.id;
    if (order.delivery.status === "aguardando") order.delivery.status = "atribuida";
    order.delivery.assignedAt = now();
    courier.currentOrderId = order.id;
    addEvent("entregas", "Entregador atribuído", `${order.code} · ${courier.name}`, order.code, "info");
    addAudit("entrega.atribuida", `${order.code} · ${courier.name}`, "atendimento", order.code);
    commit();
    return { ok: true, order, courier };
  };

  const setCourierStatus = (courierId, status) => {
    const courier = state.couriers.find((entry) => entry.id === courierId);
    if (!courier) return { ok: false, reason: "Entregador não encontrado." };
    if (courier.currentOrderId && status === "offline") {
      return { ok: false, reason: "Finalize ou reatribua a entrega antes de ficar offline." };
    }
    courier.status = status === "online" ? "online" : "offline";
    addEvent("entregas", courier.status === "online" ? "Entregador online" : "Entregador offline", courier.name, courier.id, courier.status === "online" ? "ok" : "warn");
    addAudit("entrega.status", `${courier.name} · ${courier.status}`, "atendimento", courier.id);
    commit();
    return { ok: true, courier };
  };

  const failDelivery = (orderId, reason) => {
    const order = orderById(orderId);
    if (!order || order.mode !== "entrega") return { ok: false, reason: "Entrega não encontrada." };
    if (order.status !== "entrega") return { ok: false, reason: "O pedido não está em rota." };
    order.delivery.status = "falhou";
    order.delivery.failureReason = String(reason || "Cliente ausente").slice(0, 120);
    const courier = state.couriers.find((entry) => entry.id === order.delivery.courierId);
    if (courier) courier.currentOrderId = null;
    addEvent("entregas", "Falha na entrega", `${order.code} · ${order.delivery.failureReason}`, order.code, "error");
    addAudit("entrega.falhou", `${order.code} · ${order.delivery.failureReason}`, "entregador", order.code);
    commit();
    return { ok: true };
  };

  const resetDeliveryCode = (orderId, reason = "contingência de gestão") => {
    const order = orderById(orderId);
    if (!order || !order.delivery) return { ok: false, reason: "Pedido sem entrega." };
    if (order.status !== "entrega") return { ok: false, reason: "O pedido precisa estar em rota." };
    order.delivery.attempts = 0;
    order.delivery.codeLocked = false;
    addEvent("entregas", "Código de entrega liberado", `${order.code} · ${reason}`, order.code, "warn");
    addAudit("entrega.codigo_liberado", `${order.code} · ${reason}`, "gestão", order.code);
    commit();
    return { ok: true, order };
  };

  const redispatch = (orderId, courierId) => {
    const order = orderById(orderId);
    if (!order || order.delivery?.status !== "falhou") return { ok: false, reason: "Sem falha registrada." };
    const courier = state.couriers.find((entry) => entry.id === courierId);
    if (!courier) return { ok: false, reason: "Entregador não encontrado." };
    if (courier.currentOrderId && courier.currentOrderId !== order.id) return { ok: false, reason: "Entregador ocupado." };
    order.delivery.status = "em_rota";
    order.delivery.attempts = 0;
    order.delivery.codeLocked = false;
    order.delivery.courierId = courier.id;
    order.delivery.failureReason = "";
    courier.currentOrderId = order.id;
    addEvent("entregas", "Entrega reatribuída", `${order.code} · ${courier.name}`, order.code, "info");
    addAudit("entrega.reatribuida", `${order.code} · ${courier.name}`, "atendimento", order.code);
    commit();
    return { ok: true };
  };

  const confirmDeliveryCode = (orderId, code) => transition(orderId, "deliver", { code, by: "entregador" });

  const refundOrder = (orderId, amount, reason) => {
    const order = orderById(orderId);
    if (!order) return { ok: false, reason: "Pedido não encontrado." };
    if (!["pago", "reembolso_pendente"].includes(order.payment.status) && order.payment.status !== "reembolsado") {
      return { ok: false, reason: "Não há pagamento a estornar." };
    }
    const max = round(order.total - (order.payment.refundedAmount || 0));
    const value = clamp(round(amount), 0, max);
    if (value <= 0) return { ok: false, reason: "Valor inválido." };
    order.payment.refundedAmount = round(Number(order.payment.refundedAmount || 0) + value);
    order.payment.status = order.payment.refundedAmount >= order.total ? "reembolsado" : "pago";
    order.refundPending = order.payment.status !== "reembolsado";
    if (order.loyalty?.creditedAt) {
      const customer = state.customers.find(
        (entry) => entry.id === order.customer.id || (order.customer.phone && entry.phone === order.customer.phone)
      );
      if (customer) {
        const total = Math.max(1, Number(order.total) || 1);
        const reversedAmount = clamp(round(Number(order.loyaltyReversedAmount || 0) + value), 0, total);
        const pointsTarget = Math.floor(Number(order.loyalty.points || 0) * (reversedAmount / total));
        const pasteisTarget = Math.floor(Number(order.loyalty.pasteis || 0) * (reversedAmount / total));
        const pointsDelta = Math.max(0, pointsTarget - Number(order.loyaltyReversedPoints || 0));
        const pasteisDelta = Math.max(0, pasteisTarget - Number(order.loyaltyReversedPasteis || 0));
        if (pointsDelta) {
          customer.points = Math.max(0, Number(customer.points || 0) - pointsDelta);
          state.loyalty.ledger.unshift({ id: uid("led"), at: now(), customerId: customer.id, currency: "points", amount: -pointsDelta, source: "estorno", ref: order.code, note: "" });
        }
        if (pasteisDelta) {
          customer.pasteis = Math.max(0, Number(customer.pasteis || 0) - pasteisDelta);
          state.loyalty.ledger.unshift({ id: uid("led"), at: now(), customerId: customer.id, currency: "pasteis", amount: -pasteisDelta, source: "estorno", ref: order.code, note: "" });
        }
        order.loyaltyReversedAmount = reversedAmount;
        order.loyaltyReversedPoints = pointsTarget;
        order.loyaltyReversedPasteis = pasteisTarget;
        customer.updatedAt = now();
      }
    }
    state.finance.refunds.push({
      id: uid("rfd"),
      at: now(),
      orderId: order.id,
      code: order.code,
      amount: value,
      reason: String(reason || "").slice(0, 140),
      status: order.payment.status
    });
    addEvent("financeiro", "Estorno registrado", `${order.code} · ${money(value)}`, order.code, "warn");
    addAudit("pagamento.estorno", `${order.code} · ${money(value)} · ${reason}`, "financeiro", order.code);
    commit();
    return { ok: true, amount: value, status: order.payment.status };
  };

  const creditLoyalty = (order) => {
    if (order.loyalty?.creditedAt) return;
    const customer = customerFor({ id: order.customer.id, name: order.customer.name, phone: order.customer.phone });
    const points = Math.floor(order.total);
    const pasteis = Math.floor(order.total / 5);
    customer.points = Number(customer.points || 0) + points;
    customer.pasteis = Number(customer.pasteis || 0) + pasteis;
    customer.orders = Number(customer.orders || 0) + 1;
    customer.spent = round(Number(customer.spent || 0) + order.total);
    customer.stamps = Number(customer.stamps || 0) + 1;
    customer.updatedAt = now();
    state.loyalty.ledger.unshift(
      { id: uid("led"), at: now(), customerId: customer.id, currency: "points", amount: points, source: "pedido", ref: order.code, note: order.customer.name },
      { id: uid("led"), at: now(), customerId: customer.id, currency: "pasteis", amount: pasteis, source: "pedido", ref: order.code, note: order.customer.name }
    );
    state.loyalty.ledger = state.loyalty.ledger.slice(0, 300);
    order.loyalty = { creditedAt: now(), points, pasteis };
    state.missions.forEach((mission) => {
      if (mission.status !== "ativa") return;
      if (mission.metric === "orders") mission.progress = Number(mission.progress) + 1;
      if (mission.metric === "night" && new Date(order.createdAt).getHours() >= 22) mission.progress = Number(mission.progress) + 1;
      if (Number(mission.progress) >= Number(mission.goal)) mission.status = "concluida";
    });
    addEvent("fidelidade", "Pontos e Pastéis creditados", `${customer.firstName} · +${points} pontos · +${pasteis} Pastéis`, order.code, "ok");
  };

  const claimMission = (missionId) => {
    const mission = state.missions.find((entry) => entry.id === missionId);
    if (!mission) return { ok: false, reason: "Missão não encontrada." };
    if (mission.status !== "concluida") return { ok: false, reason: "Missão ainda em andamento." };
    if (mission.claimedAt) return { ok: false, reason: "Recompensa já resgatada." };
    const profile = customer();
    if (mission.rewardPasteis) {
      profile.pasteis = Number(profile.pasteis || 0) + Number(mission.rewardPasteis);
      state.loyalty.ledger.unshift({ id: uid("led"), at: now(), customerId: profile.id, currency: "pasteis", amount: Number(mission.rewardPasteis), source: "missao", ref: mission.id, note: mission.title });
    }
    if (mission.rewardPoints) {
      profile.points = Number(profile.points || 0) + Number(mission.rewardPoints);
      state.loyalty.ledger.unshift({ id: uid("led"), at: now(), customerId: profile.id, currency: "points", amount: Number(mission.rewardPoints), source: "missao", ref: mission.id, note: mission.title });
    }
    mission.claimedAt = now();
    mission.status = "resgatada";
    profile.updatedAt = now();
    addEvent("fidelidade", "Missão resgatada", `${mission.title} · +${mission.rewardPasteis} Pastéis`, mission.id, "ok");
    addAudit("missao.resgatada", mission.title, "cliente", mission.id);
    commit();
    return { ok: true, pasteis: mission.rewardPasteis, points: mission.rewardPoints };
  };

  const createCoupon = ({ code, type = "fixed", value = 10, min = 0, maxUses = 100, expiresAt = "", label = "Cupom", rule = "" }) => {
    const normalized = String(code || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!/^[A-Z0-9-]{3,24}$/.test(normalized)) return { ok: false, reason: "Código inválido. Use letras, números e hífen." };
    if (state.coupons.some((coupon) => coupon.code === normalized)) return { ok: false, reason: "Já existe um cupom com este código." };
    if (!["percent", "fixed", "free_delivery"].includes(type)) return { ok: false, reason: "Tipo inválido." };
    if (type !== "free_delivery" && Number(value) <= 0) return { ok: false, reason: "Valor inválido." };
    state.coupons.push({
      code: normalized,
      type,
      value: Number(value) || 0,
      min: Number(min) || 0,
      maxUses: Number(maxUses) || 1,
      used: 0,
      active: true,
      expiresAt: expiresAt || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      label: String(label || "Cupom").slice(0, 80),
      rule: String(rule || "Uso limitado. Não cumulativo.").slice(0, 160),
      source: "gestão"
    });
    addEvent("fidelidade", "Cupom criado", `${normalized} · ${label}`, normalized, "ok");
    addAudit("cupom.criado", `${normalized} · ${type} ${value}`, "gestão", normalized);
    commit();
    return { ok: true, code: normalized };
  };

  const toggleCoupon = (code) => {
    const coupon = state.coupons.find((entry) => entry.code === code);
    if (!coupon) return { ok: false, reason: "Cupom não encontrado." };
    coupon.active = !coupon.active;
    addAudit("cupom.status", `${coupon.code} · ${coupon.active ? "ativo" : "inativo"}`, "gestão", coupon.code);
    commit();
    return { ok: true, active: coupon.active };
  };

  const issueCoupon = ({ type = "fixed", value = 10, min = 0, label = "Recompensa do clube", rule = "", source = "clube" }) => {    const code = `CLUBE-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    state.coupons.push({
      code,
      type,
      value,
      min,
      maxUses: 1,
      used: 0,
      active: true,
      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      label,
      rule: rule || "Uso único. Não cumulativo com outras promoções.",
      source
    });
    return code;
  };

  const redeemReward = (rewardId) => {
    const reward = state.rewards.find((entry) => entry.id === rewardId);
    if (!reward || !reward.active) return { ok: false, reason: "Recompensa indisponível." };
    const profile = customer();
    const balance = Number(profile[reward.currency] || 0);
    if (balance < Number(reward.cost)) return { ok: false, reason: `Faltam ${Number(reward.cost) - balance} ${reward.currency === "pasteis" ? "Pastéis" : "pontos"}.` };
    profile[reward.currency] = balance - Number(reward.cost);
    state.loyalty.ledger.unshift({
      id: uid("led"),
      at: now(),
      customerId: profile.id,
      currency: reward.currency,
      amount: -Number(reward.cost),
      source: "resgate",
      ref: reward.id,
      note: reward.title
    });
    const code = issueCoupon({
      type: "fixed",
      value: reward.value,
      min: reward.min,
      label: reward.title,
      source: reward.id,
      rule: "Cupom de recompensa. Uso único, não cumulativo."
    });
    state.loyalty.redemptions.unshift({ id: uid("red"), at: now(), customerId: profile.id, rewardId, code, title: reward.title, cost: reward.cost, currency: reward.currency });
    profile.updatedAt = now();
    addEvent("fidelidade", "Recompensa resgatada", `${profile.firstName} · ${reward.title}`, code, "ok");
    addAudit("recompensa.resgatada", `${reward.title} · ${code}`, "cliente", code);
    commit();
    return { ok: true, code, title: reward.title };
  };

  const toggleConsent = (key) => {
    const profile = customer();
    profile.consent[key] = !profile.consent[key];
    state.marketing.consent = {
      optIn: state.customers.filter((entry) => entry.consent?.marketing).length,
      optOut: state.customers.filter((entry) => entry.consent && !entry.consent.marketing).length,
      unknown: Math.max(0, state.customers.length - state.customers.filter((entry) => entry.consent?.marketing).length - state.customers.filter((entry) => entry.consent && !entry.consent.marketing).length)
    };
    addAudit("lgpd.consentimento", `${key} = ${profile.consent[key] ? "sim" : "não"}`, "cliente", profile.id);
    commit();
  };

  const recoverAbandoned = (id, channel = "whatsapp") => {
    const cart = state.marketing.abandoned.find((entry) => entry.id === id);
    if (!cart) return { ok: false, reason: "Carrinho não encontrado." };
    if (cart.status === "recuperado") return { ok: false, reason: "Carrinho já recuperado." };
    cart.status = "recuperado";
    cart.recoveredAt = now();
    const code = issueCoupon({ type: "fixed", value: 8, min: 35, label: "Volta pro Zappa", source: "carrinho", rule: "Cupom de recuperação. Válido por 7 dias." });
    state.marketing.messages.unshift({
      id: uid("msg"),
      at: now(),
      channel,
      to: cart.customer,
      type: "carrinho",
      status: "entregue",
      text: `${cart.customer.split(" ")[0]}, seu pedido ficou esperando. Use ${code} e volte pra chapa.`
    });
    addEvent("marketing", "Carrinho recuperado", `${cart.customer} · ${money(cart.value)}`, code, "ok");
    addAudit("marketing.recuperacao", `${cart.customer} · ${code}`, "marketing", code);
    commit();
    return { ok: true, code };
  };

  const sendCampaign = (id) => {
    const campaign = state.marketing.campaigns.find((entry) => entry.id === id);
    if (!campaign) return { ok: false, reason: "Campanha não encontrada." };
    if (campaign.status !== "ativa") return { ok: false, reason: "Campanha pausada." };
    campaign.sent = Math.min(Number(campaign.audience), Number(campaign.sent) + Number(campaign.audience));
    campaign.lastRun = now();
    state.marketing.messages.unshift({
      id: uid("msg"),
      at: now(),
      channel: campaign.channel,
      to: `${campaign.audience} clientes com opt-in`,
      type: "promocional",
      status: "enviado",
      text: campaign.name
    });
    addEvent("marketing", "Campanha enviada", `${campaign.name} · ${campaign.audience} clientes`, campaign.id, "info");
    addAudit("marketing.campanha", `${campaign.name} · ${campaign.audience}`, "marketing", campaign.id);
    commit();
    return { ok: true };
  };

  const toggleCampaign = (id) => {
    const campaign = state.marketing.campaigns.find((entry) => entry.id === id);
    if (!campaign) return;
    campaign.status = campaign.status === "ativa" ? "pausada" : "ativa";
    addAudit("marketing.campanha.status", `${campaign.name} · ${campaign.status}`, "marketing", campaign.id);
    commit();
  };

  /* ------------------------------------------------------------------ */
  /* jogo                                                               */
  /* ------------------------------------------------------------------ */

  const startGame = () => {
    const token = uid("run");
    state.game.session = { token, startedAt: now(), used: false };
    commit();
    return token;
  };

  const submitGame = (payload) => {
    const session = state.game.session;
    if (!session || session.used) return { ok: false, reason: "Rodada inválida ou já enviada." };
    if (payload.token !== session.token) return { ok: false, reason: "Sessão de jogo inválida." };
    const elapsed = (Date.now() - new Date(session.startedAt).getTime()) / 1000;
    const duration = Number(state.game.duration) || 60;
    if (elapsed < 10) return { ok: false, reason: "Rodada curta demais para validar." };
    const score = Math.round(Number(payload.score) || 0);
    const coins = Math.round(Number(payload.coins) || 0);
    const distance = Math.round(Number(payload.distance) || 0);
    const maxScore = Math.min(duration, elapsed + 5) * Number(state.game.maxScorePerSecond) + 120;
    if (score < 0 || score > maxScore) {
      return { ok: false, reason: "Pontuação fora do limite validável." };
    }
    if (score > distance * 2 + coins * 10 + 120) {
      return { ok: false, reason: "Pontuação inconsistente com a partida." };
    }
    session.used = true;
    const today = todayKey();
    state.game.plays.unshift({ id: uid("play"), at: now(), score, coins, distance, valid: true });
    state.game.plays = state.game.plays.slice(0, 60);
    const profile = customer();
    const entry = { name: profile.firstName || "Você", score, at: now(), customerId: profile.id };
    state.game.leaderboard.push(entry);
    state.game.leaderboard.sort((a, b) => Number(b.score) - Number(a.score));
    state.game.leaderboard = state.game.leaderboard.slice(0, 12);
    const rank = state.game.leaderboard.findIndex((row) => row === entry) + 1;
    const mission = state.game.missions.find((row) => row.id === "g-run");
    if (mission) mission.progress = Math.max(Number(mission.progress), 1);
    const mission300 = state.game.missions.find((row) => row.id === "g-300");
    if (mission300 && score >= 300) mission300.progress = Math.max(Number(mission300.progress), score);
    const missionCoins = state.game.missions.find((row) => row.id === "g-coins");
    if (missionCoins && coins >= 25) missionCoins.progress = Math.max(Number(missionCoins.progress), coins);
    let reward = 0;
    let reason = "";
    const daily = state.game.daily || { date: today, granted: 0 };
    if (daily.date !== today) {
      daily.date = today;
      daily.granted = 0;
    }
    if (score < 100) {
      reason = "Abaixo de 100 pontos: sem recompensa nesta rodada.";
    } else if (Number(daily.granted) >= Number(state.game.dailyRewardCap)) {
      reason = "Limite diário de Pastéis do jogo atingido.";
    } else {
      reward = Math.min(Number(state.game.dailyRewardCap) - Number(daily.granted), Math.max(5, Math.floor(score / 20)));
      daily.granted = Number(daily.granted) + reward;
      profile.pasteis = Number(profile.pasteis || 0) + reward;
      state.loyalty.ledger.unshift({ id: uid("led"), at: now(), customerId: profile.id, currency: "pasteis", amount: reward, source: "jogo", ref: session.token, note: `Corrida do Zappa · ${score} pts` });
      reason = `+${reward} Pastéis validados nesta rodada.`;
    }
    state.game.daily = daily;
    profile.updatedAt = now();
    state.game.missions.forEach((m) => {
      if (Number(m.progress) >= Number(m.goal) && !m.doneAt) m.doneAt = now();
    });
    addEvent("jogo", "Corrida concluída", `${profile.firstName} · ${score} pts · ${coins} pastéis`, session.token, "info");
    addAudit("jogo.resultado", `score=${score} coins=${coins} distance=${distance} reward=${reward}`, "servidor-simulado", session.token);
    commit();
    return { ok: true, score, coins, reward, reason, rank, dailyGranted: daily.granted, cap: state.game.dailyRewardCap };
  };

  /* ------------------------------------------------------------------ */
  /* operação, catálogo, estoque, finanças                              */
  /* ------------------------------------------------------------------ */

  const setOpen = (open) => {
    state.settings.open = Boolean(open);
    addEvent("operação", open ? "Casa aberta" : "Casa fechada", open ? "Pedidos liberados" : "Pedidos bloqueados", "", open ? "ok" : "warn");
    addAudit("operacao.abertura", open ? "aberta" : "fechada", "gestão");
    commit();
  };

  const setPause = (active, reason = "") => {
    state.settings.paused = Boolean(active);
    state.settings.pauseReason = String(reason || "").slice(0, 120);
    addEvent("operação", active ? "Pedidos pausados" : "Pedidos retomados", state.settings.pauseReason || "Sem motivo informado", "", active ? "warn" : "ok");
    addAudit("operacao.pausa", `${active ? "pausado" : "retomado"} · ${state.settings.pauseReason}`, "gestão");
    commit();
  };

  const setSettings = (patch) => {
    Object.assign(state.settings, patch);
    addAudit("operacao.configuracao", JSON.stringify(patch).slice(0, 180), "gestão");
    commit();
  };

  const setItemAvailability = (itemId, available) => {
    const entry = item(itemId);
    if (!entry) return;
    entry.available = Boolean(available);
    addEvent("cardápio", available ? "Item liberado" : "Item esgotado", entry.name, entry.id, available ? "ok" : "warn");
    addAudit("cardapio.disponibilidade", `${entry.name} · ${available ? "disponível" : "indisponível"}`, "gestão", entry.id);
    commit();
  };

  const setItemPrice = (itemId, price) => {
    const entry = item(itemId);
    if (!entry) return { ok: false, reason: "Item não encontrado." };
    const next = round(price);
    if (next <= 0) return { ok: false, reason: "Preço inválido." };
    const before = entry.price;
    entry.price = next;
    addEvent("cardápio", "Preço alterado", `${entry.name} · ${money(before)} → ${money(next)}`, entry.id, "info");
    addAudit("cardapio.preco", `${entry.name} · ${before} → ${next}`, "gestão", entry.id);
    commit();
    return { ok: true };
  };

  const updateHours = (day, open, close) => {
    const entry = state.settings.hours.find((row) => Number(row.day) === Number(day));
    if (!entry) return;
    entry.open = open || null;
    entry.close = close || null;
    addAudit("operacao.horario", `${entry.label} · ${open || "fechado"}-${close || ""}`, "gestão");
    commit();
  };

  const hoursStatus = () => {
    const now = new Date();
    const day = now.getDay();
    const entry = (state.settings.hours || []).find((row) => Number(row.day) === day);
    const minutes = now.getHours() * 60 + now.getMinutes();
    const toMin = (text) => {
      if (!text) return null;
      const [h, m] = String(text).split(":").map(Number);
      return h * 60 + (m || 0);
    };
    const open = entry ? toMin(entry.open) : null;
    const close = entry ? toMin(entry.close) : null;
    const isOpen = open !== null && close !== null && minutes >= open && minutes <= close;
    let next = "";
    if (open !== null && close !== null && minutes < open) next = `abre hoje às ${entry.open}`;
    else if (open !== null && close !== null && minutes > close) {
      const tomorrow = (state.settings.hours || []).find((row) => Number(row.day) === (day + 1) % 7);
      next = tomorrow?.open ? `abre amanhã às ${tomorrow.open}` : "fecha hoje";
    } else if (open === null) {
      const tomorrow = (state.settings.hours || []).find((row) => Number(row.day) === (day + 1) % 7);
      next = tomorrow?.open ? `abre amanhã às ${tomorrow.open}` : "fechado";
    }
    return {
      isOpen,
      label: isOpen ? "Aberto agora" : "Fechado agora",
      detail: isOpen ? (entry?.close ? `até ${entry.close}` : "") : next,
      today: entry || null,
      acceptUntil: state.settings.acceptUntil || ""
    };
  };

  const updateZone = (zoneId, patch) => {
    const zone = state.settings.zones.find((entry) => entry.id === zoneId);
    if (!zone) return { ok: false, reason: "Bairro não encontrado." };
    Object.assign(zone, patch);
    addAudit("operacao.zona", `${zone.name} · ${JSON.stringify(patch)}`, "gestão", zone.id);
    commit();
    return { ok: true };
  };

  const setStaffStatus = (staffId, status) => {
    const member = state.staff.find((entry) => entry.id === staffId);
    if (!member) return { ok: false, reason: "Funcionário não encontrado." };
    member.status = status === "ativo" ? "ativo" : "inativo";
    addEvent("equipe", member.status === "ativo" ? "Acesso liberado" : "Acesso revogado", `${member.name} · ${member.role}`, member.id, member.status === "ativo" ? "ok" : "warn");
    addAudit("equipe.acesso", `${member.name} · ${member.status}`, "gestão", member.id);
    commit();
    return { ok: true };
  };

  const receiveStock = (ingredientId, qty, unitCost, note = "", by = "gestão") => {
    const ingredient = state.inventory.ingredients.find((entry) => entry.id === ingredientId);
    const value = Number(qty);
    if (!ingredient || value <= 0) return { ok: false, reason: "Quantidade inválida." };
    const before = Number(ingredient.stock);
    ingredient.stock = round(before + value);
    if (unitCost > 0) ingredient.avgCost = round(Number(unitCost));
    state.inventory.movements.unshift({ id: uid("mv"), at: now(), type: "entrada", ingredientId, qty: value, unitCost: Number(unitCost) || ingredient.avgCost, note: String(note || "Entrada manual").slice(0, 120), by, before, after: ingredient.stock });
    addEvent("estoque", "Entrada de estoque", `${ingredient.name} · +${value} ${ingredient.unit}`, ingredientId, "ok");
    addAudit("estoque.entrada", `${ingredient.name} · +${value} ${ingredient.unit} · ${note}`, by, ingredientId);
    commit();
    return { ok: true };
  };

  const adjustStock = (ingredientId, newStock, reason) => {
    const ingredient = state.inventory.ingredients.find((entry) => entry.id === ingredientId);
    if (!ingredient) return { ok: false, reason: "Insumo não encontrado." };
    if (!String(reason || "").trim()) return { ok: false, reason: "Informe o motivo do ajuste." };
    const before = Number(ingredient.stock);
    const after = round(Number(newStock));
    if (after < 0) return { ok: false, reason: "Estoque não pode ser negativo." };
    ingredient.stock = after;
    state.inventory.movements.unshift({ id: uid("mv"), at: now(), type: "ajuste", ingredientId, qty: round(after - before), unitCost: ingredient.avgCost, note: String(reason).slice(0, 120), by: "gestão", before, after });
    addEvent("estoque", "Ajuste manual", `${ingredient.name} · ${before} → ${after} ${ingredient.unit}`, ingredientId, "warn");
    addAudit("estoque.ajuste", `${ingredient.name} · ${before} → ${after} · ${reason}`, "gestão", ingredientId);
    commit();
    return { ok: true };
  };

  const recordWaste = (ingredientId, qty, reason) => {
    const ingredient = state.inventory.ingredients.find((entry) => entry.id === ingredientId);
    const value = Number(qty);
    if (!ingredient || value <= 0) return { ok: false, reason: "Quantidade inválida." };
    if (!String(reason || "").trim()) return { ok: false, reason: "Informe o motivo da perda." };
    const before = Number(ingredient.stock);
    ingredient.stock = round(Math.max(0, before - value));
    state.inventory.movements.unshift({ id: uid("mv"), at: now(), type: "perda", ingredientId, qty: value, unitCost: ingredient.avgCost, note: String(reason).slice(0, 120), by: "cozinha", before, after: ingredient.stock });
    addEvent("estoque", "Perda registrada", `${ingredient.name} · -${value} ${ingredient.unit} · ${reason}`, ingredientId, "warn");
    addAudit("estoque.perda", `${ingredient.name} · -${value} · ${reason}`, "cozinha", ingredientId);
    commit();
    return { ok: true };
  };

  const ordersInPeriod = (days = 1) => {
    const cutoff = Date.now() - Math.max(1, Number(days)) * 86400000;
    return state.orders.filter((order) => new Date(order.createdAt).getTime() >= cutoff);
  };

  const financeSummary = (days = 1) => {
    const orders = ordersInPeriod(days);
    const valid = orders.filter((order) => order.status !== "cancelado");
    const gross = round(valid.reduce((sum, order) => sum + Number(order.subtotal ?? order.total ?? 0), 0));
    const received = round(valid.filter((order) => order.payment.status === "pago" || order.payment.status === "reembolsado").reduce((sum, order) => sum + order.total - (order.payment.refundedAmount || 0), 0));
    const receivable = round(valid.filter((order) => order.payment.status === "a_receber" || order.payment.status === "pendente").reduce((sum, order) => sum + order.total, 0));
    const fees = round(valid.reduce((sum, order) => sum + Number(order.payment.fee || 0), 0));
    const discounts = round(valid.reduce((sum, order) => sum + Number(order.discount || 0), 0));
    const deliveryFees = round(valid.reduce((sum, order) => sum + Number(order.deliveryFee || 0), 0));
    const refunds = round(valid.reduce((sum, order) => sum + Number(order.payment.refundedAmount || 0), 0));
    const cmv = round(valid.reduce((sum, order) => sum + order.items.reduce((lineSum, line) => lineSum + lineCost(line), 0), 0));
    const expenses = round(state.finance.expenses.filter((entry) => new Date(entry.at).getTime() >= Date.now() - Math.max(1, Number(days)) * 86400000).reduce((sum, entry) => sum + entry.amount, 0));
    const netSales = round(gross - discounts + deliveryFees);
    const contribution = round(netSales - fees - cmv - refunds);
    const result = round(contribution - expenses);
    const ticket = valid.length ? round(valid.reduce((sum, order) => sum + order.total, 0) / valid.length) : 0;
    const cmvRate = netSales ? round((cmv / netSales) * 100) : 0;
    return { orders: orders.length, valid: valid.length, gross, received, receivable, fees, discounts, deliveryFees, refunds, cmv, expenses, netSales, contribution, result, ticket, cmvRate };
  };

  const addExpense = (expense) => {
    const entry = {
      id: uid("exp"),
      at: now(),
      category: String(expense.category || "outros").slice(0, 40),
      description: String(expense.description || "Despesa").slice(0, 120),
      amount: round(expense.amount),
      status: "pago",
      by: expense.by || "gestão"
    };
    if (entry.amount <= 0) return { ok: false, reason: "Valor inválido." };
    state.finance.expenses.unshift(entry);
    addEvent("financeiro", "Despesa lançada", `${entry.description} · ${money(entry.amount)}`, entry.id, "warn");
    addAudit("financeiro.despesa", `${entry.description} · ${money(entry.amount)}`, entry.by, entry.id);
    commit();
    return { ok: true, entry };
  };

  const reconciliation = () => {
    const rows = [];
    state.orders.forEach((order) => {
      const paid = Number(order.payment.amount || 0);
      if (order.payment.status === "pago" && Math.abs(paid - order.total) > 0.01) {
        rows.push({
          id: `div-valor-${order.id}`,
          type: "valor_divergente",
          orderId: order.id,
          code: order.code,
          title: "Pagamento diferente do pedido",
          detail: `Pedido ${money(order.total)} · recebido ${money(paid)}`,
          difference: round(paid - order.total),
          action: "ajustar"
        });
      }
      if (order.status === "cancelado" && paid > Number(order.payment.refundedAmount || 0) && ["pago", "reembolso_pendente"].includes(order.payment.status)) {
        rows.push({
          id: `div-refund-${order.id}`,
          type: "reembolso_pendente",
          orderId: order.id,
          code: order.code,
          title: "Cancelado com valor a devolver",
          detail: `${money(paid - Number(order.payment.refundedAmount || 0))} pendentes`,
          difference: round(paid - Number(order.payment.refundedAmount || 0)),
          action: "estornar"
        });
      }
    });
    return rows;
  };

  const resolveDivergence = (divergence, action) => {
    const order = orderById(divergence.orderId);
    if (!order) return { ok: false, reason: "Pedido não encontrado." };
    if (action === "ajustar") {
      order.payment.amount = order.total;
      addAudit("conciliacao.ajuste", `${order.code} · pagamento ajustado para ${money(order.total)}`, "financeiro", order.code);
      addEvent("financeiro", "Divergência conciliada", `${order.code} · ajuste de valor`, order.code, "ok");
    } else if (action === "estornar") {
      const result = refundOrder(order.id, divergence.difference, "Conciliação de cancelamento");
      if (!result.ok) return result;
    } else {
      return { ok: false, reason: "Ação inválida." };
    }
    commit();
    return { ok: true };
  };

  const exportOrdersCSV = () => {
    const header = ["codigo", "data", "canal", "modalidade", "status", "pagamento", "status_pagamento", "subtotal", "desconto", "entrega", "total", "cliente"];
    const rows = state.orders.map((order) => [
      order.code,
      order.createdAt,
      order.channel,
      order.mode,
      order.status,
      order.payment.method,
      order.payment.status,
      order.subtotal,
      order.discount,
      order.deliveryFee,
      order.total,
      order.customer.name
    ]);
    return [header, ...rows].map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(";")).join("\n");
  };

  const stockValue = () =>
    round(state.inventory.ingredients.reduce((sum, ingredient) => sum + Number(ingredient.stock) * Number(ingredient.avgCost), 0));

  const lowStock = () =>
    state.inventory.ingredients.filter((ingredient) => Number(ingredient.stock) <= Number(ingredient.min));

  const tables = () =>
    state.settings.tables.map((table) => {
      const order = state.orders.find(
        (entry) => entry.mode === "mesa" && Number(entry.table) === Number(table.number) && !FINAL.includes(entry.status)
      );
      return { ...table, order: order || null };
    });

  const systemHealth = () => {
    const active = activeOrders().length;
    const pending = state.orders.filter((order) => order.status !== "cancelado" && order.payment.status === "pendente").length;
    const low = lowStock().length;
    return [
      { id: "catalogo", label: "Catálogo e preços", status: "ok", detail: `${menu().length} itens · ${menu().filter((entry) => !entry.available).length} esgotados`, latency: 42 },
      { id: "pedidos", label: "Pedidos", status: active > 12 ? "warn" : "ok", detail: `${active} ativos · ${state.orders.length} no histórico`, latency: 61 },
      { id: "pagamentos", label: "Pagamentos", status: pending ? "warn" : "ok", detail: pending ? `${pending} Pix pendentes` : "Sem pendências", latency: 88 },
      { id: "cozinha", label: "Cozinha", status: state.settings.paused ? "warn" : "ok", detail: state.settings.paused ? "Pedidos pausados" : `${kitchenOrders().length} na fila`, latency: 35 },
      { id: "entregas", label: "Entregas", status: state.couriers.filter((c) => c.status === "online").length ? "ok" : "warn", detail: `${state.couriers.filter((c) => c.status === "online").length} entregadores online`, latency: 74 },
      { id: "estoque", label: "Estoque", status: low ? "warn" : "ok", detail: `${low} insumos em alerta`, latency: 29 },
      { id: "fidelidade", label: "Fidelidade", status: "ok", detail: `${state.customers.length} clientes · ${state.loyalty.ledger.length} lançamentos`, latency: 47 },
      { id: "impressao", label: "Impressão", status: "warn", detail: "Perto PRT-300, modelo de interface sem homologação", latency: 120 }
    ];
  };

  const printOrder = (orderId) => {
    const order = orderById(orderId);
    if (!order) return null;
    order.printCount = Number(order.printCount || 0) + 1;
    addAudit("cozinha.impressao", `${order.code} · ${order.printCount > 1 ? "reimpressão" : "primeira via"}`, "cozinha", order.code);
    addEvent("cozinha", order.printCount > 1 ? "Comanda reimpressa" : "Comanda impressa", `${order.code} · ${order.printCount}ª via`, order.code, order.printCount > 1 ? "warn" : "info");
    commit();
    return order;
  };

  const exportState = () => JSON.stringify(state, null, 2);

  const importState = (text) => {
    try {
      const parsed = JSON.parse(text);
      if (!parsed || parsed.slug !== slug || !parsed.menu || !parsed.orders) {
        return { ok: false, reason: "Backup inválido para este cliente." };
      }
      state = parsed;
      state.version = VERSION;
      addEvent("console", "Backup restaurado", `${state.orders.length} pedidos · ${state.menu.items.length} itens`, "", "ok");
      addAudit("console.restauracao", `backup importado · ${state.orders.length} pedidos`, "técnico");
      commit();
      return { ok: true };
    } catch (_error) {
      return { ok: false, reason: "Arquivo JSON inválido." };
    }
  };

  const resetDemo = () => {
    try {
      Object.keys(localStorage)
        .filter((key) => key.startsWith("zappa:"))
        .forEach((key) => localStorage.removeItem(key));
    } catch (_error) {
      /* armazenamento bloqueado: o estado em memória ainda é reiniciado */
    }
    storage.set(resetKey(), now());
    state = seed(tenant);
    save();
    publishPublicState();
    emit();
  };

  /* ------------------------------------------------------------------ */
  /* seed                                                               */
  /* ------------------------------------------------------------------ */

  const mulberry = (seedValue) => {
    let a = seedValue >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  const seedHash = (value) => {
    let h = 71;
    for (const char of String(value)) h = (h * 33 + char.charCodeAt(0)) >>> 0;
    return h;
  };

  const buildDemoOps = (base) => {
    const zones = base.operation?.zones || [];
    const city = base.brand?.city || "Cidade";
    const district = (index) => zones[index % Math.max(1, zones.length)]?.name || "Centro";
    const nowIso = now();
    const customers = ["Ana", "Bia", "Caio", "Duda", "Edu", "Fabi"].map((first, index) => ({
      id: `cus-demo-${index + 1}`,
      name: `${first} Demo ${index + 1}`,
      firstName: first,
      phone: "(00) 00000-0000",
      whatsapp: "",
      email: `cliente0${index + 1}@example.com`,
      birthday: "",
      address: {
        street: "Rua Exemplo",
        number: String(100 + index),
        complement: "",
        district: district(index),
        city,
        zip: "00000-000"
      },
      orders: Math.max(1, 14 - index * 2),
      spent: round(Math.max(38, 612 - index * 74)),
      points: Math.max(0, 412 - index * 58),
      pasteis: Math.max(0, 138 - index * 19),
      stamps: Math.max(0, 7 - index),
      consent: { marketing: index % 2 === 0, whatsapp: index < 3, email: index % 3 === 0 },
      createdAt: nowIso,
      notes: ""
    }));
    const staff = [
      { id: "st-gestao", name: "Gestão", role: "Proprietário", initials: "G", permissions: ["tudo"], status: "ativo", note: "Aprova preços, despesas e reembolsos." },
      { id: "st-cozinha", name: "Cozinha", role: "Chapa", initials: "C", permissions: ["cozinha"], status: "ativo", note: "Aceita e finaliza pedidos." },
      { id: "st-atendimento", name: "Atendimento", role: "Salão", initials: "A", permissions: ["atendimento"], status: "ativo", note: "Mesas, balcão e cancelamentos." },
      { id: "st-entregas", name: "Entregas", role: "Logística", initials: "E", permissions: ["entregas"], status: "ativo", note: "Despacha e confirma entregas." },
      { id: "st-estoque", name: "Estoque", role: "Compras", initials: "S", permissions: ["estoque"], status: "ativo", note: "Entradas, contagens e fornecedores." },
      { id: "st-financeiro", name: "Financeiro", role: "Caixa", initials: "F", permissions: ["financeiro"], status: "ativo", note: "Conciliação, despesas e reembolsos." }
    ];
    const suppliers = [
      { id: "distribuidora", name: "Distribuidora Vale", category: "insumos", phone: "(00) 00000-0000", note: "Dados de demonstração" },
      { id: "hortifruti", name: "Hortifruti da Praça", category: "hortifruti", phone: "(00) 00000-0000", note: "Dados de demonstração" },
      { id: "embalagens", name: "Embalagens Serra", category: "embalagens", phone: "(00) 00000-0000", note: "Dados de demonstração" }
    ];
    const ingredientSeed = [
      ["farinha", "Farinha de trigo", "kg", 18, 8, 6.5, "distribuidora"],
      ["carne", "Carne moída", "kg", 9, 5, 38, "distribuidora"],
      ["queijo", "Mussarela", "kg", 2, 6, 42, "distribuidora"],
      ["azeitona", "Azeitona", "kg", 4, 2, 18, "distribuidora"],
      ["ovo", "Ovo", "un", 60, 24, 0.9, "distribuidora"],
      ["cebola", "Cebola", "kg", 7, 3, 4.2, "hortifruti"],
      ["oleo", "Óleo de soja", "l", 12, 6, 8.9, "distribuidora"],
      ["embalagem", "Embalagem", "un", 240, 100, 0.55, "embalagens"],
      ["frango", "Frango desfiado", "kg", 6, 3, 26, "distribuidora"],
      ["catupiry", "Catupiry", "kg", 5, 2, 28, "distribuidora"],
      ["palmito", "Palmito", "kg", 4, 2, 34, "distribuidora"],
      ["calabresa", "Calabresa", "kg", 5, 2, 24, "distribuidora"],
      ["camarao", "Camarão", "kg", 3, 1.5, 58, "distribuidora"],
      ["presunto", "Presunto", "kg", 4, 2, 22, "distribuidora"],
      ["tomate", "Tomate", "kg", 8, 3, 5.4, "hortifruti"],
      ["goiabada", "Goiabada", "kg", 4, 2, 14, "distribuidora"],
      ["banana", "Banana", "kg", 6, 3, 5.8, "hortifruti"],
      ["doce-leite", "Doce de leite", "kg", 3, 1.5, 19, "distribuidora"],
      ["batata", "Batata", "kg", 14, 6, 5.1, "hortifruti"],
      ["mandioca", "Mandioca", "kg", 10, 4, 4.6, "hortifruti"],
      ["caldo-cana", "Caldo de cana", "l", 12, 5, 7.2, "hortifruti"],
      ["laranja", "Laranja", "kg", 12, 4, 3.8, "hortifruti"],
      ["refrigerante", "Refrigerante", "un", 36, 12, 2.4, "distribuidora"],
      ["agua", "Água mineral", "un", 48, 12, 1.1, "distribuidora"],
      ["gas", "Gás", "un", 4, 2, 92, "distribuidora"]
    ];
    const ingredients = ingredientSeed.map(([id, name, unit, stock, min, avgCost, supplierId]) => ({
      id,
      name,
      unit,
      stock,
      reserved: 0,
      min,
      avgCost,
      supplierId
    }));
    const recipeFor = (item) => {
      const text = `${item.name} ${(item.tags || []).join(" ")}`.toLowerCase();
      const components = [
        { ingredientId: "farinha", qty: 0.12 },
        { ingredientId: "oleo", qty: 0.03 },
        { ingredientId: "embalagem", qty: 1 }
      ];
      const add = (ingredientId, qty) => {
        if (!components.some((component) => component.ingredientId === ingredientId)) components.push({ ingredientId, qty });
      };
      if (/carne|zappa/.test(text)) {
        add("carne", 0.09);
        add("azeitona", 0.01);
        add("cebola", 0.01);
      }
      if (/queijo|mussarela|romeu/.test(text)) add("queijo", 0.04);
      if (/frango/.test(text)) add("frango", 0.08);
      if (/catupiry/.test(text)) add("catupiry", 0.03);
      if (/palmito/.test(text)) add("palmito", 0.06);
      if (/calabresa/.test(text)) add("calabresa", 0.07);
      if (/camar/.test(text)) add("camarao", 0.06);
      if (/presunto|pizza/.test(text)) add("presunto", 0.05);
      if (/tomate|pizza/.test(text)) add("tomate", 0.04);
      if (/goiabada|romeu/.test(text)) add("goiabada", 0.05);
      if (/banana/.test(text)) add("banana", 0.08);
      if (/doce/.test(text)) add("doce-leite", 0.04);
      if (/batata/.test(text)) add("batata", 0.25);
      if (/mandioca/.test(text)) add("mandioca", 0.25);
      if (/caldo/.test(text)) add("caldo-cana", 0.3);
      if (/laranja/.test(text)) add("laranja", 0.4);
      if (/refrigerante/.test(text)) add("refrigerante", 1);
      if (/água|agua/.test(text)) add("agua", 1);
      if (/ovo/.test(text)) add("ovo", 1);
      return { id: `r-${item.id}`, itemId: item.id, yield: 1, components };
    };
    const recipes = (base.menu?.items || []).filter((item) => !item.components?.length).map(recipeFor);
    const inventory = {
      suppliers,
      ingredients,
      recipes,
      movements: [
        { id: "mv-demo-1", at: nowIso, type: "entrada", ingredientId: "queijo", qty: 4, unitCost: 42, note: "Compra de demonstração", by: "Estoque" },
        { id: "mv-demo-2", at: nowIso, type: "entrada", ingredientId: "farinha", qty: 10, unitCost: 6.5, note: "Compra de demonstração", by: "Estoque" },
        { id: "mv-demo-3", at: nowIso, type: "saida", ingredientId: "embalagem", qty: 12, unitCost: 0.55, note: "Consumo de demonstração", by: "Cozinha" }
      ]
    };
    const finance = {
      paymentFees: { pix: 0.0099, cartao: 0.0349, dinheiro: 0 },
      expenses: [
        { id: "exp-demo-1", at: nowIso, category: "insumos", description: "Compra de queijo, carne e embalagens", amount: 486.3, status: "pago", by: "Gestão" },
        { id: "exp-demo-2", at: nowIso, category: "energia", description: "Energia da operação", amount: 318.4, status: "pago", by: "Gestão" },
        { id: "exp-demo-3", at: nowIso, category: "marketing", description: "Campanha de aniversário", amount: 120, status: "pago", by: "Gestão" },
        { id: "exp-demo-4", at: nowIso, category: "manutenção", description: "Revisão da chapa", amount: 240, status: "pendente", by: "Gestão" }
      ]
    };
    const marketing = {
      campaigns: [
        { id: "cmp-demo-1", name: "Aniversário do mês", channel: "whatsapp", status: "ativa", audience: 128, sent: 96, opened: 71, converted: 18, revenue: 842.4, lastRun: nowIso, rule: "Enviar três dias antes do aniversário, com cupom de R$ 10." },
        { id: "cmp-demo-2", name: "Carrinho abandonado", channel: "whatsapp", status: "ativa", audience: 64, sent: 52, opened: 40, converted: 11, revenue: 388.6, lastRun: nowIso, rule: "Lembrar depois de 20 minutos, uma vez por dia." },
        { id: "cmp-demo-3", name: "Volta ao clube", channel: "email", status: "pausada", audience: 212, sent: 180, opened: 92, converted: 14, revenue: 512.2, lastRun: nowIso, rule: "Reativar quem não pede há 45 dias." }
      ],
      abandoned: customers.slice(0, 3).map((customer, index) => ({
        id: `ab-demo-${index + 1}`,
        customer: customer.name,
        phone: customer.phone,
        value: 48 + index * 17,
        items: index === 0 ? "Pastel de Carne + Caldo de Cana" : "Queijo & Orégano + Laranjada",
        at: nowIso,
        status: index === 0 ? "aberto" : "recuperado",
        channel: "site"
      })),
      messages: [
        { id: "msg-demo-1", at: nowIso, channel: "whatsapp", to: "Cliente 1", type: "carrinho", status: "entregue", text: "Seu pastel ficou esperando. Finaliza em 2 minutos?" },
        { id: "msg-demo-2", at: nowIso, channel: "email", to: "Cliente 2", type: "campanha", status: "entregue", text: "Volte ao clube e ganhe Pastéis." }
      ],
      consent: { optIn: 388, optOut: 42, unknown: 112 }
    };
    const logistics = {
      couriers: [
        { id: "co-demo-1", name: "Entregador 1", vehicle: "moto", phone: "(00) 00000-0000", status: "online", zone: district(0), rating: 4.9, deliveries: 812, currentOrderId: null },
        { id: "co-demo-2", name: "Entregador 2", vehicle: "moto", phone: "(00) 00000-0000", status: "online", zone: district(1), rating: 4.8, deliveries: 214, currentOrderId: null },
        { id: "co-demo-3", name: "Entregador 3", vehicle: "bicicleta", phone: "(00) 00000-0000", status: "offline", zone: district(2), rating: 4.7, deliveries: 96, currentOrderId: null }
      ]
    };
    return { customers, staff, inventory, finance, marketing, logistics };
  };

  const seed = (source) => {
    const base = clone(source);
    if (surface === "ops" && !base.customers) Object.assign(base, buildDemoOps(base));
    const op = base.operation || {};
    const settings = {
      open: op.demoOpen !== false,
      paused: Boolean(op.pause?.active),
      pauseReason: op.pause?.reason || "",
      hours: op.hours || [],
      minOrder: Number(op.minOrder) || 25,
      freeDeliveryAbove: Number(op.freeDeliveryAbove) || 90,
      prepBaseMin: Number(op.prepBaseMin) || 18,
      deliveryBaseMin: Number(op.deliveryBaseMin) || 42,
      acceptUntil: op.acceptUntil || "23:00",
      capacity: Number(op.capacity) || 10,
      zones: op.zones || [],
      payments: op.payments || [],
      modes: op.modes || [],
      tables: op.tables || [],
      fees: base.finance?.paymentFees || { pix: 0.0099, cartao: 0.0349, dinheiro: 0 }
    };
    const demoCustomer = {
      id: "cus-demo",
      name: "Cliente Demonstração",
      firstName: "Cliente",
      phone: "",
      whatsapp: "",
      email: "",
      birthday: "",
      address: null,
      orders: 0,
      spent: 0,
      points: 0,
      pasteis: 0,
      stamps: 0,
      consent: { marketing: false, whatsapp: false, email: false },
      createdAt: now(),
      notes: ""
    };
    const customerList = base.customers?.length ? clone(base.customers) : [demoCustomer];
    const customer = customerList[0] || null;
    const seedState = {
      version: VERSION,
      slug: base.slug,
      sourceVersion: Number(base.dataVersion || 0),
      tenantCity: base.brand?.city || "",
      startedAt: now(),
      updatedAt: now(),
      settings,
      couponRules: op.coupons || [],
      menu: clone(base.menu),
      inventory: clone(base.inventory || { suppliers: [], ingredients: [], recipes: [], movements: [] }),
      customers: customerList,
      staff: clone(base.staff || []),
      coupons: clone(base.coupons || []),
      missions: clone(base.missions || []),
      rewards: clone(base.rewards || []),
      game: { ...clone(base.game || {}), plays: [], session: null, daily: { date: todayKey(), granted: 0 } },
      marketing: clone(base.marketing || { campaigns: [], abandoned: [], messages: [], consent: {} }),
      finance: { expenses: [], ...clone(base.finance || {}), refunds: [] },
      couriers: clone(base.logistics?.couriers || []),
      reviews: clone(base.reviews || []),
      orders: [],
      events: [],
      audit: [],
      idempotency: {},
      counters: { order: 1040 },
      customer: customer ? customer.id : null,
      cart: {
        lines: [],
        mode: "entrega",
        zoneId: op.zones?.[0]?.id || "",
        payment: "pix",
        coupon: "",
        notes: "",
        address: {
          street: "",
          number: "",
          complement: "",
          district: op.zones?.[0]?.name || "",
          city: base.brand?.city || "",
          zip: ""
        },
        table: null,
        createdAt: null,
        updatedAt: now()
      },
      loyalty: { ledger: [], redemptions: [] }
    };
    if (customer) seedState.customer = customer.id;

    /* histórico determinístico de 13 dias */
    const rng = mulberry(seedHash(base.slug));
    const menuItems = seedState.menu.items.filter((entry) => entry.available);
    const weighted = [];
    const weightMap = {
      "zappa-carne": 26,
      queijo: 22,
      "frango-catupiry": 17,
      calabresa: 10,
      pizza: 8,
      palmito: 5,
      camarao: 4,
      "romeu-julieta": 4,
      "banana-doce-leite": 3,
      "combo-garagem": 9,
      "combo-familia": 4,
      "batata-rustica": 6,
      mandioca: 4,
      "caldo-cana": 18,
      laranjada: 6,
      refrigerante: 8,
      agua: 5
    };
    menuItems.forEach((entry) => {
      const weight = weightMap[entry.id] || 3;
      for (let index = 0; index < weight; index += 1) weighted.push(entry);
    });
    const pick = (list) => list[Math.floor(rng() * list.length)];
    const makeLine = (entry, qty, useOptions) => {
      const size = useOptions && entry.sizes?.length ? (rng() > 0.82 ? entry.sizes[entry.sizes.length - 1] : entry.sizes[0]) : sizeOf(entry, null);
      const extras = useOptions && entry.extras?.length && rng() > 0.75 ? [pick(entry.extras)] : [];
      const unitPrice = round(Number(entry.price) + (size?.delta || 0) + extras.reduce((sum, extra) => sum + extra.price, 0));
      return {
        lineId: uid("ln"),
        itemId: entry.id,
        name: entry.name,
        qty,
        size: size ? { id: size.id, name: size.name, delta: size.delta } : null,
        extras: extras.map((extra) => ({ id: extra.id, name: extra.name, price: extra.price })),
        removed: [],
        note: "",
        unitPrice,
        total: round(unitPrice * qty),
        components: entry.components ? clone(entry.components) : null,
        category: entry.category
      };
    };
    const codes = [];
    const historical = [];
    let codeCounter = 780;
    for (let day = 13; day >= 0; day -= 1) {
      const date = new Date();
      date.setDate(date.getDate() - day);
      const weekday = date.getDay();
      if (weekday === 2) continue;
      let count = 7 + Math.floor(rng() * 9);
      if (weekday === 5 || weekday === 6) count = Math.round(count * 1.35);
      if (weekday === 0) count = Math.round(count * 1.15);
      if (day === 0) count = Math.min(count, Math.max(0, new Date().getHours() - 17) * 3);
      for (let index = 0; index < count; index += 1) {
        const created = new Date(date);
        created.setHours(17 + Math.floor(rng() * 6), Math.floor(rng() * 60), 0, 0);
        if (day === 0 && created.getTime() > Date.now() - 4 * 3600000) continue;
        const modeRoll = rng();
        const mode = modeRoll < 0.55 ? "entrega" : modeRoll < 0.8 ? "retirada" : "mesa";
        const lines = [];
        const lineCount = 1 + Math.floor(rng() * 3);
        const used = new Set();
        for (let lineIndex = 0; lineIndex < lineCount; lineIndex += 1) {
          const entry = pick(weighted);
          if (used.has(entry.id) && rng() > 0.35) continue;
          used.add(entry.id);
          lines.push(makeLine(entry, rng() > 0.82 ? 2 : 1, true));
        }
        if (!lines.length) lines.push(makeLine(pick(weighted), 1, true));
        if (rng() > 0.45) {
          const drink = menuItems.find((entry) => entry.category === "bebidas");
          if (drink) lines.push(makeLine(drink, 1, false));
        }
        const zone = mode === "entrega" ? pick(seedState.settings.zones) : null;
        const subtotal = round(lines.reduce((sum, line) => sum + line.total, 0));
        const useCoupon = rng() > 0.88 && subtotal >= 40;
        const discount = useCoupon ? round(subtotal * 0.1) : 0;
        const fee = mode === "entrega" && subtotal < 90 ? Number(zone.fee) : 0;
        const total = round(subtotal - discount + fee);
        const method = rng() < 0.55 ? "pix" : rng() < 0.85 ? "cartao" : "dinheiro";
        const cancelled = rng() < 0.055;
        const status = cancelled ? "cancelado" : mode === "entrega" ? "entregue" : mode === "retirada" ? "retirado" : "servido";
        const customerSeed = pick(seedState.customers);
        const paymentFee = round(total * Number(seedState.settings.fees[method] || 0));
        const order = {
          id: uid("ord"),
          code: `${orderPrefix()}-${codeCounter}`,
          createdAt: created.toISOString(),
          updatedAt: created.toISOString(),
          channel: rng() > 0.6 ? "site" : rng() > 0.35 ? "balcao" : "telefone",
          operator: "histórico",
          status,
          payment: {
            method,
            status: cancelled ? "reembolsado" : "pago",
            amount: total,
            paidAt: created.toISOString(),
            txid: `SIM-${codeCounter}`,
            fee: paymentFee,
            refundedAmount: cancelled ? total : 0,
            brand: method === "cartao" ? "visa" : ""
          },
          mode,
          table: mode === "mesa" ? 1 + Math.floor(rng() * 8) : null,
          zone: mode === "entrega" ? { id: zone.id, name: zone.name, fee } : null,
          address: mode === "entrega" ? { street: "Rua demonstrativa", number: String(10 + Math.floor(rng() * 900)), complement: "", district: zone.name, city: base.brand?.city || "", zip: "" } : null,
          customer: { id: customerSeed?.id || "", name: customerSeed?.name || "Cliente", phone: customerSeed?.phone || "", email: "" },
          items: lines,
          subtotal,
          discount,
          deliveryFee: fee,
          total,
          coupon: useCoupon ? { code: "ZAPPA10", discount } : null,
          notes: "",
          eta: mode === "entrega" ? Number(zone?.eta || 40) : 25,
          priority: "normal",
          delivery: mode === "entrega" ? { status: "entregue", courierId: null, assignedAt: created.toISOString(), dispatchedAt: created.toISOString(), deliveredAt: created.toISOString(), failureReason: "", attempts: 0, code: "", codeHash: "", codeLocked: false } : null,
          stock: { reserved: false, consumed: true },
          loyalty: { creditedAt: created.toISOString(), points: Math.floor(total), pasteis: Math.floor(total / 5) },
          refundPending: cancelled,
          statusHistory: [
            { status: "recebido", at: created.toISOString(), by: "cliente", note: "" },
            { status, at: new Date(created.getTime() + 26 * 60000).toISOString(), by: "histórico", note: "" }
          ],
          printCount: 1
        };
        if (cancelled) {
          order.cancelReason = "Cliente desistiu";
          order.statusHistory.push({ status: "cancelado", at: new Date(created.getTime() + 12 * 60000).toISOString(), by: "atendimento", note: "Cliente desistiu" });
        }
        order.acceptedAt = new Date(created.getTime() + 2 * 60000).toISOString();
        order.startedAt = new Date(created.getTime() + 5 * 60000).toISOString();
        order.readyAt = new Date(created.getTime() + (18 + Math.floor(rng() * 10)) * 60000).toISOString();
        order.closedAt = new Date(created.getTime() + (30 + Math.floor(rng() * 20)) * 60000).toISOString();
        historical.push(order);
        codes.push(order.code);
        codeCounter += 1;
      }
    }
    historical.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    seedState.orders = historical.reverse();

    /* pedidos vivos de hoje */
    const liveBase = Date.now();
    const ago = (minutes) => new Date(liveBase - minutes * 60000).toISOString();
    const liveSpecs = [
      {
        code: `${orderPrefix()}-1040`,
        customer: seedState.customers[0],
        mode: "entrega",
        zoneId: seedState.settings.zones[0]?.id,
        status: "producao",
        payment: "pix",
        minutes: 14,
        items: [["zappa-carne", 1], ["queijo", 1], ["caldo-cana", 1]],
        courier: null,
        priority: "alta",
        note: "Cliente já pediu antes. Sem cebola no de carne."
      },
      {
        code: `${orderPrefix()}-1041`,
        customer: seedState.customers[1],
        mode: "mesa",
        table: 3,
        status: "pronto",
        payment: "cartao",
        minutes: 19,
        items: [["combo-garagem", 1], ["batata-rustica", 1]],
        priority: "alta",
        note: "Mesa 3 · servir assim que sair."
      },
      {
        code: `${orderPrefix()}-1042`,
        customer: seedState.customers[2],
        mode: "entrega",
        zoneId: seedState.settings.zones[2]?.id || seedState.settings.zones[0]?.id,
        status: "recebido",
        payment: "pix",
        minutes: 4,
        items: [["combo-familia", 1], ["refrigerante", 2]],
        priority: "normal",
        note: "Casa com portão azul. Chamar no WhatsApp."
      },
      {
        code: `${orderPrefix()}-1043`,
        customer: seedState.customers[3],
        mode: "entrega",
        zoneId: seedState.settings.zones[3]?.id || seedState.settings.zones[1]?.id || seedState.settings.zones[0]?.id,
        status: "confirmado",
        payment: "dinheiro",
        minutes: 8,
        items: [["frango-catupiry", 1], ["camarao", 1], ["laranjada", 1]],
        priority: "normal",
        note: "Troco para R$ 100."
      },
      {
        code: `${orderPrefix()}-1044`,
        customer: seedState.customers[0],
        mode: "entrega",
        zoneId: seedState.settings.zones[1]?.id || seedState.settings.zones[0]?.id,
        status: "entrega",
        payment: "pix",
        minutes: 33,
        items: [["calabresa", 2], ["caldo-cana", 2]],
        courier: seedState.couriers[0]?.id,
        deliveryCode: "4821",
        priority: "normal",
        note: ""
      },
      {
        code: `${orderPrefix()}-1039`,
        customer: seedState.customers[1],
        mode: "retirada",
        status: "retirado",
        payment: "pix",
        minutes: 52,
        items: [["pizza", 1], ["agua", 1]],
        priority: "normal",
        note: ""
      }
    ];
    liveSpecs.forEach((spec) => {
      const cust = spec.customer || seedState.customers[0];
      const lines = spec.items.map(([itemId, qty]) => makeLine(menuItems.find((entry) => entry.id === itemId) || pick(menuItems), qty, true));
      const zone = spec.zoneId ? seedState.settings.zones.find((entry) => entry.id === spec.zoneId) : null;
      const subtotal = round(lines.reduce((sum, line) => sum + line.total, 0));
      const fee = spec.mode === "entrega" && subtotal < 90 ? Number(zone?.fee || 0) : 0;
      const total = round(subtotal + fee);
      const created = ago(spec.minutes);
      const paymentStatus = spec.payment === "pix" ? (spec.status === "recebido" ? "pendente" : "pago") : "a_receber";
      const order = {
        id: uid("ord"),
        code: spec.code,
        createdAt: created,
        updatedAt: now(),
        channel: "site",
        operator: "cliente",
        status: spec.status,
        payment: {
          method: spec.payment,
          status: paymentStatus,
          amount: total,
          paidAt: paymentStatus === "pago" ? created : null,
          txid: paymentStatus === "pago" ? `PIX-SIM-${spec.code}` : "",
          fee: round(total * Number(seedState.settings.fees[spec.payment] || 0)),
          refundedAmount: 0,
          brand: spec.payment === "cartao" ? "visa" : ""
        },
        mode: spec.mode,
        table: spec.table || null,
        zone: zone ? { id: zone.id, name: zone.name, fee } : null,
        address: spec.mode === "entrega" ? { ...clone(cust.address), district: zone?.name || cust.address?.district || "" } : null,
        customer: { id: cust.id, name: cust.name, phone: cust.phone, email: cust.email },
        items: lines,
        subtotal,
        discount: 0,
        deliveryFee: fee,
        total,
        coupon: null,
        notes: spec.note || "",
        eta: spec.mode === "entrega" ? Number(zone?.eta || 40) : 25,
        priority: spec.priority,
        delivery: spec.mode === "entrega"
          ? {
              status: spec.status === "entrega" ? "em_rota" : "aguardando",
              courierId: spec.courier || null,
              assignedAt: spec.courier ? created : null,
              dispatchedAt: spec.status === "entrega" ? created : null,
              deliveredAt: null,
              failureReason: "",
              attempts: 0,
              code: spec.deliveryCode || String(1000 + Math.floor(Math.random() * 9000)),
              codeHash: "",
              codeLocked: false
            }
          : null,
        stock: { reserved: false, consumed: false },
        loyalty: null,
        refundPending: false,
        statusHistory: [{ status: "recebido", at: created, by: "cliente", note: "" }],
        printCount: spec.status === "producao" || spec.status === "pronto" ? 1 : 0
      };
      if (order.delivery) order.delivery.codeHash = hash(order.delivery.code);
      const sequence = ["recebido", "confirmado", "producao", "pronto", "entrega", "entregue", "retirado"];
      const targetIndex = sequence.indexOf(spec.status);
      const progressAt = (step) => new Date(new Date(created).getTime() + step * 4 * 60000).toISOString();
      if (targetIndex >= 1) order.acceptedAt = progressAt(1);
      if (targetIndex >= 2) order.startedAt = progressAt(2);
      if (targetIndex >= 3) order.readyAt = progressAt(3);
      if (targetIndex >= 4) order.dispatchedAt = progressAt(4);
      if (targetIndex >= 5) order.closedAt = progressAt(5);
      for (let index = 1; index <= Math.max(0, targetIndex); index += 1) {
        const status = sequence[index];
        if (["entregue", "retirado"].includes(status) && spec.status === "retirado" && status === "entregue") continue;
        order.statusHistory.push({
          status,
          at: new Date(new Date(created).getTime() + index * 5 * 60000).toISOString(),
          by: "histórico",
          note: ""
        });
      }
      if (spec.courier) {
        const courier = seedState.couriers.find((entry) => entry.id === spec.courier);
        if (courier) courier.currentOrderId = order.id;
      }
      seedState.orders.unshift(order);
    });
    seedState.counters.order = 1045;

    /* uma divergência proposital para a conciliação da demonstração */
    const divergenceOrder = seedState.orders.find((entry) => entry.status !== "cancelado" && entry.payment.status === "pago");
    if (divergenceOrder) {
      divergenceOrder.payment.amount = round(divergenceOrder.total + 2);
    }
    const pendingRefund = seedState.orders.find((entry) => entry.status === "cancelado");
    if (pendingRefund) {
      pendingRefund.payment.status = "reembolso_pendente";
      pendingRefund.payment.refundedAmount = 0;
      pendingRefund.payment.amount = pendingRefund.total;
      pendingRefund.refundPending = true;
    }

    /* reserva e consumo dos pedidos vivos */
    seedState.orders.filter((order) => ACTIVE.includes(order.status)).forEach((order) => {
      if (order.status === "entrega") {
        consumeStockWith(seedState, order);
      } else if (!["recebido"].includes(order.status)) {
        reserveStockWith(seedState, order);
      }
    });

    const events = [];
    const byStatus = (status) => seedState.orders.find((order) => order.status === status);
    const received = byStatus("recebido") || byStatus("confirmado");
    if (received) {
      events.push({
        id: uid("ev"), at: ago(3), module: "site", title: "Novo pedido no site",
        detail: `${received.customer.name} · ${received.items.length} itens · ${money(received.total)}`,
        code: received.code, tone: "ok"
      });
    }
    const cooking = byStatus("producao");
    if (cooking) {
      events.push({
        id: uid("ev"), at: ago(8), module: "cozinha", title: "Pedido na chapa",
        detail: `${cooking.code} · ${cooking.items.length} itens${cooking.priority === "alta" ? " · prioridade alta" : ""}`,
        code: cooking.code, tone: "info"
      });
    }
    const route = byStatus("entrega");
    if (route) {
      const courier = seedState.couriers.find((entry) => entry.id === route.delivery?.courierId);
      events.push({
        id: uid("ev"), at: ago(14), module: "entregas", title: "Saiu para entrega",
        detail: `${route.code} · ${courier?.name || "entregador"} · ${route.zone?.name || "rota"}`,
        code: route.code, tone: "info"
      });
    }
    const credited = seedState.orders.find((order) => order.loyalty?.pasteis > 0);
    if (credited) {
      events.push({
        id: uid("ev"), at: ago(22), module: "fidelidade", title: "Pastéis creditados",
        detail: `${credited.customer.name.split(" ")[0]} · +${credited.loyalty.pasteis} Pastéis · pedido ${credited.code}`,
        code: credited.code, tone: "ok"
      });
    }
    const low = seedState.inventory.ingredients.find((ingredient) => Number(ingredient.stock) <= Number(ingredient.min));
    if (low) {
      events.push({
        id: uid("ev"), at: ago(31), module: "estoque", title: "Alerta de estoque",
        detail: `${low.name} abaixo do mínimo · ${low.stock} ${low.unit}`,
        code: low.id, tone: "warn"
      });
    }
    seedState.events = events;
    seedState.loyalty = {
      ledger: seedState.customers.flatMap((customer) => [
        { id: uid("led"), at: customer.createdAt || ago(60 * 24), customerId: customer.id, currency: "points", amount: Number(customer.points || 0), source: "saldo inicial", ref: "", note: customer.name },
        { id: uid("led"), at: customer.createdAt || ago(60 * 24), customerId: customer.id, currency: "pasteis", amount: Number(customer.pasteis || 0), source: "saldo inicial", ref: "", note: customer.name }
      ]).filter((entry) => entry.amount > 0),
      redemptions: []
    };
    seedState.audit = [
      { id: uid("aud"), at: ago(4), action: "pedido.criado", detail: `${received?.code || "pedido"} · ${received?.channel || "site"} · ${money(received?.total || 0)}`, actor: "cliente", ref: received?.code || "", tone: "info" },
      { id: uid("aud"), at: ago(20), action: "cardapio.preco", detail: `${menuItems[0]?.name || "Item"} · preço revisado`, actor: "gestão", ref: menuItems[0]?.id || "", tone: "info" },
      { id: uid("aud"), at: ago(45), action: "financeiro.despesa", detail: `Compra de insumos · ${money(seedState.finance.expenses?.[0]?.amount || 0)}`, actor: "gestão", ref: "exp-1", tone: "info" }
    ];
    return seedState;
  };

  /* helpers de estoque para o seed (estado local, sem closure global) */
  const reserveStockWith = (target, order) => {
    if (!target.inventory?.ingredients) {
      order.stock = { reserved: false, consumed: false };
      return;
    }
    const need = new Map();
    order.items.forEach((line) => {
      recipeComponentsWith(target, line.itemId, line.qty).forEach((component) => {
        need.set(component.ingredientId, (need.get(component.ingredientId) || 0) + component.qty);
      });
    });
    need.forEach((qty, ingredientId) => {
      const ingredient = target.inventory.ingredients.find((entry) => entry.id === ingredientId);
      if (ingredient) ingredient.reserved = round(Number(ingredient.reserved || 0) + qty);
    });
    order.stock = { reserved: true, consumed: false };
  };

  const consumeStockWith = (target, order) => {
    if (!target.inventory?.ingredients) {
      order.stock = { reserved: false, consumed: true };
      return;
    }
    order.items.forEach((line) => {
      recipeComponentsWith(target, line.itemId, line.qty).forEach((component) => {
        const ingredient = target.inventory.ingredients.find((entry) => entry.id === component.ingredientId);
        if (!ingredient) return;
        ingredient.stock = round(Number(ingredient.stock) - component.qty);
      });
    });
    order.stock = { reserved: false, consumed: true };
  };

  const recipeComponentsWith = (target, itemId, multiplier = 1) => {
    const entry = target.menu.items.find((row) => row.id === itemId);
    if (!entry) return [];
    if (entry.components?.length) {
      return entry.components.flatMap((component) => recipeComponentsWith(target, component.itemId, component.qty * multiplier));
    }
    const recipe = (target.inventory?.recipes || []).find((row) => row.itemId === itemId);
    if (!recipe) return [];
    return recipe.components.map((component) => ({
      ingredientId: component.ingredientId,
      qty: component.qty * multiplier
    }));
  };

  /* ------------------------------------------------------------------ */
  /* init e API                                                         */
  /* ------------------------------------------------------------------ */

  const init = (source) => {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      tenant = source;
      slug = source.slug;
      isPreview = Boolean(window.Zappa?.isPreview);
      try {
        Object.keys(localStorage)
          .filter((key) => /^zappa:(state|cart|orders|public|counter):v\d+:/.test(key) && !key.includes(`:v${VERSION}:`))
          .forEach((key) => localStorage.removeItem(key));
      } catch (_error) {
        /* storage bloqueado */
      }
      [`zappa:state:v${VERSION}:${slug}`, `zappa:state:v${VERSION}:${slug}:preview`].forEach(storage.remove);
      [`zappa:cart:v${VERSION}:${slug}`, `zappa:cart:v${VERSION}:${slug}:preview`].forEach(storage.remove);
      const stored = storage.get(stateKey());
      let loaded = null;
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed.version === VERSION && parsed.slug === slug && parsed.menu) loaded = parsed;
        } catch (_error) {
          loaded = null;
        }
      }
      if (loaded) {
        state = loaded;
        const sourceVersion = Number(source.dataVersion || 0);
        const storedVersion = Number(state.sourceVersion || 0);
        if (sourceVersion > storedVersion) {
          /* publicação nova do Studio vence o estado local, preservando pedidos */
          state.menu = clone(source.menu);
          const op = source.operation || {};
          state.settings = {
            ...state.settings,
            hours: op.hours || state.settings.hours || [],
            minOrder: Number(op.minOrder) || 0,
            freeDeliveryAbove: Number(op.freeDeliveryAbove) || 0,
            prepBaseMin: Number(op.prepBaseMin) || 18,
            deliveryBaseMin: Number(op.deliveryBaseMin) || 42,
            acceptUntil: op.acceptUntil || state.settings.acceptUntil || "23:00",
            capacity: Number(op.capacity) || state.settings.capacity || 10,
            zones: op.zones || state.settings.zones || [],
            payments: op.payments || state.settings.payments || [],
            modes: op.modes || state.settings.modes || [],
            tables: op.tables || state.settings.tables || []
          };
          state.sourceVersion = sourceVersion;
          state.tenantCity = source.brand?.city || state.tenantCity;
          addEvent("cardápio", "Publicação aplicada", `Versão ${sourceVersion} do Studio substituiu o cardápio local`, "", "ok");
          addAudit("catalogo.publicado", `Versão ${sourceVersion} aplicada`, "studio", "");
        } else {
          /* mescla itens novos do tenant sem apagar ajustes locais */
          (source.menu?.items || []).forEach((entry) => {
            const existing = state.menu.items.find((row) => row.id === entry.id);
            if (!existing) state.menu.items.push(clone(entry));
          });
          state.settings.hours = state.settings.hours?.length ? state.settings.hours : source.operation?.hours || [];
          state.settings.zones = state.settings.zones?.length ? state.settings.zones : source.operation?.zones || [];
          state.settings.zones.forEach((zone) => {
            const fresh = (source.operation?.zones || []).find((entry) => entry.id === zone.id);
            if (!fresh) return;
            if (!zone.coords && fresh.coords) zone.coords = fresh.coords;
            if (!zone.radius && fresh.radius) zone.radius = fresh.radius;
          });
          state.settings.tables = state.settings.tables?.length ? state.settings.tables : source.operation?.tables || [];
          state.couriers = state.couriers?.length ? state.couriers : clone(source.logistics?.couriers || []);
        }
      } else {
        state = seed(source);
        save();
      }
      /* normalizações de compatibilidade */
      state.coupons = state.coupons || clone(source.coupons || []);
      state.loyalty = state.loyalty || { ledger: [], redemptions: [] };
      state.finance.refunds = state.finance.refunds || [];
      state.idempotency = state.idempotency || {};
      state.game = state.game || clone(source.game || {});
      state.game.plays = state.game.plays || [];
      state.game.daily = state.game.daily || { date: todayKey(), granted: 0 };
      state.marketing = state.marketing || clone(source.marketing || {});
      const optIn = state.customers.filter((entry) => entry.consent?.marketing).length;
      const optOut = state.customers.filter((entry) => entry.consent && !entry.consent.marketing).length;
      state.marketing.consent = {
        optIn,
        optOut,
        unknown: Math.max(0, state.customers.length - optIn - optOut)
      };
      state.reviews = state.reviews || clone(source.reviews || []);
      const profile = state.customers.find((entry) => entry.id === state.customer) || state.customers[0];
      if (profile) state.customer = profile.id;
      mergeSharedOrders();
      if (opsSurface) {
        mergePublicWrites();
        publishPublicState();
      } else {
        mergePublicState();
      }
      save();
      emit();
      return state;
    })();
    return initPromise;
  };

  const ready = new Promise((resolve) => {
    document.addEventListener("zappa:ready", (event) => {
      init(event.detail.tenant).then(resolve);
    });
  });

  window.addEventListener("storage", (event) => {
    if (!state) return;
    if (event.key === resetKey()) {
      window.location.reload();
      return;
    }
    if (event.key === publicKey()) {
      if (!opsSurface && event.newValue) {
        mergePublicState();
        emit();
      }
      return;
    }
    if (event.key === publicWritesKey()) {
      if (opsSurface && event.newValue) {
        mergePublicWrites();
        save();
        publishPublicState();
        emit();
      }
      return;
    }
    if (event.key === ordersKey()) {
      if (!event.newValue) return;
      mergeSharedOrders();
      save();
      emit();
      return;
    }
    if (event.key !== stateKey()) return;
    if (!event.newValue) return;
    try {
      state = JSON.parse(event.newValue);
      emit();
    } catch (_error) {
      /* payload inválido é ignorado */
    }
  });

  const money = (value) => window.Zappa?.formatBRL(value) || `R$ ${Number(value || 0).toFixed(2)}`;
  const customer = () => state.customers.find((entry) => entry.id === state.customer) || state.customers[0];

  const api = {
    ready,
    subscribe(fn) {
      listeners.add(fn);
      if (state) fn(state);
      return () => listeners.delete(fn);
    },
    get state() {
      return state;
    },
    get tenant() {
      return tenant;
    },
    get slug() {
      return slug;
    },
    menu,
    categories,
    item,
    itemCost: recipeCost,
    recipeCost,
    recipeComponents,
    cartTotals,
    cartCount,
    cart() {
      return state.cart;
    },
    addToCart,
    pixPayload,
    orderPrefix,
    hoursStatus,
    updateCartLine,
    removeCartLine,
    clearCart,
    setCart,
    totalsFor,
    validateCoupon,
    findOrder,
    orderById,
    activeOrders,
    kitchenOrders,
    deliveryOrders,
    orderSteps,
    orderProgress,
    orderStatusLabel,
    isLate,
    timeAgo,
    placeOrder,
    payOrder,
    transition,
    assignCourier,
    setCourierStatus,
    failDelivery,
    redispatch,
    confirmDeliveryCode,
    resetDeliveryCode,
    refundOrder,
    creditLoyalty,
    claimMission,
    redeemReward,
    issueCoupon,
    createCoupon,
    toggleCoupon,
    toggleConsent,
    recoverAbandoned,
    sendCampaign,
    toggleCampaign,
    startGame,
    submitGame,
    setOpen,
    setPause,
    setSettings,
    setItemAvailability,
    setItemPrice,
    updateHours,
    updateZone,
    setStaffStatus,
    receiveStock,
    adjustStock,
    recordWaste,
    stockValue,
    lowStock,
    ordersInPeriod,
    financeSummary,
    addExpense,
    reconciliation,
    resolveDivergence,
    exportOrdersCSV,
    tables,
    systemHealth,
    logSystem,
    printOrder,
    exportState,
    importState,
    resetDemo,
    customer,
    get todayKey() {
      return todayKey();
    },
    get activeStatuses() {
      return ACTIVE;
    },
    get finalStatuses() {
      return FINAL;
    }
  };

  window.ZappaStore = api;
})();
