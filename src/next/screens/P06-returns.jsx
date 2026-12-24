// ─── RETURNS (P06-track, orders.returns) ─────────────────────────────────────
// Today's ReturnsView (App.jsx), drawn again READ-ONLY: Ready and Collected orders of the last 3 SA days in Today /
// Yesterday / 2 days ago, search by order number (the one lookup rule) or customer, All / To return / Returned, a card
// that opens. Opened only from the saved role "returns" (P06-returns-gate.js); no card leads here.
// Nothing here writes. Today's one write, submitReturn, is "RETAINED, NOT WIRED" (no button calls it), so its failure
// alert (A109) can never show today and is not drawn here either.
import React, { useMemo, useState } from "react";
import { STATUS, getSADateString, getSAPastDateString, resolveProductById, tsMs } from "../../engine/core";
import { SizeTag } from "../../components/SizeTag";
import { parseTypedOrderNumber, rankOrdersForNumber } from "../../utils/orderNumberLookup";
import { serverNowMs } from "../../utils/serverTime";
import { useRoot } from "../engine";
import { DayHeader, Group, Page, Search, Segmented, State } from "../kit";
import { OrderPic } from "./shared";
import { orderSaleDate, returnedCompositeKeySet } from "./P06-returns-lift";

const saDay = (ts) => new Date(new Date(ts).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
const DAYS = ["Today", "Yesterday", "2 days ago"];

/** Today's list rule: Ready/Collected, readyAt (else updatedAt) on one of the last 3 SA days, newest first. */
export function lastThreeDays(orders, days = [getSADateString(), getSAPastDateString(1), getSAPastDateString(2)]) {
  const allowed = new Set(days);
  return (orders || []).filter((o) => (o.status === STATUS.READY || o.status === STATUS.COLLECTED) && (o.readyAt || o.updatedAt) && allowed.has(saDay(o.readyAt || o.updatedAt)))
    .sort((a, b) => tsMs(b.readyAt || b.updatedAt) - tsMs(a.readyAt || a.updatedAt));
}
/** Today's search: a number finds the orders with that number; anything else, the order key or the customer's name. */
export function searchReturns(list, search, nowMs = serverNowMs()) {
  const q = search.trim().toLowerCase();
  if (!q) return list;
  if (parseTypedOrderNumber(q)) return rankOrdersForNumber(list, q, { nowMs });
  return list.filter((o) => String(o.id).toLowerCase() === q || (o.customerName || "").toLowerCase().includes(q));
}

export function ReturnsScreen({ orders: given, returnsLog: givenLog, days }) {
  const app = useRoot();
  const orders = given || app?.orders, returnsLog = givenLog || app?.returnsLog;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [openId, setOpenId] = useState(null);
  const [shut, setShut] = useState({});
  const dayList = useMemo(() => days || [getSADateString(), getSAPastDateString(1), getSAPastDateString(2)], [days]);
  const last3 = useMemo(() => lastThreeDays(orders, dayList), [orders, dayList]);
  const found = useMemo(() => searchReturns(last3, search), [last3, search]);
  const split = !!(returnedCompositeKeySet && orderSaleDate);
  const keys = useMemo(() => (split ? returnedCompositeKeySet(returnsLog) : null), [split, returnsLog]);
  const isRet = (o) => !!keys && keys.has(`${orderSaleDate(o)}::${o.id}`);
  const returned = split ? found.filter(isRet).length : null;
  const view = !split || filter === "all" ? found : filter === "returned" ? found.filter(isRet) : found.filter((o) => !isRet(o));
  const empty = last3.length === 0 ? "No orders marked Ready or Collected in the last 3 days."
    : filter === "returned" ? "Nothing returned in this window yet." : filter === "toreturn" ? "Everything in view has been returned." : "No orders match your search.";

  if (!orders) return <Page title="Returns"><State icon="returns" title="Returns" text="Loading…" /></Page>;
  const groups = dayList.map((d, i) => ({ d, label: DAYS[i], items: view.filter((o) => saDay(o.readyAt || o.updatedAt) === d) })).filter((g) => g.items.length);
  return (
    <Page title="Returns" data-testid="returns"
      under={<>
        <div className="nx-t-fn nx-l2" style={{ padding: "0 16px 8px" }}>Find a recent sale, then confirm — it reverses the dispatch and restocks the item.</div>
        <Search value={search} onChange={setSearch} placeholder="Search order # or customer…" data-act="ret-search" />
        <div style={{ padding: "8px 16px" }}>
          <Segmented label="Show" value={filter} onChange={setFilter}
            options={[["all", "All", found.length], ["toreturn", "To return", split ? found.length - returned : undefined], ["returned", "Returned", split ? returned : undefined]]} />
        </div>
      </>}>
      {split || filter === "all" ? null : <State icon="returns" title="Not available yet" text="Which orders were returned is not available in the new app yet." />}
      {(split || filter === "all") && (groups.length === 0 ? <State icon="returns" title="Returns" text={empty} /> : groups.map((g) => (
        <div key={g.d} data-day={g.label}>
          <DayHeader label={g.label} count={g.items.length} open={!shut[g.d]} onToggle={() => setShut((s) => ({ ...s, [g.d]: !s[g.d] }))} />
          {!shut[g.d] && <Group>{g.items.map((o) => <ReturnCard key={`${g.d}:${o.id}`} order={o} returned={isRet(o)} open={openId === o.id} onToggle={() => setOpenId((x) => (x === o.id ? null : o.id))} />)}</Group>}
        </div>
      )))}
    </Page>
  );
}

function ReturnCard({ order, returned, open, onToggle }) {
  return (
    <button type="button" className="nx-item" aria-expanded={open} data-act="ret-card" onClick={onToggle}
      style={{ width: "100%", textAlign: "left", opacity: returned ? 0.78 : 1, outline: open ? "1px solid var(--m-accent)" : undefined, borderRadius: 12 }}>
      <OrderPic order={order} product={order.productId ? resolveProductById(order.productId) : null} size={52} />
      <span style={{ flex: 1, minWidth: 0, display: "grid", gap: 3 }}>
        <span><b className="nx-num">#{order.id}</b> <span className="nx-t-fn nx-l2">{order.status === STATUS.COLLECTED ? "Collected" : "Ready"}</span></span>
        <span className="nx-clip">{order.productName}</span>
        <span className="nx-t-fn nx-l2 nx-clip">Size <SizeTag item={order} size={order.size} /> · {order.customerName || "—"}</span>
        {open && <span className="nx-t-fn nx-l2">{returned ? "Returned" : "Stock stays put"}</span>}
      </span>
      <span className={`nx-t-fn ${returned ? "nx-green" : "nx-l2"}`}>{returned ? "Returned" : "Stock stays put"}</span>
    </button>
  );
}
