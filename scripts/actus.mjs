// Daily robot: reads the RSS/Atom feeds of scientific journals and writes actus.json.
// Run by .github/workflows/actus.yml. No dependencies (Node 20+).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { categorize } from "./categories.mjs";

// ia = journal devoted to AI (every article kept); otherwise only articles that talk about AI.
export const SOURCES = [
  { id: "nmi", nom: "Nature Machine Intelligence", editeur: "Springer Nature", site: "https://www.nature.com/natmachintell/", flux: "https://www.nature.com/natmachintell.rss", ia: true },
  { id: "nature-ml", nom: "Nature (machine learning)", editeur: "Springer Nature", site: "https://www.nature.com/subjects/machine-learning", flux: "https://www.nature.com/subjects/machine-learning.rss", ia: true },
  { id: "tpami", nom: "IEEE Trans. on Pattern Analysis and Machine Intelligence", editeur: "IEEE", site: "https://ieeexplore.ieee.org/xpl/RecentIssue.jsp?punumber=34", flux: "https://ieeexplore.ieee.org/rss/TOC34.XML", ia: true },
  { id: "jair", nom: "Journal of Artificial Intelligence Research", editeur: "AI Access Foundation", site: "https://jair.org/", flux: "https://jair.org/index.php/jair/gateway/plugin/WebFeedGatewayPlugin/rss2", ia: true },
  { id: "jmlr", nom: "Journal of Machine Learning Research", editeur: "JMLR", site: "https://jmlr.org/", flux: "https://jmlr.org/jmlr.xml", ia: true },
  { id: "mlj", nom: "Machine Learning", editeur: "Springer", site: "https://link.springer.com/journal/10994", flux: "https://link.springer.com/search.rss?facet-journal-id=10994", ia: true,
    // Springer refuses GitHub's servers: Crossref (open registry of scholarly articles) as a fallback.
    crossref: { issn: "1573-0565", lien: "https://link.springer.com/article/" } },
  { id: "frontiers-ai", nom: "Frontiers in Artificial Intelligence", editeur: "Frontiers", site: "https://www.frontiersin.org/journals/artificial-intelligence", flux: "https://www.frontiersin.org/journals/artificial-intelligence/rss", ia: true },
  { id: "science", nom: "Science", editeur: "AAAS", site: "https://www.science.org/journal/science", flux: "https://www.science.org/action/showFeed?type=etoc&feed=rss&jc=science", ia: false },
  { id: "scirobotics", nom: "Science Robotics", editeur: "AAAS", site: "https://www.science.org/journal/scirobotics", flux: "https://www.science.org/action/showFeed?type=etoc&feed=rss&jc=scirobotics", ia: false },
  { id: "pnas", nom: "PNAS", editeur: "National Academy of Sciences", site: "https://www.pnas.org/", flux: "https://www.pnas.org/action/showFeed?type=etoc&feed=rss&jc=pnas", ia: false },
  { id: "patterns", nom: "Patterns (Cell Press)", editeur: "Cell Press", site: "https://www.cell.com/patterns/home", flux: "https://www.cell.com/patterns/inpress.rss", ia: false },
  { id: "natcompsci", nom: "Nature Computational Science", editeur: "Springer Nature", site: "https://www.nature.com/natcomputsci/", flux: "https://www.nature.com/natcomputsci.rss", ia: false },
  { id: "npjdm", nom: "npj Digital Medicine", editeur: "Springer Nature", site: "https://www.nature.com/npjdigitalmed/", flux: "https://www.nature.com/npjdigitalmed.rss", ia: false },
  { id: "lancet-dh", nom: "The Lancet Digital Health", editeur: "Elsevier", site: "https://www.thelancet.com/journals/landig/home", flux: "https://www.thelancet.com/rssfeed/landig_current.xml", ia: false },
  { id: "csur", nom: "ACM Computing Surveys", editeur: "ACM", site: "https://dl.acm.org/journal/csur", flux: "https://dl.acm.org/action/showFeed?type=etoc&feed=rss&jc=csur", ia: false,
    // Since 21/12/2026 ACM answers robots with an anti-bot page: Crossref as a fallback.
    crossref: { issn: "1557-7341", lien: "https://dl.acm.org/doi/" } },
];

