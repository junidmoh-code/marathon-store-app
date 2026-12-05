// ─── THE SWITCH for the server-side Add Product save ─────────────────────────
//
// ON (the default): Save hands the product to the outbox (outboxBrowser.js) and the
// createProduct Cloud Function finishes it. OFF: the form's own save runs,
// exactly as it always has (App.jsx addProductOnce) — that code is untouched
// and stays as the fallback.
//
// It turns itself OFF for the rest of the session when the function answers
// "not found" (not deployed, or removed): the draft that found out goes red
// with one tap to put it back in the form, and the form then saves the old
// way. A developer can force it either way on one browser:
//     localStorage.setItem("mc.serverCreateProduct", "1")   // on
//     localStorage.setItem("mc.serverCreateProduct", "0")   // off (the old save)
//     localStorage.removeItem("mc.serverCreateProduct")     // the default below
// ON since 5 Dec 2026 (S25-FASTSAVE, Junid: "Save must be instant"). The old
// save made staff wait 20 s to 5 min on today's live saves, almost all of it
// photo uploads; this one clears the form at once.
export const SERVER_CREATE_PRODUCT_DEFAULT = true;

let missing = false;
export function noteServerCreateMissing() { missing = true; }

export function serverCreateProductOn() {
  if (missing) return false;
  try {
    const v = window.localStorage.getItem("mc.serverCreateProduct");
    if (v === "0") return false;
    if (v === "1") return true;
  } catch { /* no storage — the default */ }
  return SERVER_CREATE_PRODUCT_DEFAULT;
}
export function _resetServerCreateFlagForTests() { missing = false; }
