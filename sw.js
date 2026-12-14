// Offline cache: app files first, then fonts as they are used.
const V = "formations-it-c154eb24fd";
const FILES = ["./","index.html","glossaire.html","manifest.webmanifest","icone-192.png","icone-512.png","m/cloud.html","m/reseaux.html","m/identites.html","m/rgpd.html","m/iso27001.html","m/ia-entreprise.html","m/cyber-ia.html","m/itil.html","m/ia-support.html","m/agile.html","m/projet.html","m/donnees.html","m/frontend.html","m/backend.html","m/devops.html"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  const font = u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
  if (u.origin !== location.origin && !font) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((r) => {
    if (r.ok || r.type === "opaque") { const copy = r.clone(); caches.open(V).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => (e.request.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});
