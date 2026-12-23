// ─── SHOPIFY PUBLISHING: MARATHON | CONCRETE ─────────────────────────────────
// Two top tabs over the one publishing view. Marathon is exactly the page it
// always was (/shopify_publish) MINUS Concrete-only products (Junid, 20 Nov
// 2026 — they sell on the Concrete website only). Concrete shows ONLY
// Concrete-only products and drives /shopify_publish_concrete with the same
// states, Publish confirmation, batch publish, On/Off switch and edit page.
//
// The store's node is chosen by setPublishTarget() BEFORE the view renders, and
// the view is KEYED by tab, so switching tabs remounts it with empty state —
// one store's loaded nodes can never be shown or written under the other.
import React, { useEffect, useMemo, useState } from "react";
import ShopifyPublishView from "./ShopifyPublishView";
import { setPublishTarget, targetBusy } from "./publishTarget.js";
import { isConcreteProduct } from "../../utils/concreteListing";
import HouseStylePanel from "../concrete/HouseStylePanel";
/*@engine*/
import {
  useShopifyPublishTabsEngine,
} from "./ShopifyPublishTabs.engine.jsx";
/*@engine end*/
/*@lifted core1: TAB_KEY, readTab (ShopifyPublishTabs.engine.jsx)*/

export default function ShopifyPublishTabs({ products = [], onExit }) {/*@lifted useShopifyPublishTabsEngine (ShopifyPublishTabs.engine.jsx)*/
  const {
    tab, busyNote, concreteProducts, marathonProducts, choose,
  } = useShopifyPublishTabsEngine({ products, onExit });/*@back*/
  const btn = (t, label, count) => (
    <button key={t} type="button" onClick={() => choose(t)}
      style={{ flex: 1, padding: "10px 8px", borderRadius: 10, fontWeight: 800, fontSize: 13, cursor: "pointer",
               background: tab === t ? (t === "concrete" ? "#E5E5E5" : "#4A7FFF") : "rgba(255,255,255,.05)",
               color: tab === t ? (t === "concrete" ? "#000" : "#fff") : "rgba(255,255,255,.6)",
               border: "1px solid " + (tab === t ? "transparent" : "rgba(255,255,255,.1)") }}>
      {label}{count != null ? ` · ${count}` : ""}
    </button>
  );
  const tabs = (
    <div>
      <div style={{ display: "flex", gap: 8, padding: "0 14px 10px" }}>
        {btn("marathon", "Marathon")}
        {btn("concrete", "Concrete", concreteProducts.length)}
      </div>
      {busyNote && <div style={{ padding: "0 14px 8px", fontSize: 12.5, color: "#FBBF24" }}>{busyNote}</div>}
      {tab === "concrete" && <HouseStylePanel products={concreteProducts} />}
    </div>
  );
  return (
    <ShopifyPublishView
      key={tab}
      products={tab === "concrete" ? concreteProducts : marathonProducts}
      onExit={onExit}
      topSlot={tabs}
      title={tab === "concrete" ? "CONCRETE PUBLISHING" : "SHOPIFY PUBLISHING"}
    />
  );
}
