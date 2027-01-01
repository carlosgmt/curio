// Curio service worker — minimal app-shell caching. Served from /curio/sw.js (scope /curio/).
const CACHE_NAME = "curio-shell-v9";
const BASE = "/curio";
const PRECACHE = [
  `${BASE}/`,
  `${BASE}/m-said/capture`,
  `${BASE}/cellar`,
  `${BASE}/library`,
  `${BASE}/cinema`,
  `${BASE}/music`,
  `${BASE}/manifest.webmanifest`,
  `${BASE}/m-said-manifest.webmanifest`,
  `${BASE}/cellar-manifest.webmanifest`,
  `${BASE}/library-manifest.webmanifest`,
  `${BASE}/cinema-manifest.webmanifest`,
  `${BASE}/music-manifest.webmanifest`,
  `${BASE}/icon-192.png`,
  `${BASE}/icon-512.png`,
  `${BASE}/m-said-icon-192.png`,
  `${BASE}/m-said-icon-512.png`,
  `${BASE}/cellar-icon-192.png`,
  `${BASE}/library-icon-192.png`,
  `${BASE}/cinema-icon-192.png`,
  `${BASE}/music-icon-192.png`,
  `${BASE}/apple-touch-icon.png`,
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(PRECACHE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never cache or intercept API traffic.
  if (url.pathname.startsWith(`${BASE}/api/`) || url.pathname.startsWith("/api/")) return;

  // Navigations: network-first, fall back to cached route or main shell if offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            const isRoot = url.pathname === `${BASE}/` || url.pathname === BASE;
            caches.open(CACHE_NAME).then((c) => {
              c.put(url.pathname, copy.clone());
              if (isRoot) c.put(`${BASE}/`, copy);
            });
          }
          return res;
        })
        .catch(() =>
          caches
            .match(url.pathname)
            .then((r) => r || caches.match(`${BASE}/`))
            .then((r) => r || Response.error())
        )
    );
    return;
  }

  // Static assets: stale-while-revalidate.
  if (url.pathname.startsWith(`${BASE}/_next/static/`) || /\.(png|svg|ico|webmanifest|woff2?)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const network = fetch(req)
          .then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(req, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
  }
});
