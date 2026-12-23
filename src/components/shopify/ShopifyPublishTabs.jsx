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
import { T, R } from "../../theme/tokens";

const TAB_KEY = "marathon_shopify_tab";
const readTab = () => { try { return sessionStorage.getItem(TAB_KEY) === "concrete" ? "concrete" : "marathon"; } catch { return "marathon"; } };

export default function ShopifyPublishTabs({ products = [], onExit }) {
  const [tab, setTab] = useState(readTab);
  const [busyNote, setBusyNote] = useState(null);
  const concreteProducts = useMemo(() => products.filter(isConcreteProduct), [products]);
  const marathonProducts = useMemo(() => products.filter((p) => !isConcreteProduct(p)), [products]);
  try { setPublishTarget(tab); } catch { /* held by a running publish — choose() already refused the switch */ }
  // Leaving the page puts the store back on Marathon: the home screen's
  // awaiting badge (useShopifyAwaitingCount) reads through the same store.
  useEffect(() => () => { try { setPublishTarget("marathon"); } catch { /* a held op finishes on its own store */ } }, []);
  const choose = (t) => {
    if (t === tab) return;
    if (targetBusy()) { setBusyNote("A publish is still running — wait for it to finish before switching store."); return; }
    setBusyNote(null);
    try { sessionStorage.setItem(TAB_KEY, t); } catch { /* storage off */ }
    if (typeof window !== "undefined" && /^#shopify\//.test(window.location.hash || "")) window.location.hash = "";
    setTab(t);
  };
  const btn = (t, label, count) => (
    <button key={t} type="button" onClick={() => choose(t)}
      style={{ flex: 1, minHeight: 44, padding: "0 8px", borderRadius: R.sm, fontWeight: 800, fontSize: 14, cursor: "pointer", fontVariantNumeric: "tabular-nums",
               background: tab === t ? (t === "concrete" ? "#E5E5E5" : T.accentSoft) : T.fill2,
               color: tab === t ? (t === "concrete" ? "#000" : T.accentText) : T.label2,
               border: "1px solid " + (tab === t ? (t === "concrete" ? "transparent" : T.accentLine) : T.separator) }}>
      {label}{count != null ? ` · ${count}` : ""}
    </button>
  );
  const tabs = (
    <div>
      <div style={{ display: "flex", gap: 8, padding: "0 16px 12px" }}>
        {btn("marathon", "Marathon")}
        {btn("concrete", "Concrete", concreteProducts.length)}
      </div>
      {busyNote && <div style={{ padding: "0 16px 8px", fontSize: 13, color: T.amberText }}>{busyNote}</div>}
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
