/* Dossiê · navegação, trilho de seções e realce da página atual. */

(function () {
  "use strict";

  const pages = [
    ["index.html", "Visão"],
    ["produto.html", "Produto"],
    ["operacao.html", "Operação"],
    ["arquitetura.html", "Arquitetura"],
    ["seguranca.html", "Segurança"],
    ["custos.html", "Custos"],
    ["metodo.html", "Método"],
    ["fontes.html", "Fontes"]
  ];

  const current = location.pathname.split("/").pop() || "index.html";

  document.querySelectorAll("[data-dossier-nav]").forEach((nav) => {
    nav.innerHTML = pages
      .map(([href, label]) => `<a href="${href}"${href === current ? ' aria-current="page"' : ""}>${label}</a>`)
      .join("");
  });

  document.querySelectorAll("[data-vitrine-link]").forEach((link) => {
    link.href = location.pathname.includes("/site/") ? "../showcase/index.html" : "demo/index.html";
  });

  const rail = document.querySelector("[data-rail]");
  if (rail) {
    const headings = [...document.querySelectorAll(".content h2[id]")];
    rail.innerHTML = `<p class="rail__label">Nesta página</p><nav>${headings
      .map((heading) => `<a href="#${heading.id}">${heading.textContent}</a>`)
      .join("")}</nav><div class="rail__meta">Fase 2<br>Vitrine funcional<br>Dados sintéticos<br>Dez 2026</div>`;
  }

  if ("IntersectionObserver" in window) {
    const links = [...document.querySelectorAll(".rail nav a")];
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          links.forEach((link) => link.classList.toggle("is-current", link.getAttribute("href") === `#${entry.target.id}`));
        });
      },
      { rootMargin: "-20% 0px -70% 0px" }
    );
    document.querySelectorAll(".content h2[id]").forEach((heading) => observer.observe(heading));
  }
})();
