// ─── WHEN A PROPOSED NAME MUST NOT BE APPLIED — pure (S143-BRANDNAMES) ───
import { createRequire } from "node:module";
import { brandsIn } from "./plan.mjs";
import { normalHeadwearKind, headwearCategoryKeyFor } from "../../src/utils/headwearCategory.js";
const require = createRequire(import.meta.url);
const { nameKey, readName } = require("../../functions/lib/product-rename.cjs");
const { kindOf } = require("../../functions/blackFriday/na.cjs");
export { nameKey };
const PAPER_BAG = /paper\s*-?\s*bag/i;
// What is left when a brand is taken out of "(Nike)", "Shirt - Lacoste" or "shirt, Lacoste, navy".
const LEFTOVER = /[([]\s*[)\]]|([-–,/&+])\s*\1|[-–,/&+(:#|]\s*$|["'*]\s+["'*]|\(\s|\s[)\]]|\s[/:;]/;
const words = (s) => nameKey(s).split(/[\s,]+/).filter(Boolean);

/** names: Map(nameKey → Set(pid)) over EVERY product, switched-off and merged ones too. */
export function nameIndex(products) {
  const m = new Map();
  for (const [pid, p] of Object.entries(products || {})) { const k = nameKey(p?.name); if (k) (m.get(k) || m.set(k, new Set()).get(k)).add(pid); }
  return m;
}
/**
 * rows: [{ k, from, to }]; products: pid → { name, category, categoryKey, subcategory }.
 * → Map(pid → reason) for the ones to hold.
 */
export function holdsFor(rows, products) {
  const held = new Map(); const idx = nameIndex(products); const byTo = new Map();
  for (const r of rows) { const k = nameKey(r.to); (byTo.get(k) || byTo.set(k, []).get(k)).push(r); }
  for (const r of rows) {
    const p = products[r.k] || {}; const others = [...(idx.get(nameKey(r.to)) || [])].filter((x) => x !== r.k); const same = byTo.get(nameKey(r.to)).filter((x) => x.k !== r.k);
    if (readName(r.to) !== r.to) held.set(r.k, "not a valid name");
    else if (LEFTOVER.test(r.to) && !LEFTOVER.test(r.from)) held.set(r.k, "loose punctuation would be left in the name");
    else if (others.length) held.set(r.k, `another product already has this name (${others.slice(0, 3).join(", ")})`);
    else if (same.length) held.set(r.k, `would end up the same as ${same.slice(0, 3).map((x) => x.k).join(", ")}, also being corrected`);
    else if (kindOf({ ...p, name: r.from }) !== kindOf({ ...p, name: r.to }) || normalHeadwearKind(r.from) !== normalHeadwearKind(r.to) || headwearCategoryKeyFor(r.from, p.categoryKey) !== headwearCategoryKeyFor(r.to, p.categoryKey) || PAPER_BAG.test(r.from) !== PAPER_BAG.test(r.to)) held.set(r.k, "the app would sort it as a different kind of product");
    else { // every number / code / word the staff typed must survive (only the brand words may differ)
      const wrong = brandsIn(r.from).filter((b) => b.misspelt).flatMap((b) => words(b.text)); // "dsqured2" is a brand, not a code
      const lost = words(r.from).filter((w) => !wrong.includes(w)).filter((w) => /\d/.test(w) && !words(r.to).includes(w)); if (lost.length) held.set(r.k, `a code would be lost (${lost.join(" ")})`);
    }
  }
  return held;
}
