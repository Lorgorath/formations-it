// Scientific words of the French summaries: a small AI model (Gemma 3 4B, Ollama) points at the difficult words,
// the definition always comes from French Wikipedia (never written by the AI), then the AI checks that it is the right meaning.
// Words already explained by hand in lexique-science.js are skipped. Results: data.lex { key: { n, f, d, u } } and item.m = [keys].
// node scripts/mots.mjs   (Ollama must be running on 127.0.0.1:11434)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

const LEX = createRequire(import.meta.url)("../lexique-science.js");
const FILE = "actus.json";
const MODEL = process.env.RESUME_MODELE || "gemma3:4b";
const BUDGET_MS = (+process.env.MOTS_MINUTES || 5) * 60e3;
const PAUSE_MS = 2000; // between two Wikipedia requests
const fold = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ask(system, user, schema) {
  const res = await fetch("http://127.0.0.1:11434/api/chat", {
    method: "POST", signal: AbortSignal.timeout(90e3),
    body: JSON.stringify({ model: MODEL, stream: false, format: schema, think: false, keep_alive: "10m", options: { temperature: 0, num_ctx: 2048, num_predict: 200 }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  if (!res.ok) throw new Error("Ollama HTTP " + res.status);
  return JSON.parse((await res.json()).message.content);
}
const findWords = (text) => ask("Tu aides un lecteur francophone qui n'a pas fait d'études scientifiques. Relève dans le texte les mots ou expressions scientifiques, médicaux ou techniques qu'il risque de ne pas comprendre. "
  + "Recopie-les exactement comme dans le texte, au singulier si possible, 1 à 3 mots chacun, 5 au plus. Pas de mots courants, pas de noms de personnes, de logiciels ou de modèles. Liste vide si tout est simple.", text,
  { type: "object", properties: { mots: { type: "array", items: { type: "string" }, maxItems: 5 } }, required: ["mots"] });
const rightMeaning = (text, word, def) => ask("On te donne un texte, un mot de ce texte et une définition d'encyclopédie. Réponds en JSON : meme_sens = true seulement si la définition décrit bien ce que le mot veut dire dans ce texte ; "
  + "scientifique = true seulement si c'est un terme scientifique, médical ou technique, et non un mot de tous les jours.", "Texte : " + text + "\nMot : " + word + "\nDéfinition : " + def,
  { type: "object", properties: { meme_sens: { type: "boolean" }, scientifique: { type: "boolean" } }, required: ["meme_sens", "scientifique"] });

class Limited extends Error {}
// Introductions of the pages with these exact titles (redirects followed, homonym pages refused). Returns { word: { t, d } }.
async function wikipedia(words) {
  const titles = new Map();
  for (const w of words) for (const v of [w, w.replace(/([^s])s\b/g, "$1")]) titles.set(cap(v), w);
  const res = await fetch("https://fr.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=extracts|pageprops&exintro=1&explaintext=1&exlimit=20&ppprop=disambiguation&titles=" + encodeURIComponent([...titles.keys()].slice(0, 20).join("|")),
    { headers: { "User-Agent": "FormationsIT-veille/1.0 (+https://lorgorath.github.io/formations-it/)" }, signal: AbortSignal.timeout(20e3) });
  if (res.status === 429 || res.status === 503) throw new Limited("Wikipédia demande d'attendre");
  const body = await res.text();
  let q; try { q = JSON.parse(body).query; } catch (e) { throw new Limited("Wikipédia : " + body.slice(0, 60)); }
  const to = new Map(); for (const k of ["normalized", "redirects"]) for (const x of (q && q[k]) || []) to.set(x.from, x.to);
  const out = {};
  for (const [t0, w] of titles) {
    let t = t0, n = 0; while (to.has(t) && n++ < 4) t = to.get(t);
    const p = ((q && q.pages) || []).find((x) => x.title === t);
    if (out[w] || !p || p.missing || (p.pageprops && "disambiguation" in p.pageprops)) continue;
    const d = firstSentences(p.extract); if (d) out[w] = { t, d };
  }
  return out;
}
// First sentence (two if short), without the brackets left by pronunciations.
export function firstSentences(s) {
  s = String(s || "").replace(/\s*\((?:prononc|en anglais|en latin|du grec|du latin)[^)]*\)/gi, "").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").replace(/\s+([,.])/g, "$1").trim();
  const p = s.match(/.+?[.!?](?=\s+[A-ZÀ-Ý«]|$)/g) || [];
  let d = (p[0] || "").trim(); if (d.length < 90 && p[1]) d += " " + p[1].trim();
  return d.length < 40 ? "" : d.length > 420 ? d.slice(0, 417).replace(/\s+\S*$/, "") + "…" : d;
}

async function main() {
  if (!existsSync(FILE)) return;
  const data = JSON.parse(readFileSync(FILE, "utf8")), lex = (data.lex = data.lex || {}), no = new Set(data.lexNon || []);
  const start = Date.now(), todo = data.items.filter((x) => x.tf && x.rf && x.m === undefined);
  const save = () => { data.lexNon = [...no].slice(-600); writeFileSync(FILE, JSON.stringify(data)); };
  let done = 0, failed = 0;
  for (const x of todo) {
    if (Date.now() - start > BUDGET_MS || failed >= 5) break;
    const text = x.tf + ". " + x.rf, ft = fold(text);
    try {
      const words = [...new Set(((await findWords(text)).mots || []).map((w) => String(w).replace(/^[\s«"'(]+|[\s»"').,;:]+$/g, "")))]
        .filter((w) => w.length >= 4 && w.split(/\s+/).length <= 4 && ft.includes(fold(w)) && !LEX.find(w, "fr").length && !/^[A-Z][a-z]+[A-Z]|\d/.test(w));
      const keys = words.filter((w) => lex[fold(w)]).map(fold), ask2 = words.filter((w) => !lex[fold(w)] && !no.has(fold(w)));
      if (ask2.length) {
        const defs = await wikipedia(ask2); await sleep(PAUSE_MS);
        for (const w of ask2) {
          const k = fold(w), d = defs[w];
          if (!d) { no.add(k); continue; }
          const ok = await rightMeaning(text, w, d.d);
          console.log((ok.meme_sens && ok.scientifique ? "+ " : "– ") + w + " → " + d.t + " : " + d.d.slice(0, 110));
          if (!ok.meme_sens || !ok.scientifique) { if (!ok.scientifique) no.add(k); continue; }
          lex[k] = { n: cap(w), f: [w], d: d.d, u: "https://fr.wikipedia.org/wiki/" + encodeURIComponent(d.t.replace(/ /g, "_")) };
          keys.push(k);
        }
      }
      x.m = [...new Set(keys)];
      done++;
    } catch (e) {
      console.log("Échec pour « " + x.tf.slice(0, 60) + " » : " + (e.message || e));
      if (e instanceof Limited) break; // try again at the next run
      failed++;
    }
    if (done % 10 === 0) save();
  }
  save();
  console.log(`${done} article(s) relus en ${Math.round((Date.now() - start) / 1000)} s, ${Object.keys(lex).length} mot(s) ajoutés au lexique, ${todo.length - done} article(s) en attente.`);
}
if (process.argv[1]?.endsWith("mots.mjs")) main().catch((e) => { console.error(e); process.exit(1); });
