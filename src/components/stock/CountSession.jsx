// ─── COUNT SESSION ────────────────────────────────────────────────────────────
// Physical-count entry for seeding / recount. Pick a location + product, enter the
// counted quantity per size, commit. Each counted size becomes an `adjustment`
// (reason initial_count/recount) that moves the cell to the counted value AND marks
// it `live` — so partial coverage is normal (per-cell state). A count equal to the
// current value (or a true zero) flips state via setCellState without a movement.

import { runPerCell } from "../../utils/perCellParallel";
import { stockSizeKey } from "../../utils/sizeKey";
import React, { useState, useMemo, useEffect } from "react";
import { applyMovement, setCellState } from "./applyMovement";
import { setUpdateBusy } from "../../update/updateChecker";
import { useStockCells } from "./useStock";
import { activeLocations } from "./locations";
import { Card, Field, LocationPicker, NumberInput, Toast, Empty } from "./widgets";
import { GRAY, GREEN, AMBER, BLUE_L, BORDER, CARD, bGreen, input } from "./ui";
import { T, sg } from "../../theme/tokens";
import { searchProducts } from "../../utils/productSearch";
import { formatSize } from "../../utils/sizeLabel";
import { SizeTag } from "../SizeTag";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";

function Thumb({ product }) {
  const url = primaryPhotoUrl(product);
  if (url) return <PrimaryPhoto product={product} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }}
    style={{ width: 34, height: 34, objectFit: "cover", background: T.elev3, borderRadius: 7, flexShrink: 0 }} />;
  return <div style={{ width: 34, height: 34, borderRadius: 7, background: T.elev3, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>👟</div>;
}

export default function CountSession({ products, registry, actorRole }) {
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
  };

  return (
    <div>
      <Card>
        <Field label="Location"><LocationPicker registry={registry} value={loc} onChange={setLoc} /></Field>
        <Field label="Product">
          {product ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, background: sg.well.background, border: sg.well.border, borderRadius: 14, padding: "8px 10px" }}>
              <Thumb product={product} />
              <div style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{product.name}</div>
              <button onClick={() => { setProductId(""); setCounts({}); setQ(""); }}
                style={{ background: sg.quiet.background, border: sg.quiet.border, borderRadius: 999, padding: "10px 14px", color: BLUE_L, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Change</button>
            </div>
          ) : (
            <>
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search product or barcode…"
                style={{ ...input, width: "100%", boxSizing: "border-box" }} />
              {q.trim() && (
                <div style={{ marginTop: 6, maxHeight: 240, overflowY: "auto", display: "flex", flexDirection: "column", gap: 5 }}>
                  {matches.length === 0 ? (
                    <div style={{ fontSize: 12, color: GRAY, padding: "6px 2px" }}>No products match “{q.trim()}”.</div>
                  ) : matches.map(p => (
                    <button key={p.id} onClick={() => { setProductId(p.id); setCounts({}); setQ(""); }}
                      style={{ display: "flex", alignItems: "center", gap: 9, textAlign: "left", background: sg.well.background, border: sg.well.border, borderRadius: 12, padding: "8px 10px", minHeight: 48, flexShrink: 0, cursor: "pointer" }}>
                      <Thumb product={p} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                        {p.category && <div style={{ fontSize: 11, color: GRAY }}>{p.category}</div>}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </Field>
      </Card>

      {!loc || !product ? (
        <Empty>Pick a location and product to start counting. Coverage is per-size — count what you have, leave the rest.</Empty>
      ) : (
        <Card>
          <div style={{ ...sg.groupLabel, fontSize: 11, marginBottom: 12 }}>
            Counted quantity per size
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(78px, 1fr))", gap: 8 }}>
            {sizes.map(s => {
              const live = curState(s) === "live";
              return (
                <div key={s}>
                  <div style={{ fontSize: 15, fontWeight: 800, color: "#fff", marginBottom: 2, textAlign: "center", fontVariantNumeric: "tabular-nums" }}>
                    <SizeTag size={s} item={product} /> <span style={{ fontSize: 11, fontWeight: 600, color: live ? GREEN : AMBER }}>{live ? "live" : curState(s)[0]}</span>
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T.label2, textAlign: "center", marginBottom: 4, fontVariantNumeric: "tabular-nums" }}>sys {curQty(s)}</div>
                  <NumberInput value={counts[s] ?? ""} onChange={(v) => setCounts(c => ({ ...c, [s]: v }))} placeholder="count" />
                </div>
              );
            })}
          </div>
          <button onClick={commit} disabled={busy} style={{ ...bGreen, ...sg.primary, width: "100%", minHeight: 48, fontSize: "0.95rem", marginTop: 16, opacity: busy ? 0.6 : 1 }}>
            {busy ? "Committing…" : "Commit counts → live"}
          </button>
          <div style={{ fontSize: 11, color: GRAY, marginTop: 8 }}>
            “sys” = what the system currently holds. The difference is recorded as an adjustment; the cell becomes <span style={{ color: GREEN }}>live</span>.
          </div>
        </Card>
      )}
      <Toast msg={toast} />
    </div>
  );
}
