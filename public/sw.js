// Opens the app offline and shows notifications when it is closed.
const V = "hearth-14";
self.addEventListener("install", (e) => e.waitUntil(caches.open(V).then((c) => c.add("/")).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/") || u.pathname.startsWith("/f/") || u.pathname.startsWith("/app/") || u.pathname.startsWith("/__app/")) return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((x) => x.put("/", c)); } return r; }).catch(() => caches.match("/")));
  } else if (u.pathname.startsWith("/assets/")) {
    e.respondWith(caches.match(e.request).then((h) => h || fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((x) => x.put(e.request, c)); } return r; })));
  }
});
self.addEventListener("push", (e) => {
  let d = {}; try { d = e.data.json(); } catch {}
  const rings = d.call === "ringing", tag = d.call ? "call-" + d.chat : d.meet ? "meet-" + d.meet : d.game ? "game-" + d.game : d.files ? "files" : d.chat || "hearth";
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((w) => {
    if (w.some((c) => c.visibilityState === "visible" && c.focused)) return;
    return self.registration.showNotification(d.title || "Hearth", { body: (d.body || "").replace(/\nhttps?:\/\/[^\s/]+\/g\/\S*$/, "") || "New message", tag, renotify: true, requireInteraction: rings, vibrate: rings ? [600, 300, 600, 300, 600, 300, 600, 300, 600, 300, 600] : [120], icon: "/icon-192.png", badge: "/icon-192.png", data: { chat: d.chat, meet: d.off ? "" : d.meet, game: d.game, files: d.files } });
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const chat = e.notification.data && e.notification.data.chat, meet = e.notification.data && e.notification.data.meet;
  if (meet) return e.waitUntil(self.clients.openWindow("/m/" + meet));
  const game = e.notification.data && e.notification.data.game, files = e.notification.data && e.notification.data.files;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((w) => {
    if (w[0]) { w[0].postMessage(files ? { files } : game ? { game } : { open: chat }); return w[0].focus(); }
    return self.clients.openWindow(files ? "/#files" : game ? "/#g=" + game : chat ? "/#c=" + chat : "/");
  }));
});
