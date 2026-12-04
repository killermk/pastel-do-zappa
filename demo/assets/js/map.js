/* Fogo Alto · mapas funcionais.
   Leaflet com leitura própria: papel, tinta, tomate e mostarda.
   Sem herdar o mapa de outro ecossistema. */

(function () {
  "use strict";

  const TILE = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const instances = new WeakMap();
  const routeCache = new Map();

  const hash = (value) => {
    let h = 2166136261;
    for (const char of String(value)) {
      h ^= char.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };

  const esc = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");

  const coordsOf = (zone, brand) => {
    if (zone?.coords?.length === 2) return zone.coords;
    const base = brand?.coords || [-22.8, -45.19];
    return [base[0], base[1]];
  };

  const destination = (order, zones, brand) => {
    const zone = zones.find((entry) => entry.id === order.zone?.id) || zones[0];
    const [lat, lng] = coordsOf(zone, brand);
    const h = hash(order.code || order.id || "pedido");
    const dLat = ((h % 97) - 48) / 10000;
    const dLng = (((h >> 8) % 97) - 48) / 10000;
    return [lat + dLat * 1.5, lng + dLng * 1.5];
  };

  const pin = (label, tone = "tomato", size = 36) =>
    L.divIcon({
      className: "map-pin-host",
      html: `<span class="map-pin map-pin--${tone}"><span>${esc(label)}</span></span>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      popupAnchor: [0, -size / 2]
    });

  const zoneLabel = (name) =>
    L.divIcon({
      className: "map-zone-label-host",
      html: `<span class="map-zone-label">${esc(name)}</span>`,
      iconSize: [1, 1],
      iconAnchor: [0, 0]
    });

  const popup = (html) => L.popup({ className: "map-popup", closeButton: true, maxWidth: 260 }).setContent(html);

  const money = (value) => window.Zappa?.formatBRL?.(value) || `R$ ${Number(value || 0).toFixed(2)}`;

  const setup = (element, center) => {
    if (!window.L || !element) return null;
    if (instances.has(element)) {
      const existing = instances.get(element);
      setTimeout(() => existing.map.invalidateSize(), 80);
      return existing;
    }
    const map = L.map(element, {
      zoomControl: false,
      scrollWheelZoom: false,
      attributionControl: true
    }).setView(center, 13);
    map.attributionControl.setPrefix(false);
    L.tileLayer(TILE, {
      maxZoom: 19,
      subdomains: "abc",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(map);
    L.control.zoom({ position: "bottomright", zoomInTitle: "Aproximar", zoomOutTitle: "Afastar" }).addTo(map);

    const layers = {
      zones: L.layerGroup().addTo(map),
      routes: L.layerGroup().addTo(map),
      orders: L.layerGroup().addTo(map),
      couriers: L.layerGroup().addTo(map)
    };
    const instance = { map, layers, bounds: L.latLngBounds([center]), zones: [], zoneLayers: {} };

    const Tools = L.Control.extend({
      onAdd() {
        const box = L.DomUtil.create("div", "map-tools");
        box.innerHTML = '<button type="button" data-map-action="center">Centro</button><button type="button" data-map-action="zones" aria-pressed="true">Zonas</button><button type="button" data-map-action="routes" aria-pressed="true">Rotas</button>';
        L.DomEvent.disableClickPropagation(box);
        L.DomEvent.disableScrollPropagation(box);
        box.querySelector('[data-map-action="center"]').addEventListener("click", () => {
          if (instance.bounds.isValid()) map.fitBounds(instance.bounds, { padding: [28, 28], maxZoom: 14 });
        });
        box.querySelector('[data-map-action="zones"]').addEventListener("click", (event) => {
          const button = event.currentTarget;
          const on = button.getAttribute("aria-pressed") !== "true";
          button.setAttribute("aria-pressed", String(on));
          if (on) layers.zones.addTo(map);
          else map.removeLayer(layers.zones);
        });
        box.querySelector('[data-map-action="routes"]').addEventListener("click", (event) => {
          const button = event.currentTarget;
          const on = button.getAttribute("aria-pressed") !== "true";
          button.setAttribute("aria-pressed", String(on));
          if (on) layers.routes.addTo(map);
          else map.removeLayer(layers.routes);
        });
        return box;
      }
    });
    new Tools({ position: "topleft" }).addTo(map);
    instance.bounds = L.latLngBounds([center]);
    instances.set(element, instance);
    element._zappaMap = instance;
    setTimeout(() => map.invalidateSize(), 120);
    return instance;
  };

  const clear = (instance) => {
    Object.values(instance.layers).forEach((layer) => layer.clearLayers());
    instance.bounds = L.latLngBounds([]);
  };

  const addHome = (instance, brand) => {
    const base = brand?.coords || [-22.8, -45.19];
    const marker = L.marker(base, { icon: pin("Z", "ink", 40), title: brand?.name || "A casa" }).addTo(instance.layers.orders);
    marker.bindPopup(popup(`<div class="map-popup__eyebrow">A chapa</div><h3>${esc(brand?.name || "A casa")}</h3><p>${esc(brand?.address || "")} · ${esc(brand?.district || "")}</p><p class="map-popup__meta">${esc(brand?.phone || "")}</p>`));
    instance.bounds.extend(base);
    return base;
  };

  const addZones = (instance, zones, brand, includeInBounds = false) => {
    instance.zones = zones;
    instance.zoneLayers = {};
    zones.forEach((zone, index) => {
      const center = coordsOf(zone, brand);
      const radius = Number(zone.radius) || 280 + index * 40;
      const circle = L.circle(center, {
        radius,
        color: index === 0 ? "#cf3521" : "#8f2417",
        weight: index === 0 ? 2 : 1,
        opacity: index === 0 ? 0.8 : 0.45,
        fillColor: "#cf3521",
        fillOpacity: index === 0 ? 0.08 : 0.035,
        dashArray: index === 0 ? "" : "4 6"
      })
        .bindPopup(popup(`<div class="map-popup__eyebrow">Zona de entrega</div><h3>${esc(zone.name)}</h3><p>Taxa ${money(zone.fee)} · mínimo ${money(zone.min)}</p><p class="map-popup__meta">ETA ${esc(zone.eta)} min · área demonstrativa</p>`))
        .bindTooltip(esc(zone.name), { className: "map-zone-tooltip", direction: "center", opacity: 0.9 })
        .addTo(instance.layers.zones);
      instance.zoneLayers[zone.id] = circle;
      if (includeInBounds) instance.bounds.extend(center);
    });
    if (brand?.coords && includeInBounds) instance.bounds.extend(brand.coords);
  };

  const fallbackRoute = (from, to, tone = "tomato") => {
    const mid = [(from[0] + to[0]) / 2 + (to[1] - from[1]) * 0.06, (from[1] + to[1]) / 2 - (to[0] - from[0]) * 0.06];
    return L.polyline([from, mid, to], {
      color: tone === "mustard" ? "#e7a72b" : "#cf3521",
      weight: 4,
      opacity: 0.82,
      dashArray: "7 5",
      lineCap: "round"
    });
  };

  const drawRoute = (instance, from, to, tone) => {
    const line = fallbackRoute(from, to, tone).addTo(instance.layers.routes);
    const key = `${from[0].toFixed(4)},${from[1].toFixed(4)};${to[0].toFixed(4)},${to[1].toFixed(4)}`;
    if (routeCache.has(key)) {
      const cached = routeCache.get(key);
      if (cached?.length) line.setLatLngs(cached).setStyle({ dashArray: null, weight: 4, opacity: 0.8 });
      return line;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    fetch(`https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const coords = data?.routes?.[0]?.geometry?.coordinates;
        if (!coords?.length) return;
        const latlngs = coords.map(([lng, lat]) => [lat, lng]);
        routeCache.set(key, latlngs);
        line.setLatLngs(latlngs).setStyle({ dashArray: null, weight: 4, opacity: 0.8 });
      })
      .catch(() => {
        routeCache.set(key, null);
      })
      .finally(() => clearTimeout(timer));
    return line;
  };

  const courierAt = (from, to, ratio = 0.55) => [
    from[0] + (to[0] - from[0]) * ratio,
    from[1] + (to[1] - from[1]) * ratio
  ];

  const addOrder = (instance, order, zones, brand, couriers, options = {}) => {
    const home = brand?.coords || [-22.8, -45.19];
    const to = destination(order, zones, brand);
    const courier = couriers?.find((entry) => entry.id === order.delivery?.courierId);
    const tone = order.status === "entrega" ? "tomato" : order.status === "pronto" ? "mustard" : "ink";
    const label = String(order.code || "").replace(/\D/g, "").slice(-3) || "•";
    const marker = L.marker(to, { icon: pin(label, tone, 34), title: order.code }).addTo(instance.layers.orders);
    marker.bindPopup(
      popup(`<div class="map-popup__eyebrow">${esc(window.Zappa?.statusLabel?.(order.status) || order.status)}</div><h3>${esc(order.code)}</h3><p>${esc(order.customer?.name?.split(" ")[0] || "Cliente")} · ${esc(order.zone?.name || "entrega")}</p><p class="map-popup__meta">${money(order.total)} · ETA ${esc(order.eta)} min</p>${options.link !== false ? `<a class="map-popup__link" href="pedido.html?tenant=${encodeURIComponent(options.slug || "")}&code=${encodeURIComponent(order.code)}">Abrir acompanhamento ↗</a>` : ""}`)
    );
    instance.bounds.extend(to);
    const route = drawRoute(instance, home, to, tone === "mustard" ? "mustard" : "tomato");
    route.bindPopup(popup(`<div class="map-popup__eyebrow">Rota operacional</div><h3>${esc(order.code)}</h3><p>${esc(order.zone?.name || "")} · ${esc(courier ? courier.name : "sem entregador")}</p><p class="map-popup__meta">Linha demonstrativa; em produção, rota por vias reais.</p>`));
    if (courier && order.status === "entrega") {
      const position = courierAt(home, to, 0.56);
      const initials = String(courier.name || "E").split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase();
      L.marker(position, { icon: pin(initials, "mustard", 30), title: courier.name })
        .bindPopup(popup(`<div class="map-popup__eyebrow">Entregador em rota</div><h3>${esc(courier.name)}</h3><p>${esc(courier.vehicle || "")} · ${esc(order.code)}</p>`))
        .addTo(instance.layers.couriers);
      instance.bounds.extend(position);
    }
  };

  const fit = (instance, fallbackZoom = 14) => {
    setTimeout(() => {
      instance.map.invalidateSize();
      if (instance.bounds.isValid()) {
        instance.map.fitBounds(instance.bounds, { padding: [36, 36], maxZoom: 15 });
      } else {
        instance.map.setView(instance.map.getCenter(), fallbackZoom);
      }
    }, 120);
  };

  const delivery = (element, options = {}) => {
    const brand = options.brand || {};
    const zones = options.zones || [];
    const orders = (options.orders || []).filter((order) => order.mode === "entrega" && order.status !== "cancelado");
    const instance = setup(element, brand.coords || [-22.8, -45.19]);
    if (!instance) return null;
    clear(instance);
    addHome(instance, brand);
    addZones(instance, zones, brand, false);
    orders.filter((order) => ["pronto", "entrega"].includes(order.status)).forEach((order) => addOrder(instance, order, zones, brand, options.couriers || [], { slug: options.slug }));
    if (!orders.some((order) => ["pronto", "entrega"].includes(order.status))) {
      instance.map.setView(brand?.coords || [-22.8, -45.19], 14);
    }
    fit(instance);
    return instance;
  };

  const focusZone = (element, zoneId) => {
    const instance = element?._zappaMap;
    if (!instance) return;
    const zone = (instance.zones || []).find((entry) => entry.id === zoneId);
    const circle = instance.zoneLayers?.[zoneId];
    if (!zone || !circle) return;
    const center = circle.getLatLng();
    instance.map.flyTo(center, 15, { duration: 0.8 });
    setTimeout(() => circle.openPopup(), 450);
  };

  const house = (element, options = {}) => {
    const brand = options.brand || {};
    const zones = options.zones || [];
    const instance = setup(element, brand.coords || [-22.8, -45.19]);
    if (!instance) return null;
    clear(instance);
    addHome(instance, brand);
    addZones(instance, zones, brand, true);
    fit(instance, 13);
    return instance;
  };

  const tracking = (element, options = {}) => {
    const brand = options.brand || {};
    const zones = options.zones || [];
    const order = options.order;
    const instance = setup(element, brand.coords || [-22.8, -45.19]);
    if (!instance || !order) return null;
    clear(instance);
    const home = addHome(instance, brand);
    addZones(instance, zones, brand, false);
    addOrder(instance, order, zones, brand, options.couriers || [], { slug: options.slug, link: false });
    if (["pronto", "entrega", "entregue"].includes(order.status)) {
      const courier = options.couriers?.find((entry) => entry.id === order.delivery?.courierId);
      const to = destination(order, zones, brand);
      const position = order.status === "entregue" ? to : order.status === "entrega" ? courierAt(home, to, 0.56) : home;
      const initials = order.status === "entregue" ? "✓" : order.status === "pronto" ? "•" : String(courier?.name || "E").split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase();
      L.marker(position, { icon: pin(initials, order.status === "entregue" ? "chive" : "mustard", 32), title: "Posição demonstrativa" })
        .bindPopup(popup(`<div class="map-popup__eyebrow">${order.status === "entregue" ? "Entrega concluída" : order.status === "entrega" ? "Em rota" : "Na chapa"}</div><h3>${esc(order.code)}</h3><p>Posição demonstrativa, sem GPS real.</p>`))
        .addTo(instance.layers.couriers);
      instance.bounds.extend(position);
    }
    fit(instance, 14);
    return instance;
  };

  window.ZappaMap = { delivery, house, tracking, focusZone };
})();
