// The small "saving" list on the Admin products screen: every product the
// Add Product form has handed to the outbox, until it has fully landed.
//
// It shows the truth and nothing else — "Saving…" until the SERVER has
// answered, the SKU once it has, and in red, in the server's own words,
// anything a person has to look at. Nothing here needs a tap for a product to
// save: the buttons are for the two things only a person can decide (fix a
// refused product; what to do with stock that just arrived).
import { memo } from "react";
import { useSavingProducts, outbox } from "./outboxBrowser";
import { QUEUED, CREATED, DONE, REJECTED } from "./outboxCore";
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";
import FindBox, { UploadBox, hasBoxTools, boxKindOf } from "../components/shared/FindBox";
/*@engine*/
import {
  useSavingRowEngine,
} from "./SavingProductsList.engine.jsx";
export {
  warningText,
} from "./SavingProductsList.engine.jsx";
/*@engine end*/

// FIND BOX / UPLOAD BOX on a just-added shoe (S38-BOXFIX, 6 Dec 2026): the box its AI photos are made with.
const boxApi = { boxFind: async (data) => (await httpsCallable(functions, "boxFind", { timeout: 30_000 })(data)).data };
const boxBtn = { background: "rgba(255,255,255,.08)", color: "#fff", border: "1px solid rgba(255,255,255,.14)", borderRadius: 9, padding: "7px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" };

const FONT = "'Inter', -apple-system, sans-serif";
/*@lifted core1: warningText (SavingProductsList.engine.jsx)*/

const pill = (bg, fg) => ({ background: bg, color: fg, borderRadius: 999, padding: "2px 9px", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" });
const btn = (bg, fg = "#fff") => ({ background: bg, color: fg, border: "none", borderRadius: 9, padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: FONT });

function Row({ d, onFix, onReceived }) {/*@lifted useSavingRowEngine (SavingProductsList.engine.jsx)*/
  const {
    res, warnings, rejected, waiting, status,
  } = useSavingRowEngine({ d, onFix, onReceived });/*@back*/
  return (
    <div data-saving-product={d.status} style={{ background: rejected ? "rgba(239,68,68,.08)" : "rgba(255,255,255,.04)", border: `1px solid ${rejected ? "rgba(239,68,68,.5)" : "rgba(255,255,255,.09)"}`, borderRadius: 12, padding: "10px 12px", marginBottom: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{d.name}</div>
          {res && <div style={{ fontSize: 11, color: "rgba(255,255,255,.5)", marginTop: 2 }}>SKU {res.sku}{res.received && res.received.length ? ` · received ${res.received.map((r) => `${r.size}×${r.added}`).join(", ")}` : ""}</div>}
        </div>
        <span style={pill(status[1], status[2])}>{status[0]}</span>
      </div>
      {d.unsaved && d.status !== DONE && (
        <div style={{ fontSize: 12, color: "#FBBF24", marginTop: 6 }}>
          {d.status === QUEUED ? "This phone could not keep a copy. Keep the app open until it says Saved."
            : d.status === CREATED ? "This phone could not keep a copy. Keep the app open until the photo has gone."
            : "This phone could not keep a copy. Tap Fix before closing the app, or what was typed is lost."}
        </div>
      )}
      {waiting && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
          <div style={{ flex: 1, fontSize: 12, color: "rgba(255,255,255,.55)" }}>No connection to the server yet. It keeps trying by itself — nothing is lost.</div>
          <button onClick={() => outbox.retryNow(d.key)} style={btn("rgba(255,255,255,.1)")}>Try now</button>
        </div>
      )}
      {rejected && (
        <>
          <div style={{ fontSize: 13, color: "#FCA5A5", marginTop: 6, fontWeight: 600 }}>
            {d.error && d.error.featureMissing ? "The quick save is not available right now. Open it in the form and save again — everything you entered is kept." : (d.error && d.error.message) || "The server refused this product."}
          </div>
          <div style={{ marginTop: 8 }}>
            <button onClick={() => onFix(d.key)} style={btn("#EF4444")}>Open in the form — everything is kept</button>
          </div>
        </>
      )}
      {d.status === CREATED && d.followError && (
        <div style={{ fontSize: 12, color: "#FBBF24", marginTop: 6 }}>The product is saved. Its photo is still being sent — it keeps trying by itself.</div>
      )}
      {warnings.map((w, i) => <div key={i} style={{ fontSize: 13, color: "#FCA5A5", marginTop: 6, fontWeight: 600 }}>{w}</div>)}
      {(d.notes || []).map((n, i) => <div key={`n${i}`} style={{ fontSize: 12, color: "rgba(255,255,255,.6)", marginTop: 6 }}>{n}</div>)}
      {res && (d.status === CREATED || d.status === DONE) && (
        <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
          {res.received && res.received.length > 0 && (
            <button onClick={() => onReceived(d)} style={btn("#4A7FFF")}>{res.recvLoc === "central" ? "Distribute / print labels" : res.printedBarcode ? "Received" : "Print labels"}</button>
          )}
          {d.payload && d.payload.productId && d.payload.form && hasBoxTools({ categoryKey: d.payload.form.categoryKey, category: d.payload.form.category, name: d.name }) && (
            <>
              <FindBox r={{ pid: d.payload.productId, name: d.name }} kind={boxKindOf({ categoryKey: d.payload.form.categoryKey, category: d.payload.form.category, name: d.name })} api={boxApi} style={boxBtn} />
              <UploadBox pid={d.payload.productId} kind={boxKindOf({ categoryKey: d.payload.form.categoryKey, category: d.payload.form.category, name: d.name })} api={boxApi} style={boxBtn} />
            </>
          )}
          {d.status === DONE && <button onClick={() => outbox.dismiss(d.key)} style={btn("rgba(255,255,255,.08)", "rgba(255,255,255,.7)")}>{warnings.length ? "Understood" : "Hide"}</button>}
        </div>
      )}
    </div>
  );
}

function SavingProductsList({ onFix, onReceived }) {
  const drafts = useSavingProducts();
  if (!drafts.length) return null;
  return (
    <div data-saving-products style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", color: "rgba(255,255,255,.45)", margin: "0 2px 6px" }}>NEW PRODUCTS</div>
      {drafts.map((d) => <Row key={d.key} d={d} onFix={onFix} onReceived={onReceived} />)}
    </div>
  );
}
export default memo(SavingProductsList);
