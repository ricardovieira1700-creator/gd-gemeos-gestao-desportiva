const CACHE_NAME = "gd-gemeos-shell-v4";
const APP_SHELL = ["/", "/assets/app.js", "/assets/app.css", "/manifest.webmanifest", "/icon.svg", "/gd-gemeos-logo.png", "/gd-app-icon-32.png", "/gd-app-icon-64.png", "/gd-app-icon-180.png", "/gd-app-icon-192.png", "/gd-app-icon-512.png"];
const SHELL_PATHS = new Set(APP_SHELL);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys
      .filter((key) => key.startsWith("gd-gemeos-shell-") && key !== CACHE_NAME)
      .map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Never cache authentication callbacks, query strings or API responses.
  if (url.origin !== self.location.origin || url.search || !SHELL_PATHS.has(url.pathname)) return;
  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy)));
      }
      return response;
    }).catch(async () => (await caches.match(url.pathname, { cacheName: CACHE_NAME })) || Response.error()),
  );
});
