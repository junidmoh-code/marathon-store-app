// ─── S69: STOCK RECEIVED AT CENTRAL → THE INTAKE POP-UP (Junid, 11 Dec 2026 12:36) ──
// "Initial distribution — Would you like to distribute it now? Skip for Now /
// Start Distribution" is the old flow Junid stopped using; it never opens on a
// receive into Central any more. A sneaker or clothing item gets the intake
// pop-up instead (IntakeRefillSheet): for a NEW product the save trigger plans
// it; for stock received into an EXISTING product this asks the server to plan
// the same pop-up (functions intakeAutoSolveRestock — it skips a fresh save, a
// record already waiting, and every other kind). Fire-and-forget: a receive
// never waits on it and never fails because of it.
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { deviceStamp } from "../../device/deviceStamp";
import { intakeDistributes } from "./intakeKinds";

export function requestIntakePopup(product) {
  if (!product?.id || !intakeDistributes(product)) return Promise.resolve({ skipped: "not a sneaker or clothing" });
  let deviceId = null;
  try { deviceId = deviceStamp().deviceId || null; } catch { deviceId = null; }
  return httpsCallable(functions, "intakeAutoSolveRestock", { timeout: 60000 })({ pid: product.id, deviceId })
    .then((r) => r?.data || {})
    .catch((e) => { console.warn("intake pop-up request failed", product.id, e?.message || e); return { error: String(e?.message || e) }; });
}
