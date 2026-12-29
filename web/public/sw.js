/*
 * Ollobu service worker: lets the installed app open without a network.
 * It caches the app shell only (the page, its scripts and styles, the icons).
 * Requests under /api/ are never handled here, so they always go straight to the network.
 */
const CACHE = "sklubot-shell-v6";
const SHELL = ["/", "/manifest.webmanifest", "/icon.svg?v=ollobu", "/icon-192.png?v=ollobu", "/icon-512.png?v=ollobu", "/apple-touch-icon.png?v=ollobu"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function store(request, response) {
  if (response && response.ok && response.type === "basic") {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Network only: the API (data, files, the event stream) is never cached or answered from here.
  if (url.pathname === "/api" || url.pathname.startsWith("/api/") || url.pathname.startsWith("/p/") || url.pathname.startsWith("/download/")) return;
  // An empty index can be temporary while the server opens the archive. Respect
  // its no-store policy and let the HTTP cache revalidate the animated WebPs.
  if (url.pathname === "/companions/animations.json" || url.pathname.startsWith("/companions/anim/")) return;
  // Media is never cached: promo films and landing videos are megabytes each and the shell cache has no
  // size cap, so one visit to the landing page used to fill the visitor's storage with video.
  if (/\.(mp4|webm|mov|mp3|wav|ogg)$/i.test(url.pathname)) return;
  if (url.pathname.startsWith("/promo/") || url.pathname.startsWith("/media/") || url.pathname.startsWith("/landing/video/")) return;

  // Opening the app: try the network for a fresh page, fall back to the cached shell when offline. Only the app's own
  // address is kept as the shell: the server's other pages (privacy, terms, prices) would open in its place offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => (url.pathname === "/" ? store("/", response) : response))
        .catch(() => caches.match("/").then((cached) => cached || Response.error())),
    );
    return;
  }

  // Built assets have a content hash in their name, so a cached copy is always the right one.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => store(request, response))));
    return;
  }

  // Icons and the manifest: answer from the cache, refresh it in the background.
  event.respondWith(
    caches.match(request).then((cached) => {
      const fresh = fetch(request).then((response) => store(request, response));
      if (!cached) return fresh;
      fresh.catch(() => undefined);
      return cached;
    }),
  );
});

/*
 * Push notifications (Web Push). The server sends an encrypted JSON message: { kind, title, body, botId, tag, url }.
 * Every push shows a notification (the subscription is userVisibleOnly). Clicking it opens the app on that bot:
 * an open window is focused and told which bot to show, otherwise a new one opens at `url` (/?bot=<id>).
 * Events: https://developer.mozilla.org/docs/Web/API/ServiceWorkerGlobalScope/push_event and notificationclick_event.
 */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Ollobu", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Ollobu";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag || undefined,
      renotify: !!data.tag,
      icon: "/icon-192.png?v=ollobu",
      badge: "/icon-192.png?v=ollobu",
      requireInteraction: data.kind === "needs",
      data: { botId: data.botId || null, url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { botId, url } = event.notification.data || {};
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        if (botId) open.postMessage({ type: "sklubot-open-bot", botId });
        else if (url && url.indexOf("view=today") !== -1) open.postMessage({ type: "sklubot-open-view", view: "today" });
        return open.focus();
      }
      return self.clients.openWindow(url || "/");
    }),
  );
});

// The browser renewed the subscription by itself: register the new one with the same server key.
self.addEventListener("pushsubscriptionchange", (event) => {
  const old = event.oldSubscription;
  const key = old && old.options ? old.options.applicationServerKey : null;
  if (!key) return;
  event.waitUntil(
    self.registration.pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey: key })
      .then((sub) =>
        fetch("/api/push/subscribe", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subscription: sub.toJSON(), label: "" }),
        }),
      )
      .catch(() => undefined),
  );
});
