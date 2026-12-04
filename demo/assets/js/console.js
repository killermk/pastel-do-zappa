/* Console técnico · saúde, integrações, webhooks, jobs, backup e auditoria. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const $ = UI.$;
  const $$ = UI.$$;
  let tenant = null;
  let auditFilter = "";

  const jobs = [
    { id: "reconcile", name: "Conciliar pagamentos", desc: "Compara pedido, valor pago e reembolso; aponta divergências.", run: () => `${Store.reconciliation().length} divergências encontradas.` },
    { id: "expire", name: "Expirar cupons vencidos", desc: "Marca cupons fora da validade como inativos.", run: () => {
      const expired = Store.state.coupons.filter((coupon) => coupon.active && coupon.expiresAt && coupon.expiresAt < Store.todayKey);
      expired.forEach((coupon) => Store.toggleCoupon(coupon.code));
      return `${expired.length} cupons expirados.`;
    } },
    { id: "close", name: "Fechar o dia", desc: "Gera o CSV de pedidos e registra o fechamento na auditoria.", run: () => {
      UI.download(`zappa-fechamento-${Store.todayKey}.csv`, Store.exportOrdersCSV(), "text/csv;charset=utf-8");
      return "CSV gerado e fechamento registrado.";
    } },
    { id: "stock", name: "Recalcular valor de estoque", desc: "Soma saldo × custo médio e atualiza o indicador.", run: () => `Estoque em ${UI.money(Store.stockValue())}.` }
  ];

  const integrations = [
    ["Pix", "simulado", "Confirmado apenas no navegador. Em produção, webhook assinado e idempotente.", "warn"],
    ["Cartão", "simulado", "Sem captura real; tokenização exigiria provedor certificado.", "warn"],
    ["WhatsApp", "pendente", "Sem API contratada. Mensagens são registradas localmente.", "warn"],
    ["Impressora térmica", "não homologada", "Perto PRT-300 é apenas modelo de interface. Impressão real pendente de teste com equipamento.", "warn"],
    ["iFood / marketplace", "não integrado", "Sem API, contrato ou credencial. Fora do escopo desta vitrine.", "danger"],
    ["Fiscal (NFC-e)", "pendente", "Depende de contador, certificado e provedor fiscal. Não emitido.", "danger"],
    ["Mapas / geocoding", "não integrado", "Mapa é esquemático. Provedor exigiria chave e consentimento.", "danger"],
    ["E-mail transacional", "pendente", "Sem provedor. Consentimento modelado, envio não.", "warn"]
  ];

  const lastBackup = () => {
    try {
      return JSON.parse(localStorage.getItem("zappa:console:backup") || "null");
    } catch (_error) {
      return null;
    }
  };

  const setLastBackup = (label) => {
    localStorage.setItem("zappa:console:backup", JSON.stringify({ at: new Date().toISOString(), label }));
  };

  const renderHealth = () => {
    const health = Store.systemHealth();
    const warn = health.filter((entry) => entry.status !== "ok");
    $("[data-kpi-services]").textContent = `${health.filter((entry) => entry.status === "ok").length}/${health.length}`;
    $("[data-kpi-latency]").textContent = `${Math.max(...health.map((entry) => entry.latency))} ms`;
    $("[data-kpi-queue]").textContent = String(Store.state.orders.filter((order) => order.status !== "cancelado" && order.payment.status === "pendente").length);
    $("[data-kpi-alerts]").textContent = String(warn.length);
    const backup = lastBackup();
    $("[data-kpi-backup]").textContent = backup ? UI.time(backup.at) : ",";
    $("[data-health-label]").textContent = warn.length ? `${warn.length} em atenção` : "tudo operacional";
    $("[data-health]").innerHTML = health
      .map((entry) => `<div class="health-card ${entry.status === "warn" ? "is-warn" : entry.status === "error" ? "is-error" : ""}"><strong>${UI.escapeHTML(entry.label)}</strong><span>${UI.escapeHTML(entry.detail)}</span><span class="mono">${entry.latency} ms · ${entry.status}</span></div>`)
      .join("");
  };

  const renderIntegrations = () => {
    $("[data-integrations]").innerHTML = integrations
      .map(([name, status, note, tone]) => `<tr><td><strong>${UI.escapeHTML(name)}</strong></td><td class="mono small">demo</td><td><span class="tag ${tone === "ok" ? "tag--chive" : tone === "danger" ? "tag--danger" : "tag--mustard"}">${UI.escapeHTML(status)}</span></td><td class="small">${UI.escapeHTML(note)}</td></tr>`)
      .join("");
  };

  const renderWebhooks = () => {
    const events = Store.state.audit
      .filter((entry) => /pagamento|pedido|entrega/.test(entry.action))
      .slice(0, 7);
    $("[data-webhooks]").innerHTML = events.length
      ? events.map((entry) => `<div class="kds-alert" style="color:var(--ink)"><span class="kds-alert__dot" style="background:var(--chive)"></span><span><strong>${UI.escapeHTML(entry.action)}</strong><br><small>${UI.escapeHTML(entry.detail)} · ${UI.time(entry.at)} · assinatura válida (demo)</small><br><button class="btn btn--ghost btn--sm mt-1" type="button" data-replay="${UI.escapeHTML(entry.id)}">Reenviar</button></span></div>`).join("")
      : '<div class="empty"><strong>Sem eventos</strong>Pagamentos e pedidos aparecem aqui.</div>';
    $$("[data-replay]").forEach((button) =>
      button.addEventListener("click", () => {
        const entry = Store.state.audit.find((row) => row.id === button.dataset.replay);
        Store.logSystem("webhook.replay", `Reenvio manual de ${entry?.action || "evento"}`, entry?.ref || "");
        toast("Webhook reenviado (demonstração) e auditado.");
      })
    );
  };

  const renderJobs = () => {
    $("[data-jobs]").innerHTML = jobs
      .map((job) => `<div class="kds-alert" style="color:var(--ink)"><span class="kds-alert__dot" style="background:var(--info)"></span><span><strong>${UI.escapeHTML(job.name)}</strong><br><small>${UI.escapeHTML(job.desc)}</small><br><button class="btn btn--ghost btn--sm mt-1" type="button" data-job="${job.id}">Executar agora</button> <span class="mono small" data-job-result="${job.id}"></span></span></div>`)
      .join("");
    $$("[data-job]").forEach((button) =>
      button.addEventListener("click", () => {
        const job = jobs.find((entry) => entry.id === button.dataset.job);
        const result = job.run();
        Store.logSystem(`job.${job.id}`, result);
        const holder = $(`[data-job-result="${job.id}"]`);
        if (holder) holder.textContent = result;
        toast(`${job.name}: ${result}`);
      })
    );
  };

  const renderBackup = () => {
    const backup = lastBackup();
    $("[data-backup-info]").innerHTML = backup
      ? `<p class="small"><strong>Último:</strong> ${new Date(backup.at).toLocaleString("pt-BR")} · ${UI.escapeHTML(backup.label)}</p>`
      : '<p class="small">Nenhum backup registrado neste navegador.</p>';
  };

  const downloadBackup = () => {
    UI.download(`zappa-backup-${Store.slug}-${Store.todayKey}.json`, Store.exportState(), "application/json");
    setLastBackup("download JSON");
    renderBackup();
    Store.logSystem("console.backup", "Backup JSON exportado", Store.slug);
    toast("Backup exportado.");
  };

  const importBackup = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      const text = await file.text();
      const result = Store.importState(text);
      if (!result.ok) toast(result.reason, "error");
      else toast("Backup restaurado.");
    });
    input.click();
  };

  const snapshot = () => {
    try {
      localStorage.setItem("zappa:console:snapshot", Store.exportState());
      setLastBackup("snapshot local");
      renderBackup();
      Store.logSystem("console.snapshot", `Snapshot local · ${Math.round(Store.exportState().length / 1024)} KB`, Store.slug);
      toast("Snapshot local salvo neste navegador.");
    } catch (_error) {
      toast("Sem espaço para o snapshot local.", "error");
    }
  };

  const renderAudit = () => {
    const query = auditFilter.toLowerCase();
    const rows = Store.state.audit.filter((entry) => !query || `${entry.action} ${entry.detail} ${entry.actor} ${entry.ref}`.toLowerCase().includes(query)).slice(0, 30);
    $("[data-audit]").innerHTML = rows.length
      ? rows.map((entry) => `<tr><td class="mono small">${UI.date(entry.at)} ${UI.time(entry.at)}</td><td class="mono small">${UI.escapeHTML(entry.action)}</td><td>${UI.escapeHTML(entry.detail)}</td><td>${UI.escapeHTML(entry.actor)}</td><td class="mono small">${UI.escapeHTML(entry.ref || "")}</td></tr>`).join("")
      : `<tr><td colspan="5"><div class="empty"><strong>Sem registros</strong>Ajuste o filtro.</div></td></tr>`;
  };

  const reset = async () => {
    const ok = await UI.confirmDialog({
      title: "Recomeçar demonstração",
      message: "Apaga pedidos, saldo, cupons, auditoria e configurações deste navegador.",
      detail: "A ação é imediata e não pode ser desfeita.",
      confirmLabel: "Recomeçar",
      tone: "danger"
    });
    if (!ok) return;
    Store.resetDemo();
    toast("Demonstração recomeçada.");
  };

  const bind = () => {
    $$("[data-backup]").forEach((button) => button.addEventListener("click", downloadBackup));
    $("[data-restore]").addEventListener("click", importBackup);
    $("[data-snapshot]").addEventListener("click", snapshot);
    $("[data-reset]").addEventListener("click", reset);
    $("[data-audit-filter]").addEventListener(
      "input",
      UI.debounce((event) => {
        auditFilter = event.target.value.trim();
        renderAudit();
      }, 160)
    );
  };

  const render = () => {
    renderHealth();
    renderIntegrations();
    renderWebhooks();
    renderJobs();
    renderBackup();
    renderAudit();
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    render();
    bind();
    Store.subscribe(render);
  });
})();
