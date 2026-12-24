// ─── ENGINE of SavingProductsList.jsx ───
// Moved out of SavingProductsList.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useSavingRowEngine: what one product on its way to the server says
import { QUEUED, CREATED, REJECTED } from "./outboxCore";

/*@lift core1*/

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
}/*@end core1*/

export function useSavingRowEngine({ d, onFix, onReceived }) {/*@lift useSavingRowEngine*/
  const res = d.result || null;
  const warnings = res ? (res.warnings || []).map(warningText).filter(Boolean) : [];
  const rejected = d.status === REJECTED;
  const waiting = d.status === QUEUED && d.error && d.error.retrying && !d.sending;
  const status = rejected ? ["Not saved", "rgba(239,68,68,.2)", "#FCA5A5"]
    // On the phone's disk already = it cannot be lost, so it says Saved at once
    // (S25-FASTSAVE, Junid: "Saved within about 1 second"); the server part is
    // named plainly beside it, and the SKU appears when the server answers.
    : d.status === QUEUED ? (!d.onDisk ? [waiting ? "Waiting for signal…" : "Saving…", "rgba(251,191,36,.16)", "#FBBF24"]
      : [waiting ? "Saved on this phone · waiting for signal" : "Saved on this phone · sending…", "rgba(74,127,255,.18)", "#9DBCFF"])
    : d.status === CREATED ? [d.extras && d.extras.form && d.extras.form.photoBlob ? "Saved · sending photo…" : "Saved · finishing…", "rgba(74,127,255,.18)", "#9DBCFF"]
    : ["Saved", "rgba(34,197,94,.16)", "#86EFAC"];/*@end useSavingRowEngine*/
  return {
    res, warnings, rejected, waiting, status,
  };
}
