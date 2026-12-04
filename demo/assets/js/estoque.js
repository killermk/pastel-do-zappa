/* Estoque · insumos, fichas técnicas, movimentações e compras. */

(function () {
  "use strict";

  const { ready, params, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;
  let moveFilter = "todos";
  let recipeId = params.get("item") || "";

  const isToday = (iso) => {
    const date = new Date(iso);
    const now = new Date();
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  };

  const renderKpis = () => {
    const movements = Store.state.inventory.movements;
    const todayMoves = movements.filter((move) => isToday(move.at));
    const consumption = todayMoves.filter((move) => move.type === "saida").reduce((sum, move) => sum + Math.abs(move.qty) * move.unitCost, 0);
    const waste = todayMoves.filter((move) => move.type === "perda").reduce((sum, move) => sum + Math.abs(move.qty) * move.unitCost, 0);
    const menuWithRecipe = Store.menu().filter((entry) => Store.recipeCost(entry.id) > 0);
    const cmv = menuWithRecipe.length
      ? menuWithRecipe.reduce((sum, entry) => sum + (Store.recipeCost(entry.id) / entry.price) * 100, 0) / menuWithRecipe.length
      : 0;
    $("[data-kpi-value]").textContent = UI.money(Store.stockValue());
    $("[data-kpi-low]").textContent = String(Store.lowStock().length);
    $("[data-kpi-consumption]").textContent = UI.money(consumption);
    $("[data-kpi-waste]").textContent = UI.money(waste);
    $("[data-kpi-cmv]").textContent = `${cmv.toFixed(1)}%`;
    $("[data-stock-note]").textContent = `${Store.state.inventory.ingredients.length} insumos · ${Store.lowStock().length} em alerta`;
  };

  const stockStatus = (ingredient) => {
    if (Number(ingredient.stock) <= Number(ingredient.min) * 0.5) return ["crítico", "tag--danger"];
    if (Number(ingredient.stock) <= Number(ingredient.min)) return ["baixo", "tag--mustard"];
    return ["ok", "tag--chive"];
  };

  const renderStock = () => {
    $("[data-stock]").innerHTML = Store.state.inventory.ingredients
      .slice()
      .sort((a, b) => Number(a.stock) / Math.max(1, a.min) - Number(b.stock) / Math.max(1, b.min))
      .map((ingredient) => {
        const [label, tone] = stockStatus(ingredient);
        const available = Number(ingredient.stock) - Number(ingredient.reserved || 0);
        return `<tr class="${label !== "ok" ? "warn-row" : ""}">
          <td><strong>${UI.escapeHTML(ingredient.name)}</strong><br><small class="muted">${UI.escapeHTML(ingredient.unit)} · ${UI.escapeHTML(Store.state.inventory.suppliers.find((supplier) => supplier.id === ingredient.supplierId)?.name || "")}</small></td>
          <td class="num">${Number(ingredient.stock).toFixed(2)}</td>
          <td class="num">${Number(ingredient.reserved || 0).toFixed(2)}</td>
          <td class="num"><strong>${available.toFixed(2)}</strong></td>
          <td class="num">${Number(ingredient.min).toFixed(2)}</td>
          <td class="num">${UI.money(ingredient.avgCost)}</td>
          <td><span class="tag ${tone}">${label}</span></td>
          <td class="num"><button class="btn btn--ghost btn--sm" type="button" data-move-in="${ingredient.id}">entrada</button> <button class="btn btn--ghost btn--sm" type="button" data-adjust="${ingredient.id}">ajuste</button> <button class="btn btn--ghost btn--sm" type="button" data-waste="${ingredient.id}">perda</button></td>
        </tr>`;
      })
      .join("");
    $$("[data-move-in]").forEach((button) => button.addEventListener("click", () => openReceive(button.dataset.moveIn)));
    $$("[data-adjust]").forEach((button) => button.addEventListener("click", () => openAdjust(button.dataset.adjust)));
    $$("[data-waste]").forEach((button) => button.addEventListener("click", () => openWaste(button.dataset.waste)));
  };

  const recipeItems = () => Store.menu().filter((entry) => Store.recipeCost(entry.id) > 0 || entry.components?.length);

  const renderRecipeSelect = () => {
    const select = $("[data-recipe-select]");
    const items = recipeItems();
    if (!recipeId || !items.some((entry) => entry.id === recipeId)) recipeId = items[0]?.id;
    select.innerHTML = items.map((entry) => `<option value="${entry.id}" ${entry.id === recipeId ? "selected" : ""}>${UI.escapeHTML(entry.name)}</option>`).join("");
    select.onchange = () => {
      recipeId = select.value;
      renderRecipe();
    };
  };

  const renderRecipe = () => {
    const entry = Store.item(recipeId);
    if (!entry) return;
    const components = Store.recipeComponents(entry.id, 1);
    const aggregated = new Map();
    components.forEach((component) => {
      const current = aggregated.get(component.ingredientId) || 0;
      aggregated.set(component.ingredientId, current + component.qty);
    });
    const cost = Store.recipeCost(entry.id);
    const margin = entry.price ? ((entry.price - cost) / entry.price) * 100 : 0;
    $("[data-recipe-title]").textContent = entry.name;
    $("[data-recipe-code]").textContent = `${entry.category} · ${entry.id}`;
    $("[data-recipe-body]").innerHTML = `<p class="small">${UI.escapeHTML(entry.desc)}</p><div class="table-wrap mt-2"><table class="table" style="min-width:0"><thead><tr><th>Componente</th><th class="num">Qtd</th><th class="num">Custo</th></tr></thead><tbody>${[...aggregated.entries()].map(([ingredientId, qty]) => {
      const ingredient = Store.state.inventory.ingredients.find((row) => row.id === ingredientId);
      return `<tr><td>${UI.escapeHTML(ingredient?.name || ingredientId)}</td><td class="num">${qty.toFixed(3)} ${UI.escapeHTML(ingredient?.unit || "")}</td><td class="num">${UI.money(qty * (ingredient?.avgCost || 0))}</td></tr>`;
    }).join("")}</tbody></table></div>`;
    $("[data-recipe-cost]").innerHTML = `<div class="ledger">
      <div class="ledger__row"><span class="mono">01</span><span>Preço de venda</span><span class="ledger__amount">${UI.money(entry.price)}</span><span></span></div>
      <div class="ledger__row"><span class="mono">02</span><span>Custo da ficha</span><span class="ledger__amount">${UI.money(cost)}</span><span></span></div>
      <div class="ledger__row"><span class="mono">03</span><span>Margem bruta</span><span class="ledger__amount">${margin.toFixed(1)}%</span><span></span></div>
      <div class="ledger__row"><span class="mono">04</span><span>CMV</span><span class="ledger__amount">${((cost / entry.price) * 100 || 0).toFixed(1)}%</span><span></span></div>
    </div>
    <div class="progress progress--chive mt-2"><div class="progress__bar" style="width:${Math.max(0, Math.min(100, margin))}%"></div></div>
    <p class="hint mt-2">${margin >= 55 ? "Margem saudável para a operação." : margin >= 40 ? "Margem apertada: revise custo ou preço." : "Margem baixa: a ficha precisa de revisão antes de promover."}</p>
    ${entry.components?.length ? `<p class="small mt-2"><strong>Combo:</strong> ${entry.components.map((component) => `${component.qty}× ${UI.escapeHTML(Store.item(component.itemId)?.name || component.itemId)}`).join(" + ")}</p>` : ""}`;
  };

  const renderMovements = () => {
    const list = Store.state.inventory.movements
      .filter((move) => moveFilter === "todos" || move.type === moveFilter)
      .slice(0, 40);
    $("[data-moves]").innerHTML = list.length
      ? list.map((move) => {
          const ingredient = Store.state.inventory.ingredients.find((entry) => entry.id === move.ingredientId);
          const tone = move.type === "entrada" ? "tag--chive" : move.type === "perda" ? "tag--danger" : move.type === "ajuste" ? "tag--mustard" : "tag--info";
          return `<tr><td class="mono small">${UI.date(move.at)} ${UI.time(move.at)}</td><td><span class="tag ${tone}">${UI.escapeHTML(move.type)}</span></td><td>${UI.escapeHTML(ingredient?.name || move.ingredientId)}</td><td class="num">${move.qty > 0 ? "+" : ""}${Number(move.qty).toFixed(2)} ${UI.escapeHTML(ingredient?.unit || "")}</td><td class="num">${UI.money(move.unitCost || 0)}</td><td>${UI.escapeHTML(move.note || "")}</td><td>${UI.escapeHTML(move.by || "sistema")}</td></tr>`;
        }).join("")
      : `<tr><td colspan="7"><div class="empty"><strong>Sem movimentações neste filtro</strong>Registre uma entrada, perda ou ajuste.</div></td></tr>`;
  };

  const renderPurchase = () => {
    const ingredients = Store.state.inventory.ingredients;
    $("#buy-ingredient").innerHTML = ingredients.map((ingredient) => `<option value="${ingredient.id}">${UI.escapeHTML(ingredient.name)} · ${ingredient.stock} ${ingredient.unit}</option>`).join("");
    $("#buy-supplier").innerHTML = Store.state.inventory.suppliers.map((supplier) => `<option value="${supplier.id}">${UI.escapeHTML(supplier.name)}</option>`).join("");
    const costInput = $("#buy-cost");
    const qtyInput = $("#buy-qty");
    $("#buy-ingredient").onchange = () => {
      const ingredient = ingredients.find((entry) => entry.id === $("#buy-ingredient").value);
      costInput.value = ingredient?.avgCost || 0;
    };
    costInput.value = ingredients[0]?.avgCost || 0;
    $("[data-suppliers]").innerHTML = Store.state.inventory.suppliers
      .map((supplier) => `<div class="courier-card" style="margin-bottom:.5rem"><div class="courier-card__head"><div><h3>${UI.escapeHTML(supplier.name)}</h3><p>${UI.escapeHTML(supplier.category)}</p></div><span class="tag">${UI.escapeHTML(supplier.phone)}</span></div><p>${UI.escapeHTML(supplier.note)}</p></div>`)
      .join("");
  };

  const openReceive = (ingredientId) => {
    const ingredient = Store.state.inventory.ingredients.find((entry) => entry.id === ingredientId);
    if (!ingredient) return;
    const body = `<p class="small">${UI.escapeHTML(ingredient.name)} · saldo atual ${ingredient.stock} ${ingredient.unit}</p>
      <div class="field-row mt-2"><div class="field"><label for="recv-qty">Quantidade</label><input class="input" id="recv-qty" type="number" min="0.01" step="0.01" value="1"></div><div class="field"><label for="recv-cost">Custo unitário</label><input class="input" id="recv-cost" type="number" min="0" step="0.01" value="${ingredient.avgCost}"></div></div>
      <label class="field mt-2"><span class="field__label">Nota</span><input class="input" id="recv-note" placeholder="NF, fornecedor, lote"></label>`;
    const modal = UI.openModal({ title: "Registrar entrada", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Registrar</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const result = Store.receiveStock(ingredientId, Number(modal.element.querySelector("#recv-qty").value), Number(modal.element.querySelector("#recv-cost").value), modal.element.querySelector("#recv-note").value, "gestão");
      if (!result.ok) toast(result.reason, "error");
      else toast("Entrada registrada.");
      modal.close();
    });
  };

  const openAdjust = (ingredientId) => {
    const ingredient = Store.state.inventory.ingredients.find((entry) => entry.id === ingredientId);
    if (!ingredient) return;
    const body = `<p class="small">${UI.escapeHTML(ingredient.name)} · saldo atual ${ingredient.stock} ${ingredient.unit}. O ajuste exige motivo e fica auditado.</p>
      <div class="field-row mt-2"><div class="field"><label for="adj-value">Novo saldo</label><input class="input" id="adj-value" type="number" min="0" step="0.01" value="${ingredient.stock}"></div><div class="field"><label for="adj-reason">Motivo</label><input class="input" id="adj-reason" placeholder="Inventário físico"></div></div>`;
    const modal = UI.openModal({ title: "Ajustar estoque", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Salvar ajuste</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const result = Store.adjustStock(ingredientId, Number(modal.element.querySelector("#adj-value").value), modal.element.querySelector("#adj-reason").value);
      if (!result.ok) toast(result.reason, "error");
      else toast("Ajuste registrado com motivo.");
      modal.close();
    });
  };

  const openWaste = (ingredientId) => {
    const ingredient = Store.state.inventory.ingredients.find((entry) => entry.id === ingredientId);
    if (!ingredient) return;
    const body = `<p class="small">${UI.escapeHTML(ingredient.name)} · saldo atual ${ingredient.stock} ${ingredient.unit}</p>
      <div class="field-row mt-2"><div class="field"><label for="waste-qty">Quantidade perdida</label><input class="input" id="waste-qty" type="number" min="0.01" step="0.01" value="0.5"></div><div class="field"><label for="waste-reason">Motivo</label><select class="select" id="waste-reason"><option>Vencimento</option><option>Queimou na chapa</option><option>Derramou</option><option>Erro de produção</option></select></div></div>`;
    const modal = UI.openModal({ title: "Registrar perda", body });
    const foot = document.createElement("div");
    foot.className = "btn-row";
    foot.style.justifyContent = "flex-end";
    foot.innerHTML = '<button class="btn btn--ghost btn--sm" type="button" data-close>Voltar</button><button class="btn btn--primary btn--sm" type="button" data-confirm>Registrar perda</button>';
    modal.element.querySelector(".modal__body").appendChild(foot);
    foot.querySelector("[data-close]").addEventListener("click", modal.close);
    foot.querySelector("[data-confirm]").addEventListener("click", () => {
      const result = Store.recordWaste(ingredientId, Number(modal.element.querySelector("#waste-qty").value), modal.element.querySelector("#waste-reason").value);
      if (!result.ok) toast(result.reason, "error");
      else toast("Perda registrada.");
      modal.close();
    });
  };

  const bindTabs = () => {
    $$("[data-tab]").forEach((button) =>
      button.addEventListener("click", () => {
        $$("[data-tab]").forEach((entry) => entry.setAttribute("aria-selected", String(entry === button)));
        $$("[data-panel]").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.panel !== button.dataset.tab));
      })
    );
    $$("[data-move]").forEach((button) =>
      button.addEventListener("click", () => {
        moveFilter = button.dataset.move;
        $$("[data-move]").forEach((entry) => entry.classList.toggle("is-active", entry === button));
        renderMovements();
      })
    );
    $("[data-receive]").addEventListener("click", () => {
      $$("[data-tab]").forEach((entry) => entry.setAttribute("aria-selected", String(entry.dataset.tab === "compras")));
      $$("[data-panel]").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.panel !== "compras"));
      $("[data-panel='compras']").scrollIntoView({ behavior: "smooth" });
    });
    $("[data-purchase-form]").addEventListener("submit", (event) => {
      event.preventDefault();
      const ingredientId = $("#buy-ingredient").value;
      const ingredient = Store.state.inventory.ingredients.find((entry) => entry.id === ingredientId);
      const result = Store.receiveStock(ingredientId, Number($("#buy-qty").value), Number($("#buy-cost").value), `${$("#buy-supplier").selectedOptions[0]?.textContent} · ${$("#buy-note").value}`, "gestão");
      if (!result.ok) toast(result.reason, "error");
      else toast(`Entrada de ${ingredient.name} registrada.`);
    });
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    renderKpis();
    renderStock();
    renderRecipeSelect();
    renderRecipe();
    renderMovements();
    renderPurchase();
    bindTabs();
    if (params.get("item")) {
      $$("[data-tab]").forEach((entry) => entry.setAttribute("aria-selected", String(entry.dataset.tab === "fichas")));
      $$("[data-panel]").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.panel !== "fichas"));
    }
    Store.subscribe(() => {
      renderKpis();
      renderStock();
      renderRecipe();
      renderMovements();
      renderPurchase();
    });
  });
})();