const AI = /\b(artificial intelligence|machine[- ]learning|deep[- ]learning|neural networks?|language models?|LLMs?|generative|transformers?|reinforcement learning|computer vision|natural language|chatbots?|foundation models?|large models?|autonomous agents?|robot learning)\b|\bAI\b/i;
const KEEP_DAYS = 45, MAX_ITEMS = 450, FIRST_RUN_PER_SOURCE = 10, PER_RUN_PER_SOURCE = 25;

const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/<[^>]+>/g, " ")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
  .replace(/<\/?[a-z][^>]*>/gi, " ")
  .replace(/\s+/g, " ").trim();
const tag = (xml, names) => {
  for (const n of names) {
    const m = xml.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, "i"));
    if (m && decode(m[1])) return decode(m[1]);
  }
  return "";
};
const link = (xml) => {
  const atom = xml.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i) || xml.match(/<link\b[^>]*href=["']([^"']+)["']/i);
  const rss = tag(xml, ["link"]);
  return (rss && /^https?:/.test(rss) ? rss : atom ? atom[1] : tag(xml, ["guid", "id"])).replace(/&amp;/g, "&").trim();
};
const day = (s) => { const d = new Date(s); return isNaN(d) || d.getFullYear() < 2000 ? "" : d.toISOString().slice(0, 10); };
const cut = (s, n) => (s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "…" : s);

// Drops the "Journal, Published online: …; doi:…" / "Volume 59, Issue 2, Page 1-38" boilerplate.
export function cleanSummary(r) {
  let s = r
    .replace(/^.{0,80}?Published online:[^;]*;\s*doi:\S+\s*/i, "")
    .replace(/^.{0,120}?Volume \d+,( Issue \d+,)?( Page [\d-]+,)?\s*[A-Za-z]+ \d{4}\.?\s*/i, "")
    .replace(/^(Abstract|Summary|Significance|Introduction|Background|Objective)\s*:?\s*/i, "")
    .trim();
  return s === "null" ? "" : s;
}

