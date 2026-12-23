// ─── RESTOCK (P07-restock): stock.restock ────────────────────────────────────
// Today's Source screen is a row of tabs, one refill list per hub or shop this
// person may see, then Refill History. Here they are rows. The lists themselves
// (RefillQueue.jsx: the requests, the picking claim, Transfer & Fulfil, Out of
// Stock, release, Undo) and Refill History (RefillHistory.jsx) are guarded files
// whose reads and writes sit inside their components, so a row opens that same
// tab in the current app: same list, same buttons, same people. Nothing here
// reads, works out or writes anything of its own.
import React from "react";
import { Group, Page, Row, SkeletonRows } from "../kit";
import { openOldApp } from "../registry";
import { useSource } from "../hosts/P07-restock";

const ICON = { hub: "restock", shop: "shop", history: "clock" };

/** Which list today's Source screen opens on is its remembered tab: set it, then open Source there. */
export function openSourceTab(S, key) {
  S.setTab(key);
  openOldApp("stock.restock");
}

export function Restock() {
  const S = useSource();
  if (!S) return <Page title="Restock"><SkeletonRows n={5} /></Page>;
  const lists = S.sourceTabs.filter((t) => t.kind !== "history"), past = S.sourceTabs.filter((t) => t.kind === "history");
  const row = (t) => (
    <Row key={t.key} icon={ICON[t.kind] || "restock"} title={t.label} chevron data-act={`open-${t.key}`} onClick={() => openSourceTab(S, t.key)} />
  );
  return (
    <Page title="Restock">
      <Group header="Refill Lists" inset={58} footer="Each list opens in the current app, where Fulfil, Transfer, Out of Stock and Undo work as they do today.">
        {lists.map(row)}
      </Group>
      <Group inset={58}>{past.map(row)}</Group>
    </Page>
  );
}
