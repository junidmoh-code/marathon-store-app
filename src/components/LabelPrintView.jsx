// ─── LABEL PRINT VIEW ─────────────────────────────────────────────────────────
// Standalone, all-users view for printing product labels on the Phomemo. An
// always-on product grid (big photos, alphabetical) with search + store/category
// filters. Instead of firing one label per tap, tapping a product now adds it to
// a PRINT QUEUE (cart) — set a quantity per product, then print the whole batch in
// one go. Reuses the existing stock print path end-to-end (searchProducts ·
// ensureBarcode · connectTransport · printLabels). The batch print fires from the
// "Print" button's click so the Web Bluetooth device picker keeps a valid
// user-gesture (connect is the first await; barcode reserve + raster run on the
// already-open connection). ≥1024px gets the desktop workspace (rail + browse +
// sticky queue); mobile keeps a single column with the queue inline.

import React, { useMemo, useState } from "react";
import { labelNumberFirst, searchProducts } from "../utils/productSearch";
import { isDeactivated } from "../utils/deactivation";
import { ensureBarcode } from "./stock/barcodeStore";
import { TRANSPORTS, connectTransport, printLabels, defaultTransportId, rememberTransport } from "./stock/printers";
import PrinterStatus from "./stock/PrinterStatus";
import { useLocations, useStockCells } from "./stock/useStock";
import { sellableLocations, labelFor } from "./stock/locations";
import { useWide } from "./stock/hooks";
import { FONT } from "./stock/ui";
import { withinScope } from "../utils/shopScope";
import { useMySections } from "../utils/useMySections";
import { PrimaryPhoto } from "./shared/PrimaryPhoto.jsx";

import { RANDS, productLabelItem } from "./stock/productLabel";
import { T, R, TYPE, SHADOW, sg } from "../theme/tokens";
import { StateBlock } from "../theme/ui";

const byName = (a, b) => String(a?.name || "").localeCompare(String(b?.name || ""), undefined, { sensitivity: "base" });

// Workspace filter chip — neutral glass, blue when active (matches the rest of
// the redesigned app; replaces the old blue-heavy chip).
const chip = (on) => ({
  padding: "7px 14px", minHeight: 40, borderRadius: 999, cursor: "pointer", fontSize: 12.5, fontWeight: 700, fontFamily: FONT,
  border: on ? `1px solid ${T.accentLine}` : `1px solid ${T.separator}`,
  background: on ? T.accentSoft : T.fill2,
  color: on ? T.accentText : T.label2,
  transition: "background .14s, color .14s, border-color .14s",
});

function Thumb({ p, size = 44, radius = 10 }) {
  if (p?.photoUrl) return <PrimaryPhoto product={p} alt="" style={{ width: size, height: size, objectFit: "cover", borderRadius: radius, background: T.elev3, flexShrink: 0 }} onError={(e) => { e.currentTarget.style.display = "none"; }} />;
  return <div style={{ width: size, height: size, borderRadius: radius, background: T.elev3, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.5, flexShrink: 0 }}>{p?.photo || "👟"}</div>;
}

