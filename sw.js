// Offline cache: app files first, then fonts as they are used.
// Also: AI news notifications (periodic background sync, or Web Push sent by the GitHub robot).
importScripts("veille-regles.js");
const V = "formations-it-2ba9fb35ea";
const RK = "formations-it-reglages";
const readJ = async (k, d) => { try { const r = await (await caches.open(RK)).match(k); return r ? await r.json() : d; } catch (e) { return d; } };
const writeJ = async (k, v) => (await caches.open(RK)).put(k, new Response(JSON.stringify(v), { headers: { "content-type": "application/json" } }));
self.addEventListener("message", (e) => { if (e.data && e.data.veille) e.waitUntil(writeJ("prefs", e.data.veille)); });
async function veille() {
  const raw = await readJ("prefs", null);
  if (!raw || raw.mode !== "appli" || Notification.permission !== "granted") return;
  const p = VR.prefs(raw), st = await readJ("etat", {}), now = new Date();
  if (!VR.due(p, now, st)) return;
  const d = await (await fetch("actus.json", { cache: "no-store" })).json();
  const list = VR.pick(d.items, p, (st.ids || []).concat(raw.seen || []), now);
  if (!list.length) return;
  const m = VR.message(list, d.sources);
  await self.registration.showNotification(m.title, { body: m.body, tag: "veille-ia", icon: "icone-192.png", badge: "icone-192.png", data: { url: m.url } });
  if (navigator.setAppBadge) navigator.setAppBadge(m.n).catch(() => {});
  await writeJ("etat", { day: VR.clock(now, p.tz).day, at: now.toISOString(), ids: (st.ids || []).concat(list.map((x) => x.id)).slice(-1500) });
}
self.addEventListener("periodicsync", (e) => { if (e.tag === "veille-ia") e.waitUntil(veille().catch(() => {})); });
self.addEventListener("push", (e) => {
  let m = {}; try { m = e.data.json(); } catch (x) { m = { title: "Veille IA", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(Promise.all([
    self.registration.showNotification(m.title || "Veille IA", { body: m.body || "", tag: "veille-ia", icon: "icone-192.png", badge: "icone-192.png", data: { url: m.url || "./#actus" } }),
    m.n && navigator.setAppBadge ? navigator.setAppBadge(m.n).catch(() => {}) : 0,
  ]));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./#actus", self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if ("focus" in w) { if (w.navigate) w.navigate(url).catch(() => {}); return w.focus(); }
    return clients.openWindow(url);
  }));
});
const FILES = ["./","index.html","glossaire.html","manifest.webmanifest","icone-192.png","icone-512.png","veille-regles.js","questions.json","m/metiers-it.html","m/reseaux.html","m/serveurs.html","m/identites.html","m/cloud.html","m/poste-travail.html","m/supervision.html","m/scripts.html","m/itil.html","m/relation-client.html","m/documentation.html","m/ia-entreprise.html","m/ia-support.html","m/connecteurs-ia.html","m/cyber-ia.html","m/iso27001.html","m/rgpd.html","m/reglementations.html","m/numerique-responsable.html","m/agile.html","m/projet.html","m/donnees.html","m/culture-data.html","m/frontend.html","m/backend.html","m/api.html","m/github.html","m/tests.html","m/devops.html","m/sap.html","m/erp-choisir.html","m/erp-projet.html","m/erp-donnees.html","m/erp-finance.html","m/erp-integration.html","m/erp-tma.html","m/erp-audit.html","m/sharepoint.html","m/powerbi.html","m/power-platform.html","m/reseaux-2.html","m/domotique.html","m/virtualisation.html","m/linux.html","m/architecture.html","m/securite-cloud.html","m/finops.html","m/diagnostic-poste.html","m/m365.html","m/exploitation-2.html","m/nas.html","m/observabilite.html","m/iac.html","m/manager-equipe.html","m/avant-vente.html","m/ia-applis.html","m/cyber-ops.html","m/pentest.html","m/rgpd-2.html","m/product-owner.html","m/pilotage-dsi.html","m/achats-it.html","m/donnees-2.html","m/snowflake.html","m/integration-donnees.html","m/machine-learning.html","m/bdd-prod.html","m/mobile.html","m/cms.html","m/backend-2.html","m/tests-2.html","m/devops-2.html","m/sap-2.html","m/sap-bi.html","m/sac.html","m/odoo.html","m/powerbi-2.html","m/fabric.html","m/power-platform-2.html","m/dataverse.html","m/copilot-studio.html","m/reseaux-3.html","m/ad-avance.html","m/reponse-incident.html","m/kubernetes.html"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V && k !== RK).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  const font = u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
  if (u.origin !== location.origin && !font) return;
  const live = u.origin === location.origin && /[/](actus|push)[.]json$/.test(u.pathname);
  if (live) {
    const key = u.pathname.endsWith("actus.json") ? "actus.json" : "push.json";
    e.respondWith(fetch(e.request, { cache: "no-store" }).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((x) => x.put(key, c)); } return r; }).catch(() => caches.match(key)));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((r) => {
    if (r.ok || r.type === "opaque") { const copy = r.clone(); caches.open(V).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => (e.request.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});
