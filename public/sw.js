const CACHE_NAME = "gd-gemeos-shell-v5";
const APP_SHELL = ["/", "/assets/app.js", "/assets/app.css", "/manifest.webmanifest", "/icon.svg", "/gd-gemeos-logo.png",
  "/gd-app-icon-32.png", "/gd-app-icon-64.png", "/gd-app-icon-180.png", "/gd-app-icon-192.png", "/gd-app-icon-512.png",
  "/favicon.ico", "/apple-touch-icon.png", "/safari-pinned-tab.svg"];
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

// The notification contains no names, financial amounts or medical details.
const PUSH_DESTINATIONS = new Set(["match", "training", "dues", "document"]);
self.addEventListener("push", (event) => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!payload || !PUSH_DESTINATIONS.has(payload.kind) || typeof payload.tag !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(payload.tag)) return;
  event.waitUntil(self.registration.showNotification("GD Gémeos", {
    body: "Tens uma atualização no clube.",
    icon: "/gd-app-icon-192.png",
    tag: "gd-" + payload.tag,
    data: { kind: payload.kind },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const kind = event.notification.data?.kind;
  const destination = PUSH_DESTINATIONS.has(kind) ? "/#push=" + kind : "/";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        const target = await client.navigate(destination);
        return (target || client).focus();
      }
    }
    return self.clients.openWindow(destination);
  })());
});

// A new subscription must be associated with an authenticated account in the app.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(self.registration.showNotification("GD Gémeos", {
    body: "Abre a aplicação para atualizar as notificações.",
    icon: "/gd-app-icon-192.png",
    tag: "gd-push-update",
  }));
});
