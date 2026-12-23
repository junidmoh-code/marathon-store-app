// ─── ENGINE: Add Product: the barcode printed on the box, taken off again ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.


export function makeClearBoxBarcode({ setForm }) {
  return /*@lift makeClearBoxBarcode*/() => setForm((f) => ({ ...f, printedBarcode: null }))/*@end makeClearBoxBarcode*/;
}
