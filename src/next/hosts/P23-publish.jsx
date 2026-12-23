// ─── THE ONLINE SHOP'S ENGINE, ONE COPY FOR THE LIST AND ITS PRODUCT (S145-REDESIGN, P23) ───
// Today ShopifyPublishTabs chooses the store (Marathon or Concrete) and mounts ShopifyPublishView
// KEYED by that choice, so a switch starts the list afresh and one store's records are never shown
// or written under the other. The same here: the tabs engine runs first (it points the store at
// the chosen node while it draws), then the list engine, keyed by the tab. Both are the old code,
// lifted word for word (ShopifyPublishTabs.engine.jsx, ShopifyPublishView.engine.jsx).
import React, { useEffect } from "react";
import { createHost } from "../engine";
import { useShopifyPublishTabsEngine } from "../../components/shopify/ShopifyPublishTabs.engine.jsx";
import { useShopifyPublishViewEngine } from "../../components/shopify/ShopifyPublishView.engine.jsx";

const NONE = [];   // the old default ({ products = [] }), one array so nothing is worked out again on every draw
const tabs = createHost(({ T }) => T);
const view = createHost(({ products, onExit, onHeld }) => {
  const v = useShopifyPublishViewEngine({ products, onExit });
  // A batch publish on its way: the store is held on its tab until every intent is written (publishTarget.js).
  const busy = !!v.batchBusy; useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return v;
});

export function PublishHost({ app, onExit, onHeld }) {
  const T = useShopifyPublishTabsEngine({ products: app?.products || NONE, onExit });
  return (
    <>
      <tabs.Host T={T} />
      <view.Host key={T.tab} products={T.tab === "concrete" ? T.concreteProducts : T.marathonProducts} onExit={onExit} onHeld={onHeld} />
    </>
  );
}
export const usePublishTabs = tabs.use, usePublishView = view.use;
