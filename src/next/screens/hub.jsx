// ─── A HUB'S ORDER QUEUE (S145-REDESIGN) ─────────────────────────────────────
// Every rule and write is the engine's (engine/warehouse.jsx). Taps are never
// more than today: Sent and Out are one tap on the row, a substitute is two.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { HUB_LABELS, STATUS, getSADateString, getSAPastDateString, resolveProductById, subSizeOptions } from "../../engine/core";
import { DISPOSITION, PULL_STATUS, ageLabel, dispositionOf, formatLaybyMoney, isPullExpired, isPullResolved, pullStatusOf } from "../../components/layby/contract";
import { fetchLaybyItems, fetchProductPhoto } from "../../components/layby/laybyItems";
import { resolvedLookOf } from "../../components/layby/LaybyTab";
import { markPullSent, rejectPull, returnPullToStock } from "../../components/layby/useLayby";
import { WebOrderCode, WebWaitChip, useNowTick } from "../../components/online/WebOrderBadge";
import { labelFor } from "../../components/stock/locations";
import { SizeTag } from "../../components/SizeTag";
import { thisDevicePaused } from "../../device/rejectCount";
import { orderCardKey } from "../../push/deepLink";
import { displaySendNeedsSize } from "../../utils/displaySend";
import { productIsFootwear } from "../../utils/footwearLine";
import { leadsInToday } from "../../utils/hubQueueOrder.js";
import { kidsBothLabel } from "../../utils/kidsSizeChart";
import { hubQueueDay } from "../../utils/onlineOrders.js";
import { sendConfirmCopy, sendFlowInit, sendFlowReduce, sentBannerCopy } from "../../utils/sendConfirm";
import { serverNowIso } from "../../utils/serverTime";
import { formatSize } from "../../utils/sizeLabel";
import { useHub, useRoot } from "../engine";
import { Alert, Button, DayHeader, Group, Icon, Menu, Page, Row, Segmented, Sheet, SkeletonRows, State, ToastView, cx } from "../kit";
import { useNav, useScreen } from "../nav";
import { MissingParcels, answered, missingParcels, missingText } from "./lead-frame-layby";
import { EmptyList } from "./lead-frame-notes";
import { Avatar, OrderPic, Photos, clock, useGlide, useGrow } from "./shared";
import { LaybyItems } from "./P05-layby-items";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
import { writeSwitch } from "../writes";

// What the queue can do that is switched on for live data one by one: a key is true only with a passed same-writes
// test AND a review. Not in the list = off. Sent, Out, another size, display pairs from the row, the label from the
// row and the layby buttons have no key: they are tested in scripts/diag/newapp/writes/slice.mjs.
// These three: slice-off.mjs, 24 Dec; review a0b2, 24 Dec. A second quick tap is stopped by ../doubletap.js.
// retry is off: it has not had its own review since once() and doubletap.js were added.
const PASSED = { sendFromOrder: true, sendNoSize: true, reprintFromOrder: true };
const mayWrite = writeSwitch(PASSED);
export const HUB_LISTS = { queue: ["orders.queue", "tray"], clothing: ["orders.refills", "shirt"], refills: ["orders.display", "swap"], layby: ["orders.layby", "parcel"], marathon: ["orders.pulls", "send"], concrete: ["orders.concrete", "building"] };
const hubName = (h) => HUB_LABELS[h] || labelFor(h) || h || "Hub";

