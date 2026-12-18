// ─── STOCK LOCATOR — READS ────────────────────────────────────────────────────
// ONE product at each of the 9 locations (stock/{loc}/{pid}, ~1 KB in all). It
// NEVER reads `stock` or `stock/{loc}` whole (5.4 MB). usePathState serves from
// the device's offline copy when that is serving /stock (instant), otherwise a
// small live listener (so a sale shows at once).
import { useEffect, useState } from "react";
import { usePathState } from "../stock/useStock";
import { READ_LOCATION_IDS } from "./locatorCore";

export function useLocatorStock(productId, _nonce = 0) {
  const enabled = !!productId;
  // READ_LOCATION_IDS is a module constant of fixed length 9, so this calls
  // usePathState the same number of times on every render — the rules of hooks
  // hold even though the calls sit inside a map.
  /* eslint-disable react-hooks/rules-of-hooks */
  const answers = READ_LOCATION_IDS.map((id) => usePathState(enabled ? `stock/${id}/${productId}` : null, enabled));
  /* eslint-enable react-hooks/rules-of-hooks */

  const cellsByLoc = {};
  const settledIds = new Set();
  const errorIds = [];
  READ_LOCATION_IDS.forEach((id, i) => {
    const a = answers[i];
    cellsByLoc[id] = a.value;
    if (a.settled) settledIds.add(id);
    if (a.error) errorIds.push(id);
  });
  return { cellsByLoc, settled: settledIds.size === READ_LOCATION_IDS.length, settledIds, errorIds };
}

export function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return online;
}
