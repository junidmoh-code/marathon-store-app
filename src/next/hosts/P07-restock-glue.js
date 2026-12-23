// ─── RESTOCK: WHICH LIST A SOURCE TAB DRAWS, AND WITH WHAT (P07-restock) ─────
// SourceView's drawing (App.jsx: `content` and `hubTabContent`) decides which
// Refill Queue a tab shows and passes it its props. That part is a drawing, so it
// is not lifted; the few words that pass the props are copied here, between copy
// marks, and checked by P07-restock-copies.test.js. S is what useSourceEngine
// returns.

/** Which list a Source tab draws: SourceView's `content` in words. null = Refill History. */
export function queueOf({ tab, sectionTabLoc, sectionReactiveHub }) {
  if (tab === "hub1refill") return { hub: "hub1" };
  if (tab === "clothing") return { hub: "hub2" };
  if (sectionTabLoc[tab]) return sectionReactiveHub ? { hub: sectionReactiveHub } : sectionTabLoc[tab] === "hub3" ? { hub: "hub3" } : { dest: sectionTabLoc[tab] };
  return null;
}

/** The props SourceView passes to the Refill Queue for this tab (plus `mode`, the line shown). */
export function queuePropsOf(S, products) {
  const which = queueOf(S);
  if (!which) return null;
  if (which.dest) return { products, dest: which.dest, fulfilCtx: S.fulfilCtx, mode: null };
  const h = which.hub;
  const { lineOf, lineMatches, activeSaleRows, activeCompletedSale, handleResponse, handleFulfilProgress, handleUndo, fulfilCtx } = S;
  /*<< App.jsx */
    const mode = lineOf(h);
    const lineFilter = mode ? (product, size) => lineMatches(product, size, mode) : null;/*>>*/
  return {
    products, dest: h, lineFilter, listKey: /*<< App.jsx */mode || "all"/*>>*/, mode,
    saleRows: activeSaleRows,
    completedSale: activeCompletedSale,
    onSaleResponse: /*<< App.jsx */(row, resp) => handleResponse(row.date, row.key, row.size, resp)/*>>*/,
    onSaleProgress: /*<< App.jsx */(row, newSent, complete, meta) => handleFulfilProgress(row.date, row.key, row.size, newSent, complete, meta)/*>>*/,
    onSaleUndo: /*<< App.jsx */(c) => handleUndo(c.date, c.key, c.size, c.legacyKey)/*>>*/,
    fulfilCtx,
  };
}

/** The Sneakers / Clothing toggle of a hub, as SourceView's buttons set it. */
export function chooseLine(S, h, val) { const { setLineOf } = S; /*<< App.jsx */setLineOf(h)(val)/*>>*/; }
