// "Price looks wrong": the one red line shown wherever a price is typed or a product's price is seen. Worked out from
// the prices on screen and the live ceilings (functions/lib/price-sanity.mjs), so it clears as soon as the price is
// right. The price still saves; the server blocks approving, posting and publishing.
import { useEffect, useState } from "react";
import { ref, onValue } from "firebase/database";
import { database } from "../../firebase";
import { priceLooksWrong, PRICE_CEILINGS_PATH } from "../../../functions/lib/price-sanity.mjs";

// One live read of the (tiny) ceilings node, shared by every flag on screen.
let ceilings = null, stop = null;
const listeners = new Set();
function useCeilings() {
  const [v, setV] = useState(ceilings);
  useEffect(() => {
    listeners.add(setV);
    setV(ceilings);
    if (!stop) {
      stop = onValue(ref(database, PRICE_CEILINGS_PATH),
        (s) => { ceilings = s.val(); listeners.forEach((f) => f(ceilings)); }, () => { stop = null; });
    }
    return () => {
      listeners.delete(setV);
      if (!listeners.size && stop) { stop(); stop = null; }
    };
  }, []);
  return v;
}

export default function PriceFlag({ categoryKey, stockPrice, retailPrice }) {
  const why = priceLooksWrong({ categoryKey, stockPrice, retailPrice }, useCeilings());
  if (!why) return null;
  return (
    <div role="alert" style={{ marginTop: 6, fontSize: 12, fontWeight: 700, color: "#F87171", overflowWrap: "anywhere" }}>
      {why[0].toUpperCase() + why.slice(1)}. It can’t be approved, posted or put on the website until this is fixed.
    </div>
  );
}
