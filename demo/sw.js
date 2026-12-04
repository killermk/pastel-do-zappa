/* Pastel do Zappa · service worker da vitrine.
   Network-first para HTML, CSS, JS e JSON; cache como contingência offline.
   A versão do cache é carimbada pelo deploy com o commit publicado. */

const CACHE = "zappa-33ed77c-202612041247";
const ASSETS = [
  "./",
  "./index.html",
  "./site.html",
  "./app.html",
  "./pedido.html",
  "./corrida.html",
  "./cozinha.html",
  "./atendimento.html",
  "./entregas.html",
  "./painel.html",
  "./estoque.html",
  "./financeiro.html",
  "./fidelidade.html",
  "./marketing.html",
  "./bi.html",
  "./console.html",
  "./studio.html",
  "./manifest.webmanifest",
  "./favicon.svg",
  "./assets/css/zappa.css",
  "./assets/css/landing.css",
  "./assets/css/site.css",
  "./assets/css/app.css",
  "./assets/css/ops.css",
  "./assets/css/pedido.css",
  "./assets/css/game.css",
  "./assets/css/premium.css",
  "./assets/css/comanda.css",
  "./assets/css/map.css",
  "./assets/css/vendor/leaflet.css",
  "./assets/js/shell.js",
  "./assets/js/store.js",
  "./assets/js/ui.js",
  "./assets/js/landing.js",
  "./assets/js/site.js",
  "./assets/js/app.js",
  "./assets/js/pedido.js",
  "./assets/js/corrida.js",
  "./assets/js/cozinha.js",
  "./assets/js/atendimento.js",
  "./assets/js/entregas.js",
  "./assets/js/painel.js",
  "./assets/js/estoque.js",
  "./assets/js/financeiro.js",
  "./assets/js/fidelidade.js",
  "./assets/js/marketing.js",
  "./assets/js/bi.js",
  "./assets/js/console.js",
  "./assets/js/studio.js",
  "./assets/js/motion.js",
  "./assets/js/map.js",
  "./assets/js/vendor/leaflet.js",
  "./assets/js/vendor/qrcode.js",
  "./assets/fonts/fonts.css",
  "./assets/fonts/anton-400-latin.woff2",
  "./assets/fonts/karla-var-latin.woff2",
  "./assets/fonts/ibm-plex-mono-400-latin.woff2",
  "./assets/fonts/ibm-plex-mono-600-latin.woff2",
  "./assets/fonts/newsreader-italic-latin.woff2",
  "./assets/img/hero-pasteis.webp",
  "./assets/img/hero-noite.webp",
  "./assets/img/casa-chapa.webp",
  "./assets/img/casa-fachada.webp",
  "./assets/img/produto-cesta.webp",
  "./assets/img/produto-queijo.webp",
  "./assets/img/produto-caldo.webp",
  "./assets/img/produto-massa.webp",
  "./assets/img/produto-prato.webp",
  "./assets/img/produto-carne.webp",
  "./assets/img/produto-doce.webp",
  "./assets/img/produto-camarao.webp",
  "./assets/img/casa-mesa.webp",
  "./assets/img/massa.webp",
  "./assets/img/galeria-1.webp",
  "./assets/img/galeria-2.webp",
  "./assets/img/galeria-3.webp",
  "./assets/img/galeria-4.webp",
  "./assets/img/screen-site.webp",
  "./assets/img/screen-comanda.webp",
  "./assets/img/screen-kds.webp",
  "./assets/img/screen-finance.webp",
  "./assets/img/icon-192.png",
  "./assets/img/icon-512.png",
  "./assets/data/tenants/index.json",
  "./assets/data/tenants/zappa.json",
  "./assets/data/tenants/pastel-do-porto.json",
  "./assets/data/tenants/empanada-da-serra.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.allSettled(ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("zappa-") && key !== CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    const knownShell = /\/(index|site|app|pedido|corrida|cozinha|atendimento|entregas|painel|estoque|financeiro|fidelidade|marketing|bi|console|studio)\.html$/.test(url.pathname) || /\/demo\/$/.test(url.pathname);
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => {
            if (cached) return cached;
            if (knownShell) return caches.match("./index.html");
            return new Response("Página não encontrada offline.", {
              status: 404,
              headers: { "Content-Type": "text/plain; charset=utf-8" }
            });
          })
        )
    );
    return;
  }

  if (url.pathname.includes("/data/tenants/")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }))
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true }))
  );
});
