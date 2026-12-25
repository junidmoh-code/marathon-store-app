// ─── S69: STOCK RECEIVED AT CENTRAL → THE INTAKE POP-UP (Junid, 11 Dec 2026 12:36) ──
// "Initial distribution — Would you like to distribute it now? Skip for Now /
// Start Distribution" is the old flow Junid stopped using; it never opens on a
// receive into Central any more. A sneaker or clothing item gets the intake
// pop-up instead (IntakeRefillSheet): for a NEW product the save trigger plans
// it; for stock received into an EXISTING product this asks the server to plan
// the same pop-up (functions intakeAutoSolveRestock — it skips a fresh save, a
// record already waiting, and every other kind). Fire-and-forget: a receive
// never waits on it and never fails because of it.
import { httpsCallable } from "../../utils/callable.js";
import { functions } from "../../firebase";
import { deviceStamp } from "../../device/deviceStamp";
import { intakeDistributes } from "./intakeKinds";

export const RETRY_MS = 8000;
export function requestIntakePopup(product) {
  if (!product?.id || !intakeDistributes(product)) return Promise.resolve({ skipped: "not a sneaker or clothing" });
  let deviceId = null;
  try { deviceId = deviceStamp().deviceId || null; } catch { deviceId = null; }
  // S66 (15 Dec 2026): a receive at 14:13 got no pop-up — its one call was
  // lost while the function was being redeployed. One retry, 8 s later; the
  // server's own "already waiting" check makes a double call harmless.
  const call = () => httpsCallable(functions, "intakeAutoSolveRestock", { timeout: 60000 })({ pid: product.id, deviceId }).then((r) => r?.data || {});
  return call()
    .catch(() => new Promise((res) => setTimeout(res, RETRY_MS)).then(call))
    .catch((e) => { console.warn("intake pop-up request failed", product.id, e?.message || e); return { error: String(e?.message || e) }; });
}
