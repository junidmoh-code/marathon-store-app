// ─── THE BARCODE READER'S LIBRARY, FETCHED WHEN A SCAN NEEDS IT ──────────────
// html5-qrcode was the biggest single part of the first download, and only a
// camera scan uses it. It is its own file now: fetched by the first scan (three
// tries on a weak line) and, like the lazy screens, quietly in the background
// once the app is up, so a scan later needs no network. A failed fetch reaches
// the caller's own catch, where "could not start the camera" is already said.
import { retryingLoader, alsoPreload } from "./lazyScreen.jsx";

export const loadScanner = retryingLoader(() => import("html5-qrcode"));
alsoPreload(loadScanner);
