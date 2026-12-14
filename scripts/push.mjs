// Sends Web Push notifications for new articles, run every hour by .github/workflows/veille.yml.
// Subscriptions = repository secret ABONNEMENT_PUSH: the code copied from the app ({ s: subscription, p: settings }),
// or a JSON list of such codes (one per device). Keys = secrets VAPID_PUBLIC / VAPID_PRIVATE.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
const require = createRequire(import.meta.url);
const VR = require("../veille-regles.js");

const { ABONNEMENT_PUSH, VAPID_PUBLIC, VAPID_PRIVATE, ESSAI_PUSH } = process.env;
if (!ABONNEMENT_PUSH || !VAPID_PUBLIC || !VAPID_PRIVATE) { console.log("Notifications push non configurées : rien à envoyer."); process.exit(0); }

let subs;
try { subs = JSON.parse(ABONNEMENT_PUSH.trim()); } catch { console.log("ABONNEMENT_PUSH n'est pas un code valide (copiez-le à nouveau depuis l'appli)."); process.exit(0); }
if (!Array.isArray(subs)) subs = [subs];

const webpush = require("web-push");
webpush.setVapidDetails("https://lorgorath.github.io/formations-it/", VAPID_PUBLIC, VAPID_PRIVATE);

const data = JSON.parse(readFileSync("actus.json", "utf8"));
const STATE = "push-etat.json";
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const now = new Date();
const test = ESSAI_PUSH === "true";

for (const code of subs) {
  if (!code || !code.s || !code.s.endpoint) { console.log("Code d'abonnement incomplet, ignoré."); continue; }
  const key = createHash("sha1").update(code.s.endpoint).digest("hex").slice(0, 12);
  const p = VR.prefs(code.p);
  const last = state[key] || {};
  let msg = null, list = [];
  if (test) msg = { title: "Veille IA : test", body: "Les notifications push fonctionnent. Vous serez prévenu selon vos réglages.", url: "./#actus", n: 0 };
  else if (VR.due(p, now, last)) {
    list = VR.pick(data.items, p, last.ids, now);
    if (list.length) msg = VR.message(list, data.sources);
  }
  if (!msg) { console.log(`${key} : rien à envoyer maintenant.`); continue; }
  try {
    await webpush.sendNotification(code.s, JSON.stringify(msg), { TTL: 12 * 3600 });
    const c = VR.clock(now, p.tz);
    state[key] = { day: test ? last.day : c.day, at: test ? last.at : now.toISOString(), ids: [...(last.ids || []), ...list.map((x) => x.id)].slice(-1500) };
    console.log(`${key} : notification envoyée (${list.length} article(s)${test ? ", test" : ""}).`);
  } catch (e) {
    console.log(`${key} : échec de l'envoi (${e.statusCode || ""} ${e.body || e.message}).` + (e.statusCode === 404 || e.statusCode === 410 ? " Abonnement expiré : réactivez le push dans l'appli et recopiez le code." : ""));
  }
}
writeFileSync(STATE, JSON.stringify(state));
