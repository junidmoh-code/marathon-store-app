// ─── NO PAIRING WITH A TILL YET (S145-REDESIGN) ──────────────────────────────
// The pairing QR on Till 1 opens the app with #bt-pair=<code>. No test browser has
// Bluetooth, so the new app does not take that code until it has been tried on a real
// tablet beside a real till. A device that is not paired sends the till nothing.
// main.jsx loads this before anything else; the start itself stays today's, word for word.
import { writeSwitch } from "./writes";

const PASSED = {};
export const mayPair = () => writeSwitch(PASSED)("btTill");

export function refusePairing(win = globalThis.window, may = mayPair()) {
  if (may || !win?.location?.hash?.startsWith("#bt-pair=")) return false;
  try { win.history.replaceState(null, "", win.location.pathname + win.location.search); } catch { win.location.hash = ""; }   // it must never stop the app from starting
  win.setTimeout(() => win.alert("Pairing with a till is not tested yet in the new app. Nothing was changed on this tablet. Pair it in the current app."), 0);
  return true;
}
refusePairing();
