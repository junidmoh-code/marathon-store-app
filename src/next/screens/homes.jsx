// ─── THE FIRST SCREEN OF EACH AREA (S145-REDESIGN) ───────────────────────────
// Lists of jobs, grouped by what they are for. A row is there only when the same
// person has that card today; its count is the one beside that card today.
import React, { useMemo } from "react";
import { STATUS, getSADateString } from "../../engine/core";
import { useMySections } from "../../utils/useMySections";
import { orderIsAtHub, warehouseHubGroups } from "../../utils/sectionRouting";
import { useHome, useRoot } from "../engine";
import { Group, NavRow, Page, Row } from "../kit";
import { useNav } from "../nav";
import { SCREENS, openOldApp } from "../registry";
import { SignOutRow } from "./settings";
import { Avatar, initials, personName } from "./shared";

/** card key → the count beside that card on today's home. */
function useBadges() { const H = useHome(); return useMemo(() => { const m = {}; for (const g of H?.groups || []) for (const c of g.cards) { const n = c.badge?.count ?? c.badge; if (typeof n === "number" ? n > 0 : typeof n === "string" && n) m[c.key] = n; } return m; }, [H?.groups]); }
function Rows({ header, footer, rows }) {
  const app = useRoot(), badges = useBadges();
  const list = rows.filter(([k]) => app?.access.canOpen(k));
  if (!list.length) return null;
  return <Group header={header} footer={footer} inset={57}>{list.map(([k, icon, title]) => <NavRow key={k} to={k} icon={icon} title={title} badge={badges[SCREENS[k].card]} />)}</Group>;
}

export function OrdersHome() {
  const app = useRoot(), nav = useNav(); const { canSee, registry } = useMySections();
  const all = app?.orders; const orders = useMemo(() => (all || []).filter((o) => o.customerName !== "Shop Refill"), [all]);
  const today = getSADateString(); const saDay = (iso) => { const t = new Date(iso).getTime(); return Number.isFinite(t) ? new Date(t + 7200000).toISOString().slice(0, 10) : ""; };
  const count = (f) => orders.filter(f).length;
  const queue = app?.access.canOpen("orders.queue"); const hubs = queue ? warehouseHubGroups(registry, canSee) : [];
  return (
    <Page title="Orders" trail={<Avatar />}>
      {queue && <Group header="Today">
        <Row title="Placed" value={count((o) => saDay(o.createdAt) === today)} />
        <Row title="Waiting at the Hubs" value={count((o) => o.status === STATUS.INCOMING)} />
        <Row title="Out of Stock" value={count((o) => o.status === STATUS.OUT_OF_STOCK && saDay(o.outOfStockAt) === today)} />
      </Group>}
      {hubs.map((g) => <Group key={g.section} header={hubs.length > 1 ? g.name : "Hubs"} inset={57}>{g.items.map((h) => {
        const n = count((o) => o.status === STATUS.INCOMING && orderIsAtHub(registry, o, h.id));
        return <Row key={h.id} icon="stack" title={h.label} value={n ? `${n} incoming` : "Clear"} chevron data-hub={h.id} onClick={() => { app.pickHub(h.id); nav.push("orders.hub", { title: h.label }); }} />;
      })}</Group>)}
      <Rows header="Customers" rows={[["orders.track", "search"], ["orders.returns", "returns"], ["orders.online", "globe"]]} />
      <Rows header="Screens" rows={[["orders.tv", "screen"]]} />
    </Page>
  );
}
export const StockHome = () => (
  <Page title="Stock" trail={<Avatar />}>
    <Rows header="Find" rows={[["stock.locator", "search"], ["stock.totals", "sum"], ["stock.movements", "clock"]]} />
    <Rows header="Send" rows={[["stock.restock", "restock"], ["stock.restock.history", "clock"], ["stock.transfer", "swap"], ["stock.sendhub", "send"], ["stock.transit", "truck"], ["stock.excess", "parcel"]]} />
    <Rows header="Receive" rows={[["stock.intake", "box"], ["stock.shipment", "truck"]]} />
    <Rows header="Count" rows={[["stock.count", "count"], ["stock.audit", "check"], ["stock.setqty", "plus"], ["stock.displays", "shoe"]]} />
    <Rows header="Labels" rows={[["stock.barcodes", "barcode"], ["stock.labels", "tag"]]} />
    <Rows header="Watch" rows={[["stock.health", "pulse"], ["stock.missing", "question"], ["stock.attention", "warning"]]} />
    <Rows rows={[["stock.settings", "gear"]]} />
  </Page>
);
export const ProductsHome = () => (
  <Page title="Products" trail={<Avatar />}>
    <Rows header="Catalogue" rows={[["products.list", "tag"], ["products.add", "plus"], ["products.prices", "coins"], ["products.categories", "grid"]]} />
    <Rows header="Prices" rows={[["products.pricing", "coins"], ["products.specials", "bolt"], ["products.bf", "bolt"], ["products.bf.candidates", "warning"]]} />
    <Rows header="Photos" rows={[["products.photos", "sparkle"], ["products.photos.replace", "camera"], ["products.arrivals", "photos"]]} />
    <Rows header="Selling" rows={[["products.publish", "globe"], ["products.marketing", "megaphone"], ["products.concrete", "building"]]} />
    <Rows rows={[["products.settings", "gear"]]} />
  </Page>
);
export function YouHome() {
  const app = useRoot(), nav = useNav(); if (!app) return null;
  return (
    <Page title={app.manage ? "Manage" : "You"}>
      <Group><button type="button" className="nx-row" style={{ minHeight: 76 }} onClick={() => nav.push("you.account")}><span className="nx-avatar" style={{ width: 52, height: 52, fontSize: 19 }}>{initials(personName(app))}</span><span className="nx-row__t"><span className="nx-t-t3 nx-clip">{personName(app)}</span><span className="nx-t-sub nx-l2">Account</span></span></button></Group>
      <Group header="This Device" inset={57}><NavRow to="you.device" icon="phone" title="Alerts and Offline Copy" /></Group>
      <Rows header="Business" rows={[["you.insights", "chart"], ["you.customers", "people"], ["you.broadcast", "megaphone"], ["you.social", "heart"], ["you.cards", "card"], ["you.cost", "coins"], ["you.screens", "screen"]]} />
      <Rows header="Organisation" rows={[["you.team", "people"], ["you.devices", "phone"], ["you.alerts", "bell"], ["you.network", "network"], ["you.shipping", "truck"], ["you.mirror", "copy"]]} />
      <Group footer="The app staff use today. Same sign-in, same data."><Row icon="open" title="Open the Current App" chevron onClick={() => openOldApp("")} /></Group>
      <Group><SignOutRow /></Group>
    </Page>
  );
}
