// ─── ENGINE of Adjust.jsx ───
// Moved out of Adjust.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useAdjustEngine: a signed admin stock correction with a reason
import { useState, useMemo } from "react";
import { applyMovement } from "./applyMovement";
import { useStockCells } from "./useStock";
import { Empty } from "./widgets";
import { searchProducts } from "../../utils/productSearch";


export function useAdjustEngine({ products, registry, actorRole, isAdmin }) {/*@lift useAdjustEngine*/
  const [loc, setLoc] = useState("");
  const [productId, setProductId] = useState("");
  const [size, setSize] = useState("");
  const [delta, setDelta] = useState("");        // signed: e.g. "-2" or "3"
  const [reason, setReason] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);

  const product = useMemo(() => products.find(p => p.id === productId), [products, productId]);
  const flash = (kind, text) => { setToast({ kind, text }); setTimeout(() => setToast(null), 2600); };

  // Live on-hand at the chosen location for the chosen product+size, so the adjustment
  // starts from what's actually there.
  const cells = useStockCells(loc || undefined);   // { pid: { size: cell } } for this loc
  const curQty = useMemo(() => {
    if (!loc || !product || !size) return null;
    const c = cells?.[product.id]?.[size];
    return c && typeof c.qty === "number" ? c.qty : 0;
  }, [cells, loc, product, size]);
  const deltaN = /^-?\d+$/.test(String(delta).trim()) ? parseInt(delta, 10) : null;

  // Search products by name OR any code (barcode / sku / per-size); capped for speed.
  // Forgiving search: fuzzy name + barcode/sku/per-size codes (see productSearch.js).
  const matches = useMemo(
    () => searchProducts(products, q, { limit: 20, predicate: (p) => Array.isArray(p.sizes) && p.sizes.length }),
    [products, q]
  );

  if (!isAdmin) return <Empty>Adjustments are admin-only. Ask an admin to correct a count.</Empty>;

  const submit = async () => {
    if (!loc || !product || !size) return flash("err", "Pick location, product and size.");
    if (!/^-?\d+$/.test(String(delta).trim())) return flash("err", "Enter a whole number (e.g. -2 or 3).");
    const n = parseInt(delta, 10);
    if (n === 0) return flash("err", "Enter a non-zero adjustment.");
    if (!reason.trim()) return flash("err", "A reason is required for every adjustment.");
    setBusy(true);
    // Positive → credit `to`; negative → debit `from`. applyMovement takes a positive
    // magnitude + a side, so we map the sign onto from/to here.
    const res = await applyMovement({
      type: "adjustment",
      productId: product.id, size, qty: Math.abs(n),
      to: n > 0 ? loc : null,
      from: n < 0 ? loc : null,
      reason: reason.trim(),
      actorRole,
    });
    setBusy(false);
    if (res.ok) { setDelta(""); setReason(""); flash("ok", `Adjusted ${n > 0 ? "+" : ""}${n}`); }
    else flash("err", res.reason === "insufficient_stock" ? `Only ${res.available} on hand` : `Failed: ${res.reason}`);
  };/*@end useAdjustEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    loc, setLoc, productId, setProductId, size, setSize, delta, setDelta, reason, setReason, q, setQ, busy, setBusy, toast, setToast, product, flash,
    cells, curQty, deltaN, matches, submit,
  };
}
