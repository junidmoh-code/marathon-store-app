// The Concrete plates' readiness for the house-style chooser (LookAsk): one concretePlates "get", kept a minute.
// Unknown (null) when it cannot be read — e.g. a staff account that is not an owner: the chooser then leaves
// Concrete open and the server refuses a Concrete photo with no approved plate in plain words.
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";
import { plateReadiness } from "./genLook";

let cache = null; // { at, p }
/** Forget the cached readiness (after a plate is made, approved or discarded). */
export function resetPlateStatus() { cache = null; }
export function concretePlateStatus() {
  if (cache && Date.now() - cache.at < 60000) return cache.p;
  const p = httpsCallable(functions, "concretePlates", { timeout: 20000 })({ action: "get" })
    .then((r) => plateReadiness(r && r.data && r.data.plates))
    .catch(() => { cache = null; return null; });
  cache = { at: Date.now(), p };
  return p;
}
