// ─── ENGINE of SetQuantity.jsx ───
// Moved out of SetQuantity.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useSetQuantityEngine: setting the on-hand count of one product at one location
import { useState, useMemo } from "react";
import { applyMovement } from "./applyMovement";
import { useStockCells } from "./useStock";
import { RECEIVING_DEFAULT } from "./locations";
import { searchProducts } from "../../utils/productSearch";
import { requestIntakePopup } from "./intakeRestock";
import { intakeDistributes } from "./intakeKinds";

/*@lift core1*/

// The chip IS the movement type + the ledger reason. `additive` types may only
// raise a count (a receipt/opening can't reduce stock).
const INTENTS = [
  { key: "received",   label: "Received",        type: "received",   reason: "received",        additive: true  },
  { key: "opening",    label: "Opening balance", type: "opening",    reason: "opening balance", additive: true  },
  { key: "stocktake",  label: "Stock-take",      type: "adjustment", reason: "stock-take",      additive: false, adminOnly: true },
  { key: "correction", label: "Correction",      type: "adjustment", reason: "correction",      additive: false, adminOnly: true },
];/*@end core1*/

export {
  INTENTS,
};

export function useSetQuantityEngine({ products, registry, actorRole, isAdmin, canStock = isAdmin }) {/*@lift useSetQuantityEngine*/
  const [productId, setProductId] = useState("");
  const [q, setQ] = useState("");
  const [loc, setLoc] = useState(RECEIVING_DEFAULT);
  const [targets, setTargets] = useState({});      // { size: "n" }
  const [intentKey, setIntentKey] = useState("received");
  const [note, setNote] = useState("");            // optional detail appended to the chip reason
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [lastSaved, setLastSaved] = useState(null); // { productId, productName, items:[{size,added}] }
  const [printOpen, setPrintOpen] = useState(false);
  // Initial Distribution Wizard: opens after a Received/Opening commit into
  // Central (every receiving event qualifies — owner decision, 2026-07-16).
  const [distribOpen, setDistribOpen] = useState(false);

  // Adjustment intents (Stock-take/Correction) are admin-only — the rule layer
  // permits `adjustment` for stockRole==admin only. Warehouse keeps Received/Opening.
  const intents = INTENTS.filter(i => isAdmin || !i.adminOnly);
  const intent = intents.find(i => i.key === intentKey) || intents[0];
  const product = useMemo(() => products.find(p => p.id === productId), [products, productId]);
  const sizes = (product && Array.isArray(product.sizes)) ? product.sizes : [];

  // Product search (name OR barcode/sku/per-size code); capped for speed.
  // Forgiving search: fuzzy name + barcode/sku/per-size codes (see productSearch.js).
  const matches = useMemo(
    () => searchProducts(products, q, { limit: 20, predicate: (p) => Array.isArray(p.sizes) && p.sizes.length }),
    [products, q]
  );

  // SAME live read as Locator / Count — the single source of truth for on-hand,
  // scoped to the chosen location only.
  const cells = useStockCells(loc || undefined);   // { pid: { size: cell } } for this loc
  const curQty = (size) => {
    const c = loc ? cells?.[productId]?.[size] : null;
    return c && typeof c.qty === "number" ? c.qty : 0;
  };

  const flash = (kind, text) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3600); };

  // Rows the admin actually changed (target differs from current on-hand).
  const pendingChanges = useMemo(() => {
    if (!product || !loc) return [];
    return sizes
      .map(s => {
        const raw = targets[s];
        if (raw == null || String(raw).trim() === "") return null;       // untouched → skip
        if (!/^\d+$/.test(String(raw).trim())) return { size: s, bad: true };
        const target = parseInt(raw, 10);
        const cur = curQty(s);
        return { size: s, cur, target, delta: target - cur };
      })
      .filter(Boolean)
      .filter(r => r.bad || r.delta !== 0);
  }, [sizes, targets, product, loc, cells]);

  const commit = async () => {
    if (!product || !loc) return flash("err", "Pick a product and a location.");
    const bad = pendingChanges.find(r => r.bad);
    if (bad) return flash("err", `Quantity for size ${bad.size} must be a whole number (0 or more).`);
    if (!pendingChanges.length) return flash("err", "Nothing changed — enter a new count for at least one size.");

    // Received/Opening may only increase a count. Don't relabel a decrease — warn
    // and let the admin switch to Correction.
    if (intent.additive) {
      const dec = pendingChanges.find(r => r.delta < 0);
      if (dec) return flash("err", `${intent.label} can't reduce stock (size ${dec.size}: ${dec.cur}→${dec.target}). ${isAdmin ? "Switch to Correction to lower a count." : "Ask an admin to correct a count down."}`);
    }

    const effReason = note.trim() ? `${intent.reason} — ${note.trim()}` : intent.reason;

    setBusy(true);
    let ok = 0, fail = 0; const failed = []; const savedItems = [];
    try {
      for (const { size, delta } of pendingChanges) {
        // Additive (received/opening): always credit `to`; delta>0 is guaranteed by
        // the guard above. Adjustment: delta>0 credits `to`, delta<0 debits `from`.
        // applyMovement takes a positive magnitude + a side and records before/after.
        // Per-size try/catch: applyMovement returns {ok:false} for handled failures,
        // but its pre-write reads can reject (permission/network) — a throw on one
        // size must not abort the rest or strand the busy state.
        try {
          const res = await applyMovement({
            type: intent.type,
            productId: product.id, size, qty: Math.abs(delta),
            to: (intent.additive || delta > 0) ? loc : null,
            from: (!intent.additive && delta < 0) ? loc : null,
            reason: effReason,
            cellState: "live",
            actorRole,
          });
          if (res.ok) { ok++; savedItems.push({ size, added: Math.max(0, delta) }); }
          else { fail++; failed.push(`${size}: ${res.reason === "insufficient_stock" ? `only ${res.available} on hand` : res.reason}`); }
        } catch (err) {
          fail++; failed.push(`${size}: ${String(err?.message || err)}`);
        }
      }
    } finally {
      setBusy(false);   // always reset, even if the loop throws unexpectedly
    }
    // Offer barcode printing for the sizes that saved (count defaults to units added).
    if (savedItems.length) setLastSaved({ productId: product.id, productName: product.name, photoUrl: product.photoUrl ?? null, items: savedItems });
    // S69 (Junid 11 Dec 12:36): a sneaker or clothing receipt into Central gets
    // the intake pop-up, never the old Initial Distribution wizard; other kinds
    // keep the wizard (adjustments don't qualify).
    if (savedItems.length && intent.additive && loc === "central") {
      if (intakeDistributes(product)) requestIntakePopup(product);
      else setDistribOpen(true);
    }
    if (!fail) { setTargets({}); setNote(""); flash("ok", `${intent.label}: ${ok} size${ok > 1 ? "s" : ""} updated — print barcodes below`); }
    else flash("err", `${ok} done, ${fail} failed — ${failed.join("; ")}`);
  };/*@end useSetQuantityEngine*/
  return {
    productId, setProductId, q, setQ, loc, setLoc, targets, setTargets, intentKey, setIntentKey, note, setNote, busy, setBusy, toast, setToast,
    lastSaved, setLastSaved, printOpen, setPrintOpen, distribOpen, setDistribOpen, intents, intent, product, sizes, matches, cells, curQty, flash,
    pendingChanges, commit,
  };
}
