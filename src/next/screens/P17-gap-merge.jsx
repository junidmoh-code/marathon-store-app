// P17-policy gap (S145A help): "Merge into another product…" on the product actions (C147, ProductActions.jsx:174-177).
// Today it opens MergeProducts for the same people who see the actions (useCanRetireProducts). The new app has no
// merge screen yet, so the row must not be a dead button: while stock.duplicates.merge is not drawn, it opens today's
// app on Duplicates, where the same merge is done, as other packages do for a way not yet built
// ("Open in the Current App"). Drawing and navigation only: no read, no write, no new key.
import React from "react";
import { Row } from "../kit";
import { useNav } from "../nav";
import { SCREENS, openOldApp } from "../registry";

export const MERGE_KEY = "stock.duplicates.merge";
export const OLD_MERGE_KEY = "stock.duplicates";

export function MergeRow({ product, busy, onClose }) {
  const nav = useNav();
  const here = !!SCREENS[MERGE_KEY];
  const go = () => {
    onClose && onClose();
    if (here) nav.push(MERGE_KEY, { productId: product.id, title: product.name });
    else openOldApp(OLD_MERGE_KEY);
  };
  return (
    <Row title="Merge Into Another Product…" button disabled={!!busy} data-act="merge"
      sub={here ? undefined : "Open in the Current App"} onClick={go} />
  );
}
