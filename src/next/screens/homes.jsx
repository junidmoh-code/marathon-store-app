// ─── THE FIRST SCREEN OF EACH AREA (S145-REDESIGN) ───────────────────────────
// Lists of jobs, grouped by what they are for. A row is there only when the same
// person has that card today; its count is the one beside that card today.
import React, { useMemo } from "react";
import { STATUS, getSADateString } from "../../engine/core";
import { hasSlipScope } from "../../components/cardrecon/slipScope";
import { usePrefetchSlipTerminals } from "../../components/cardrecon/slipTerminals";
import { EmptyListText } from "../../offline/EmptyListText.jsx";
import { useMySections } from "../../utils/useMySections";
import { orderIsAtHub, warehouseHubGroups } from "../../utils/sectionRouting";
import { useHome, useRoot } from "../engine";
import { Group, NavRow, Page, Row, Shelf, SplitBar } from "../kit";
import { useNav, useScreen } from "../nav";
import { SCREENS } from "../registry";
import { SignOutRow } from "./settings";
import { useFind } from "./find";
import { InstallNotes } from "./lead-frame-notes";
import { AdjustRow, ShipmentCount, ShipmentRow, SyncLine } from "./lead-frame-stock";
import { Avatar, ProductPic, clock, initials, personName } from "./shared";
import { CART_FIRST, useLeave } from "./lead-exits";

/** card key → the count beside that card on today's home. */
function useBadges() { const H = useHome(); return useMemo(() => { const m = {}; for (const g of H?.groups || []) for (const c of g.cards) { const n = c.badge?.count ?? c.badge; if (typeof n === "number" ? n > 0 : typeof n === "string" && n) m[c.key] = n; } return m; }, [H?.groups]); }
function Rows({ header, footer, rows }) {
  const app = useRoot(), badges = useBadges();
  const list = rows.filter(([k]) => app?.access.canOpen(k));
  if (!list.length) return null;
  return <Group header={header} footer={footer} inset={58}>{list.map(([k, icon, title, Own]) => Own ? <Own key={Own.name} /> : <NavRow key={k} to={k} icon={icon} title={title} {...{ [k === "stock.health" ? "badge" : "count"]: k === "stock.restock.history" ? undefined : badges[SCREENS[k].card] }} />)}</Group>;
}

/** For someone who takes no orders but has a job in the shop. */
export function ShopHome() {
  const app = useRoot(), scr = useScreen();
  // Card Slip: start its small registry read now, so the screen is ready at the tap (as today's home does).
  // Only while this screen is in front: a device that opens straight on another job does not read it, as today.
  usePrefetchSlipTerminals(scr.active && !!app?.access.canOpen("shop.cardslip") && hasSlipScope(app.permRecord), app?.authUser?.uid);
  return <Page title="Shop" trail={<Avatar />}><Rows rows={[["shop.checks", "check"], ["shop.cardslip", "card"]]} /></Page>;
}

