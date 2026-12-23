// ─── SET QUANTITY (location-aware) ────────────────────────────────────────────
// Admin per-location on-hand entry, product-first: pick a product, pick a LOCATION,
// see each size's CURRENT on-hand at THAT location, and type the new count. Each
// changed size writes the one /stock/{loc}/{productId}/{size} cell via applyMovement
// — the system's ONE writer — so the number set here is the exact same cell the
// Locator, Count, POS and barcode card read and write. Setting a count touches only
// the chosen location; the same product+size holds independent counts at every other
// location. Entry, overview and detail can never disagree: one path, one writer.
//
// The chip chooses how the change is recorded (and the movement type):
//   • Received        → `received`   (additive — a stock receipt)
//   • Opening balance → `opening`    (additive — one-time opening count)
//   • Stock-take      → `adjustment` (signed — reconcile to a counted value)
//   • Correction      → `adjustment` (signed — fix an error, up or down)
// Received/Opening may only INCREASE a count; if the entered value is lower we warn
// and ask the admin to switch to Correction rather than silently relabel. Every
// write carries delta + before/after old→new + the chip as the reason, to the
// immutable /stock_movements ledger. Admin-only (the rule layer also gates these
// types by stockRole).

import React, { useState, useMemo } from "react";
import { applyMovement } from "./applyMovement";
import { useStockCells } from "./useStock";
import { transferTargets, RECEIVING_DEFAULT } from "./locations";
import { Card, Field, LocationPicker, NumberInput, TextInput, Toast, Empty } from "./widgets";
import { GRAY, GREEN, RED, BLUE_L, BORDER, CARD, bGreen, bGhost, tabOn, tabOff, input } from "./ui";
import { searchProducts } from "../../utils/productSearch";
import { formatSize } from "../../utils/sizeLabel";
import { SizeTag } from "../SizeTag";
import BarcodePrint from "./BarcodePrint";
import InitialDistributionWizard from "./InitialDistributionWizard";
import { requestIntakePopup } from "./intakeRestock";
import { intakeDistributes } from "./intakeKinds";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
/*@engine*/
import {
  useSetQuantityEngine,
} from "./SetQuantity.engine.jsx";
/*@engine end*/

