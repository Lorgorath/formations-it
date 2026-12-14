// Sorts articles into the categories of veille-regles.js.
// 1) AI: a small text-understanding model (bge-small-en-v1.5, ≈ 33 MB, runs inside the robot, no key) compares the
//    meaning of each article with example sentences of each category; keywords confirm or rule out a domain.
// 2) Fallback if the model cannot be loaded: keywords alone, marked cm: "mots" so the AI tries again next run.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const VR = require("../veille-regles.js");
const IDS = VR.CATS.map((c) => c.id);

// ---- keywords (fallback) : the first domain that matches wins; "modeles" only if no domain ----
const RULES = [
  ["sante", /\b(clinic\w*|patients?|medic\w*|health\w*|disease\w*|diagnos\w*|cancer\w*|tumou?rs?|radiolog\w*|hospital\w*|surg\w*|cardi\w*|mri|x-rays?|patholog\w*|therap\w*|retin\w*|psychiatr\w*|mental health)\b/i],
  ["robotique", /\b(robot\w*|drones?|uavs?|self-driving|autonomous (vehicles?|driving)|manipulators?|locomotion|embodied|humanoids?|exoskeleton\w*)\b/i],
  ["cyber", /\b(cyber\w*|security|malware|intrusion|adversarial|jailbreak\w*|privacy|backdoors?|poisoning|phishing|fraud|unlearning|watermark\w*|deepfakes?|explainab\w*|interpretab\w*|robustness|ai safety|alignment)\b/i],
  ["sciences", /\b(proteins?|molecul\w*|chemi\w*|materials? (science|discovery)|physics|quantum|climate|weather|earth system|oceans?|genom\w*|genes?|single-cell|biolog\w*|neuroscien\w*|astro\w*|galax\w*|particles?|accelerators?|drug discovery|crystal\w*|cataly\w*|ecolog\w*|species|plasma|turbulen\w*|seismic|nuclear fusion|tokamak)\b/i],
  ["industrie", /\b(industr\w*|manufactur\w*|energy|power (grid|system)s?|smart grid|financ\w*|credit|banks?|banking|insurance|stock market|supply chain|logistic\w*|agricultur\w*|crops?|traffic|transportation|retail|predictive maintenance|batter(y|ies)|business|enterprise|economic\w*)\b/i],
  ["societe", /\b(fairness|bias(es)?|ethic\w*|regulat\w*|polic(y|ies)|legal|laws?|societ\w*|education\w*|students?|teach\w*|labou?r market|workers?|employment|misinformation|disinformation|governance|democra\w*|human-ai|public trust)\b/i],
  ["modeles", /\b(language models?|llms?|transformers?|diffusion models?|neural networks?|deep learning|reinforcement learning|graph neural|generative|foundation models?|benchmarks?|architectures?|attention|self-supervised|federated|bayesian|kernels?|clustering|few-shot|representation learning|algorithms?|gradient|pruning|quantization|agents?|reasoning|machine learning)\b/i],
];
function keywordHits(item) {
  const text = item.t + " " + item.r;
  return RULES.filter(([, re]) => re.test(text)).map(([id]) => id);
}
export function keywordCategories(item) {
  const text = item.t + " " + item.r;
  const hits = RULES.filter(([, re]) => re.test(text)).map(([id]) => id);
  const domains = hits.filter((h) => h !== "modeles");
  if (domains.length) return domains.slice(0, 2);
  return hits.length ? ["modeles"] : ["autres"];
}

// ---- AI ----
const MODEL = "Xenova/bge-small-en-v1.5";
// Example sentences describing each category (English, like the articles).
const PROTOTYPES = {
  sciences: ["Machine learning accelerates discovery in physics, chemistry and materials science", "Deep learning predicts protein structure and molecular properties", "AI models for climate, weather forecasting and earth system science", "Neural networks analyse genomics, single-cell biology and neuroscience data", "AI helps astronomers and particle physicists analyse experiments"],
  modeles: ["A new neural network architecture improves training efficiency of large language models", "We propose a reinforcement learning algorithm with theoretical convergence guarantees", "Benchmarking and evaluating the reasoning abilities of large language models and AI agents", "Self-supervised representation learning, optimization and generalization of deep networks", "Efficient inference, pruning and quantization of transformer models"],
  sante: ["Deep learning for medical image diagnosis in radiology and pathology", "Clinical deployment of AI models in hospitals to predict patient outcomes", "Artificial intelligence for cancer detection and treatment", "Machine learning on electronic health records and mental health"],
  robotique: ["Robots learn manipulation and locomotion skills with reinforcement learning", "Autonomous vehicles, drones and self-driving navigation", "Embodied AI and humanoid robots interacting with the physical world"],
  cyber: ["Detecting malware, intrusions and cyber attacks with machine learning", "Adversarial attacks, jailbreaks and robustness of neural networks", "Privacy-preserving machine learning, federated learning and machine unlearning", "Explainability, interpretability and safety of AI systems", "Fraud detection and deepfake detection"],
  industrie: ["Machine learning for energy systems, power grids and batteries", "AI for finance, stock prediction and business decisions", "Predictive maintenance and optimization in manufacturing and supply chains", "AI applications in agriculture, transportation and logistics"],
  societe: ["Ethical and societal impacts of artificial intelligence, fairness and bias", "Regulation, law and governance of AI systems", "AI in education, students and teaching", "Effects of AI on work, employment and misinformation, human trust in AI"],
};