function parse(xml) {
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  return blocks.map((b) => ({
    t: tag(b, ["title"]),
    r: tag(b, ["description", "summary", "content:encoded", "content", "dc:description"]),
    u: link(b),
    d: day(tag(b, ["dc:date", "pubDate", "prism:publicationDate", "published", "updated"])),
  })).filter((x) => x.t && /^https?:\/\//.test(x.u));
}

// curl rather than fetch(): some publishers (Springer) answer Node's fetch with an HTML page.
function fetchFeed(src) {
  return new Promise((resolve, reject) => {
    execFile("curl", ["-sSL", "--compressed", "-m", "30", "-A", "Mozilla/5.0 (compatible; FormationsIT-veille/1.0; +https://lorgorath.github.io/formations-it/)",
      "-H", "Accept: application/rss+xml, application/atom+xml, application/xml, text/xml", "-w", "\n%{http_code}", src.flux],
      { maxBuffer: 30 * 1024 * 1024 }, (err, out) => {
        if (err) return reject(new Error(String(err.message).split("\n")[0]));
        const i = out.lastIndexOf("\n"), code = out.slice(i + 1).trim();
        if (code !== "200") return reject(new Error("HTTP " + code));
        const items = parse(out.slice(0, i));
        if (!items.length && !/<(rss|feed|rdf)/i.test(out.slice(0, 2000))) return reject(new Error("pas un flux (page HTML)"));
        resolve(items);
      });
  });
}

// Fallback: latest articles of a journal from the Crossref API (title, DOI, date, abstract when given).
function fetchCrossref(src) {
  const url = "https://api.crossref.org/journals/" + src.crossref.issn + "/works?sort=published&order=desc&rows=25&select=title,DOI,abstract,published,created";
  return new Promise((resolve, reject) => {
    execFile("curl", ["-sSL", "-m", "30", "-A", "FormationsIT-veille/1.0 (+https://lorgorath.github.io/formations-it/)", url], { maxBuffer: 30 * 1024 * 1024 }, (err, out) => {
      if (err) return reject(new Error("Crossref : " + String(err.message).split("\n")[0]));
      try {
        const items = JSON.parse(out).message.items.map((x) => {
          const p = (x.published && x.published["date-parts"] && x.published["date-parts"][0]) || [];
          const d = p.length === 3 ? p.map((n, i) => (i ? String(n).padStart(2, "0") : n)).join("-") : (x.created && x.created["date-time"] || "").slice(0, 10);
          return { t: decode((x.title || [""])[0]), r: decode(x.abstract || ""), u: src.crossref.lien + x.DOI, d };
        }).filter((x) => x.t);
        resolve(items);
      } catch (e) { reject(new Error("Crossref : réponse illisible")); }
    });
  });
}

export async function run({ file = "actus.json", force = false, now = new Date() } = {}) {
  const old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { items: [] };
  // Once a day, from 6 a.m. Paris time (the workflow runs every hour).
  const paris = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false }).format(d);
  const [nowDay, nowHour] = paris(now).split(", ");
  if (!force && old.maj && (paris(new Date(old.maj)).split(", ")[0] === nowDay || +nowHour % 24 < 6)) {
    console.log("Déjà lu aujourd'hui (", old.maj, ") ou trop tôt : pas de nouvelle lecture des revues.");
    // Still finish sorting the articles the AI has not classified yet (limit reached, AI unavailable…).
    if (!old.items.some((x) => x.cm !== "ia")) return false;
    const n = await categorize(old.items, old.sources || SOURCES);
    if (!n && old.items.every((x) => x.c)) return false;
    writeFileSync(file, JSON.stringify(old));
    return true;
  }
  const today = now.toISOString().slice(0, 10);
  const known = new Map(old.items.map((x) => [x.id, x]));
  const etat = {};
  let added = 0;
  for (const src of SOURCES) {
    try {
      let list, via = "";
      try { list = await fetchFeed(src); }
      catch (e) { if (!src.crossref) throw e; list = await fetchCrossref(src); via = " (via Crossref, flux refusé : " + e.message + ")"; }
      const found = list.length;
      if (!src.ia) list = list.filter((x) => AI.test(x.t + " " + x.r));
      const firstTime = !old.items.some((x) => x.s === src.id);
      let n = 0;
      for (const x of list) {
        const id = createHash("sha1").update(x.u).digest("hex").slice(0, 12);
        if (known.has(id)) continue;
        if (n >= (firstTime ? FIRST_RUN_PER_SOURCE : PER_RUN_PER_SOURCE)) break;
        const full = cleanSummary(x.r), short = cut(full, 340);
        // rx: longer abstract kept only until scripts/resumes.mjs has written the French summary from it.
        known.set(id, { id, s: src.id, t: cut(x.t, 260), r: short, ...(full.length > short.length ? { rx: cut(full, 1500) } : {}), u: x.u, d: x.d || today, vu: today });
        n++;
      }
      added += n;
      etat[src.id] = { ok: true, lus: found, surIA: list.length, nouveaux: n, ...(via ? { via: "crossref" } : {}) };
      console.log(`${src.nom} : ${found} dans le flux, ${list.length} sur l'IA, ${n} nouveaux${via}`);
    } catch (e) {
      etat[src.id] = { ok: false, erreur: String(e.message || e) };
      console.log(`${src.nom} : ÉCHEC ${e.message || e}`);
    }
  }
  const limit = new Date(now - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  const items = [...known.values()].filter((x) => x.vu >= limit)
    .sort((a, b) => (b.vu + b.d).localeCompare(a.vu + a.d)).slice(0, MAX_ITEMS);
  await categorize(items, SOURCES);
  // Words added by scripts/mots.mjs: kept while an article uses them.
  const used = new Set(items.flatMap((x) => x.m || []));
  const lex = Object.fromEntries(Object.entries(old.lex || {}).filter(([k]) => used.has(k)));
  const out = { maj: now.toISOString(), lex, lexNon: old.lexNon || [], sources: SOURCES.map(({ flux, crossref, ...s }) => ({ ...s, ...(etat[s.id] || {}) })), items };
  writeFileSync(file, JSON.stringify(out));
  console.log(`${added} nouveaux articles, ${items.length} gardés.`);
  return true;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("actus.mjs")) {
  run({ force: process.env.FORCER === "true" }).catch((e) => { console.error(e); process.exit(1); });
}