function Thumb({ product }) {
  const url = primaryPhotoUrl(product);
  if (url) return <PrimaryPhoto product={product} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }}
    style={{ width: 34, height: 34, objectFit: "cover", borderRadius: 7, flexShrink: 0 }} />;
  return <div style={{ width: 34, height: 34, borderRadius: 7, background: "rgba(120,150,255,.08)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>👟</div>;
}
/*@lifted core1: INTENTS (SetQuantity.engine.jsx)*/

export default function SetQuantity({ products, registry, actorRole, isAdmin, canStock = isAdmin }) {/*@lifted useSetQuantityEngine (SetQuantity.engine.jsx)*/
  const {
    setProductId, q, setQ, loc, setLoc, targets, setTargets, intentKey, setIntentKey, note, setNote, busy, toast, lastSaved, setLastSaved, printOpen,
    setPrintOpen, distribOpen, setDistribOpen, intents, intent, product, sizes, matches, curQty, pendingChanges, commit,
  } = useSetQuantityEngine({ products, registry, actorRole, isAdmin, canStock });/*@back*/

  if (!canStock) return <Empty>Setting on-hand quantity needs a stock role (warehouse or admin).</Empty>;

  return (
    <div>
      <Card>
        <Field label="Product">
          {product ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, background: CARD, border: BORDER, borderRadius: 9, padding: "7px 10px" }}>
              <Thumb product={product} />
              <div style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{product.name}</div>
              <button onClick={() => { setProductId(""); setTargets({}); setLastSaved(null); setQ(""); }}
                style={{ background: "transparent", border: "1px solid rgba(60,110,255,.3)", borderRadius: 8, padding: "5px 10px", color: BLUE_L, fontSize: 11.5, cursor: "pointer" }}>Change</button>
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
                    <button key={p.id} onClick={() => { setProductId(p.id); setTargets({}); setLastSaved(null); setQ(""); }}
                      style={{ display: "flex", alignItems: "center", gap: 9, textAlign: "left", background: CARD, border: BORDER, borderRadius: 9, padding: "6px 9px", cursor: "pointer" }}>
                      <Thumb product={p} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                        {p.category && <div style={{ fontSize: 10, color: GRAY }}>{p.category}</div>}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </Field>
        <Field label="Location">
          <LocationPicker registry={registry} value={loc} onChange={(v) => { setLoc(v); setTargets({}); }} filter={transferTargets} />
        </Field>
      </Card>

      {!product || !loc ? (
        <Empty>Pick a product and a location to set on-hand quantity per size. Each location keeps its own count.</Empty>
      ) : sizes.length === 0 ? (
        <Empty>This product has no sizes configured. Add sizes to the product first.</Empty>
      ) : (
        <Card>
          <Field label="How is this change recorded?">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {intents.map(i => (
                <button key={i.key} type="button" onClick={() => setIntentKey(i.key)} style={intentKey === i.key ? tabOn : tabOff}>
                  {i.label}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 10, color: GRAY, marginTop: 5 }}>
              {intent.additive
                ? `Logged as “${intent.reason}” — adds to the current count (can't reduce it).`
                : `Logged as “${intent.reason}” — sets the count to the entered value (up or down).`}
            </div>
          </Field>

          <div style={{ fontSize: 11, color: GRAY, margin: "10px 0 8px", textTransform: "uppercase", letterSpacing: ".04em" }}>
            New count per size
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(82px, 1fr))", gap: 8 }}>
            {sizes.map(s => {
              const cur = curQty(s);
              const raw = targets[s];
              const touched = raw != null && String(raw).trim() !== "" && /^\d+$/.test(String(raw).trim());
              const delta = touched ? parseInt(raw, 10) - cur : 0;
              const badDir = touched && intent.additive && delta < 0;   // receipt/opening can't reduce
              return (
                <div key={s}>
                  <div style={{ fontSize: 12, color: "#fff", marginBottom: 2, textAlign: "center" }}><SizeTag size={s} item={product} /></div>
                  <div style={{ fontSize: 9, color: GRAY, textAlign: "center", marginBottom: 2 }}>now {cur}</div>
                  <NumberInput value={raw ?? ""} onChange={(v) => setTargets(t => ({ ...t, [s]: v }))} placeholder="set to" />
                  <div style={{ fontSize: 9, textAlign: "center", marginTop: 2, height: 12,
                    color: !touched || delta === 0 ? "transparent" : badDir ? RED : delta > 0 ? GREEN : RED }}>
                    {badDir ? "can't reduce" : delta > 0 ? `+${delta}` : delta}
                  </div>
                </div>
              );
            })}
          </div>

          <Field label="Note (optional)">
            <TextInput value={note} onChange={setNote} placeholder="PO #, found in back, damaged …" />
          </Field>

          <button onClick={commit} disabled={busy || !pendingChanges.length} style={{ ...bGreen, width: "100%", marginTop: 6, opacity: (busy || !pendingChanges.length) ? 0.55 : 1 }}>
            {busy ? "Saving…" : pendingChanges.length ? `${intent.label} — ${pendingChanges.length} size${pendingChanges.length > 1 ? "s" : ""}` : "Enter a new count"}
          </button>

          <div style={{ fontSize: 11, color: GRAY, marginTop: 8 }}>
            “now” = current on-hand at this location only (the one source of truth). Each change is recorded with
            old→new and the reason as a <span style={{ color: BLUE_L }}>{intent.type}</span> movement.
          </div>

          {lastSaved && product && lastSaved.productId === product.id && (
            <button onClick={() => setPrintOpen(true)} style={{ ...bGhost, width: "100%", marginTop: 10 }}>
              🏷️ Print barcodes — {lastSaved.items.length} size{lastSaved.items.length > 1 ? "s" : ""} just saved
            </button>
          )}
        </Card>
      )}

      {distribOpen && product && (
        <InitialDistributionWizard
          product={product}
          onClose={() => setDistribOpen(false)}
        />
      )}
      {printOpen && lastSaved && (
        <BarcodePrint
          product={{ id: lastSaved.productId, name: lastSaved.productName, photoUrl: lastSaved.photoUrl }}
          items={lastSaved.items}
          onClose={() => setPrintOpen(false)}
        />
      )}

      <Toast msg={toast} />
    </div>
  );
}
