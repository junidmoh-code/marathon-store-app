// ─── ENGINE of LabelPrintView.jsx ───
// Moved out of LabelPrintView.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useLabelPrintEngine: the label print queue
import { useMemo, useState } from "react";
import { labelNumberFirst, searchProducts } from "../utils/productSearch";
import { isDeactivated } from "../utils/deactivation";
import { ensureBarcode } from "./stock/barcodeStore";
import { TRANSPORTS, connectTransport, printLabels, defaultTransportId, rememberTransport } from "./stock/printers";
import { useLocations, useStockCells } from "./stock/useStock";
import { sellableLocations } from "./stock/locations";
import { useWide } from "./stock/hooks";
import { withinScope } from "../utils/shopScope";
import { useMySections } from "../utils/useMySections";
import { productLabelItem } from "./stock/productLabel";

/*@lift core1*/

const byName = (a, b) => String(a?.name || "").localeCompare(String(b?.name || ""), undefined, { sensitivity: "base" });/*@end core1*/

export {
  byName,
};

export function useLabelPrintEngine({ products = [], onExit, myShop = null }) {/*@lift useLabelPrintEngine*/
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("all");            // category filter (Footwear / Accessories / …)
  const [store, setStore] = useState("all");        // store filter (Marathon PE / Trophy / …)
  const [cart, setCart] = useState({});             // { [productId]: { product, qty } } — the print queue
  const [busy, setBusy] = useState(false);          // batch print in flight
  const [toast, setToast] = useState(null);         // { kind: "ok"|"err", text }
  const isWide = useWide(1024);
  const flash = (kind, text) => { setToast({ kind, text }); setTimeout(() => setToast(null), 4500); };
  // USB label printer on a desktop, Phomemo on a phone; a pick here is remembered.
  const [transport, setTransportState] = useState(defaultTransportId);
  const setTransport = (id) => { rememberTransport(id); setTransportState(id); };
  const transports = TRANSPORTS.filter(t => t.supported());

  // Category chips are data-driven — every product has a `category`.
  const categories = useMemo(() => {
    const set = new Set();
    for (const p of products || []) if (p?.category) set.add(String(p.category));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [products]);

  // Store picker — the sellable shops. A chosen store limits the grid to products
  // with stock recorded at that store. useStockCells("all") → {} (no such node).
  const registry = useLocations();
  const { canSee } = useMySections();
  const stores = useMemo(() => withinScope(sellableLocations(registry), myShop).filter((s) => canSee(s.id)), [registry, myShop, canSee]);
  // A shop outside the viewer's scope is never read, whatever was picked.
  const storeId = store === "all" || stores.some((s) => s.id === store) ? store : "all";
  const storeCells = useStockCells(storeId);

  const shown = useMemo(() => {
    const predicate = (p) => {
      // Off every staff list (owner spec 2026-09-05, BUG 1): Print Labels is
      // open to every signed-in staff member, not the stockRole-gated admin
      // section, so a retired line is neither printable nor findable here.
      if (isDeactivated(p)) return false;
      if (cat !== "all" && p.category !== cat) return false;
      if (storeId !== "all" && !storeCells[p.id]) return false;
      return true;
    };
    const base = query.trim() === ""
      ? (products || []).filter((p) => p && p.id && p.name && predicate(p))
      : searchProducts(products, query, { predicate, limit: 2000 });
    return labelNumberFirst([...base].sort(byName), query);
  }, [products, query, cat, storeId, storeCells]);

  // ── Cart (print queue) ─────────────────────────────────────────────────────
  const cartItems = useMemo(
    () => Object.values(cart).sort((a, b) => byName(a.product, b.product)),
    [cart]
  );
  const totalLabels = cartItems.reduce((s, it) => s + it.qty, 0);
  const addToCart = (p) => setCart((prev) => ({ ...prev, [p.id]: { product: p, qty: (prev[p.id]?.qty || 0) + 1 } }));
  const setQty = (id, qty) => setCart((prev) => {
    const next = { ...prev };
    if (qty <= 0) delete next[id];
    else if (next[id]) next[id] = { ...next[id], qty };
    return next;
  });
  const clearCart = () => setCart({});

  async function printBatch() {
    if (busy || cartItems.length === 0) return;
    setBusy(true);
    try {
      // Open the printer INSIDE the click gesture (picker the first time; silent after).
      const conn = await connectTransport(transport);
      // Reserve/reuse each product's permanent code, then print the whole batch.
      const items = [];
      const skipped = [];
      for (const { product, qty } of cartItems) {
        try {
          const { code } = await ensureBarcode(product.id, null);
          items.push(productLabelItem(product, code, qty));
        } catch {
          skipped.push(product);   // no barcode yet (needs a stock user once) — skip, keep the rest
        }
      }
      if (items.length === 0) {
        flash("err", "No printable barcodes in the queue — a stock user must print each once first.");
        return;
      }
      const res = await printLabels({ items, transport, conn });
      if (res.ok && res.unconfirmed) {
        // A print dialog was shown — it may have been cancelled. Keep the queue.
        flash("ok", `Sent ${items.reduce((s, i) => s + i.count, 0)} label(s) to ${res.routeLabel}${skipped.length ? ` · ${skipped.length} skipped (no barcode)` : ""} — the queue is kept until you clear it.`);
      } else if (res.ok) {
        const n = items.reduce((s, i) => s + i.count, 0);
        flash("ok", `Printed ${n} label${n !== 1 ? "s" : ""}${res.routeLabel ? ` · ${res.routeLabel}` : ""}${skipped.length ? ` · ${skipped.length} skipped (no barcode)` : ""}`);
        // Clear only what printed — keep the skipped (no-barcode) items in the
        // queue so staff can see and fix them rather than lose track.
        setCart(prev => { const next = {}; for (const p of skipped) if (prev[p.id]) next[p.id] = prev[p.id]; return next; });
      } else {
        flash("err", `Print failed: ${res.error}`);
      }
    } catch (e) {
      flash("err", `Couldn't print: ${String(e?.message || e)}`);
    } finally {
      setBusy(false);
    }
  }/*@end useLabelPrintEngine*/
  return {
    query, setQuery, cat, setCat, store, setStore, cart, setCart, busy, setBusy, toast, setToast, isWide, flash, transport, setTransportState,
    setTransport, transports, categories, registry, canSee, stores, storeId, storeCells, shown, cartItems, totalLabels, addToCart, setQty, clearCart,
    printBatch,
  };
}
