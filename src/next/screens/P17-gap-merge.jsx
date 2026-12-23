// P17-policy gap (S145A help): "Merge into another product…" on the product actions (C147, ProductActions.jsx:174-177).
// Today a product's own Merge lives only in its "⋯" actions (ProductActionsButton), and today's app draws that button
// only on the shop's product cards: App.jsx ClothingCard (7608), AssistantDesktop (8431, 8583) and AssistantView
// (9389), all on the Order screen (registry key shop.browse, role assistant). No address in today's app opens one
// product's actions (the only product address, #product/<id>, is Admin's detail, which has no Merge). So the row
// ALWAYS opens today's app on that Order screen, where this product's "⋯" then gives Merge with THIS product as the one
// that goes away, as today. It never opens the new app's duplicates screens (stock.duplicates.merge drops a passed
// product and needs another card). This file reads nothing, writes nothing and creates no request.
// WHO: only someone who may open that Order screen (app.access.canOpen("shop.browse")) gets the row. A stock admin
// without Store Assistant cannot reach today's Order screen, so cannot merge a chosen product today either: for them
// the row is not drawn rather than leading nowhere.
import React from "react";
import { useRoot } from "../engine";
import { Row } from "../kit";
import { openOldApp } from "../registry";

export const OLD_PRODUCT_ACTIONS_KEY = "shop.browse";

export function MergeRow({ product, busy, onClose }) {
  const app = useRoot();
  if (!app?.access?.canOpen(OLD_PRODUCT_ACTIONS_KEY)) return null;
  const go = () => {
    onClose && onClose();
    openOldApp(OLD_PRODUCT_ACTIONS_KEY);
  };
  return (
    <Row title="Merge Into Another Product…" button disabled={!!busy} data-act="merge" data-product={product?.id}
      sub={`Open in the Current App: find it in Order, then ⋯`} onClick={go} />
  );
}
