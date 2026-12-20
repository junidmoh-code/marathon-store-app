// ─── THE ASSISTANT VIEW'S SEARCH — ONE IMPLEMENTATION ────────────────────────
// Moved out of App.jsx's AssistantView unchanged (S129, 20 Dec 2026) so the Display Registration card runs the SAME
// matching and ranking instead of a copy: Fuse fuzzy name/category + exact/3-digit code hits first (the label number
// on a posted photo first of all) + brand-name queries + the 1-character fallback. Pure; no reads; works on the
// products already in memory. The assistant's results must stay byte-identical: assistantSearch.test.js pins them
// against the original inline code.
import Fuse from "fuse.js";
import { assistantCodeHits } from "./assistantCodeLookup";
import { buildBrandIndex, matchBrandQuery, brandResults } from "./brandSearch";

// Tuned to surface close matches ("avryn"/"avrn"/"avryen" → "Adidas Avryn") without going so loose it returns
// everything: threshold 0.4 = moderate fuzziness, ignoreLocation = match anywhere, minMatchCharLength 2 (1-char
// queries are handled below).
export const makeAssistantFuse = (base) => new Fuse(base, {
  keys: [{ name: "name", weight: 0.85 }, { name: "category", weight: 0.15 }],
  threshold: 0.4,
  ignoreLocation: true,
  minMatchCharLength: 2,
});

/** The results for a NON-EMPTY, trimmed query over `base`, in the assistant's order.
 *  `fuse` and `brandIndex` are the memoised makeAssistantFuse(base) / buildBrandIndex(base). */
function primarySearch({ base, fuse, brandIndex }, q) {
  const codeHits = assistantCodeHits(base, q);
  const merge = (rest) => {
    if (!codeHits.length) return rest;
    const seen = new Set(codeHits.map(p => p.id));
    return [...codeHits, ...rest.filter(p => !seen.has(p.id))];
  };
  // BRAND — a query that starts with a brand name ("nike", "new balance 550") narrows to that brand; whatever follows
  // the brand searches within it.
  const bq = matchBrandQuery(brandIndex, q);
  if (bq) {
    const pool = brandResults(base, bq.key);
    if (!bq.rest) return merge(pool);
    const inPool = new Set(pool.map(p => p.id));
    if (bq.rest.length < 2)
      return merge(pool.filter(p => p.name.toLowerCase().includes(bq.rest)));
    return merge(fuse.search(bq.rest).map(r => r.item).filter(p => inPool.has(p.id)));
  }
  // 1-char queries: Fuse's minMatchCharLength would return nothing, so fall back to a plain case-insensitive substring
  // match for the first letter.
  if (q.length < 2) {
    const lc = q.toLowerCase();
    return merge(base.filter(p =>
      p.name.toLowerCase().includes(lc) || (p.category || "").toLowerCase().includes(lc)));
  }
  return merge(fuse.search(q).map(r => r.item));
}

// ─── S129 PART 2: THE SEARCH KNOWS THE MISTAKE ───────────────────────────────
// Fuse already forgives longer words ("ari force" / "airforce" / "air frce" / "sambrose" all match). What it misses is a
// SWAPPED-LETTER typo in a short word ("dnuk", "nkie"): too few characters for its 0.4 threshold. This runs ONLY when
// the original search found nothing, so every query that returned something before returns exactly the same list
// (proved in assistantSearch.test.js); it can only turn an empty answer into a useful one. Every query word must be
// within one edit (insert, delete, substitute or ADJACENT SWAP; two edits from 7 letters) of a word in the name or
// category, or start it; words under 3 letters must appear as written. Pure, in memory, no reads.
const words = (s) => String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
function editDistance(a, b, max) {            // optimal string alignment (Damerau), early exit above max
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = [];
  for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
function tolerantSearch(base, q) {
  const qw = words(q);
  if (!qw.length) return [];
  const scored = [];
  for (const p of base) {
    const nw = [...words(p.name), ...words(p.brand), ...words(p.category)];
    let total = 0, ok = true;
    for (const t of qw) {
      if (t.length < 3) { if (nw.some(w => w.includes(t))) continue; ok = false; break; }
      const max = t.length >= 7 ? 2 : 1;
      let best = Infinity;
      for (const w of nw) {
        if (w.startsWith(t)) { best = 0; break; }
        const d = editDistance(t, w, max);
        if (d < best) best = d;
      }
      if (best > max) { ok = false; break; }
      total += best;
    }
    if (ok) scored.push({ p, total });
  }
  return scored.sort((x, y) => x.total - y.total).map(x => x.p);
}

export function assistantTextSearch(ctx, q) {
  const hits = primarySearch(ctx, q);
  if (hits.length || q.length < 3) return hits;
  return tolerantSearch(ctx.base, q);
}

/** Convenience for a caller with no memo of its own (the Display Registration card builds the pool per query). */
export function searchLikeAssistant(base, rawQuery) {
  const q = String(rawQuery ?? "").trim();
  if (!q) return [];
  return assistantTextSearch({ base, fuse: makeAssistantFuse(base), brandIndex: buildBrandIndex(base) }, q);
}
