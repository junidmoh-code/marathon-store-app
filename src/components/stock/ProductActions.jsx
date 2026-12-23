// ─── ACT WHERE I SEE THE PRODUCT ─────────────────────────────────────────────
// (Owner spec 2026-08-31, BUILD 4.)
//
//   "I should never have to hunt through tabs for a product I am looking at."
//
// So every product card an admin can see carries the two actions that matter
// when a duplicate is in front of them: DEACTIVATE / REACTIVATE, and MERGE INTO
// ANOTHER. Both reuse what already exists — hubCleanupStore's deactivate /
// reactivate writers (one atomic multi-path update, payload owned by
// utils/deactivation.js) and the existing MergeProducts overlay, opened with
// this product already loaded as the loser. NOTHING new is written here.
//
// THREE RULES THIS FILE ENFORCES, all from the owner's spec:
//
//  1. DEACTIVATION WORKS REGARDLESS OF STOCK. "A phantom 1 unit is not a reason
//     to keep a dead product alive." The button is never disabled by a
//     quantity, and the flag write never touches a cell.
//
//  2. IF IT STILL HOLDS STOCK, THE CARD SAYS SO — per location, after the fact,
//     from a per-product read (stock/{loc}/{pid}) so this never costs a
//     whole-node read of /stock.
//
//  3. ZEROING THOSE CELLS IS A SEPARATE, DELIBERATE ACTION. Never silent, never
//     folded into the deactivate tap: its own button, its own confirm naming
//     the exact units, and every cell goes through applyMovement as a negative
//     `adjustment` carrying a reason — one movement per cell, in the ledger,
//     reversible by the same route as any other adjustment.
//
// Admin-gated (stockRole admin or super-admin) — the same gate the Leftovers
// tab's deactivate action uses.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { get, ref } from "firebase/database";
import { database } from "../../firebase";
import { usePermissions } from "../PermissionsContext";
import { useLocations } from "./useStock";
import { labelFor, allLocationIds } from "./locations";
import { deactivateProduct, reactivateProduct, loadAllStock } from "./hubCleanupStore";
import { applyMovement } from "./applyMovement";
import { isDeactivated, deactivationLine } from "../../utils/deactivation";
import { decodeSizeKey } from "../../utils/sizeKey";
import { formatSize } from "../../utils/sizeLabel";
import MergeProducts from "./MergeProducts.jsx";
import { GLASS_SOLID, GRAY, GREEN, RED, AMBER, BLUE_L, BORDER, FONT, bGreen, bRed, bGray, bBlue } from "./ui";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
/*@engine*/
import {
  useCanRetireProducts, useProductActionSheetEngine,
} from "./ProductActions.engine.jsx";
export {
  useCanRetireProducts,
} from "./ProductActions.engine.jsx";
/*@engine end*/
/*@lifted core1: useCanRetireProducts (ProductActions.engine.jsx)*/

/** The chip every surface prints on a deactivated product. One look, one word. */
export function DeactivatedChip({ small = false }) {
  return (
    <span style={{
      marginLeft: 6, fontSize: small ? 10 : 11, fontWeight: 800, letterSpacing: ".06em",
      padding: small ? "2px 6px" : "2px 7px", borderRadius: 6,
      background: "rgba(150,160,190,.18)", border: "1px solid rgba(150,160,190,.4)",
      color: "#B9C0D4", verticalAlign: "middle", whiteSpace: "nowrap",
    }}>DEACTIVATED</span>
  );
}

/**
 * The "⋯" affordance that opens the sheet. Renders NOTHING for a non-admin, so
 * a card can drop it in unconditionally.
 */
