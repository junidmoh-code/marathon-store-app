// ─── ENGINE of CountSession.jsx ───
// Moved out of CountSession.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useCountSessionEngine: counting one place: the counted quantities and the commit
import { runPerCell } from "../../utils/perCellParallel";
import { stockSizeKey } from "../../utils/sizeKey";
import { useState, useMemo, useEffect } from "react";
import { applyMovement, setCellState } from "./applyMovement";
import { setUpdateBusy } from "../../update/updateChecker";
import { useStockCells } from "./useStock";
import { searchProducts } from "../../utils/productSearch";


export function useCountSessionEngine({ products, registry, actorRole }) {/*@lift useCountSessionEngine*/
  const [loc, setLoc] = useState("");
  const [productId, setProductId] = useState("");
  const [q, setQ] = useState("");
  const [counts, setCounts] = useState({});       // { size: "n" }
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);

  const product = useMemo(() => products.find(p => p.id === productId), [products, productId]);
  const sizes = (product && Array.isArray(product.sizes)) ? product.sizes : [];

  // Auto-update gate: uncommitted counted quantities live only in this
  // component's state — an auto-reload mid-count would silently drop them.
  // Busy while any count is typed in; free again once committed/cleared.
  const hasUncommitted = Object.values(counts).some((v) => String(v ?? "").trim() !== "");
  useEffect(() => {
    setUpdateBusy("count-session", hasUncommitted);
    return () => setUpdateBusy("count-session", false);
  }, [hasUncommitted]);

  // Product search (name OR barcode/sku/per-size code); capped for speed.
  // Forgiving search: fuzzy name + barcode/sku/per-size codes (see productSearch.js).
  const matches = useMemo(
    () => searchProducts(products, q, { limit: 20, predicate: (p) => Array.isArray(p.sizes) && p.sizes.length }),
    [products, q]
  );
  const cells = useStockCells(loc || undefined);   // { pid: { size: cell } } for this loc
  const curQty = (size) => {
    const c = loc ? cells?.[productId]?.[size] : null;
    return c && typeof c.qty === "number" ? c.qty : 0;
  };
  const curState = (size) => loc ? (cells?.[productId]?.[size]?.state || "untracked") : "untracked";

  const flash = (kind, text) => { setToast({ kind, text }); setTimeout(() => setToast(null), 2800); };

  const commit = async () => {
    if (!loc || !product) return flash("err", "Pick a location and product.");
    // Counts must be whole numbers (the ledger stores integers).
    for (const s of sizes) {
      const raw = counts[s];
      if (raw != null && String(raw).trim() !== "" && !/^\d+$/.test(String(raw).trim()))
        return flash("err", `Count for size ${s} must be a whole number.`);
    }
    const entries = sizes
      .map(s => [s, parseInt(counts[s], 10)])
      .filter(([, n]) => Number.isFinite(n) && n >= 0);
    if (!entries.length) return flash("err", "Enter at least one counted quantity.");
    setBusy(true);
    let ok = 0, fail = 0;
    // Each size is its own cell: counted at the same time, not one after the
    // other (S25-FASTSAVE). The same write per size as before; the "before"
    // quantity is read here, before any write, exactly as the loop read it.
    const plan = entries.map(([size, counted]) => ({ size, counted, cur: curQty(size) }));
    const results = await runPerCell(plan, (x) => stockSizeKey(x.size), ({ size, counted, cur }) => {
      const delta = counted - cur;
      if (delta === 0) return setCellState(loc, product.id, size, "live", { trust: "count" });
      return applyMovement({
        type: "adjustment",
        productId: product.id, size, qty: Math.abs(delta),
        to: delta > 0 ? loc : null,
        from: delta < 0 ? loc : null,
        reason: cur === 0 ? "initial_count" : "recount",
        cellState: "live",
        trust: "count",
        actorRole,
      });
    }, product.deactivated ? { concurrency: 1 } : undefined);   // reactivated once, as before
    for (const res of results) (res && res.ok) ? ok++ : fail++;
    setBusy(false);
    setCounts({});
    flash(fail ? "err" : "ok", fail ? `${ok} counted, ${fail} failed` : `Counted ${ok} size${ok > 1 ? "s" : ""} — now live`);
  };/*@end useCountSessionEngine*/
  return {
    loc, setLoc, productId, setProductId, q, setQ, counts, setCounts, busy, setBusy, toast, setToast, product, sizes, hasUncommitted, matches, cells,
    curQty, curState, flash, commit,
  };
}
