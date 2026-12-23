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

// FIND BOX / UPLOAD BOX on a just-added shoe (S38-BOXFIX, 6 Dec 2026): the box its AI photos are made with.
const boxApi = { boxFind: async (data) => (await httpsCallable(functions, "boxFind", { timeout: 30_000 })(data)).data };
const boxBtn = { background: "rgba(255,255,255,.08)", color: "#fff", border: "1px solid rgba(255,255,255,.14)", borderRadius: 9, padding: "7px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" };

const FONT = "'Inter', -apple-system, sans-serif";

/** What a server warning means, in the words the old save's alerts used. */
export function warningText(w) {
  if (!w) return null;
  if (w.kind === "stock_not_received") {
    const what = [(w.sizes || []).join(", "), (w.zeros || []).length ? `zero cells for ${(w.zeros || []).join(", ")}` : ""].filter(Boolean).join("; ");
    return w.reason === "unknown_location"
      ? `Stock NOT received — that location is not known. Add it from Stock → Set Quantity: ${what}.`
      : `Stock NOT received — you may not have stock permission (stockRole). Add exactly these from Stock → Set Quantity: ${what}.`;
  }
  if (w.kind === "barcodes_not_minted") return "No shop barcode was made (stock permission needed). Ask an admin to open it from Stock → Barcodes and print a label.";
  if (w.kind === "printed_barcode_not_attached") {
    return `Barcode ${w.code} was NOT attached${w.reason === "conflict" ? ` — it is already on another product${w.otherProductId ? ` (${w.otherProductId})` : ""}` : ""}. `
      + (w.reason === "no_stock_role" ? "Stock permission is needed." : "A shop barcode was generated instead — print and stick a label on the box.");
  }
  if (w.kind === "style_code_taken") {
    return `Style code ${w.code} is already on another product${w.productId ? ` (${w.productId})` : ""}. Both now carry it — an admin should check whether it is the same shoe (merge) or a different colourway (keep both).`;
  }
  return null;
}

const pill = (bg, fg) => ({ background: bg, color: fg, borderRadius: 999, padding: "2px 9px", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" });
const btn = (bg, fg = "#fff") => ({ background: bg, color: fg, border: "none", borderRadius: 9, padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: FONT });

function Row({ d, onFix, onReceived }) {
  const res = d.result || null;
  const warnings = res ? (res.warnings || []).map(warningText).filter(Boolean) : [];
  const rejected = d.status === REJECTED;
  const waiting = d.status === QUEUED && d.error && d.error.retrying && !d.sending;
  const status = rejected ? ["Not saved", "rgba(239,68,68,.2)", "#FCA5A5"]
    // On the phone's disk already = it cannot be lost, so it says Saved at once
    // (S25-FASTSAVE, Junid: "Saved within about 1 second"); the server part is
    // named plainly beside it, and the SKU appears when the server answers.
    : d.status === QUEUED ? (!d.onDisk ? [waiting ? "Waiting for signal…" : "Saving…", "rgba(251,191,36,.16)", "#FBBF24"]
      : [waiting ? "Saved on this phone · waiting for signal" : "Saved on this phone · sending…", "rgba(232,115,10,.18)", "#FFC58F"])
    : d.status === CREATED ? [d.extras && d.extras.form && d.extras.form.photoBlob ? "Saved · sending photo…" : "Saved · finishing…", "rgba(232,115,10,.18)", "#FFC58F"]
    : ["Saved", "rgba(34,197,94,.16)", "#86EFAC"];
  return (
    <div data-saving-product={d.status} style={{ background: rejected ? "rgba(239,68,68,.08)" : "rgba(255,255,255,.04)", border: `1px solid ${rejected ? "rgba(239,68,68,.5)" : "rgba(255,255,255,.09)"}`, borderRadius: 12, padding: "10px 12px", marginBottom: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{d.name}</div>
          {res && <div style={{ fontSize: 11, color: "rgba(255,255,255,.64)", marginTop: 2 }}>SKU {res.sku}{res.received && res.received.length ? ` · received ${res.received.map((r) => `${r.size}×${r.added}`).join(", ")}` : ""}</div>}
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
          <div style={{ flex: 1, fontSize: 12, color: "rgba(255,255,255,.646)" }}>No connection to the server yet. It keeps trying by itself — nothing is lost.</div>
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
            <button onClick={() => onReceived(d)} style={btn("#E8730A")}>{res.recvLoc === "central" ? "Distribute / print labels" : res.printedBarcode ? "Received" : "Print labels"}</button>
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
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", color: "rgba(255,255,255,.634)", margin: "0 2px 6px" }}>NEW PRODUCTS</div>
      {drafts.map((d) => <Row key={d.key} d={d} onFix={onFix} onReceived={onReceived} />)}
    </div>
  );
}
export default memo(SavingProductsList);
