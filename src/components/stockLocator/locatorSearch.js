// ─── STOCK LOCATOR — SEARCH ───────────────────────────────────────────────────
// Pure. Codes go through the Store Assistant's own lookup; names through the
// app's shared matcher (utils/productSearch.js), then ranked by relevance.
import { numberRank, nameMatchesQuery, codeMatchesQuery } from "../../utils/productSearch";
import { indexCodesFor } from "../../utils/eanBarcode.js";
import { assistantCodeHits } from "../assistant/assistantCodeLookup";

const squash = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const words = (s) => String(s ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// Bounded Levenshtein: returns max+1 as soon as the distance must exceed max.
function within(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

function bigrams(s) {
  const m = new Map();
  for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); }
  return m;
}
function dice(qa, qLen, b) {
  if (qLen < 1 || b.length < 2) return 0;
  const bb = bigrams(b);
  let hit = 0;
  for (const [g, n] of qa) hit += Math.min(n, bb.get(g) || 0);
  const tot = Math.max(0, qLen - 1) + (b.length - 1);
  return tot ? (2 * hit) / tot : 0;
}

const codeOf = (p) => {
  const out = [];
  for (const c of [p.barcode, p.sku]) if (c != null) out.push(String(c));
  if (p.printedBarcode != null) out.push(...indexCodesFor(String(p.printedBarcode)));
  if (p.barcodes && typeof p.barcodes === "object") for (const c of Object.values(p.barcodes)) if (c != null) out.push(String(c));
  return out;
};

export function locatorSearch(products, rawQuery, { limit = 30 } = {}) {
  const q = String(rawQuery ?? "").replace(/\s+/g, " ").trim();
  const NONE = { kind: "none", items: [], total: 0, exact: null };
  if (!q) return { kind: "empty", items: [], total: 0, exact: null };
  const eligible = (products || []).filter((p) => p && p.id && p.name && !p.deleted);

  // The Store Assistant's own lookup first (the same products, in the same
  // order, as its search box). Then the app's shared code matcher adds what the
  // assistant's does not cover: a manufacturer's printed barcode (perfume box
  // EAN, in every UPC/EAN spelling) and a code typed in the other case.
  const assistantHits = assistantCodeHits(eligible, q);
  const inAssistant = new Set(assistantHits.map((p) => p.id));
  const codeHits = /\d/.test(q)
    ? [...assistantHits, ...eligible.filter((p) => !inAssistant.has(p.id) && codeMatchesQuery(p, q))]
    : assistantHits;
  const ql = q.toLowerCase();
  let pick = codeHits.filter((p) => numberRank(p, q) === 2);
  if (!pick.length) pick = codeHits.filter((p) => codeOf(p).some((c) => c.toLowerCase() === ql));
  const exactCandidate = pick.length === 1 ? pick[0] : null;

  const sq = squash(q);
  const tokens = words(q);
  const scored = [];
  for (const p of eligible) {
    if (!nameMatchesQuery(p, q)) continue;
    const sn = squash(p.name);
    const nw = words(p.name);
    let score = sn.startsWith(sq) ? 4 : 0;
    for (const t of tokens) {
      if (nw.includes(t)) score += 3;
      else if (nw.some((w) => w.startsWith(t))) score += 2;
      else if (sn.includes(t)) score += 1;
    }
    score -= 0.001 * String(p.name).length;
    scored.push({ p, score });
  }
  scored.sort((a, b) => b.score - a.score || String(a.p.name).localeCompare(String(b.p.name)) || String(a.p.id).localeCompare(String(b.p.id)));

  const seen = new Set();
  const all = [];
  for (const p of [...codeHits, ...scored.map((s) => s.p)]) {
    if (seen.has(p.id)) continue;
    seen.add(p.id); all.push(p);
  }
  // A code opens its product straight away only when it can mean nothing else:
  // no product NAME matches it ("990" is a New Balance model as well as label
  // 00000990) and it is at least 4 characters (each digit of a longer code
  // typed one by one is somebody's short label number on the way). Otherwise
  // the code's product is simply listed first.
  const exact = exactCandidate && scored.length === 0 && q.replace(/\s/g, "").length >= 4 ? exactCandidate : null;
  if (all.length) {
    return { kind: codeHits.length ? "code" : "results", items: all.slice(0, limit), total: all.length, exact };
  }

  // Nothing matched: suggest the closest names.
  const qa = bigrams(sq);
  const sug = [];
  for (const p of eligible) {
    const sn = squash(p.name);
    let score = dice(qa, sq.length, sn);
    const nw = words(p.name);
    for (const t of tokens) {
      const max = t.length <= 4 ? 2 : 3;
      if (nw.some((w) => within(t, w, max))) score += 0.25;
    }
    if (score >= 0.25) sug.push({ p, score });
  }
  sug.sort((a, b) => b.score - a.score || String(a.p.name).localeCompare(String(b.p.name)) || String(a.p.id).localeCompare(String(b.p.id)));
  const items = sug.slice(0, 6).map((s) => s.p);
  return items.length ? { kind: "suggest", items, total: items.length, exact: null } : NONE;
}
