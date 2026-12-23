// ─── ENGINE of ShopifyPublishTabs.jsx ───
// Moved out of ShopifyPublishTabs.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useShopifyPublishTabsEngine: which store is being published to, Marathon or Concrete
import { useEffect, useMemo, useState } from "react";
import { setPublishTarget, targetBusy } from "./publishTarget.js";
import { isConcreteProduct } from "../../utils/concreteListing";

/*@lift core1*/

const TAB_KEY = "marathon_shopify_tab";
const readTab = () => { try { return sessionStorage.getItem(TAB_KEY) === "concrete" ? "concrete" : "marathon"; } catch { return "marathon"; } };/*@end core1*/

export {
  TAB_KEY, readTab,
};

export function useShopifyPublishTabsEngine({ products = [], onExit }) {/*@lift useShopifyPublishTabsEngine*/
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
  };/*@end useShopifyPublishTabsEngine*/
  return {
    tab, setTab, busyNote, setBusyNote, concreteProducts, marathonProducts, choose,
  };
}
