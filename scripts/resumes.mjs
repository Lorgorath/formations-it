// French title and short French summary for each article, written by a small AI model running in the robot
// (Gemma 3 4B through Ollama, free, no key). Each article is done once; the newest first, within a time budget,
// so the backlog is caught up over several runs.
// node scripts/resumes.mjs            → summarise (Ollama must be running on 127.0.0.1:11434)
// node scripts/resumes.mjs --compter  → print how many articles are waiting (and write a_faire=N for GitHub Actions)
import { readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";

const FILE = "actus.json";
const MODEL = process.env.RESUME_MODELE || "gemma3:4b";
const BUDGET_MS = (+process.env.RESUME_MINUTES || 15) * 60e3;
const MAX_TRIES = 3;
const SCHEMA = { type: "object", properties: { titre: { type: "string" }, resume: { type: "string" } }, required: ["titre", "resume"] };
const SYSTEM = "Tu es un journaliste scientifique francophone. On te donne le titre et le résumé d'un article scientifique en anglais. "
  + "Réponds en JSON avec : titre = le titre traduit en français naturel (garde les sigles, les noms de modèles et les noms propres) ; "
  + "resume = 2 phrases simples en français (45 mots au plus) qui disent ce que l'article étudie et ce qu'il apporte, pour un lecteur non spécialiste. "
  + "Traduis fidèlement : « findings » = résultats ou observations, « model » = modèle. N'invente rien qui n'est pas dans le texte. "
  + "Si le résumé anglais est vide, resume = \"\".";

const waiting = (items) => items.filter((x) => x.tf === undefined && (x.rfe || 0) < MAX_TRIES);
const clean = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

async function summarise(x) {
  const res = await fetch("http://127.0.0.1:11434/api/chat", {
    method: "POST",
    signal: AbortSignal.timeout(120e3),
    body: JSON.stringify({
      model: MODEL, stream: false, format: SCHEMA, think: false, keep_alive: "10m",
      options: { temperature: 0.2, num_ctx: 2048 },
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: "Titre : " + x.t + "\nRésumé : " + (x.rx || x.r || "(vide)") }],
    }),
  });
  if (!res.ok) throw new Error("Ollama HTTP " + res.status);
  const j = JSON.parse((await res.json()).message.content);
  const tf = clean(j.titre, 300), rf = clean(j.resume, 420);
  if (!tf) throw new Error("titre vide");
  return { tf, rf: x.r || x.rx ? rf : "" };
}

async function main() {
  if (!existsSync(FILE)) return;
  const data = JSON.parse(readFileSync(FILE, "utf8"));
  const todo = waiting(data.items);
  if (process.argv.includes("--compter")) {
    const words = data.items.filter((x) => x.tf && x.rf && x.m === undefined).length; // scripts/mots.mjs
    console.log(todo.length + " article(s) à résumer en français, " + words + " dont les mots sont à expliquer");
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "a_faire=" + (todo.length + words) + "\n");
    return;
  }
  const start = Date.now(), save = () => writeFileSync(FILE, JSON.stringify(data));
  let done = 0, failed = 0;
  for (const x of todo) {
    if (Date.now() - start > BUDGET_MS) break;
    try {
      Object.assign(x, await summarise(x));
      delete x.rx; delete x.rfe;
      done++;
    } catch (e) {
      x.rfe = (x.rfe || 0) + 1;
      failed++;
      console.log("Échec pour « " + x.t.slice(0, 60) + " » : " + (e.message || e));
    }
    if ((done + failed) % 10 === 0) save();
  }
  save();
  console.log(`${done} résumé(s) en français écrit(s) en ${Math.round((Date.now() - start) / 1000)} s, ${failed} échec(s), ${waiting(data.items).length} encore en attente.`);
}
main().catch((e) => { console.error(e); process.exit(1); });
