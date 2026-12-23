// "Price looks wrong": the one red line shown wherever a price is typed or a product's price is seen. Worked out from
// the prices on screen and the live ceilings (functions/lib/price-sanity.mjs), so it clears as soon as the price is
// right. The price still saves; the server blocks approving, posting and publishing.
import { useEffect, useState } from "react";
import { ref, onValue } from "firebase/database";
import { database } from "../../firebase";
import { priceLooksWrong, PRICE_CEILINGS_PATH } from "../../../functions/lib/price-sanity.mjs";
/*@engine*/
import {
  usePriceFlagEngine,
} from "./PriceFlag.engine.jsx";
/*@engine end*/
/*@lifted core1: PATHS, now, stop, listeners, useRules (PriceFlag.engine.jsx)*/

export default function PriceFlag({ pid = null, categoryKey, stockPrice, retailPrice }) {/*@lifted usePriceFlagEngine (PriceFlag.engine.jsx)*/
  const {
    why,
  } = usePriceFlagEngine({ pid, categoryKey, stockPrice, retailPrice });/*@back*/
  if (!why) return null;
  return (
    <div role="alert" style={{ marginTop: 6, fontSize: 12, fontWeight: 700, color: "#F87171", overflowWrap: "anywhere" }}>
      {why[0].toUpperCase() + why.slice(1)}. It can’t be approved, posted or put on the website until this is fixed.
    </div>
  );
}