const DOMAINS = ["sante", "robotique", "cyber", "sciences", "industrie", "societe"];
const NEED_WORDS = ["industrie", "robotique", "sante"]; // too vague by meaning alone: needs at least one keyword
const BOOST = 0.03, CLOSE = 0.035, SECOND = 0.015, THEORY = 0.03, MIN_SCORE = 0.5;

/** Chooses 1 or 2 categories from similarity scores {cat: score} and keyword hits. Exported for tests. */
export function decide(scores, hits) {
  const adj = Object.entries(scores).map(([c, v]) => [c, v + (hits.includes(c) ? BOOST : 0)])
    .filter(([c]) => !NEED_WORDS.includes(c) || hits.includes(c))
    .sort((a, b) => b[1] - a[1]);
  if (!adj.length || adj[0][1] < MIN_SCORE) return ["autres"];
  let [first, second] = adj;
  // An article that APPLIES AI to a field goes to that field.
  if (first[0] === "modeles") {
    const dom = adj.find(([c]) => DOMAINS.includes(c) && hits.includes(c));
    if (dom && dom[1] >= first[1] - CLOSE) { second = first; first = dom; }
  }
  // A domain chosen by meaning alone, with no word of that domain, loses to "modeles" when close (theory papers).
  const mod = adj.find(([c]) => c === "modeles");
  if (DOMAINS.includes(first[0]) && !hits.includes(first[0]) && mod && mod[1] >= first[1] - THEORY) { second = first; first = mod; }
  const out = [first[0]];
  if (second && second[0] !== first[0] && second[1] >= first[1] - SECOND) out.push(second[0]);
  return out;
}

let embedder = null, protoVecs = null;
async function load() {
  if (embedder) return;
  const { pipeline, env } = await import("@huggingface/transformers");
  if (process.env.DOSSIER_MODELE) env.cacheDir = process.env.DOSSIER_MODELE; // kept by actions/cache
  embedder = await pipeline("feature-extraction", MODEL, { dtype: "q8" });
  protoVecs = {};
  for (const [c, list] of Object.entries(PROTOTYPES)) protoVecs[c] = await vectors(list);
}
async function vectors(texts) { return (await embedder(texts, { pooling: "mean", normalize: true })).tolist(); }
const dot = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0);

/** Puts categories on the items that have none or only keyword ones. Returns the number sorted by AI. */
export async function categorize(items, sources, { max = 2000, log = console.log } = {}) {
  for (const x of items) if (!x.c) { x.c = keywordCategories(x); x.cm = "mots"; }
  const todo = items.filter((x) => x.cm !== "ia").slice(0, max);
  if (!todo.length) return 0;
  const t0 = Date.now();
  try { await load(); }
  catch (e) { log("Tri par IA impossible (" + (e.message || e) + ") : " + todo.length + " article(s) triés par mots-clés."); return 0; }
  for (let i = 0; i < todo.length; i += 16) {
    const batch = todo.slice(i, i + 16);
    const V = await vectors(batch.map((x) => x.t + ". " + x.r.slice(0, 300)));
    V.forEach((v, j) => {
      const scores = Object.fromEntries(Object.entries(protoVecs).map(([c, P]) => [c, Math.max(...P.map((p) => dot(v, p)))]));
      batch[j].c = decide(scores, keywordHits(batch[j]));
      batch[j].cm = "ia";
    });
  }
  log("Tri par IA : " + todo.length + " article(s) classés en " + ((Date.now() - t0) / 1000).toFixed(1) + " s (" + MODEL + ").");
  return todo.length;
}
