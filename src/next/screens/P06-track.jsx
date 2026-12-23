// ─── TRACK AN ORDER (P06-track) ──────────────────────────────────────────────
// Today's CustomerView ("Order Tracking"), drawn again. Every rule is the old
// screen's own, run by useTrackEngine in the host (hosts/P06-track.jsx): the one
// lookup rule for a typed number, the live read of that number, the same-number
// picker, the "not today's order" and "newer order" notes, the hold on Hub 2's
// ready orders and the timeline. Below 1024px it behaves as today's phone screen
// (number only, recent orders before a search, "Track another order"), from
// 1024px as today's desktop one (number or customer, every order of today in a
// list that filters as you type, pick one to see it).
import React from "react";
import { STATUS, STATUS_CONFIG, absTime, orderShopLabel, relTime } from "../../engine/core";
import { SizeTag } from "../../components/SizeTag";
import { orderWhenLabel, parseTypedOrderNumber, rankOrdersForNumber, shortCustomerName } from "../../utils/orderNumberLookup";
import { serverNowMs } from "../../utils/serverTime";
import { useTrack } from "../hosts/P06-track";
import { useRoot } from "../engine";
import { Button, Group, Page, Row, Search, SkeletonRows, State, showToast } from "../kit";
import { OrderPic } from "./shared";

const TITLE = "Track an Order";
const TONE = { [STATUS.INCOMING]: "nx-amber", [STATUS.READY]: "nx-green", [STATUS.OUT_OF_STOCK]: "nx-red", [STATUS.COLLECTED]: "nx-l2", [STATUS.COMING_TOMORROW]: "nx-yellow" };
const StatusDot = ({ status }) => { const c = STATUS_CONFIG[status]; return c ? <span className={`nx-dot nx-t-fn ${TONE[status] || "nx-l2"}`}>{c.label}</span> : null; };
const STEP_ICON = { done: "check", current: "clock", error: "warning", pending: "minus" };

// ── WORD FOR WORD FROM CustomerView's DRAWING PART (App.jsx), which cannot be lifted ──
// P06-track.copy.test.js finds each of these texts unchanged in App.jsx and checks the answers.
// The phone's box keeps a store's letters and up to three digits; the keypad is digits unless a store's own sequence is in use.
export const phoneInput = (e) => e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^([A-Z]{0,3})(.*)$/, (_m, p, rest) => p + rest.replace(/[^0-9]/g, ""));
export const phoneKeys = (heldOrders) => (heldOrders.some(o => /^[A-QS-Z]/.test(String(o?.id ?? ""))) ? "text" : "numeric");
// The desktop list: a number lists the orders with that number (this shop first, open first, newest first); anything else, by customer.
export function railOf({ orderId, heldOrders }, shop) {
    const q = orderId.trim().toLowerCase();
    // A number lists only customer orders with that number (this shop first,
    // open first, newest first) — a substring of the key used to pull in every
    // refill line "R007-…" from other days. Anything else searches by name.
    const railList = (q
      ? (parseTypedOrderNumber(q) ? rankOrdersForNumber(heldOrders, q, { shop, nowMs: serverNowMs() }) : heldOrders.filter(o => String(o.id).toLowerCase() === q || (o.customerName || "").toLowerCase().includes(q)))
      : heldOrders).slice(0, 60);
  return railList;
}
// The time beside the status, the size sent instead, and the flags of an order (desktop pane).
export function paneOf(found) {
    const statusAt = found ? ({ [STATUS.INCOMING]: found.createdAt, [STATUS.READY]: found.readyAt, [STATUS.OUT_OF_STOCK]: found.outOfStockAt, [STATUS.COMING_TOMORROW]: found.comingTomorrowAt, [STATUS.COLLECTED]: found.collectedAt }[found.status] || found.updatedAt) : null;
    const subbed = found && found.sentSize && found.sentSize !== found.size ? found.sentSize : null;
    const tags = [];
    if (found?.isLayby) tags.push("Layby");
    if (found?.requestDisplayPartner) tags.push("Display Partner");
    else if (found?.requestDisplay) tags.push("Display");
  return { statusAt, subbed, tags };
}

