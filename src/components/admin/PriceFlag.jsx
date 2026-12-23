// "Price looks wrong": the one red line shown wherever a price is typed or a product's price is seen. Worked out from
// the prices on screen and the live ceilings (functions/lib/price-sanity.mjs), so it clears as soon as the price is
// right. The price still saves; the server blocks approving, posting and publishing.
import { useEffect, useState } from "react";
import { ref, onValue } from "firebase/database";
import { database } from "../../firebase";
import { priceLooksWrong, PRICE_CEILINGS_PATH } from "../../../functions/lib/price-sanity.mjs";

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
}

export default function PriceFlag({ pid = null, categoryKey, stockPrice, retailPrice }) {
  const { ceilings, specials } = useRules();
  const why = priceLooksWrong({ categoryKey, stockPrice, retailPrice }, ceilings, pid && specials?.[pid]?.wasPrice);
  if (!why) return null;
  return (
    <div role="alert" style={{ marginTop: 6, fontSize: 12, fontWeight: 700, lineHeight: 1.45, color: "#FF8078", overflowWrap: "anywhere" }}>
      {why[0].toUpperCase() + why.slice(1)}. It can’t be approved, posted or put on the website until this is fixed.
    </div>
  );
}
