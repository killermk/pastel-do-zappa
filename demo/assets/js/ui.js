/* Pastel do Zappa · utilitários de interface compartilhados. */

(function () {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const escapeHTML = (value) => window.Zappa?.escapeHTML(value) ?? String(value ?? "");
  const money = (value, digits = 2) => window.Zappa?.formatBRL(value, digits) ?? `R$ ${Number(value || 0).toFixed(2)}`;
  const time = (iso) => window.Zappa?.timeLabel(iso) ?? "";
  const date = (iso) => window.Zappa?.dateLabel(iso) ?? "";
  const statusLabel = (value) => window.Zappa?.statusLabel(value) ?? value;

  const modeLabel = (mode) => ({ entrega: "Entrega", retirada: "Retirada", mesa: "Na mesa" }[mode] || mode);
  const paymentLabel = (method) => ({ pix: "Pix", cartao: "Cartão", dinheiro: "Dinheiro" }[method] || method || "");

  const statusTag = (status, label) =>
    `<span class="status status--${escapeHTML(status)}">${escapeHTML(label || statusLabel(status))}</span>`;

  const initials = (name) =>
    String(name || "?")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("");

  const debounce = (fn, delay = 250) => {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  };

  const copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_error) {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    }
  };

  const trapFocus = (container) => {
    const selector = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';
    const current = () => $$(selector, container).filter((el) => el.offsetParent !== null && !el.hidden);
    const handler = (event) => {
      if (event.key !== "Tab") return;
      const focusable = current();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (active === container) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (!container.contains(active)) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    container.addEventListener("keydown", handler);
    return () => container.removeEventListener("keydown", handler);
  };

  let openLayer = null;

  const closeLayer = () => {
    if (!openLayer) return;
    const { element, release, previous } = openLayer;
    element.classList.remove("is-open");
    element.setAttribute("aria-hidden", "true");
    release?.();
    setTimeout(() => {
      if (element.classList.contains("is-open")) return;
      if (element.classList.contains("modal")) element.remove();
      else element.remove();
    }, 220);
    openLayer = null;
    if (previous && document.contains(previous)) previous.focus();
  };

  const makeLayer = (kind, { title, body, footer, wide = false, onMount }) => {
    if (openLayer) closeLayer();
    const previous = document.activeElement;
    const element = document.createElement("div");
    element.className = kind;
    element.setAttribute("role", "dialog");
    element.setAttribute("aria-modal", "true");
    element.setAttribute("aria-hidden", "true");
    const headingId = `layer-title-${Math.random().toString(36).slice(2, 7)}`;
    element.setAttribute("aria-labelledby", headingId);

    if (kind === "modal") {
      element.innerHTML = `<div class="modal__dialog${wide ? " modal__dialog--wide" : ""}">
        <div class="modal__head"><h2 id="${headingId}">${escapeHTML(title || "")}</h2><button class="modal__close" type="button" aria-label="Fechar">×</button></div>
        <div class="modal__body"></div>
        ${footer ? '<div class="modal__foot"></div>' : ""}
      </div>`;
    } else {
      element.innerHTML = `<div class="drawer__panel" role="document">
        <div class="drawer__head"><h2 id="${headingId}">${escapeHTML(title || "")}</h2><button class="modal__close" type="button" aria-label="Fechar">×</button></div>
        <div class="drawer__body"></div>
        ${footer ? '<div class="drawer__foot"></div>' : ""}
      </div>`;
    }
    const bodyNode = element.querySelector(".modal__body, .drawer__body");
    if (typeof body === "string") bodyNode.innerHTML = body;
    else if (body) bodyNode.appendChild(body);
    const footNode = element.querySelector(".modal__foot, .drawer__foot");
    if (footNode) {
      if (typeof footer === "string") footNode.innerHTML = footer;
      else if (footer) footNode.appendChild(footer);
    }
    document.body.appendChild(element);
    element.setAttribute("tabindex", "-1");
    requestAnimationFrame(() => {
      element.classList.add("is-open");
      element.setAttribute("aria-hidden", "false");
      element.style.visibility = "visible";
      const focusable = element.querySelector("input, select, textarea, button.modal__close, button, [href]");
      (focusable || element).focus({ preventScroll: true });
      setTimeout(() => element.style.removeProperty("visibility"), 220);
    });
    setTimeout(() => {
      if (element.contains(document.activeElement)) return;
      const focusable = element.querySelector("input, select, textarea, button.modal__close, button, [href]");
      (focusable || element).focus({ preventScroll: true });
    }, 260);
    const release = trapFocus(element);
    const closeOnBackdrop = (event) => {
      if (event.target === element) closeLayer();
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") closeLayer();
    };
    element.addEventListener("click", closeOnBackdrop);
    element.querySelectorAll(".modal__close").forEach((button) => button.addEventListener("click", closeLayer));
    document.addEventListener("keydown", closeOnEscape);
    const releaseAll = () => {
      release();
      document.removeEventListener("keydown", closeOnEscape);
    };
    openLayer = { element, release: releaseAll, previous };
    onMount?.(element, closeLayer);
    return { element, close: closeLayer };
  };

  const openModal = (options) => makeLayer("modal", options);
  const openDrawer = (options) => makeLayer("drawer", options);

  const confirmDialog = (options = {}) =>
    new Promise((resolve) => {
      let settled = false;
      const foot = document.createElement("div");
      foot.className = "btn-row";
      foot.style.justifyContent = "flex-end";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "btn btn--ghost btn--sm";
      cancel.textContent = options.cancelLabel || "Cancelar";
      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.className = `btn ${options.tone === "danger" ? "btn--primary" : "btn--dark"} btn--sm`;
      confirm.textContent = options.confirmLabel || "Confirmar";
      foot.append(cancel, confirm);
      const { close } = openModal({
        title: options.title || "Confirmar",
        body: `<p>${escapeHTML(options.message || "")}</p>${options.detail ? `<p class="hint mt-2">${escapeHTML(options.detail)}</p>` : ""}`,
        footer: foot
      });
      const finish = (value) => {
        if (settled) return;
        settled = true;
        close();
        resolve(value);
      };
      cancel.addEventListener("click", () => finish(false));
      confirm.addEventListener("click", () => finish(true));
    });

  const download = (filename, content, type = "text/plain;charset=utf-8") => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const printTicket = (order, tenant) => {
    const brand = tenant?.brand?.name || "Pastel do Zappa";
    const address = tenant?.brand ? `${tenant.brand.address} · ${tenant.brand.district}` : "";
    const lines = order.items
      .map((line) => {
        const extras = line.extras?.length ? `\n  + ${line.extras.map((extra) => extra.name).join(", ")}` : "";
        const removed = line.removed?.length ? `\n  sem ${line.removed.join(", ")}` : "";
        const components = line.components?.length
          ? `\n  ${line.components.map((component) => `${component.qty}× ${component.itemId}`).join(" + ")}`
          : "";
        return `${line.qty}× ${line.name}${line.size ? ` (${line.size.name})` : ""}\n  ${money(line.total)}${extras}${removed}${components}${line.note ? `\n  obs: ${line.note}` : ""}`;
      })
      .join("\n\n");
    const mode = modeLabel(order.mode);
    const where = order.mode === "entrega"
      ? `${order.address?.street}, ${order.address?.number} · ${order.address?.district}`
      : order.mode === "mesa"
      ? `Mesa ${order.table}`
      : "Retirada no balcão";
    const reprint = Number(order.printCount) > 1;
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${order.code}</title>
      <style>
        @page { size: 80mm auto; margin: 3mm; }
        body { font-family: "Courier New", monospace; font-size: 11px; line-height: 1.35; color: #000; width: 72mm; }
        h1 { font-size: 15px; margin: 0 0 2px; letter-spacing: .5px; }
        .center { text-align: center; }
        .rule { border-top: 1px dashed #000; margin: 6px 0; }
        .big { font-size: 20px; font-weight: 700; }
        .row { display: flex; justify-content: space-between; gap: 6px; }
        pre { font: inherit; white-space: pre-wrap; margin: 0; }
        .reprint { border: 2px solid #000; padding: 3px; text-align: center; font-weight: 700; margin-bottom: 6px; }
        .note { border: 1px solid #000; padding: 4px; margin-top: 6px; }
      </style></head><body>
      ${reprint ? '<div class="reprint">REIMPRESSÃO · ' + order.printCount + 'ª VIA</div>' : ""}
      <div class="center"><h1>${escapeHTML(brand)}</h1><div>${escapeHTML(address)}</div><div>${escapeHTML(tenant?.brand?.phone || "")}</div></div>
      <div class="rule"></div>
      <div class="row"><span class="big">${escapeHTML(order.code)}</span><span>${time(order.createdAt)}</span></div>
      <div class="row"><span>${mode}</span><span>${order.payment.method.toUpperCase()} · ${statusLabel(order.payment.status)}</span></div>
      <div class="rule"></div>
      <pre>${escapeHTML(lines)}</pre>
      <div class="rule"></div>
      <div class="row"><span>Subtotal</span><span>${money(order.subtotal)}</span></div>
      ${order.discount ? `<div class="row"><span>Desconto</span><span>-${money(order.discount)}</span></div>` : ""}
      ${order.deliveryFee ? `<div class="row"><span>Entrega</span><span>${money(order.deliveryFee)}</span></div>` : ""}
      <div class="row big"><span>TOTAL</span><span>${money(order.total)}</span></div>
      <div class="rule"></div>
      <div><strong>${escapeHTML(order.customer.name)}</strong><br>${escapeHTML(order.customer.phone)}</div>
      <div class="note">${escapeHTML(where)}</div>
      ${order.notes ? `<div class="note">OBS: ${escapeHTML(order.notes)}</div>` : ""}
      ${order.delivery?.code ? `<div class="note center">CÓDIGO DE ENTREGA: ${escapeHTML(order.delivery.code)}</div>` : ""}
      <div class="rule"></div>
      <div class="center">${reprint ? "Via de reimpressão" : "Comanda de produção"} · demonstração</div>
      </body></html>`;
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:0;border:0;";
    document.body.appendChild(frame);
    const doc = frame.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    frame.contentWindow.focus();
    setTimeout(() => {
      try {
        frame.contentWindow.print();
      } finally {
        setTimeout(() => frame.remove(), 1500);
      }
    }, 150);
  };

  const qr = (container, text, size = 180) => {
    if (!container) return;
    if (typeof window.qrcode !== "function") {
      container.innerHTML = `<div class="qr-fallback mono">${escapeHTML(text)}</div>`;
      return;
    }
    const code = window.qrcode(0, "M");
    code.addData(String(text));
    code.make();
    container.innerHTML = code.createSvgTag({ cellSize: 4, margin: 1, scalable: true });
    const svg = container.querySelector("svg");
    if (svg) {
      svg.setAttribute("width", String(size));
      svg.setAttribute("height", String(size));
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", "QR code");
    }
  };

  const svgEl = (tag, attrs = {}) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, String(value)));
    return el;
  };

  const barChart = (container, data, options = {}) => {
    if (!container) return;
    const width = options.width || 640;
    const height = options.height || 220;
    const pad = { top: 18, right: 10, bottom: 30, left: 62 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const max = options.max || Math.max(1, ...data.map((row) => Number(row.value) || 0));
    const barW = Math.max(4, (innerW / Math.max(1, data.length)) * 0.62);
    const gap = innerW / Math.max(1, data.length);
    const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, class: "chart", role: "img", "aria-label": options.label || "Gráfico de barras" });
    for (let index = 0; index <= 4; index += 1) {
      const y = pad.top + (innerH / 4) * index;
      svg.appendChild(svgEl("line", { x1: pad.left, x2: width - pad.right, y1: y, y2: y, class: "grid-line" }));
      const label = svgEl("text", { x: pad.left - 6, y: y + 3, "text-anchor": "end" });
      label.textContent = options.formatY ? options.formatY(max - (max / 4) * index) : Math.round(max - (max / 4) * index);
      svg.appendChild(label);
    }
    data.forEach((row, index) => {
      const value = Number(row.value) || 0;
      const h = value > 0 ? Math.max(3, (value / max) * innerH) : 2;
      const x = pad.left + gap * index + (gap - barW) / 2;
      const y = pad.top + innerH - h;
      const rect = svgEl("rect", { x, y, width: barW, height: h, class: `bar ${row.tone ? `bar--${row.tone}` : ""}`.trim() });
      const title = svgEl("title");
      title.textContent = `${row.label}: ${options.formatValue ? options.formatValue(value) : value}`;
      rect.appendChild(title);
      svg.appendChild(rect);
      const label = svgEl("text", { x: x + barW / 2, y: height - 8, "text-anchor": "middle" });
      label.textContent = row.label;
      svg.appendChild(label);
      if (options.showValues && value > 0) {
        const valueLabel = svgEl("text", { x: x + barW / 2, y: y - 4, "text-anchor": "middle", "font-weight": "600" });
        valueLabel.textContent = options.formatValue ? options.formatValue(value) : value;
        svg.appendChild(valueLabel);
      }
    });
    container.classList.add("chart-scroll");
    container.innerHTML = "";
    container.appendChild(svg);
  };

  const lineChart = (container, data, options = {}) => {
    if (!container) return;
    const width = options.width || 640;
    const height = options.height || 220;
    const pad = { top: 20, right: 12, bottom: 28, left: 62 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const max = options.max || Math.max(1, ...data.map((row) => Number(row.value) || 0));
    const points = data.map((row, index) => {
      const x = pad.left + (innerW / Math.max(1, data.length - 1)) * index;
      const y = pad.top + innerH - (Number(row.value) || 0) / max * innerH;
      return { ...row, x, y };
    });
    const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, class: "chart", role: "img", "aria-label": options.label || "Gráfico de linha" });
    for (let index = 0; index <= 4; index += 1) {
      const y = pad.top + (innerH / 4) * index;
      svg.appendChild(svgEl("line", { x1: pad.left, x2: width - pad.right, y1: y, y2: y, class: "grid-line" }));
      const label = svgEl("text", { x: pad.left - 6, y: y + 3, "text-anchor": "end" });
      label.textContent = options.formatY ? options.formatY(max - (max / 4) * index) : Math.round(max - (max / 4) * index);
      svg.appendChild(label);
    }
    const path = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
    const area = `${path} L${points[points.length - 1]?.x || pad.left},${pad.top + innerH} L${points[0]?.x || pad.left},${pad.top + innerH} Z`;
    svg.appendChild(svgEl("path", { d: area, fill: "rgba(214,59,38,.12)" }));
    svg.appendChild(svgEl("path", { d: path, fill: "none", stroke: "var(--tomato)", "stroke-width": 2 }));
    points.forEach((point) => {
      svg.appendChild(svgEl("circle", { cx: point.x, cy: point.y, r: 2.8, fill: "var(--tomato)" }));
      const label = svgEl("text", { x: point.x, y: height - 8, "text-anchor": "middle" });
      label.textContent = point.label;
      svg.appendChild(label);
      const title = svgEl("title");
      title.textContent = `${point.label}: ${options.formatValue ? options.formatValue(point.value) : point.value}`;
      svg.appendChild(title);
    });
    container.classList.add("chart-scroll");
    container.innerHTML = "";
    container.appendChild(svg);
  };

  const donut = (container, data, options = {}) => {
    if (!container) return;
    const size = options.size || 180;
    const radius = size / 2 - 12;
    const circumference = 2 * Math.PI * radius;
    const total = data.reduce((sum, row) => sum + (Number(row.value) || 0), 0) || 1;
    const colors = options.colors || ["var(--tomato)", "var(--mustard)", "var(--chive)", "var(--info)", "var(--ink-mute)"];
    let offset = 0;
    const svg = svgEl("svg", { viewBox: `0 0 ${size} ${size}`, class: "chart", role: "img", "aria-label": options.label || "Gráfico de rosca" });
    svg.appendChild(svgEl("circle", { cx: size / 2, cy: size / 2, r: radius, fill: "none", stroke: "var(--paper-3)", "stroke-width": 16 }));
    data.forEach((row, index) => {
      const length = ((Number(row.value) || 0) / total) * circumference;
      const circle = svgEl("circle", {
        cx: size / 2,
        cy: size / 2,
        r: radius,
        fill: "none",
        stroke: colors[index % colors.length],
        "stroke-width": 16,
        "stroke-dasharray": `${length} ${circumference - length}`,
        "stroke-dashoffset": -offset,
        transform: `rotate(-90 ${size / 2} ${size / 2})`
      });
      const title = svgEl("title");
      title.textContent = `${row.label}: ${Math.round(((Number(row.value) || 0) / total) * 100)}%`;
      circle.appendChild(title);
      svg.appendChild(circle);
      offset += length;
    });
    container.innerHTML = "";
    container.appendChild(svg);
  };

  const emptyState = (title, text = "") =>
    `<div class="empty"><strong>${escapeHTML(title)}</strong>${text ? escapeHTML(text) : ""}</div>`;

  const kpi = (label, value, hint = "", tone = "") =>
    `<div class="kpi ${tone}"><span class="kpi__label">${escapeHTML(label)}</span><span class="kpi__value">${value}</span>${hint ? `<span class="kpi__hint">${escapeHTML(hint)}</span>` : ""}</div>`;

  window.ZappaUI = {
    $,
    $$,
    escapeHTML,
    money,
    time,
    date,
    statusLabel,
    statusTag,
    modeLabel,
    paymentLabel,
    initials,
    debounce,
    copyText,
    openModal,
    openDrawer,
    closeLayer,
    confirmDialog,
    download,
    printTicket,
    qr,
    barChart,
    lineChart,
    donut,
    emptyState,
    kpi
  };
})();