/** One order in a list: the whole row opens it. The status has its own line, so name, shop and customer get the full width. */
function OrderLine({ o, on, onPick, sub, first }) {
  return (
    <div className="nx-item" style={{ "--nx-ph": "44px" }} data-order={`${o.id}:${o.createdAt || ""}`} aria-current={on || undefined}>
      <button type="button" className="nx-item__tap" data-act="pick" aria-label={`Order ${o.id}, ${o.productName}`} onClick={() => onPick(o)} />
      <OrderPic order={o} size={44} />
      <span className="nx-row__t" style={{ minWidth: 0 }}>
        {/* The order number is always whole: only the product name is cut. */}
        {first ? <span className="nx-clip">{first}</span>
          : <span style={{ display: "flex", gap: 6, minWidth: 0, fontWeight: on ? 600 : undefined }}><b className="nx-num" style={{ flex: "none", whiteSpace: "nowrap" }}>#{o.id}</b><span className="nx-clip" style={{ minWidth: 0 }}>{o.productName}</span></span>}
        <span className="nx-t-fn nx-l2 nx-clip">{sub}</span>
        <StatusDot status={o.status} />
      </span>
    </div>
  );
}

function Picker({ T }) {
  if (!T.picks) return null;
  return (
    <Group header={<span role="status">{T.picks.length} orders have #{T.pickedNumber}. Tap the right one.</span>}>
      {T.picks.map(({ order: snap, earlier }, i) => {
        const o = T.livePick(snap);
        return <OrderLine key={`${o.id}:${o.createdAt || i}`} o={o} onPick={T.pickOrder}
          first={<span className={earlier ? "nx-yellow" : undefined} style={{ fontWeight: 600 }}>{orderWhenLabel(o)}</span>}
          sub={`${orderShopLabel(o) || "—"} · ${shortCustomerName(o.customerName)} · ${o.productName}`} />;
      })}
    </Group>
  );
}

/** The order: photo, number and status, the note when it is not today's, the timeline, the details. */
function Detail({ T }) {
  const f = T.found, cfg = T.cfg;
  const { statusAt, subbed, tags } = paneOf(f);
  const note = T.foundReplaced ? `#${f.id} now belongs to a newer order. This one was placed ${orderWhenLabel(f)}. Track another order to see the new one.`
    : T.foundEarlier ? (f.createdAt ? `Not today's order. Placed ${orderWhenLabel(f)}.` : "Not today's order. Date unknown.") : null;
  return (
    <div data-testid="track-detail">
      <div style={{ display: "flex", gap: 14, alignItems: "center", padding: "4px var(--m-side) 14px" }}>
        <OrderPic order={f} size={76} />
        <span style={{ display: "grid", gap: 3, minWidth: 0, flex: 1 }}>
          <span style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}><b className="nx-t-t2 nx-num">#{f.id}</b><StatusDot status={f.status} /></span>
          <span className="nx-t-h nx-clip2">{f.productName}</span>
          <span className="nx-t-fn nx-l2">Size <SizeTag item={f} size={f.size} />{f.qty > 1 ? ` × ${f.qty}` : ""}{T.shopLabel ? ` · ${T.shopLabel}` : ""}{tags.length ? <span className="nx-yellow"> · {tags.join(" · ")}</span> : null}</span>
        </span>
      </div>
      {note && <p role="note" className="nx-t-sub nx-yellow" style={{ margin: "0 var(--m-side) 12px", fontWeight: 600 }} data-testid="track-note">{note}</p>}
      <p className="nx-t-sub nx-l2" style={{ margin: "0 var(--m-side) 8px" }}><b className={TONE[f.status]}>{cfg.label}{statusAt ? ` · ${relTime(statusAt)}` : ""}</b> {T.STATUS_MSG[f.status] || ""}</p>
      <Group header="Progress" inset={58}>
        {T.steps.map((st) => <Row key={st.label} icon={STEP_ICON[st.state]} title={<span className={st.state === "error" ? "nx-red" : st.state === "pending" ? "nx-l3" : undefined}>{st.label}</span>} sub={st.sub} value={st.time ? absTime(st.time) : null} data-step={st.state} />)}
      </Group>
      <Group header="Details">
        {f.customerName ? <Row title="Customer" value={f.customerName} /> : null}
        {f.customerPhone ? <Row title="Phone" value={f.customerPhone} /> : null}
        {T.shopLabel ? <Row title="Ordered From" value={T.shopLabel} /> : null}
        {subbed ? <Row title="Sent Instead" value={<span className="nx-yellow"><SizeTag size={subbed} item={f} /></span>} /> : null}
        {f.createdAt ? <Row title="Placed" value={`${absTime(f.createdAt)}, ${relTime(f.createdAt)}`} /> : null}
      </Group>
    </div>
  );
}

export function TrackOrder() {
  const T = useTrack(), app = useRoot();
  if (!T) return <Page title={TITLE}><SkeletonRows n={5} photo={44} /></Page>;
  return T.isWide ? <Wide T={T} shop={app?.myShop || null} /> : <Narrow T={T} />;
}

/** Below 1024px: today's phone screen. */
function Narrow({ T }) {
  const found = T.found && T.cfg;
  const search = <Search value={T.orderId} onChange={(v) => T.setOrderId(phoneInput({ target: { value: v } }))} placeholder="Order Number" maxLength={4} inputMode={phoneKeys(T.heldOrders)}
    onKeyDown={(e) => { if (e.key === "Enter") T.doSearch(); }} data-testid="track-input" />;
  // Track Order sits under the box, not in a bar at the bottom: with the keyboard up it stays in reach above it.
  // With the box empty today's button does nothing; here it says what is missing at once.
  const track = () => { if (!T.orderId.trim()) showToast({ icon: "search", text: "Type the order number first." }); else T.doSearch(); };
  const footer = found ? <div className="nx-foot"><Button kind="grey" data-act="again" onClick={T.reset}>Track Another Order</Button></div> : null;
  return (
    <Page title={TITLE} under={found ? null : search} footer={footer}>
      {found ? <Detail T={T} /> : <>
        <div style={{ padding: "0 var(--m-side) 12px", display: "grid", gap: 10 }}>
          <Button data-act="track" onClick={track}>Track Order</Button>
          <p className="nx-t-fn nx-l2" style={{ margin: 0 }}>Enter your order number to see live status.</p>
        </div>
        <Picker T={T} />
        {T.searched && !T.found && !T.picks && (T.checking
          ? <p role="status" className="nx-t-sub nx-l2" style={{ margin: "12px var(--m-side)" }}>Checking…</p>
          : <State icon="search" title={`No Order #${T.orderId} Found`} text="Double-check the number on the slip." />)}
        {!T.searched && T.heldOrders.length > 0 && <Group header="Recent Orders">
          {T.heldOrders.slice(0, 5).map((o) => <OrderLine key={`${o.id}:${o.createdAt || ""}`} o={o} onPick={T.pickOrder} sub={`${o.customerName || "—"}${orderShopLabel(o) ? ` · ${orderShopLabel(o)}` : ""}`} />)}
        </Group>}
      </>}
    </Page>
  );
}

/** From 1024px: today's desktop screen in one column. The list stays under the order, so another is one tap away. */
function Wide({ T, shop }) {
  const rail = railOf(T, shop), f = T.found;
  return (
    <Page title={TITLE} stick={56} under={<Search value={T.orderId} onChange={T.setOrderId} placeholder="Order # or customer" onKeyDown={(e) => { if (e.key === "Enter") T.doSearch(); }} data-testid="track-input" />}>
      {!f && T.picks ? <Picker T={T} />
        : f && T.cfg ? <Detail T={T} />
          : T.searched && T.checking ? <p role="status" className="nx-t-sub nx-l2" style={{ margin: "12px var(--m-side)" }}>Checking…</p>
            : <State icon="search" title={T.searched ? `No Order #${T.orderId} Found` : "Select an Order to Track"} text={T.searched ? "Double-check the number on the slip, or pick one from the list." : "Search by order number or customer, or pick one from the list."} />}
      {rail.length ? <Group header="Orders">
        {rail.map((o) => <OrderLine key={`${o.id}:${o.createdAt || ""}`} o={o} on={!!f && f.id === o.id && f.createdAt === o.createdAt} onPick={T.pickOrder} sub={o.customerName || "—"} />)}
      </Group> : <State icon="tray" title="No Matching Orders" />}
    </Page>
  );
}
