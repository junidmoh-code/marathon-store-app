// ─── P18-labels: WHAT THE BUTTONS DO (S145-REDESIGN) ─────────────────────────
// Only calls into the lifted engines of today's screens (BarcodeCatalog, BarcodePrint,
// PriceLabels), with the same arguments today's screens give them. Kept apart from
// the drawing so src/next/screens/P18-labels.test.jsx can run these very functions
// beside today's screens and compare what goes to the printer, byte for byte.
// No kit, no data of its own: nothing here reads, writes or prints by itself.
import { keyOf } from "../../components/stock/BarcodeCatalog.engine.jsx";
import { newLine } from "../../components/stock/PriceLabels.engine.jsx";

/** Junid, 23 Dec 22:55: a button that writes goes in switched off, with "Not tested yet" beside it, until its
 *  same-writes test AND its review have passed. Barcode printing reserves codes (/products_meta, /products/<id>/barcodes,
 *  /barcodes) and Test Print / a failed USB connect write printer_diag: those buttons wait for this. Price labels write
 *  nothing to the database and are not held back. Turn on only after writes/P18-labels.mjs passed and the review said yes. */
export const WRITES_READY = false;
/** The test build runs on made-up data (window.__qa is its fake database): there the buttons work, so the tests can prove them (as P08). */
export const writesOn = () => WRITES_READY || (typeof window !== "undefined" && !!window.__qa);
export const NOT_TESTED = "Not tested yet";

/** The props today's App.jsx gives <BarcodeCatalog products canMint myShop /> (src/App.jsx, role BARCODES):
 *  products, canMint and myShop are the same values of useAppEngine() (src/engine/root.jsx:94 for canMint). */
export const catalogArgs = (app, onExit) => ({ products: app.products, canMint: app.canMint, onExit, myShop: app.myShop });

/** A size tapped: today's checkbox. On a wide screen (>= 1024, the old Barcode Studio) the tap also picks the
 *  label preview, which reads that size's code (getBarcode) exactly as the Studio does; on a phone it does not. */
export function tapSize(E, p, size) {
  E.toggle(p, size);
  if (E.wide) E.setLastKey(keyOf(p.id, size));
}
/** Copies of one chosen size. The old field keeps the text as typed; an empty field is "". */
export function setCopies(E, k, n) {
  E.setCount(k, n == null ? "" : String(n));
  if (E.wide) E.setLastKey(k);
}
/** Clear: today's phone screen empties the selection; the Studio also forgets the preview. */
export function clearChosen(E) {
  E.setSel({});
  if (E.wide) E.setLastKey(null);
}
/** The Studio's print tray (wide screens, BarcodeCatalog.jsx drawing): a tap on a line previews it, ✕ takes it out. */
export const previewChosen = (E, k) => E.setLastKey(k);
export function removeChosen(E, k, it) {
  E.toggle({ id: it.productId }, it.size);
  if (E.lastKey === k) E.setLastKey(null);
}
/** Print: today's doPrint, unchanged (connect first, then reserve or read each code, then printLabels). */
export const printChosen = (E) => E.doPrint();
/** Test print (Phomemo only, as today). */
export const testPrint = (E) => E.doTest();
/** Today's printer buttons: an unsupported printer cannot be picked. */
export function pickPrinter(E, t) { if (t?.supported()) E.setTransport(t.id); }

/** The print sheet after stock is added: today's App.jsx gives BarcodePrint these props. */
export const printSheetArgs = (product, items, onClose) => ({ product, items, onClose });
export const tickSize = (P, size, on) => P.setSel((s) => ({ ...s, [size]: on }));
export const setSheetCopies = (P, size, n) => P.setCounts((c) => ({ ...c, [size]: n == null ? "" : String(n) }));
export const printSheet = (P) => P.doPrint();

/** Price labels: what today's inputs and buttons do to the list (src/components/stock/PriceLabels.jsx). */
export const priceArgs = (onExit) => ({ onExit });
export const addLine = (L) => L.setLines((ls) => [...ls, newLine()]);
export const tickAll =(L, on) => L.setLines((ls) => ls.map((l) => ({ ...l, on })));
export const editLine = (L, id, patch) => L.edit(id, patch);
export const onlyDigits = (t) => t.replace(/\D/g, "");
export const printPrices = (L) => L.print();
