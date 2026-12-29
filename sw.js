// Network first, so the list is always fresh; falls back to cache offline.
const C = "apps-v4";
const CORE = ["./", "index.html", "apps.js", "art.js", "fonts/karantina-hebrew-700-normal.woff2", "fonts/assistant-hebrew-wght-normal.woff2", "fonts/assistant-latin-wght-normal.woff2", "manifest.webmanifest", "icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(C).then(c => c.addAll(CORE))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith("apps-") && x !== C).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.includes("/downloads/") || u.pathname.includes("/bone-report/")) return;
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match("index.html"))));
});