export function OrdersHome() {
  const app = useRoot(), nav = useNav(); const { canSee, registry } = useMySections();
  const all = app?.orders; const orders = useMemo(() => (all || []).filter((o) => o.customerName !== "Shop Refill"), [all]);
  const today = getSADateString(); const saDay = (iso) => { const t = new Date(iso).getTime(); return Number.isFinite(t) ? new Date(t + 7200000).toISOString().slice(0, 10) : ""; };
  const count = (f) => orders.filter(f).length;
  const queue = app?.access.canOpen("orders.queue"); const hubs = queue ? warehouseHubGroups(registry, canSee) : [];
  const flat = hubs.flatMap((g) => g.items); const hubOf = (o) => flat.find((h) => orderIsAtHub(registry, o, h.id));
  const find = useFind("orders", queue ? orders : null, (o) => hubOf(o)?.label);
  const waiting = orders.filter((o) => o.status === STATUS.INCOMING), sent = (o) => (o.status === STATUS.READY || o.status === STATUS.COLLECTED) && saDay(o.createdAt) === today, out = (o) => o.status === STATUS.OUT_OF_STOCK && saDay(o.outOfStockAt) === today;
  const oldest = waiting.reduce((a, o) => (!a || String(o.createdAt) < String(a.createdAt) ? o : a), null);
  const openHub = (h) => { app.pickHub(h.id); nav.push("orders.hub", { title: h.label }); };
  if (find.results) return <Page title="Orders" trail={<Avatar />} under={find.field}>{find.results}{find.sheets}</Page>;
  return (
    <Page title="Orders" trail={<Avatar />} under={find.field}>
      {find.sheets}
      {queue && <Group>
        <div className="nx-sum"><span className="nx-num" style={{ font: "700 1.75rem/2.125rem var(--m-font)", letterSpacing: ".36px" }}>{waiting.length ? `${waiting.length} waiting` : <EmptyListText loading={!app.ordersHeld && all?.settled === false} failed={all?.error === true}>All sent</EmptyListText>}</span><SplitBar parts={[[waiting.length, "amber", "waiting"], [count(sent), null, "sent today"], [count(out), "red", "out of stock"]]} /></div>
        {oldest && <Row title="Oldest Waiting" value={[oldest.id, saDay(oldest.createdAt) === today ? clock(oldest.createdAt) : "before today", hubOf(oldest)?.label].filter(Boolean).join(", ")} chevron={!!hubOf(oldest)} onClick={hubOf(oldest) ? () => openHub(hubOf(oldest)) : undefined} />}
      </Group>}
      {hubs.map((g) => <Group key={g.section} header={hubs.length > 1 ? g.name : "Hubs"} inset={58}>{g.items.map((h) => {
        const n = count((o) => o.status === STATUS.INCOMING && orderIsAtHub(registry, o, h.id));
        const here = (f) => count((o) => f(o) && orderIsAtHub(registry, o, h.id));
        return <Row key={h.id} icon="stack" title={h.label} sub={<SplitBar thin parts={[[n, "amber", "waiting"], [here(sent), null, "sent"], [here(out), "red", "out"]]} />} value={n ? `${n} incoming` : "Clear"} chevron data-hub={h.id} onClick={() => openHub(h)} />;
      })}</Group>)}
      <Rows header="Customers" rows={[["orders.track", "search"], ["orders.online", "globe"]]} />
      <Rows header="Screens" rows={[["orders.tv", "screen"]]} />
      {app?.drawn?.("orders.settings") && <Rows rows={[["orders.settings", "gear"]]} />}
    </Page>
  );
}
const RECENT = "marathon.stockLocator.recent";   // the locator's own list on this device, only read here
function useRecent(products) { return useMemo(() => { try { const ids = JSON.parse(localStorage.getItem(RECENT) || "[]"); return Array.isArray(ids) ? ids.map((id) => (products || []).find((p) => p.id === id)).filter(Boolean).slice(0, 12) : []; } catch { return []; } }, [products]); }
const Pics = ({ title, list, onOpen }) => (list.length ? <section style={{ marginBottom: 24 }}><div className="nx-group__h nx-t-fn" style={{ paddingLeft: 32 }}>{title}</div><Shelf items={list.map((p) => ({ key: p.id, label: p.name, node: <ProductPic product={p} size={64} />, onClick: () => onOpen(p) }))} /></section> : null);
export function StockHome() {
  const app = useRoot(), find = useFind("stock"), recent = useRecent(app?.products);
  return <ShipmentCount><Page title="Stock" trail={<Avatar />} under={find.field}>{find.sheets}{find.results || <><Pics title="Looked Up on This Device" list={recent} onOpen={find.openProduct} /><StockJobs /></>}</Page></ShipmentCount>;
}
export function ProductsHome() {
  const app = useRoot(), find = useFind("products"); const all = app?.products;
  const newest = useMemo(() => (all || []).filter((p) => p.createdAt && (p.photoUrl)).sort((a, b) => (new Date(b.createdAt) - new Date(a.createdAt))).slice(0, 16), [all]);
  return <Page title="Products" trail={<Avatar />} under={find.field}>{find.sheets}{find.results || <><Pics title="Newest" list={newest} onOpen={find.openProduct} /><ProductJobs /></>}</Page>;
}
const StockJobs = () => (
  <>
    <Rows header="Find" rows={[["stock.locator", "search"], ["stock.totals", "sum"], ["stock.movements", "clock"]]} />
    <Rows header="Send" rows={[["stock.restock", "restock"], ["stock.restock.history", "clock"], ["stock.transfer", "swap"], ["stock.transit", "truck"], ["stock.excess", "parcel"]]} />
    <Rows header="Receive" rows={[["stock.shipment", "truck", null, ShipmentRow]]} />
    <Rows header="Count" rows={[["stock.count", "count"], ["stock.count.session", "count"], ["stock.count.review", "check"], ["stock.audit", "check"], ["stock.setqty", "plus"], ["stock.count.session", "swap", "Adjust", AdjustRow], ["stock.displays", "shoe"], ["stock.displays.records", "shoe"], ["stock.duplicates", "photos"], ["stock.duplicates.review", "photos"], ["stock.cleanup", "check"]]} />
    <Rows header="Labels" rows={[["stock.barcodes", "barcode"], ["stock.labels", "tag"]]} />
    <Rows header="Watch" rows={[["stock.health", "pulse"], ["stock.missing", "question"], ["stock.attention", "warning"]]} />
    <Rows rows={[["stock.settings", "gear"]]} />
    <SyncLine />
  </>
);
const ProductJobs = () => (
  <>
    <Rows header="Catalogue" rows={[["products.list", "tag"], ["products.add", "plus"], ["products.prices", "coins"], ["products.categories", "grid"]]} />
    <Rows header="Prices" rows={[["products.pricing", "coins"], ["products.specials", "bolt"], ["products.bf", "bolt"], ["products.bf.candidates", "warning"]]} />
    <Rows header="Photos" rows={[["products.photos", "sparkle"], ["products.photos.replace", "camera"], ["products.arrivals", "photos"]]} />
    <Rows header="Selling" rows={[["products.publish", "globe"], ["products.marketing", "megaphone"], ["products.concrete", "building"]]} />
    <Rows rows={[["products.settings", "gear"]]} />
  </>
);
export function YouHome() {
  const app = useRoot(), nav = useNav(), { held, leave } = useLeave(); if (!app) return null;
  return (
    <Page title={app.manage ? "Manage" : "You"}>
      <Group><button type="button" className="nx-row" style={{ minHeight: 76 }} onClick={() => nav.push("you.account")}><span className="nx-avatar" style={{ width: 52, height: 52, fontSize: 19 }}>{initials(personName(app))}</span><span className="nx-row__t"><span className="nx-t-t3 nx-clip">{personName(app)}</span><span className="nx-t-sub nx-l2">Account</span></span></button></Group>
      <Group header="This Device" inset={58}><NavRow to="you.device" icon="phone" title="Alerts and Offline Copy" /></Group>
      <Rows header="Business" rows={[["you.insights", "chart"], ["you.customers", "people"], ["you.broadcast", "megaphone"], ["you.social", "heart"], ["you.cards", "card"], ["you.cost", "coins"], ["you.screens", "screen"]]} />
      <Rows header="Organisation" rows={[["you.team", "people"], ["you.devices", "phone"], ["you.alerts", "bell"], ["you.network", "network"], ["you.shipping", "truck"], ["you.mirror", "copy"]]} />
      <Group footer={held ? CART_FIRST : "The app staff use today. Same sign-in, same data."}><Row icon="open" title="Open the Current App" chevron disabled={held} data-act="current-app" onClick={() => leave("")} /></Group>
      <Group><SignOutRow /></Group>
      <InstallNotes />
    </Page>
  );
}
