const APP_BASE = new URL(self.registration.scope);
const CACHE_PREFIX = `pcosina-web-shell:${encodeURIComponent(APP_BASE.pathname)}:`;
const CACHE_NAME = `${CACHE_PREFIX}v3`;
const SHELL_ASSETS = [
  "",
  "manifest.webmanifest",
  "images/pcosina-logo.png",
  "images/auth-snacks-background.png",
  "images/login-heart-hands.png",
  "images/login-ownership-watermark.png",
  "images/avatar-doctor-dog.png",
  "images/meal-breakfast.png",
  "images/meal-lunch.png",
  "images/meal-dinner.png",
  "images/pcosina-nav-plan.png",
  "images/pcosina-nav-grocery.png",
  "images/pcosina-nav-home.png",
  "images/pcosina-nav-progress.png",
  "images/pcosina-nav-support.png",
  "images/pcosina-ready-to-shop.png"
].map((path) => new URL(path, APP_BASE).href);

function appDocument(url) {
  return url.origin === APP_BASE.origin
    && (url.pathname === APP_BASE.pathname || url.pathname === `${APP_BASE.pathname}index.html`);
}

function appAsset(url) {
  if (url.origin !== APP_BASE.origin || !url.pathname.startsWith(APP_BASE.pathname)) return false;
  const path = url.pathname.slice(APP_BASE.pathname.length);
  return path.startsWith("assets/") || path.startsWith("images/") || path === "manifest.webmanifest";
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)))
      )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== "GET") return;
  const document = request.mode === "navigate" && appDocument(url);
  if (!document && !appAsset(url)) return;

  event.respondWith((async () => {
    // A root-scoped worker on a dedicated app host must still leave unrelated
    // pages alone if the host later gains a portfolio or another application.
    if (event.clientId) {
      const client = await self.clients.get(event.clientId);
      if (client && !appDocument(new URL(client.url))) return fetch(request);
    }
    const cache = await caches.open(CACHE_NAME).catch(() => null);
    try {
      const response = await fetch(request);
      if (cache && response.ok && response.type === "basic" && !response.headers.get("Cache-Control")?.includes("no-store")) {
        await cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch {
      const cached = await cache?.match(request);
      if (cached) return cached;
      // Only app entry navigations may use the cached app document. A missing
      // image/script/API must never receive unrelated HTML as its fallback.
      if (document) return (await cache?.match(APP_BASE.href)) || Response.error();
      return Response.error();
    }
  })());
});
