// Sorts articles into the categories of veille-regles.js.
// 1) AI: GitHub Models (free for Actions, GITHUB_TOKEN with "models: read"), 20 articles per request.
// 2) Fallback: keywords, marked cm: "mots" so the AI tries again at the next run.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const VR = require("../veille-regles.js");
const IDS = VR.CATS.map((c) => c.id);

// ---- keywords (fallback) : the first domain that matches wins; "modeles" only if no domain ----
const RULES = [
  ["sante", /\b(clinic\w*|patients?|medic\w*|health\w*|disease\w*|diagnos\w*|cancer\w*|tumou?rs?|radiolog\w*|hospital\w*|surg\w*|cardi\w*|mri|x-rays?|patholog\w*|therap\w*|retin\w*|psychiatr\w*|mental health)\b/i],
  ["robotique", /\b(robot\w*|drones?|uavs?|self-driving|autonomous (vehicles?|driving)|manipulators?|locomotion|embodied|humanoids?|exoskeleton\w*)\b/i],
  ["cyber", /\b(cyber\w*|security|malware|intrusion|adversarial|jailbreak\w*|privacy|backdoors?|poisoning|phishing|fraud|unlearning|watermark\w*|deepfakes?|explainab\w*|interpretab\w*|robustness|ai safety|alignment)\b/i],
  ["sciences", /\b(proteins?|molecul\w*|chemi\w*|materials? (science|discovery)|physics|quantum|climate|weather|earth system|oceans?|genom\w*|genes?|single-cell|biolog\w*|neuroscien\w*|astro\w*|galax\w*|particles?|accelerators?|drug discovery|crystal\w*|cataly\w*|ecolog\w*|species|plasma|turbulen\w*|seismic|fusion)\b/i],
  ["industrie", /\b(industr\w*|manufactur\w*|energy|power (grid|system)s?|smart grid|financ\w*|stock|supply chain|logistic\w*|agricultur\w*|crops?|traffic|transportation|retail|predictive maintenance|batter(y|ies)|business|enterprise|economic\w*)\b/i],
  ["societe", /\b(fairness|bias(es)?|ethic\w*|regulat\w*|polic(y|ies)|legal|laws?|societ\w*|education\w*|students?|teach\w*|labou?r market|workers?|employment|misinformation|disinformation|governance|democra\w*|human-ai|public trust)\b/i],
  ["modeles", /\b(language models?|llms?|transformers?|diffusion models?|neural networks?|deep learning|reinforcement learning|graph neural|generative|foundation models?|benchmarks?|architectures?|attention|self-supervised|federated|bayesian|kernels?|clustering|few-shot|representation learning|algorithms?|gradient|pruning|quantization|agents?|reasoning|machine learning)\b/i],
];
export function keywordCategories(item) {
  const text = item.t + " " + item.r;
  const hits = RULES.filter(([, re]) => re.test(text)).map(([id]) => id);
  const domains = hits.filter((h) => h !== "modeles");
  if (domains.length) return domains.slice(0, 2);
  return hits.length ? ["modeles"] : ["autres"];
}

// ---- AI ----
const ENDPOINT = "https://models.github.ai/inference/chat/completions";
const MODELS = ["openai/gpt-4.1-mini", "openai/gpt-4o-mini"];
const SYSTEM = `You sort scientific journal articles about artificial intelligence into categories.
Categories (use these ids):
- sciences: AI used to make discoveries in natural sciences (biology, chemistry, physics, climate, earth, materials, astronomy, neuroscience).
- modeles: the main contribution is AI itself: new models, architectures, training methods, language models, reinforcement learning, efficiency, agents, theory, benchmarks of AI methods.
- sante: medicine and health (diagnosis, medical imaging, clinical trials, hospitals, mental health).
- robotique: robots, drones, autonomous vehicles, embodied AI.
- cyber: cybersecurity, attacks and defences, privacy, robustness, explainability, AI safety and trustworthiness.
- industrie: industry and economy (energy, finance, logistics, agriculture, transport, manufacturing, business).
- societe: society, ethics, law and regulation, education, work, misinformation, governance.
- autres: none of the above.
Rules: an article that APPLIES AI to a field goes to that field (an AI that detects cancer is "sante", not "modeles"). Use "modeles" only when the article is about AI methods themselves.
Give 1 category, or 2 when the article clearly belongs to two (main one first).
Answer only with JSON: {"results":[{"id":"<article id>","c":["<main>","<optional second>"]}]}`;

async function ask(model, token, batch) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      model, temperature: 0, response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: JSON.stringify(batch.map((x) => ({ id: x.id, journal: x.journal, title: x.t, summary: x.r.slice(0, 300) }))) },
      ],
    }),
    signal: AbortSignal.timeout(90000),
  });
  const text = await res.text();
  if (!res.ok) { const e = new Error("HTTP " + res.status + " " + text.slice(0, 160)); e.status = res.status; throw e; }
  let content;
  try { content = JSON.parse(text).choices[0].message.content; }
  catch { throw new Error("réponse inattendue (" + res.status + ", " + res.headers.get("content-type") + ", " + res.url + ") : " + text.slice(0, 200).replace(/\s+/g, " ")); }
  const out = JSON.parse(content.replace(/^```(json)?|```$/g, "").trim());
  const map = {};
  for (const r of out.results || []) {
    const c = (Array.isArray(r.c) ? r.c : [r.c]).filter((x) => IDS.includes(x)).slice(0, 2);
    if (r.id && c.length) map[r.id] = [...new Set(c)];
  }
  return map;
}

/** Puts categories on the items that have none or only keyword ones. Returns the number sorted by AI. */
export async function categorize(items, sources, { token = process.env.GITHUB_TOKEN, max = 160, batchSize = 20, log = console.log } = {}) {
  const journal = Object.fromEntries(sources.map((s) => [s.id, s.nom]));
  for (const x of items) if (!x.c) { x.c = keywordCategories(x); x.cm = "mots"; }
  const todo = items.filter((x) => x.cm !== "ia").slice(0, max);
  if (!token) { log(`Tri : pas d'accès à l'IA (GITHUB_TOKEN absent), ${todo.length} article(s) triés par mots-clés.`); return 0; }
  let done = 0, model = MODELS[0];
  for (let i = 0; i < todo.length; i += batchSize) {
    const batch = todo.slice(i, i + batchSize).map((x) => ({ ...x, journal: journal[x.s] || "" }));
    let map = null;
    for (const m of [model, ...MODELS.filter((x) => x !== model)]) {
      try { map = await ask(m, token, batch); model = m; break; }
      catch (e) {
        log(`Tri par IA (${m}) : échec ${e.message}`);
        if (e.status === 429) { log("Limite de l'IA atteinte pour aujourd'hui : le reste sera trié au prochain passage."); return done; }
      }
    }
    if (!map) break;
    for (const x of todo.slice(i, i + batchSize)) if (map[x.id]) { x.c = map[x.id]; x.cm = "ia"; done++; }
  }
  log(`Tri par IA : ${done} article(s) classés (${model}), ${items.filter((x) => x.cm !== "ia").length} encore triés par mots-clés.`);
  return done;
}
