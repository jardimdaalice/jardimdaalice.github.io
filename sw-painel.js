/* Service worker só do painel da Alice (escopo: painel).
   Usa um cache com nome próprio e nunca mexe em caches de outros apps. */
const CACHE = "alice-painel-v2";
const BASE = ["painel.html", "icone-192.png", "icone-512.png", "apple-touch-icon.png", "painel.webmanifest"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("alice-painel-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  const base = new URL("./", self.registration.scope).pathname;
  if (e.request.method !== "GET" || u.origin !== location.origin || !u.pathname.startsWith(base)) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

/* Avisos de confirmação (Web Push) */
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Jardim da Alice", {
    body: d.body || "", icon: "icone-192.png", badge: "icone-192.png", tag: d.tag || "alice", data: { url: d.url || "painel.html#convidados" }
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "painel.html", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    for (const c of cs) if (c.url.includes("painel")) { c.focus(); if (c.navigate) c.navigate(url); return; }
    return self.clients.openWindow(url);
  }));
});
