/* 지원사업 매칭 — 서비스 워커: 항상 새 파일을 먼저 받고, 오프라인이면 마지막에 받은 것을 씀 */
const CACHE = "support-match-v1", CORE = ["./", "match.js", "manifest.webmanifest", "icons/icon-192.png", "icons/favicon-32.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("support-match-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !u.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), key = e.request.mode === "navigate" ? "./" : e.request;
    try { const r = await fetch(e.request); if (r.ok) e.waitUntil(c.put(key, r.clone())); return r; }
    catch (err) { const hit = await c.match(key, { ignoreSearch: true }); if (hit) return hit; throw err; }
  })());
});
