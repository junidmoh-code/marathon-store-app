// ─── THE ASSISTANT'S TYPED SEARCH, ONCE ──────────────────────────────────────
// Moved out of App.jsx (AssistantView) so the Display Registration card runs the
// SAME search over the same kind of pool: whatever a query finds in the
// assistant's Sneakers tab, the card finds too (Junid, 20 Dec 2026: "26178" found
// two shoes in the assistant and nothing in the card). The behaviour is
// unchanged: code hits first, then brand, then the Fuse name/category match.
import Fuse from "fuse.js";
import { assistantCodeHits } from "./assistantCodeLookup";
import { matchBrandQuery, brandResults, buildBrandIndex } from "./brandSearch";

/** The fuzzy index over a pool: typo- and case-tolerant over name + category. Build once per pool. */
export function buildAssistantFuse(base) {
  return new Fuse(base, {
    keys: [{ name: "name", weight: 0.85 }, { name: "category", weight: 0.15 }],
    threshold: 0.4,
    ignoreLocation: true,
    minMatchCharLength: 2,
  });
}

/** Typed query -> products of `base`, in the assistant's own order. A blank query is the caller's (browse). */
export function assistantTextSearch({ base, fuse, brandIndex, q }) {
  const codeHits = assistantCodeHits(base, q);
  const merge = (rest) => {
    if (!codeHits.length) return rest;
    const seen = new Set(codeHits.map((p) => p.id));
    return [...codeHits, ...rest.filter((p) => !seen.has(p.id))];
  };
  // BRAND — a query that starts with a brand name narrows to that brand; whatever follows searches within it.
  const bq = matchBrandQuery(brandIndex, q);
  if (bq) {
    const pool = brandResults(base, bq.key);
    if (!bq.rest) return merge(pool);
    const inPool = new Set(pool.map((p) => p.id));
    if (bq.rest.length < 2) {
      return merge(pool.filter((p) => String(p.name || "").toLowerCase().includes(bq.rest)));
    }
    return merge(fuse.search(bq.rest).map((r) => r.item).filter((p) => inPool.has(p.id)));
  }
  // 1-char queries: Fuse's minMatchCharLength would return nothing, so a plain substring match.
  if (q.length < 2) {
    const lc = q.toLowerCase();
    return merge(base.filter((p) =>
      String(p.name || "").toLowerCase().includes(lc) || (p.category || "").toLowerCase().includes(lc)));
  }
  return merge(fuse.search(q).map((r) => r.item));
}

export { buildBrandIndex };
