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
import { searchProducts } from "../../utils/productSearch";
import { formatSize } from "../../utils/sizeLabel";
import { SizeTag } from "../SizeTag";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
/*@engine*/
import {
  useCountSessionEngine,
} from "./CountSession.engine.jsx";
/*@engine end*/

function Thumb({ product }) {
  const url = primaryPhotoUrl(product);
  if (url) return <PrimaryPhoto product={product} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }}
    style={{ width: 34, height: 34, objectFit: "cover", borderRadius: 7, flexShrink: 0 }} />;
  return <div style={{ width: 34, height: 34, borderRadius: 7, background: "rgba(120,150,255,.08)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>👟</div>;
}

export default function CountSession({ products, registry, actorRole }) {/*@lifted useCountSessionEngine (CountSession.engine.jsx)*/
  const {
    loc, setLoc, setProductId, q, setQ, counts, setCounts, busy, toast, product, sizes, matches, curQty, curState, commit,
  } = useCountSessionEngine({ products, registry, actorRole });/*@back*/

  return (
    <div>
      <Card>
        <Field label="Location"><LocationPicker registry={registry} value={loc} onChange={setLoc} /></Field>
        <Field label="Product">
          {product ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, background: CARD, border: BORDER, borderRadius: 9, padding: "7px 10px" }}>
              <Thumb product={product} />
              <div style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{product.name}</div>
              <button onClick={() => { setProductId(""); setCounts({}); setQ(""); }}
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
                    <button key={p.id} onClick={() => { setProductId(p.id); setCounts({}); setQ(""); }}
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
      </Card>

      {!loc || !product ? (
        <Empty>Pick a location and product to start counting. Coverage is per-size — count what you have, leave the rest.</Empty>
      ) : (
        <Card>
          <div style={{ fontSize: 11, color: GRAY, marginBottom: 8, textTransform: "uppercase", letterSpacing: ".04em" }}>
            Counted quantity per size
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(78px, 1fr))", gap: 8 }}>
            {sizes.map(s => {
              const live = curState(s) === "live";
              return (
                <div key={s}>
                  <div style={{ fontSize: 12, color: "#fff", marginBottom: 2, textAlign: "center" }}>
                    <SizeTag size={s} item={product} /> <span style={{ fontSize: 9, color: live ? GREEN : AMBER }}>{live ? "live" : curState(s)[0]}</span>
                  </div>
                  <div style={{ fontSize: 9, color: GRAY, textAlign: "center", marginBottom: 2 }}>sys {curQty(s)}</div>
                  <NumberInput value={counts[s] ?? ""} onChange={(v) => setCounts(c => ({ ...c, [s]: v }))} placeholder="count" />
                </div>
              );
            })}
          </div>
          <button onClick={commit} disabled={busy} style={{ ...bGreen, width: "100%", marginTop: 14, opacity: busy ? 0.6 : 1 }}>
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
