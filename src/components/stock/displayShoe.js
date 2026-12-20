// ─── WHAT THE DISPLAY CARD TREATS AS A SHOE (20 Dec 2026) ────────────────────
// The card's pool is the assistant's Sneakers tab minus what is not a shoe. The
// refill engine's footwear test (productIsFootwear) leaves out real shoes filed
// under an odd category key, e.g. "designer-shoes" (Dr Martens, Boss, Dior,
// D&G, Birkenstock, Diesel: category "Footwear"). Display registration takes
// them; refill, excess and health keep the stricter test. DISPLAY ONLY.
import { productIsFootwear } from "../../utils/footwearLine";

export const productIsDisplayShoe = (p) => !!p && (productIsFootwear(p) || p.category === "Footwear");

// ─── THE ASSISTANT'S OWN SEARCH, OVER THE ASSISTANT'S OWN POOL FOR A WALL ─────
import { assistantCatalogue } from "../assistant/assistantCatalogue";
import { assistantTextSearch, buildAssistantFuse, buildBrandIndex } from "../assistant/assistantTextSearch";

/** The Sneakers-tab pool for a wall (non-clothing, active, this wall's hub rule), shoes only, plus its search indexes. */
export function buildDisplayAssistant({ products, hubPair = [], isDeactivated }) {
  const pool = assistantCatalogue({
    products, wantsClothing: false, storeMode: "central", showDeactivated: false, isDeactivated,
    servedHubs: hubPair.includes("hub1") || hubPair.includes("hub2") ? null : hubPair,
  });   // the WHOLE Sneakers-tab pool: the assistant's search is run over exactly what it runs over (brand and fuzzy results depend on the pool); shoes are picked from its answer
  return { pool, fuse: buildAssistantFuse(pool), brandIndex: buildBrandIndex(pool) };
}

/** The ids the assistant's search would list for `q` in that pool (null for a blank query). */
export function displayAssistantIds(ctx, q) {
  const t = String(q || "").trim();
  if (!t) return null;
  try { return new Set(assistantTextSearch({ base: ctx.pool, fuse: ctx.fuse, brandIndex: ctx.brandIndex, q: t }).filter(productIsDisplayShoe).map((p) => p.id)); }
  catch { return null; }
}
