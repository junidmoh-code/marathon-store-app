// ─── ENGINE: Add Product: the barcode printed on the box, read ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.


export function makeCaptureBoxBarcode({ setForm }) {
  return /*@lift makeCaptureBoxBarcode*/(code) => setForm((f) => ({ ...f, printedBarcode: code, printedBarcodeAuto: false }))/*@end makeCaptureBoxBarcode*/;
}