// myShop: the viewer's destShop. A one-shop account picks only its own shop.
export default function LabelPrintView({ products = [], onExit, myShop = null }) {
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
  }

  // ── Shared pieces ───────────────────────────────────────────────────────────
  const searchEl = (
    <div style={{ position: "relative", width: "100%", maxWidth: isWide ? 320 : 560 }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", opacity: .55 }}><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.3-4.3" /></svg>
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a product by name…"
        style={{ width: "100%", boxSizing: "border-box", padding: "12px 12px 12px 36px", borderRadius: 14, fontSize: 14,
                 background: T.card, border: `1px solid ${T.cardRim}`, color: T.label, outline: "none", fontFamily: FONT }} />
    </div>
  );

  const filtersEl = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
      {stores.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 7, alignItems: "center" }}>
          <span style={{ ...sg.groupLabel, fontSize: 11, marginRight: 2 }}>Store</span>
          {[{ id: "all", label: myShop ? "All products" : "All stores" }, ...stores.map((s) => ({ id: s.id, label: labelFor(s.id, registry) }))].map((o) => (
            <button key={o.id} onClick={() => setStore(o.id)} style={chip(storeId === o.id)}>{o.label}</button>
          ))}
        </div>
      )}
      {categories.length > 1 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 7, alignItems: "center" }}>
          <span style={{ ...sg.groupLabel, fontSize: 11, marginRight: 2 }}>Category</span>
          {["all", ...categories].map((c) => (
            <button key={c} onClick={() => setCat(c)} style={chip(cat === c)}>{c === "all" ? "All" : c}</button>
          ))}
        </div>
      )}
    </div>
  );

  const toastEl = toast ? (
    <div className="sg-enter" style={{ margin: "0 0 14px", padding: "11px 14px", borderRadius: R.sm, fontSize: 13, fontWeight: 600,
      background: toast.kind === "ok" ? T.greenSoft : T.redSoft,
      border: `1px solid ${toast.kind === "ok" ? "rgba(48,209,88,.45)" : "rgba(255,69,58,.45)"}`,
      color: toast.kind === "ok" ? T.greenText : T.redText }}>
      {toast.text}
    </div>
  ) : null;

  const gridCols = isWide ? "repeat(auto-fill, minmax(150px, 1fr))" : "repeat(2, 1fr)";
  const gridEl = shown.length === 0 ? (
    <StateBlock style={{ padding: "48px 0" }}>
      {query.trim()
        ? `No products match “${query}”.`
        : storeId !== "all"
          ? `No ${cat !== "all" ? cat.toLowerCase() + " " : ""}products with stock at ${labelFor(storeId, registry)}.`
          : cat !== "all" ? `No ${cat} products.` : "No products yet."}
    </StateBlock>
  ) : (
    <div style={{ display: "grid", gridTemplateColumns: gridCols, gap: 12 }}>
      {shown.map((p) => {
        const inCart = cart[p.id]?.qty || 0;
        const price = RANDS(p.retailPrice);
        return (
          <div key={p.id} onClick={() => addToCart(p)} className="sg-press"
            style={{ background: T.card, border: inCart ? `1px solid ${T.accent}` : `1px solid ${T.cardRim}`,
                     borderRadius: R.md, overflow: "hidden", cursor: "pointer", position: "relative", transition: "border-color .14s, transform .14s",
                     boxShadow: inCart ? `0 14px 34px -22px ${T.accentGlow}` : "none" }}>
            {inCart > 0 && (
              <div style={{ position: "absolute", top: 8, right: 8, zIndex: 2, minWidth: 22, height: 22, padding: "0 6px", borderRadius: 999, background: T.accent, color: T.accentInk, fontVariantNumeric: "tabular-nums", fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 4px 12px -2px rgba(232,115,10,.7)" }}>{inCart}</div>
            )}
            <div style={{ width: "100%", aspectRatio: "1 / 1", position: "relative", background: T.elev3, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 46 }}>
              {p.photoUrl
                ? <PrimaryPhoto product={p} alt={p.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} onError={(e) => { e.currentTarget.style.display = "none"; }} />
                : <span>{p.photo || "👟"}</span>}
            </div>
            <div style={{ padding: "11px 12px 12px" }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: T.label, marginBottom: 6, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <span style={{ fontSize: 15, fontWeight: 800, color: T.label, fontVariantNumeric: "tabular-nums" }}>{price || "—"}</span>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: inCart ? T.accentText : T.label3, display: "flex", alignItems: "center", gap: 4 }}>
                  {inCart ? `${inCart} queued` : (<>+ Add</>)}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  // Print queue panel — sticky rail on desktop, inline block on mobile.
  const queueEl = (
    <div style={{ ...sg.card, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "14px 15px", borderBottom: `1px solid ${T.separator}`, display: "flex", alignItems: "center", gap: 10 }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={T.accentText} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" /></svg>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: T.label }}>Print queue</div>
          <div style={{ fontSize: 12, color: T.label3, marginTop: 1, fontVariantNumeric: "tabular-nums" }}>{totalLabels} label{totalLabels !== 1 ? "s" : ""} · {cartItems.length} product{cartItems.length !== 1 ? "s" : ""}</div>
        </div>
        {cartItems.length > 0 && (
          <button onClick={clearCart} style={{ background: "transparent", border: "none", color: T.label2, fontSize: 13, fontWeight: 600, cursor: "pointer", padding: "12px 8px", margin: "-8px 0" }}>Clear</button>
        )}
      </div>

      {cartItems.length === 0 ? (
        <StateBlock style={{ padding: "26px 18px" }}>
          Tap products to build a batch, then print them all at once.
        </StateBlock>
      ) : (
        <div style={{ maxHeight: isWide ? "calc(100vh - 320px)" : 360, overflow: "auto", padding: "8px 10px", display: "flex", flexDirection: "column", gap: 8 }}>
          {cartItems.map(({ product: p, qty }) => (
            <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, background: T.fill2, border: `1px solid ${T.separator}`, borderRadius: 14, padding: 8 }}>
              <Thumb p={p} size={40} radius={9} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: T.label, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.label2, marginTop: 1, fontVariantNumeric: "tabular-nums" }}>{RANDS(p.retailPrice) || "—"}</div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
                <button onClick={() => setQty(p.id, qty - 1)} aria-label="Decrease" style={qtyBtn}>−</button>
                <span style={{ minWidth: 22, textAlign: "center", fontSize: 14, fontWeight: 800, color: T.label, fontVariantNumeric: "tabular-nums" }}>{qty}</span>
                <button onClick={() => setQty(p.id, qty + 1)} aria-label="Increase" style={qtyBtn}>+</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ padding: 12, borderTop: `1px solid ${T.separator}` }}>
        {transports.length > 1 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 9 }}>
            {transports.map(t => (
              <button key={t.id} onClick={() => setTransport(t.id)} disabled={busy} style={{ ...chip(transport === t.id), fontSize: 12, padding: "6px 12px" }}>
                {t.label}
              </button>
            ))}
          </div>
        )}
        <button onClick={printBatch} disabled={busy || totalLabels === 0}
          style={{ width: "100%", padding: "12px", minHeight: 50, borderRadius: 14, border: "none", fontSize: 15, fontWeight: 800, fontFamily: FONT,
                   cursor: busy || totalLabels === 0 ? "not-allowed" : "pointer",
                   background: totalLabels === 0 ? T.fill2 : T.accent,
                   color: totalLabels === 0 ? T.label3 : T.accentInk,
                   boxShadow: totalLabels === 0 ? "none" : SHADOW.primary,
                   display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
          {busy ? "Printing…" : totalLabels === 0 ? "Queue is empty" : `Print ${totalLabels} label${totalLabels !== 1 ? "s" : ""}`}
        </button>
        {transport === "xprinter" && <PrinterStatus style={{ marginTop: 9 }} />}
      </div>
    </div>
  );

  // ── DESKTOP WORKSPACE (≥1024px) — rail + browse + sticky queue ──
  if (isWide) {
    return (
      <div style={{ height: "100vh", background: "transparent", color: T.label, fontFamily: FONT, display: "grid", gridTemplateColumns: "236px minmax(0,1fr)", overflow: "hidden" }}>
        {/* RAIL */}
        <aside style={{ background: T.card, borderRight: `1px solid ${T.separator}`, padding: "22px 13px 16px", display: "flex", flexDirection: "column", gap: 3, overflow: "auto" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "0 9px 10px" }}>
            <span style={{ fontSize: 19, fontWeight: 800, fontStyle: "italic", letterSpacing: -.6 }}>marathon</span>
            <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: 5, color: "#FF9A3D" }}>CLUB</span>
          </div>
          <button onClick={onExit} style={{ display: "flex", alignItems: "center", gap: 8, background: T.fill2, border: `1px solid ${T.separator}`, color: T.label2, borderRadius: 12, padding: "11px 12px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: FONT, marginBottom: 10 }}>← Exit</button>
          <div style={{ display: "flex", alignItems: "center", gap: 10, background: T.accentSoft, border: `1px solid ${T.accentLine}`, borderRadius: 12, padding: "10px 12px" }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={T.accentText} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" /></svg>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: T.label }}>Print Labels</div>
          </div>
          <div style={{ flex: 1 }} />
          <div style={{ background: T.fill2, border: `1px solid ${T.separator}`, borderRadius: 14, padding: "11px 12px" }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: totalLabels ? T.accentText : T.label3, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{totalLabels}</div>
            <div style={{ ...sg.groupLabel, fontSize: 11, marginTop: 4 }}>Labels queued</div>
          </div>
        </aside>

        {/* MAIN */}
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div style={{ padding: "20px 30px 18px", borderBottom: `1px solid ${T.separator}`, display: "flex", alignItems: "center", gap: 24 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...TYPE.title1 }}>Print Labels</div>
              <div style={{ fontSize: 13, color: T.label2, marginTop: 3 }}>Add products to the queue, set quantities, then print the batch — name · price · barcode.</div>
            </div>
            {searchEl}
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: "18px 30px 40px" }}>
            {toastEl}
            <div style={{ display: "flex", gap: 22, alignItems: "flex-start" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                {filtersEl}
                {gridEl}
              </div>
              <div style={{ width: 320, flexShrink: 0, position: "sticky", top: 0 }}>
                {queueEl}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── MOBILE — single column, queue inline above the grid ──
  return (
    <div style={{ minHeight: "100vh", background: "transparent", color: T.label, fontFamily: FONT, maxWidth: 880, margin: "0 auto", overflowX: "hidden", paddingBottom: 40 }}>
      {/* TOP BAR */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "50px 16px 12px" }}>
        <div onClick={onExit} className="sg-press"
          style={{ ...sg.quiet, borderRadius: R.pill, minHeight: 44, boxSizing: "border-box", padding: "0 14px", display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <span style={{ fontSize: 12, color: T.label2 }}>← Switch View</span>
        </div>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 11, color: T.label3, letterSpacing: "0.5px" }}>Viewing as:</div>
          <div style={{ fontSize: 16, fontWeight: 800, color: T.accentText, letterSpacing: "0.5px" }}>PRINT LABELS</div>
        </div>
        <div style={{ width: 92 }} />
      </div>

      <div style={{ padding: "0 16px 8px" }}>
        <div style={{ fontSize: 13.5, color: T.label2, marginBottom: 12 }}>Tap products to queue them, then print the batch — name · price · barcode.</div>
        {searchEl}
      </div>

      <div style={{ padding: "12px 16px 0" }}>
        {toastEl}
        {filtersEl}
        {cartItems.length > 0 && <div style={{ marginBottom: 16 }}>{queueEl}</div>}
        {gridEl}
      </div>
    </div>
  );
}

const qtyBtn = {
  width: 40, height: 44, borderRadius: 12, border: `1px solid ${T.separator}`, background: T.fill2,
  color: T.label, fontSize: 17, fontWeight: 800, lineHeight: 1, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONT,
};