/** Everything the buttons of one order need. The rules are the old card's. */
export function orderRules(H, order) {
  const product = resolveProductById(order.productId);
  const pair = displaySendNeedsSize(order, product); const needsSize = pair || (!order.requestDisplayPartner && !order.size && !order.sentSize && productIsFootwear(product));
  const { below, above } = subSizeOptions(order.size);
  return { product, needsSize, pair, off: needsSize && !pair && !mayWrite("sendNoSize"), below, above, canSub: !needsSize && !!(below || above), sizes: (Array.isArray(product?.sizes) ? product.sizes : []).map(String).map((s) => s.trim()).filter((s) => s && s !== "_"), hubLabel: HUB_LABELS[order.placedAtHub || order.hub] || H.selectedHub || "the hub" };
}
// Rows close up when one leaves, so a second quick tap would land on the next
// order. For a moment after an action the buttons do not answer.
let lastAct = 0;
const once = (fn) => () => { const t = Date.now(); if (t - lastAct < 450) return false; lastAct = t; fn(); return true; };
export const actions = (H, order) => {
  const r = orderRules(H, order);
  return {
    ...r,
    send: once(() => r.off ? null : (r.needsSize ? H.sendFlowDispatch(order, { type: "OPEN_SEND" }) : H.markSentAndPrint(order))),
    out: once(() => r.off ? null : (r.needsSize ? H.sendFlowDispatch(order, { type: "OPEN_OOS" }) : H.updateStatus(order, STATUS.OUT_OF_STOCK))),
  };
};

/** The hub's other lists, one tap away, at the top of each of them. */
export function HubLists({ here }) {
  const H = useHub(), nav = useNav(); if (!H) return null;
  const late = missingParcels(H).length;
  const rows = H.tabDefs.filter(([k]) => k !== here && HUB_LISTS[k]);
  if (!rows.length) return null;
  return <Group inset={58}>{rows.map(([k, , badge]) => <Row key={k} icon={HUB_LISTS[k][1]} title={k === "queue" ? "Order Queue" : { clothing: "Clothing Refills", refills: "Display Refills", layby: "Layby", marathon: "Marathon Pulls", concrete: "Concrete Requests" }[k]} chevron
    sub={k === "layby" ? <span className={late ? "nx-red" : undefined}>{missingText(late, answered(H))}</span> : null} value={badge || (k === "queue" && H.incomingCount) || null} onClick={() => nav.replace(HUB_LISTS[k][0])} data-to={HUB_LISTS[k][0]} />)}</Group>;
}

export function HubHome() {
  const H = useHub(), nav = useNav(), hub = useRoot()?.hub;
  if (!H) return <Page title={hubName(hub)}><SkeletonRows n={4} photo={29} /></Page>;
  return (
    <Page title={hubName(H.selectedHub)} trail={<Avatar />}>
      <MissingParcels H={H} />
      <Group inset={58}>{H.tabDefs.filter(([k]) => HUB_LISTS[k]).map(([k, , badge]) => <Row key={k} icon={HUB_LISTS[k][1]} title={{ queue: "Order Queue", clothing: "Clothing Refills", refills: "Display Refills", layby: "Layby", marathon: "Marathon Pulls", concrete: "Concrete Requests" }[k]} value={k === "queue" ? (H.incomingCount ? `${H.incomingCount} incoming` : "Clear") : null} count={k === "queue" ? null : badge} chevron onClick={() => nav.push(HUB_LISTS[k][0])} data-to={HUB_LISTS[k][0]} />)}</Group>
    </Page>
  );
}

