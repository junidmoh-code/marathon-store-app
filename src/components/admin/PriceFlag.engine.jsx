// ─── ENGINE of PriceFlag.jsx ───
// Moved out of PriceFlag.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// usePriceFlagEngine: whether a typed price looks wrong, against the live ceilings
import { useEffect, useState } from "react";
import { ref, onValue } from "firebase/database";
import { database } from "../../firebase";
import { priceLooksWrong, PRICE_CEILINGS_PATH } from "../../../functions/lib/price-sanity.mjs";

/*@lift core1*/

// One live read of the two small nodes (ceilings, specials), shared by every flag on screen.
const PATHS = { ceilings: PRICE_CEILINGS_PATH, specials: "specials" };
let now = {}, stop = null;
const listeners = new Set();
function useRules() {
  const [v, setV] = useState(now);
  useEffect(() => {
    listeners.add(setV);
    setV(now);
    if (!stop) {
      const offs = Object.entries(PATHS).map(([k, path]) => onValue(ref(database, path),
        (s) => { now = { ...now, [k]: s.val() }; listeners.forEach((f) => f(now)); }, () => {}));
      stop = () => offs.forEach((off) => off());
    }
    return () => {
      listeners.delete(setV);
      if (!listeners.size && stop) { stop(); stop = null; }
    };
  }, []);
  return v;
}/*@end core1*/

export {
  PATHS, now, stop, listeners, useRules,
};

export function usePriceFlagEngine({ pid = null, categoryKey, stockPrice, retailPrice }) {/*@lift usePriceFlagEngine*/
  const { ceilings, specials } = useRules();
  const why = priceLooksWrong({ categoryKey, stockPrice, retailPrice }, ceilings, pid && specials?.[pid]?.wasPrice);/*@end usePriceFlagEngine*/
  return {
    ceilings, specials, why,
  };
}
