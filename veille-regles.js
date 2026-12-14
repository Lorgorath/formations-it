// Notification rules shared by the app page, its service worker and the GitHub robot (scripts/push.mjs).
// Plain script: defines VR (window / service worker) and module.exports (Node).
var VR = (function () {
  var DEFAULTS = { off: [], kw: "", only: false, freq: "quotidien", heure: "08:00", jour: 1, calme: true, de: "22:00", a: "07:00", tz: "Europe/Paris" };
  var fold = function (s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); };
  function prefs(p) { var o = {}, k; for (k in DEFAULTS) o[k] = DEFAULTS[k]; for (k in p || {}) if (p[k] !== undefined) o[k] = p[k]; return o; }
  function keywords(p) { return String(p.kw || "").split(/[,;\n]/).map(function (w) { return fold(w).trim(); }).filter(Boolean); }
  // Does an article interest this person?
  function match(item, p) {
    if ((p.off || []).indexOf(item.s) >= 0) return false;
    var ks = keywords(p);
    if (!p.only || !ks.length) return true;
    var text = " " + fold(item.t + " " + item.r).replace(/[^a-z0-9]+/g, " ") + " ";
    return ks.some(function (k) { return text.indexOf(" " + k.replace(/[^a-z0-9]+/g, " ").trim()) >= 0; });
  }
  // Local time in the person's time zone: { day: "2026-12-14", min: minutes since midnight, wd: 0 = Sunday }.
  function clock(now, tz) {
    var f = new Intl.DateTimeFormat("en-CA", { timeZone: tz || "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false });
    var parts = {}; f.formatToParts(now).forEach(function (x) { parts[x.type] = x.value; });
    var wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
    return { day: parts.year + "-" + parts.month + "-" + parts.day, min: (+parts.hour % 24) * 60 + +parts.minute, wd: wd };
  }
  var hm = function (s) { var m = String(s || "0:0").split(":"); return (+m[0] || 0) * 60 + (+m[1] || 0); };
  function quiet(p, c) {
    if (!p.calme) return false;
    var de = hm(p.de), a = hm(p.a);
    return de <= a ? c.min >= de && c.min < a : c.min >= de || c.min < a;
  }
  // Is it time to send? last = { day, at } of the previous notification.
  function due(p, now, last) {
    last = last || {};
    var c = clock(now, p.tz);
    if (p.freq === "jamais" || quiet(p, c)) return false;
    if (p.freq === "chaque") return !last.at || now - new Date(last.at) >= 3 * 3600e3;
    if (last.day === c.day || c.min < hm(p.heure)) return false;
    return p.freq === "hebdo" ? c.wd === +p.jour : true;
  }
  // Articles to announce: matching, not announced yet, recent enough.
  function pick(items, p, sentIds, now) {
    var since = new Date(now - (p.freq === "hebdo" ? 8 : 3) * 864e5).toISOString().slice(0, 10);
    var sent = {}; (sentIds || []).forEach(function (id) { sent[id] = 1; });
    return items.filter(function (x) { return !sent[x.id] && x.vu >= since && match(x, p); });
  }
  function message(list, sources) {
    var name = function (id) { for (var i = 0; i < (sources || []).length; i++) if (sources[i].id === id) return sources[i].nom; return ""; };
    var n = list.length;
    return {
      title: n === 1 ? "Veille IA : 1 nouvel article" : "Veille IA : " + n + " nouveaux articles",
      body: list.slice(0, 3).map(function (x) { return "• " + x.t + (name(x.s) ? " (" + name(x.s) + ")" : ""); }).join("\n") + (n > 3 ? "\n… et " + (n - 3) + " autre" + (n > 4 ? "s" : "") : ""),
      url: "./#actus",
      n: n,
    };
  }
  return { DEFAULTS: DEFAULTS, prefs: prefs, match: match, keywords: keywords, clock: clock, quiet: quiet, due: due, pick: pick, message: message, fold: fold };
})();
if (typeof module !== "undefined") module.exports = VR;