// ── Days: the same three, the same remembered open and closed ones as today ──
function useDays(filter) {
  const KEY = `dayCollapsible:wh-${filter}`;
  const load = () => { try { const raw = sessionStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch { /* fall through */ } return { today: true, yesterday: false, twoDays: false }; };
  const [open, setOpen] = useState(load); const was = useRef(KEY);
  if (was.current !== KEY) { was.current = KEY; setOpen(load()); }
  return [open, (k) => setOpen((o) => { const n = { ...o, [k]: !o[k] }; try { sessionStorage.setItem(KEY, JSON.stringify(n)); } catch { /* not remembered */ } return n; })];
}
export function byDay(items, dateOf) {
  const days = [["today", "Today", getSADateString()], ["yesterday", "Yesterday", getSAPastDateString(1)], ["twoDays", "2 Days Ago", getSAPastDateString(2)]].map(([key, label, date]) => ({ key, label, date, items: [] }));
  for (const it of items) { const iso = dateOf(it); if (!iso) continue; const sa = new Date(new Date(iso).getTime() + 7200000).toISOString().slice(0, 10); days.find((d) => d.date === sa)?.items.push(it); }
  return days.filter((d) => d.items.length);
}

export function OrderQueue() {
  const H = useHub(), hub = useRoot()?.hub;
  if (!H) return <Page title="Order Queue" back={hubName(hub)}><SkeletonRows n={6} /></Page>;
  return <Queue H={H} />;
}
function Queue({ H }) {
  const nav = useNav(), scr = useScreen();
  useEffect(() => { if (H.mainTab !== "queue") H.setMainTab("queue"); }, [H.mainTab]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [open, toggle] = useDays(H.filter); const box = useGlide(); const [sub, setSub] = useState(null), [reject, setReject] = useState(null);
  const now = serverNowIso();
  const days = byDay(H.filtered, (o) => hubQueueDay(o, (x) => leadsInToday(x, H.webWaitingPick, H.queueDateOf, serverNowIso()), H.queueDateOf, now));
  // The order an alert is about: its day is open and the list reaches it, so it can be scrolled to.
  const isWanted = (o) => !!H.focusOrderKey && orderCardKey(o.id, o.createdAt) === H.focusOrderKey; const wanted = H.focusOrderKey ? days.find((d) => d.items.some(isWanted)) : null;
  const short = { incoming: "Incoming", ready: "Ready", out_of_stock: "No Stock", all: "All" };
  const failed = H.liveOrders.error === true, loading = H.liveOrders.settled === false && !failed;
  return (
    <>
      <Page title="Order Queue" back={hubName(H.selectedHub)} stick={62} trail={<Avatar />}
        under={<Segmented label="Which orders" value={H.filter} onChange={H.setFilter} options={H.queueFilters.map((f) => [f.key, short[f.key] || f.label, f.count || null])} />}>
        <HubLists here="queue" />
        <div ref={box} data-testid="queue" style={{ position: "relative" }}>
          {days.map((d) => <Day key={`${H.filter}${d.key}`} d={d} open={!!open[d.key] || (!!H.focusOrderKey && d === wanted)} want={d === wanted ? d.items.findIndex(isWanted) : -1} onToggle={() => toggle(d.key)} render={(o) => o.isLayby
            ? <LaybyRow key={`layby:${o._pull?.pullId || o._pull?.key || o.id}`} H={H} o={o} onReject={() => setReject(o)} />
            : <OrderRow key={`${H.queueDateOf(o) || ""}:${o.id}`} H={H} o={o} onSub={() => setSub(o)} onOpen={() => nav.push("orders.detail", { orderKey: orderCardKey(o.id, o.createdAt), title: `${o.id}` })} />} />)}
        </div>
        {!days.length && (loading ? <SkeletonRows n={6} /> : failed ? <State icon="warning" title="The orders could not be loaded" text="Check the connection. They appear here by themselves when it is back." />
          : <EmptyList>{H.filter === "incoming" ? <State icon="check" title="All caught up" text="New orders appear here on their own." /> : <State icon="tray" title="Nothing here" text="No orders in the last 3 days." />}</EmptyList>)}
      </Page>
      <Substitute H={H} order={sub} onClose={() => setSub(null)} />
      <SendFlow H={H} />
      <RejectSheet H={H} o={reject} onClose={() => setReject(null)} />
      <Photos photos={H.laybyPhoto} onClose={() => H.setLaybyPhoto(null)} />
      {scr.id != null && <HubToast H={H} />}
    </>
  );
}
function Day({ d, open, want = -1, onToggle, render }) {
  const [n, end] = useGrow(d.items.length, d.key, 40, want + 1);
  return <section><DayHeader label={d.label} count={d.items.length} open={open} onToggle={onToggle} />{open && <>{d.items.slice(0, n).map(render)}{end}</>}</section>;
}
/** The engine's own messages, with its own clock and its own Retry. */
function HubToast({ H }) {
  const p = H.printToast, s = H.sentBanner;
  const words = p && (p.retry && !mayWrite("retry") ? p.text.replace("tap Retry", "tap the button again") : p.text);   // no Retry here yet: do not name it
  return <ToastView t={p ? { bad: p.kind !== "ok", text: words, action: p.retry && mayWrite("retry") ? { text: "Retry", onClick: once(p.retry) } : null } : s ? { text: s.text } : null} onClose={() => { H.setPrintToast(null); H.setSentBanner(null); }} />;
}

const Flags = ({ o }) => <>
  {o.movedNote && <span className="nx-t-fn nx-yellow" data-testid="moved-note">{o.movedNote}</span>}
  {o.displayPairRequest === true && o.status === STATUS.INCOMING && <span className="nx-t-fn nx-yellow" style={{ fontWeight: 600 }}>On the display{o.displayPairStore ? ` at ${labelFor(o.displayPairStore)}` : " (shop not recorded, check the display walls)"}. Take size {formatSize(o.size)} off the display and send it. Do not mark it out of stock.</span>}
  {o.channel === "online" && o.returnToShelf && !o.returnToShelf.doneAt && <span role="alert" className="nx-t-fn nx-green" style={{ fontWeight: 700 }} data-testid="hub-return-to-shelf">RETURN TO SHELF. The website customer swapped it, put this pair back.</span>}
  {o.channel === "online" && o.checkProperly === true && <span role="alert" className="nx-t-fn nx-red" style={{ fontWeight: 700 }}>CHECK PROPERLY. Website order.</span>}
</>;
const Status = ({ status }) => { const m = { [STATUS.READY]: ["Ready", "nx-green"], [STATUS.OUT_OF_STOCK]: ["Out of stock", "nx-red"], [STATUS.INCOMING]: ["Incoming", "nx-amber"] }[status] || [String(status || ""), "nx-l2"]; return <span className={`nx-dot nx-t-fn ${m[1]}`}>{m[0]}</span>; };
const SizeText = ({ o }) => <>{o.size ? <SizeTag size={o.size} item={o} /> : "No size"}{o.qty > 1 ? ` × ${o.qty}` : ""}</>;

function OrderRow({ H, o, onOpen, onSub }) {
  const incoming = o.status === STATUS.INCOMING, web = o.channel === "online" && incoming, key = orderCardKey(o.id, o.createdAt); const a = actions(H, o);
  return (
    <div className="nx-item nx-order" data-order-card={key} data-glide={key} data-web={web ? "" : undefined} data-focus={H.focusOrderKey === key ? "" : undefined}>
      <button type="button" className="nx-item__tap" aria-label={`Order ${o.id}, ${o.productName}${o.size ? `, size ${o.size}` : ""}`} onClick={onOpen} />
      <OrderPic order={o} product={H.whProductsById[o.productId]} size={60} />
      <span className="nx-order__t">
        <span className="nx-order__h">{web ? <><WebOrderCode code={o.id} size={22} /><Wait since={o.createdAt} /></> : <><b className="nx-num">{o.id}</b><span className="nx-t-fn nx-l2 nx-clip">{clock(o.createdAt)} · {o.customerName}</span></>}</span>
        <span className="nx-t-sub nx-clip2" style={web ? { fontWeight: 700 } : undefined}>{o.productName}{o.requestDisplay ? " · Display" : ""}{o.requestDisplayPartner ? " · Display partner" : ""}</span>
        <Flags o={o} />
        {incoming && a.off && <span className="nx-t-fn nx-l2">No size on this order. Not tested yet: use the current app.</span>}
        <span className="nx-order__f nx-live">
          {incoming && a.canSub ? <button type="button" className="nx-size" aria-label={`Size ${o.size}. Send another size`} data-act="sub" onClick={onSub}><SizeText o={o} /><Icon name="down" size={12} className="nx-l2" /></button> : <span className="nx-tag"><SizeText o={o} /></span>}
          <span style={{ flex: 1 }} />
          {incoming ? <><button type="button" className="nx-cap nx-cap--grey" data-act="out" disabled={a.off} aria-label={`${o.id} is out of stock`} onClick={a.out}>{a.needsSize ? "Out…" : "Out"}</button><button type="button" className="nx-cap" data-act="sent" disabled={a.off} aria-label={`Mark ${o.id} as sent`} onClick={a.send}>{a.needsSize ? "Send…" : "Sent"}</button></>
            : <><Status status={o.status} />{o.status === STATUS.READY && <Menu label="Order actions" className="nx-ib nx-order__m" items={[{ text: "Reprint Label", icon: "printer", onClick: () => H.reprintDispatchLabel(o) }]} />}</>}
        </span>
      </span>
    </div>
  );
}
const Wait = ({ since }) => <WebWaitChip since={since} now={useNowTick()} />;

/** One size down or up, sent at once: the old picker's two choices. */
function Substitute({ H, order, onClose }) {
  const { below, above } = subSizeOptions(order?.size); const go = (s) => () => { onClose(); H.markSentAndPrint(order, { sentSize: s }); };
  return (
    <Sheet open={!!order} onClose={onClose} title="Send Another Size" detent="fit">
      {order && <><p className="nx-t-sub nx-l2" style={{ margin: "0 0 14px" }}>{order.productName}. The customer asked for size {formatSize(order.size, order)}. Tap the size you are sending: the order is marked as sent.</p>
        <div className="nx-sizes" style={{ gridTemplateColumns: "1fr 1fr", paddingBottom: "var(--m-bot)" }}>{[below, above].filter(Boolean).map((s) => <button type="button" key={s} className="nx-sz" data-size={s} onClick={go(s)}><b><SizeTag size={s} item={order} /></b></button>)}</div></>}
    </Sheet>
  );
}

/** Display pairs, and shoes with no size on the order: the size, then a clear yes. Nothing is written before Confirm. */
function SendFlow({ H }) {
  const flowOf = (o) => H.sendFlows[H.sendFlowKey(o)] || sendFlowInit();
  const order = H.hubOrders.find((o) => !o.isLayby && o.status === STATUS.INCOMING && flowOf(o).step !== "idle");
  const flow = order ? flowOf(order) : sendFlowInit(); const r = order ? orderRules(H, order) : null;
  const d = (action) => H.sendFlowDispatch(order, action); const name = order?.productName || r?.product?.name;
  const commit = async () => {
    const done = sendFlowReduce(flow, { type: "CONFIRM" }); d({ type: "CONFIRM" });
    if (!done.commit) return;
    if (await thisDevicePaused()) { H.showPausedToast(); return; }   // a paused phone is told so, never "sent"
    if (done.commit.kind === "send") H.markSentAndPrint(order, { sentSize: done.commit.size }); else H.updateStatus(order, STATUS.OUT_OF_STOCK);
    H.setSentBanner({ text: sentBannerCopy(done.commit, { productName: name, hubLabel: r.hubLabel }), until: Date.now() + 6000 });
  };
  const picked = flow.step === "confirm";
  return (
    <>
      <Sheet open={flow.step === "size" || picked} onClose={() => d({ type: "CANCEL" })} title="Which Size Are You Sending?" detent="medium" footer={<Button data-testid="confirm-send" disabled={!picked} onClick={commit}>{picked ? "Confirm Send" : "Select a Size"}</Button>}>
        {order && <>
          <p className="nx-t-sub nx-l2" style={{ margin: "0 0 14px" }}>{name}.{order.size ? ` The shop asked for ${order.size}.` : ""}</p>
          {r.sizes.length ? <div className="nx-sizes">{r.sizes.map((s) => <button type="button" key={s} className="nx-sz" data-size={s} aria-pressed={picked && flow.size === s} onClick={() => { if (picked) d({ type: "OPEN_SEND" }); d({ type: "PICK_SIZE", size: s }); }}><b>{kidsBothLabel(s, r.product) ?? <SizeTag size={s} item={r.product} />}</b><small>{String(order.size) === s ? "Asked for" : ""}</small></button>)}</div>
            : <p className="nx-t-sub nx-yellow">This product has no sizes on record. Fix the product first, then send.</p>}
          <div className="nx-t-h" role="status" style={{ minHeight: 48, paddingTop: 16 }}>{picked ? sendConfirmCopy({ productName: name, size: flow.size, hubLabel: r.hubLabel }) : ""}</div></>}
      </Sheet>
      <Alert open={flow.step === "oos-confirm"} title={`Mark ${name || "this product"} as Out of Stock?`} buttons={[{ text: "Cancel", onClick: () => d({ type: "CANCEL" }) }, { text: "Out of Stock", red: true, bold: true, onClick: commit }]} />
    </>
  );
}

// ── Layby requests, in the same queue as today ──
function useLaybyItem(pull, products) {
  const id = pull?.saleId || pull?.laybyId; const [items, setItems] = useState(null), [photo, setPhoto] = useState(null);
  useEffect(() => { let on = true; setItems(null); fetchLaybyItems(id).then((x) => on && setItems(x)).catch(() => on && setItems([])); return () => { on = false; }; }, [id]);
  const pid = items?.[0]?.productId, live = pid ? products?.[pid] : null;
  useEffect(() => { let on = true; setPhoto(null); if (pid && !live) fetchProductPhoto(pid).then((x) => on && setPhoto(x)).catch(() => {}); return () => { on = false; }; }, [pid, live]);
  return { items: items || [], product: live || photo };
}
export function useLaybyActs(H, pull) {
  const [busy, setBusy] = useState(false), [refused, setRefused] = useState(null);
  const run = (what, fn, text) => async () => { setBusy(true); try { await fn(); if (text) { H.setPrintToast({ kind: "ok", text }); setTimeout(() => H.setPrintToast(null), 4000); } return true; } catch (e) { if (e?.code === "already-resolved") setRefused(e.status); else console.warn(`${what} failed:`, e); return false; } finally { setBusy(false); } };
  const no = pull?.invoiceNo || "Layby";
  return { busy, refused, send: run("markPullSent", () => markPullSent(pull, H.selectedHub), `${no} marked sent to store.`), back: run("returnPullToStock", () => returnPullToStock(pull, H.selectedHub), `${no} returned to stock.`), reject: (reason) => run("rejectPull", () => rejectPull(pull, reason, H.selectedHub), `${no} rejected. Store notified.`)() };
}
function LaybyRow({ H, o, onReject }) {
  const p = o._pull, act = useLaybyActs(H, p), { items, product } = useLaybyItem(p, H.whProductsById); const [open, setOpen] = useState(false), [inside, setInside] = useState(false);
  const done = isPullResolved(p), back = dispositionOf(p) === DISPOSITION.RETURN_TO_STOCK, late = !done && !back && isPullExpired(p.dueDate, H.nowTick); const look = done ? resolvedLookOf(pullStatusOf(p)) : null;
  const tidy = (s) => s.charAt(0) + s.slice(1).toLowerCase(); const first = items[0];
  const facts = [["Customer", p.customerName], ["Phone", p.customerPhone], ["Items", typeof p.itemCount === "number" ? String(p.itemCount) : null], ["Balance", formatLaybyMoney(p.balanceRemaining)], !back && ["Due", p.dueDate], ["For Store", labelFor(p.requestingStore)]].filter(Boolean);
  return (
    <div className="nx-item nx-order" data-glide={`layby:${p.pullId || p.key || o.id}`} data-layby={p.pullId || p.key}>
      <button type="button" className="nx-item__tap" aria-label={`Layby ${p.invoiceNo}`} aria-expanded={open} onClick={() => setOpen((x) => !x)} />
      {!items.length ? <OrderPic order={{ productId: first?.productId }} product={product} size={60} /> : <button type="button" className="nx-live" style={{ padding: 0, borderRadius: 10 }} aria-label={`What is in ${p.invoiceNo || "the parcel"}`} data-act="layby-items" onClick={() => { const url = primaryPhotoUrl(product); if (items.length <= 1 && url) H.setLaybyPhoto([url]); else setInside(true); }}><OrderPic order={{ productId: first?.productId }} product={product} size={60} /></button>}
      <Sheet open={inside} onClose={() => setInside(false)} title={p.invoiceNo || "Layby"} detent="content"><LaybyItems pull={p} productsById={H.whProductsById} onOpenPhoto={H.setLaybyPhoto} /></Sheet>
      <span className="nx-order__t">
        <span className="nx-order__h"><b className="nx-num" style={{ fontSize: "1.25rem" }}>{p.invoiceNo || "—"}</b><span className="nx-t-fn nx-l2 nx-clip">Layby · {ageLabel(p.requestedAt, H.nowTick)} ago</span></span>
        <span className="nx-t-sub nx-clip2">{first?.name || p.customerName || "Parcel"}{items.length > 1 ? ` and ${items.length - 1} more` : ""}</span>
        {late && <span className="nx-t-fn nx-red" style={{ fontWeight: 700 }}>Expired. Due {p.dueDate || "—"}.</span>}
        {back && !done && <span className="nx-t-fn nx-yellow">Cancelled at the store. Pull it, remove the label, return the units to stock.</span>}
        {act.refused && <span className="nx-t-fn nx-yellow">Already {resolvedLookOf(act.refused).label.toLowerCase()} on another device. Nothing changed.</span>}
        {open && <span className="nx-t-fn" style={{ display: "grid", gap: 3, padding: "4px 0" }}>{items.map((i) => <span key={i.lineId}>{i.name || "—"}, size {i.size || "—"}{i.qty > 1 ? ` × ${i.qty}` : ""}</span>)}{facts.map(([k, v]) => <span key={k}><span className="nx-l2">{k}</span>  {v || "—"}</span>)}{done && pullStatusOf(p) === PULL_STATUS.REJECTED && p.rejectionReason && <span>“{p.rejectionReason}”</span>}</span>}
        <span className="nx-order__f nx-live"><span className="nx-tag">{first?.size ? <SizeTag size={first.size} /> : "Parcel"}</span><span style={{ flex: 1 }} />
          {done ? <span className="nx-dot nx-t-fn" style={{ color: look.color }}>{tidy(look.label)}{look.by && p[look.by] ? ` by ${labelFor(p[look.by])}` : ""}</span> : act.refused ? null
            : back ? <button type="button" className="nx-cap" disabled={act.busy} onClick={once(act.back)}>Return to Stock</button>
              : <><button type="button" className="nx-cap nx-cap--grey" data-act="reject" disabled={act.busy} onClick={onReject}>Reject…</button><button type="button" className="nx-cap" data-act="layby-sent" disabled={act.busy} onClick={once(act.send)}>Sent</button></>}
        </span>
      </span>
    </div>
  );
}
function RejectSheet({ H, o, onClose }) {
  const [reason, setReason] = useState(""); const act = useLaybyActs(H, o?._pull); useEffect(() => { if (o) setReason(""); }, [o]);
  return (
    <Sheet open={!!o} onClose={onClose} title={`Reject ${o?._pull?.invoiceNo || ""}`} detent="fit" footer={<Button kind="red" busy={act.busy} disabled={!reason.trim()} onClick={async () => { if (await act.reject(reason)) onClose(); }}>Reject This Layby</Button>}>
      <div className="nx-form"><div className="nx-field"><input aria-label="Reason" placeholder="Reason, e.g. past due date" value={reason} onChange={(e) => setReason(e.target.value)} /></div></div>
      <p className="nx-t-fn nx-l2">{act.refused ? `Already ${resolvedLookOf(act.refused).label.toLowerCase()} on another device. Nothing changed.` : "The reason is sent back to the store."}</p>
    </Sheet>
  );
}

// ── One order ──
/** The size in words: "_" is how a product without sizes is stored. Drawing only. */
const sizeWords = (size, o) => (size === "_" || size === "Free Size" ? "One Size" : formatSize(size, o));
const titleOf = (o) => { const s = o.sentSize || o.size; if (!s) return o.id; const w = sizeWords(s, o); return `${o.id} · ${w === "One Size" ? w : `Size ${w}`}${o.qty > 1 ? ` × ${o.qty}` : ""}`; };
export function OrderDetail({ orderKey }) {
  const H = useHub(), nav = useNav(), scr = useScreen(); const [sub, setSub] = useState(null), [photo, setPhoto] = useState(null); const last = useRef(null);
  const live = useMemo(() => H?.hubOrders.find((x) => !x.isLayby && orderCardKey(x.id, x.createdAt) === orderKey), [H, orderKey]);
  if (live) last.current = live; const o = live || last.current;
  if (!H || !o) return <Page title="Order" large={false}><State icon="tray" title="This order is no longer here" /></Page>;
  const a = actions(H, o), product = H.whProductsById[o.productId], incoming = o.status === STATUS.INCOMING; const url = product?.photoUrl || o.productPhotoUrl;
  const off = a.needsSize && (a.off || !mayWrite("sendFromOrder"));   // Off only while a key is off: sendFromOrder for this screen, sendNoSize for a shoe without a size.
  // Sending goes back to the queue at once; a display pair first asks for its size, over this screen.
  const leave = (fn) => () => { if (!off && fn() && !a.needsSize && scr.top) nav.pop(); };
  return (
    <>
      <Page title={titleOf(o)} back="Order Queue" large={false} trail={o.status === STATUS.READY && mayWrite("reprintFromOrder") ? <Menu label="Order actions" items={[{ text: "Reprint Label", icon: "printer", onClick: () => { if (mayWrite("reprintFromOrder")) H.reprintDispatchLabel(o); } }]} /> : null}
        footer={incoming && <div className="nx-foot">{off && <div className="nx-t-fn nx-l2" style={{ textAlign: "center" }}>{a.off ? "Not tested yet: use the current app." : "Not tested yet here: use the buttons in the queue."}</div>}<Button data-act="sent" disabled={off} onClick={leave(a.send)}>{a.pair ? "Send Display Pair…" : a.needsSize ? "Choose Size and Send…" : "Mark as Sent"}</Button><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}><Button kind="red" data-act="out" disabled={off} onClick={leave(a.out)}>{a.needsSize ? "Out of Stock…" : "Out of Stock"}</Button><Button kind="grey" data-act="sub" disabled={!a.canSub} onClick={() => setSub(o)}>Substitute Size</Button></div></div>}>
        <button type="button" className="nx-hero" aria-label="View full photo" disabled={!url} onClick={() => setPhoto([url])}><OrderPic order={o} product={product} size="100%" full /></button>
        <div style={{ padding: "16px var(--m-side) 20px", display: "grid", gap: 4 }}><h1 className="nx-t-t2" style={{ margin: 0 }}>{o.productName}</h1><div style={{ display: "flex", gap: 12, alignItems: "center" }}><Status status={o.status} /><span className="nx-t-fn nx-l2">{new Date(o.createdAt).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span></div><Flags o={o} /></div>
        <Group header="Item">
          <Row title="Size" value={o.size ? sizeWords(o.size, o) : "None on the order"} />{o.sentSize && String(o.sentSize) !== String(o.size) && <Row title="Size Sent" value={sizeWords(o.sentSize, o)} />}
          {o.qty > 1 && <Row title="Quantity" value={o.qty} />}{o.requestDisplayPartner && <Row title="Display Partner" value="Asked for" />}{o.requestDisplay && <Row title="Display" value="Asked for" />}
        </Group>
        <Group header="Customer"><Row title="Name" value={o.customerName} />{o.customerPhone && <Row title="Phone" value={o.customerPhone} />}</Group>
        <Group header="Order"><Row title="Number" value={o.id} />{o.destShop && <Row title="For Shop" value={labelFor(o.destShop)} />}<Row title="Hub" value={hubName(H.selectedHub)} />{o.readyAt && <Row title="Sent" value={clock(o.readyAt)} />}{o.outOfStockAt && <Row title="Marked Out of Stock" value={clock(o.outOfStockAt)} />}</Group>
      </Page>
      <Substitute H={H} order={sub} onClose={() => { setSub(null); }} />
      <Photos photos={photo} onClose={() => setPhoto(null)} />
    </>
  );
}
export { cx };
