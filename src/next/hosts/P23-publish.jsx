// ─── THE ONLINE SHOP'S ENGINE, ONE COPY FOR THE LIST AND ITS PRODUCT (S145-REDESIGN, P23) ───
// Today ShopifyPublishTabs chooses the store (Marathon or Concrete) and mounts ShopifyPublishView
// KEYED by that choice, so a switch starts the list afresh and one store's records are never shown
// or written under the other. The same here: the tabs engine runs first (it points the store at
// the chosen node while it draws), then the list engine, keyed by the tab. Both are the old code,
// lifted word for word (ShopifyPublishTabs.engine.jsx, ShopifyPublishView.engine.jsx).
import React, { useCallback, useEffect, useState } from "react";
import { createHost } from "../engine";
import { useNav } from "../nav";
import { useShopifyPublishTabsEngine } from "../../components/shopify/ShopifyPublishTabs.engine.jsx";
import { useShopifyPublishViewEngine } from "../../components/shopify/ShopifyPublishView.engine.jsx";
import { setPublishTarget, TargetBusyError } from "../../components/shopify/publishTarget.js";

const NONE = [];   // the old default ({ products = [] }), one array so nothing is worked out again on every draw
const tabs = createHost(({ T }) => T);
const view = createHost(({ products, onExit, onHeld }) => {
  const v = useShopifyPublishViewEngine({ products, onExit });
  // Held while ANY write is on its way: a batch publish here, or a product page's save, publish, cancel,
  // photo move/remove or upload (reported by that page through holdPage). A tab switch then keeps this
  // engine, the store's target and the page alive until every write has landed (publishTarget.js).
  const [pages, setPages] = useState({});
  const holdPage = useCallback((id, on) => setPages((s) => (!!s[id] === !!on ? s : { ...s, [id]: !!on })), []);
  const busy = !!v.batchBusy || Object.values(pages).some(Boolean); useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return { ...v, holdPage };
});

// publishTarget.js is ONE target for the whole browser. Today only one screen at a time used it; in the
// new app other screens stay alive (the Concrete house style panel points it at "concrete" while open).
// So before every write, and when the screen comes to the front, it is pointed back at THIS screen's
// choice. Refused while another store's work holds it: the old words, and nothing is written.
export function aimAt(tab) {
  try { setPublishTarget(tab); return null; } catch (e) { if (e instanceof TargetBusyError) return e.message; throw e; }
}

/** True while this screen is the one in front: the top of the chosen tab's stack. */
export function useFront(key) {
  const nav = useNav();
  return nav.stacks?.[nav.tab]?.at(-1)?.key === key;
}

export function PublishHost({ app, onExit, onHeld }) {
  const T0 = useShopifyPublishTabsEngine({ products: app?.products || NONE, onExit });
  const tab = T0.tab, aim = useCallback(() => aimAt(tab), [tab]);
  const T = { ...T0, aim };
  return (
    <>
      <tabs.Host T={T} />
      <view.Host key={T.tab} products={T.tab === "concrete" ? T.concreteProducts : T.marathonProducts} onExit={onExit} onHeld={onHeld} />
    </>
  );
}
export const usePublishTabs = tabs.use, usePublishView = view.use;
