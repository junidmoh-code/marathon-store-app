// ─── CONCRETE TAB — the pure half (Pine designer move, Junid 5 Dec 2026) ─────
// Old designer shoes not selling at Hub 1 / Hub 2 go to Hub 3 (Pine's hub);
// functions/lib/pine-designer.cjs has the rule. The scan mirrors every open row
// at /refill_engine/pineDesigner/open as { source, productId, size, qty,
// createdAt }. Each hub sees only its own rows; they are handed to the Hub 3
// tab's view (Hub3PullView) as cards going to Hub 3.

// A Pine designer row (Hub 1 / Hub 2 → Hub 3) is the hub's work, answered on
// its Concrete tab — never on a Source pick list (firstBatchCore.js).
export { isPineDesignerRow } from "./firstBatchCore";

export const PINE_DESTS = Object.freeze(["hub3"]);
export const PINE_HUBS = Object.freeze(["hub1", "hub2"]);

// mirror → the rows this hub sends, shaped like the Hub 3 tab's mirror (dest hub3).
export function concreteMirror(mirror, hub) {
  const out = {};
  for (const [id, e] of Object.entries(mirror || {})) {
    if (!e || !e.productId || e.source !== hub) continue;
    out[id] = { productId: e.productId, size: e.size == null ? "" : String(e.size), qty: e.qty, createdAt: e.createdAt || null, dest: "hub3" };
  }
  return out;
}

// The tab badge: open sizes asked of this hub.
export const concreteCount = (mirror, hub) => Object.keys(concreteMirror(mirror, hub)).length;