export function ProductActionsButton({ product, products, onChanged, style }) {
  const canRetire = useCanRetireProducts();
  const [open, setOpen] = useState(false);
  if (!canRetire || !product || !product.id) return null;
  return (
    <>
      <button
        aria-label={`Actions for ${product.name}`}
        title="Deactivate, reactivate or merge this product"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        style={{
          width: 30, height: 30, borderRadius: 8, cursor: "pointer", padding: 0,
          border: "1px solid rgba(255,255,255,.18)", background: "rgba(0,0,0,.55)",
          color: "#fff", fontSize: 16, fontWeight: 800, lineHeight: 1,
          display: "flex", alignItems: "center", justifyContent: "center", ...style,
        }}>⋯</button>
      {open && (
        <ProductActionSheet product={product} products={products}
                            onChanged={onChanged} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

// A stopPropagation wrapper: these sheets open from cards whose own onClick adds
// the product to a cart. Every click inside must die here.
const swallow = (e) => e.stopPropagation();

export function ProductActionSheet({ product, products = [], onChanged, onClose }) {/*@lifted useProductActionSheetEngine (ProductActions.engine.jsx)*/
  const {
    registry, held, busy, note, confirmZero, setConfirmZero, merge, setMerge, mergeStock, setMergeStock, deactivated, locs, totalHeld, doToggle, doZero,
    openMerge,
  } = useProductActionSheetEngine({ product, products, onChanged, onClose });/*@back*/

  if (merge) {
    return (
      <div onClick={swallow}>
        <MergeProducts initialLoser={product} products={products} allStock={mergeStock} registry={registry}
                       onEnsureStock={async () => {
                         const loaded = await loadAllStock(locs);
                         setMergeStock(loaded);
                         return loaded;
                       }}
                       onClose={() => { setMerge(false); onClose && onClose(); }}
                       onMerged={() => { setMerge(false); if (onChanged) onChanged(); onClose && onClose(); }} />
      </div>
    );
  }

  return (
    <div onClick={(e) => { swallow(e); onClose && onClose(); }}
         style={{ position: "fixed", inset: 0, zIndex: 1400, background: "rgba(0,0,0,.8)",
                  display: "flex", alignItems: "center", justifyContent: "center", padding: 16, fontFamily: FONT }}>
      <div onClick={swallow} style={{ ...GLASS_SOLID, width: "min(520px, 100%)", maxHeight: "86vh", overflowY: "auto", padding: 18 }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 14 }}>
          {product.photoUrl
            ? <PrimaryPhoto product={product} alt="" style={{ width: 60, height: 60, objectFit: "cover", borderRadius: 10, flexShrink: 0 }} />
            : <div style={{ width: 60, height: 60, borderRadius: 10, background: "rgba(120,150,255,.08)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, flexShrink: 0 }}>👟</div>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: "#fff", lineHeight: 1.25 }}>
              {product.name}{deactivated && <DeactivatedChip />}
            </div>
            {deactivated && <div style={{ fontSize: 12, color: GRAY, marginTop: 3 }}>{deactivationLine(product)}</div>}
          </div>
          <button onClick={() => onClose && onClose()} style={{ ...bGray, padding: "6px 10px" }}>Close</button>
        </div>

        {/* WHAT IT STILL HOLDS — said plainly, never used to block the action. */}
        <div style={{ border: BORDER, borderRadius: 12, padding: 12, marginBottom: 14 }}>
          {held === null ? (
            <div style={{ fontSize: 12.5, color: GRAY }}>Checking what it holds…</div>
          ) : totalHeld === 0 ? (
            <div style={{ fontSize: 12.5, color: GRAY }}>Holds no stock anywhere.</div>
          ) : (
            <>
              <div style={{ fontSize: 13, fontWeight: 700, color: AMBER, marginBottom: 6 }}>
                Still holds {totalHeld} unit{totalHeld === 1 ? "" : "s"}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {held.map((r) => (
                  <span key={r.loc} style={{ fontSize: 11.5, fontWeight: 700, color: BLUE_L, background: "rgba(74,127,255,.1)", border: "1px solid rgba(74,127,255,.3)", borderRadius: 999, padding: "3px 9px" }}>
                    {labelFor(r.loc, registry)} {r.qty}
                    <span style={{ color: GRAY, fontWeight: 600 }}>
                      {" "}({r.sizes.map((s) => `${formatSize(decodeSizeKey(s.sizeKey))}×${s.qty}`).join(" ")})
                    </span>
                  </span>
                ))}
              </div>
              <div style={{ fontSize: 11.5, color: GRAY, marginTop: 8, lineHeight: 1.45 }}>
                Stock does not block deactivation — a phantom unit is not a reason to keep a dead
                product alive. Zeroing these cells is a separate, deliberate action below.
              </div>
            </>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <button disabled={busy} onClick={doToggle}
                  style={{ ...(deactivated ? bGreen : bRed), padding: "13px 14px", fontSize: "0.95rem", opacity: busy ? 0.55 : 1 }}>
            {deactivated ? "Reactivate — put it back on the lists" : "Deactivate — retire this finished line"}
          </button>

          <button disabled={busy} onClick={openMerge}
                  style={{ ...bBlue, padding: "13px 14px", fontSize: "0.95rem", opacity: busy ? 0.55 : 1 }}>
            Merge into another product…
          </button>

          {totalHeld > 0 && (confirmZero ? (
            <div style={{ border: "1px solid rgba(248,113,113,.4)", borderRadius: 12, padding: 12 }}>
              <div style={{ fontSize: 12.5, color: "#fff", marginBottom: 10, lineHeight: 1.5 }}>
                Zero <strong>{totalHeld}</strong> unit{totalHeld === 1 ? "" : "s"} across{" "}
                {held.length} location{held.length === 1 ? "" : "s"}? Each cell is written as a
                negative adjustment with a reason — it lands in the ledger and can be adjusted back.
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button disabled={busy} onClick={doZero} style={{ ...bRed, flex: 1 }}>
                  {busy ? "Zeroing…" : "Yes, zero them"}
                </button>
                <button disabled={busy} onClick={() => setConfirmZero(false)} style={{ ...bGray, flex: 1 }}>Cancel</button>
              </div>
            </div>
          ) : (
            <button disabled={busy} onClick={() => setConfirmZero(true)}
                    style={{ ...bGray, padding: "11px 14px", opacity: busy ? 0.55 : 1 }}>
              Zero its {totalHeld} remaining unit{totalHeld === 1 ? "" : "s"} (separate action)
            </button>
          ))}
        </div>

        {note && (
          <div style={{ marginTop: 12, fontSize: 12.5, fontWeight: 600, color: note.tone === "err" ? RED : GREEN }}>
            {note.text}
          </div>
        )}
      </div>
    </div>
  );
}
