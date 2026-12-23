// ─── P18-labels: WHAT THE BUTTONS DO (S145-REDESIGN) ─────────────────────────
// Only calls into the lifted engines of today's screens (BarcodeCatalog, BarcodePrint,
// PriceLabels), with the same arguments today's screens give them. Kept apart from
// the drawing so src/next/screens/P18-labels.test.jsx can run these very functions
// beside today's screens and compare what goes to the printer, byte for byte.
// No kit, no data of its own: nothing here reads, writes or prints by itself.
import { keyOf } from "../../components/stock/BarcodeCatalog.engine.jsx";
import { newLine } from "../../components/stock/PriceLabels.engine.jsx";
import { writeSwitch } from "../writes";

/** Junid, 23 Dec 22:55: a button that writes goes in switched off, with "Not tested yet" beside it, until its
 *  same-writes test AND its review have passed. Barcode printing reserves codes (/products_meta, /products/<id>/barcodes,
 *  /barcodes) and Test Print / a failed USB connect write printer_diag: those buttons wait for this. Price labels write
 *  nothing to the database but print real labels, so they are held back too. Turn on only after writes/P18-labels.mjs passed and the review said yes. */
/** One key per write job (S145-ANSWERS 1). Set a key to true only with a named passed same-writes test AND review.
 *  barcodesPrint: Print on Barcodes (reserves codes when canMint; writes printer_diag/xprinter on USB).
 *  barcodesTestPrint: Test Print (writes printer_diag/latest).
 *  printSheetOpen: OPENING the print sheet (ensureBarcodes reserves every size's code on open).
 *  printSheetPrint: Print Selected on the print sheet.
 *  priceLabelsPrint: Print on Price Labels (no database write, but it prints real labels: every print goes through the switch). */
export const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
/** For P08 / P20: open BarcodePrintSheet only when this is true (opening it is a write). */
export const printSheetMayOpen = () => mayWrite("printSheetOpen");
/** The USB printer watch (startUsbPrinterWatch, via usePrinterStatusEngine) claims the allowed USB label printer, so a till
 *  in another tab can be refused it. Nothing that runs that engine may even mount, and Choose USB Printer stays shut, until
 *  this key is passed with its own test. */
export const printerWatchMayStart = () => mayWrite("printerWatch");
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
export function printChosen(E) { if (!mayWrite("barcodesPrint")) return undefined; return E.doPrint(); }
/** Test print (Phomemo only, as today). */
export function testPrint(E) { if (!mayWrite("barcodesTestPrint")) return undefined; return E.doTest(); }
/** Today's printer buttons: an unsupported printer cannot be picked. */
export function pickPrinter(E, t) { if (t?.supported()) E.setTransport(t.id); }

/** The print sheet after stock is added: today's App.jsx gives BarcodePrint these props. */
export const printSheetArgs = (product, items, onClose) => ({ product, items, onClose });
export const tickSize = (P, size, on) => P.setSel((s) => ({ ...s, [size]: on }));
export const setSheetCopies = (P, size, n) => P.setCounts((c) => ({ ...c, [size]: n == null ? "" : String(n) }));
export function printSheet(P) { if (!mayWrite("printSheetPrint")) return undefined; return P.doPrint(); }

/** Price labels: what today's inputs and buttons do to the list (src/components/stock/PriceLabels.jsx). */
export const priceArgs = (onExit) => ({ onExit });
export const addLine = (L) => L.setLines((ls) => [...ls, newLine()]);
export const tickAll = (L, on) => L.setLines((ls) => ls.map((l) => ({ ...l, on })));
export const editLine = (L, id, patch) => L.edit(id, patch);
export const onlyDigits = (t) => t.replace(/\D/g, "");
export function printPrices(L) { if (!mayWrite("priceLabelsPrint")) return undefined; return L.print(); }
