// ─── THE BARCODE READER'S LIBRARY, FETCHED WHEN A SCAN NEEDS IT ──────────────
// html5-qrcode was the biggest single part of the first download, and only a
// camera scan uses it. It is its own file now: fetched by the first scan (three
// tries on a weak line) and, like the lazy screens, quietly in the background
// once the app is up, so a scan later needs no network. A failed fetch is said
// as what it is (scannerNotLoaded): never "no barcode found", never "the camera
// would not start". It is not remembered, so trying again fetches it again.
import { retryingLoader, alsoPreload } from "./lazyScreen.jsx";

const load = retryingLoader(() => import("html5-qrcode"));
alsoPreload(load);

export const SCANNER_NOT_LOADED = "The barcode reader could not be loaded. Check the connection and try again";
/** The library, or an error with scannerNotLoaded set. */
export function loadScanner(from = load) {
  return from().catch((cause) => { const err = new Error(`${SCANNER_NOT_LOADED}.`); err.scannerNotLoaded = true; err.cause = cause; throw err; });
}
