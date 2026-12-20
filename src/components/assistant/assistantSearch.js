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
export function assistantTextSearch({ base, fuse, brandIndex }, q) {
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

/** Convenience for a caller with no memo of its own (the Display Registration card builds the pool per query). */
export function searchLikeAssistant(base, rawQuery) {
  const q = String(rawQuery ?? "").trim();
  if (!q) return [];
  return assistantTextSearch({ base, fuse: makeAssistantFuse(base), brandIndex: buildBrandIndex(base) }, q);
}
