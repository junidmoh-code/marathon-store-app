// ─── P04-hublists: CLOTHING REFILLS AND DISPLAY REFILLS OF ONE HUB (S145-REDESIGN) ──
// Every list, rule and write is the old app's own:
//   the lists and the four actions      useHub() (engine/warehouse.jsx)
//   the open list that does not move,   useClothingRefillsEngine (engine/clothingRefills.jsx,
//   the shop filter, "Sent ✓"           lifted word for word from App.jsx ClothingRefillsTab)
//   one refill size by size, Send       useCRFulfillEngine (engine/crFulfil.jsx, from CRFulfillCard)
//   Undo of a clothing refill           useCRUndoEngine (engine/crUndo.jsx, from UndoCRButton)
// What is drawn here: which segment and which day is open, the size question's sheet, and text.
import React, { useEffect, useRef, useState } from "react";
import { HUB_LABELS, SHOP_LABELS, getSADateString, getSAPastDateString } from "../../engine/core";
import { useClothingRefillsEngine } from "../../engine/clothingRefills";
import { useCRFulfillEngine } from "../../engine/crFulfil";
import { useCRUndoEngine } from "../../engine/crUndo";
import { pendingUnits } from "../../components/stock/crQueueGrouping";
import { displayRequestBadge } from "../../components/stock/displayRowCore";
import { labelFor } from "../../components/stock/locations";
import { SizeTag } from "../../components/SizeTag";
import { productIsFootwear } from "../../utils/footwearLine";
import { shopsOfHub } from "../../utils/sectionRouting";
import { serverNowMs } from "../../utils/serverTime";
import { formatSize } from "../../utils/sizeLabel";
import { createPortal } from "react-dom";
import { useHub, useRoot } from "../engine";
import { writeSwitch } from "../writes";
import { Button, DayHeader, Group, Icon, IconButton, Page, Row, Segmented, Sheet, SkeletonRows, State, Stepper, Warn, showToast } from "../kit";
import { useNav, useScreen } from "../nav";
import { HubLists, orderRules } from "./hub";
import { useHubGate } from "./hubgate";
import { CurrentAppRow } from "../parts";
import { OrderPic, Photos, ProductPic, clock, useGlide, useGrow } from "./shared";

// BUTTONS THAT WRITE (Junid, 23 Dec 22:55): switched off with "Not tested yet" beside them on the live preview until their
// same-writes test AND review have passed: the one switch, src/next/writes.js. One key per write job.
// Each key: its passed same-writes jobs; run 51461979195 ef850cbc (batch 3, provisional); review: S145B review-keys.md PASS.
const PASSED = {
  crSend: true,          // clothing refill: send as filled in / reject the first size, send the rest / typed amount / less and more / no stock role, reject — run 51461979195 ef850cbc (batch 3, provisional) — review: S145B review-keys.md PASS
  crUndo: true,          // clothing refill: send, then undo on the row / undo from history / undo the fourth one in history — run 51461979195 ef850cbc (batch 3, provisional) — review: S145B review-keys.md PASS
  displayDepleted: true, // display refill: stock depleted / stock has arrived again, still depleted, then undone — run 51461979195 ef850cbc (batch 3, provisional) — review: S145B review-keys.md PASS
  displayRefilled: true, // display refill: refilled, clothing (no size question) / size question cancelled / stock has arrived again, refilled with a size — run 51461979195 ef850cbc (batch 3, provisional) — review: S145B review-keys.md PASS
  displayUndo: true,     // display refill: undo a completed one / stock has arrived again, still depleted, then undone — run 51461979195 ef850cbc (batch 3, provisional) — review: S145B review-keys.md PASS
};
const mayWrite = writeSwitch(PASSED);
const Untested = ({ job }) => (mayWrite(job) ? null : <span className="nx-t-c1 nx-l3" data-testid="not-tested" style={{ whiteSpace: "nowrap" }}>Not tested yet</span>);
const hubName = (h) => HUB_LABELS[h] || labelFor(h) || h || "Hub";
const shopName = (s) => SHOP_LABELS[s] || labelFor(s) || s;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "just now", "12m ago", "3h ago", "2d ago": the old card's words. */
const ago = (iso) => {
  const t = new Date(iso || "").getTime(); if (!iso || !Number.isFinite(t)) return "";
  const m = Math.floor((serverNowMs() - t) / 60000); if (m < 1) return "just now"; if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60); return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
};
/** The old list's days: Today, Yesterday, 2 Days Ago (and Older where today's list has it), in SA time. */
function byDays(items, dateOf, older) {
  const days = [["today", "Today", getSADateString()], ["yesterday", "Yesterday", getSAPastDateString(1)], ["twoDays", "2 Days Ago", getSAPastDateString(2)]].map(([key, label, date]) => ({ key, label, date, items: [] }));
  const old = { key: "older", label: "Older", items: [] };
  for (const it of items || []) {
    const iso = dateOf(it); if (!iso) continue;
    const sa = new Date(new Date(iso).getTime() + 7200000).toISOString().slice(0, 10);
    const d = days.find((x) => x.date === sa); if (d) d.items.push(it); else if (older) old.items.push(it);
  }
  return [...days, old].filter((d) => d.items.length);
}
/** Which days are open: the same remembered value as today's list (sessionStorage dayCollapsible:<key>). */
function useDayOpen(section) {
  const KEY = `dayCollapsible:${section}`;
  const [open, setOpen] = useState(() => { try { const raw = sessionStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch { /* fall through */ } return { today: true, yesterday: false, twoDays: false, older: false }; });
  return [open, (k) => setOpen((o) => { const n = { ...o, [k]: !o[k] }; try { sessionStorage.setItem(KEY, JSON.stringify(n)); } catch { /* not remembered */ } return n; })];
}
function Days({ section, items, dateOf, older, render }) {
  const [open, toggle] = useDayOpen(section);
  return byDays(items, dateOf, older).map((d) => <Day key={d.key} d={d} open={!!open[d.key]} onToggle={() => toggle(d.key)} render={render} />);
}
function Day({ d, open, onToggle, render }) {
  const [n, end] = useGrow(d.items.length, d.key);
  return <section><DayHeader label={d.label} count={d.items.length} open={open} onToggle={onToggle} />{open && <>{d.items.slice(0, n).map(render)}{end}</>}</section>;
}
const CLOTHING_AT = "Clothing refills are answered at the hubs that send clothing.", DISPLAY_AT = "This hub has no display refills.";
/** The hub's list is what the engine reads for: the same tab as today's warehouse page (the display records are read only on "refills").
 *  Only behind useHubGate: at a hub without the tab the engine puts it back, and this would ask again for ever. */
function useMainTab(H, tab) { const asks = useRef(0); useEffect(() => { if (H && H.mainTab !== tab && asks.current++ < 3) H.setMainTab(tab); }, [H?.mainTab]); }   // eslint-disable-line react-hooks/exhaustive-deps
const loadState = (H) => ({ failed: H.liveOrders?.error === true, loading: H.liveOrders?.settled === false && H.liveOrders?.error !== true });

// A size as P04 prints it. The one-size cell "_" (and no size) reads "One Size", as the other new screens do;
// today's app prints the bare "_" here. Display only: the stored size is passed on unchanged.
const realSize = (sz) => sz != null && String(sz).trim() !== "" && String(sz).trim() !== "_";
const SizeOf = ({ size, item }) => {
  if (!realSize(size)) return "One Size";
  const m = String(formatSize(size, item)).match(/^(\d*[A-Za-z]+)-(\d+)$/);
  if (!m) return <SizeTag size={size} item={item} />;
  return <span>{m[1]}<span style={{ fontSize: "max(11px, 0.6em)", fontWeight: 700, verticalAlign: "top", marginLeft: 1, letterSpacing: 0 }}>{m[2]}</span></span>;
};
const sizeWords = (size, item) => (realSize(size) ? formatSize(size, item) : "One Size");
/** A087: the size chips of one refill. Sent (with how many), refused, or still asked for. */
export function SizeChips({ items }) {
  return (
    <span style={{ display: "flex", flexWrap: "wrap", gap: 6 }} data-testid="size-chips">
      {items.map((it) => {
        const done = it.status === "available", rej = it.status === "rejected" || it.status === "outOfStock";
        const word = done ? `✓ ${it.refilledQty ?? it.qty}${it.refilledQty != null && it.refilledQty < it.qty ? `/${it.qty}` : ""}` : rej ? "rejected" : `× ${it.qty}`;
        return <span key={it.orderId} className="nx-tag" style={{ gap: 6, color: "var(--m-l1)" }}><SizeOf size={it.size} item={it} /><span style={{ color: done ? "var(--m-green)" : rej ? "var(--m-red)" : "var(--m-l2)" }}>{word}</span></span>;
      })}
    </span>
  );
}
const Tags = ({ batch }) => <>
  {batch.autoRefill && <span className="nx-tag" style={{ color: "var(--m-yellow)" }}>{batch.shadow ? "Auto (Shadow)" : "Auto"}</span>}
  {[...new Set((batch.items || []).map((it) => it.webRef).filter(Boolean))].map((r) => <span key={r} className="nx-tag" data-web-ref style={{ color: "var(--m-green)" }}>Website · {r}</span>)}
</>;
/** The "N new, tap to show" bar of today's list, floating above the tabs. Taps in its first 700 ms are ignored, as today. */
function NewBar({ count, onShow }) {
  const at = useRef(0), was = useRef(0); if (count > 0 && !(was.current > 0)) at.current = Date.now(); was.current = count;
  const el = document.getElementById("nx-float"); if (!el || !(count > 0)) return null;
  return createPortal(<div className="nx-float"><button type="button" className="nx-cart" data-testid="new-rows-bar" style={{ justifyContent: "center" }} onClick={() => { if (Date.now() - at.current >= 700) onShow(); }}>{count} new, tap to show</button></div>, el);
}

// ─── orders.refills ───────────────────────────────────────────────────────────
export function ClothingRefills() {
  const H = useHub(), gate = useHubGate("clothing", "Clothing Refills", CLOTHING_AT);
  return gate || <Refills H={H} />;
}
function Refills({ H }) {
  useMainTab(H, "clothing");
  const app = useRoot(), nav = useNav(), scr = useScreen(); const products = app?.products || [];
  const hubLabel = HUB_LABELS[H.selectedHub] || H.selectedHub, shops = shopsOfHub(H.whNet, H.selectedHub);
  const C = useClothingRefillsEngine({ activeBatches: H.clothingActiveBatches, completedBatches: H.clothingCompletedBatches, onFulfill: H.fulfillCRBatch, onUndo: H.undoClothingRefill, hubCells: H.crHubCells, hubLabel, canFulfil: H.canFulfilCR, onViewPhoto: H.setCrPhoto, products, focusOrderKey: H.focusOrderKey, shops });
  const { failed, loading } = loadState(H); const open = C.view === "open";
  const segs = <>
    <Segmented label="Which refills" value={C.view} onChange={C.setView} options={[["open", "Open", C.shownActive.length || null], ["history", "History", C.shownCompleted.length || null]]} />
    {shops.length > 0 && <Segmented label="Which shop" value={C.storeFilter} onChange={C.setStoreFilter} options={[["all", "All Shops"], ...shops.map((s) => [s, shopName(s), C.storeCount(H.clothingActiveBatches, s) || null])]} />}
  </>;
  const empty = loading ? <SkeletonRows n={6} photo={60} /> : failed ? <State icon="warning" title="The Refills Could Not Be Loaded" text="Check the connection. They appear here by themselves when it is back." /> : null;
  return (
    <>
      <Page title="Clothing Refills" back={hubName(H.selectedHub)} stick={shops.length ? 98 : 56} under={segs}
        trail={<IconButton icon="restock" label="Refresh" data-act="refresh" onClick={() => { C.crList.refresh(); showToast({ icon: "restock", text: "Refreshed" }, 1500); }} />}>
        <HubLists here="clothing" />
        <CurrentAppRow screen="orders.refills" may={[mayWrite("crSend"), mayWrite("crUndo")]} />
        <div data-testid="cr-list" style={{ minHeight: "60vh" }}>{open ? (H.clothingActiveBatches.length > 0 || C.crList.rows.length > 0
          ? <div data-testid="cr-open">{C.crList.rows.map(({ item: batch, ...row }) => <OpenRow key={batch.batchKey} H={H} batch={batch} row={row} left={row.gone ? C.leftAs(batch) : null} products={products} hubLabel={hubLabel} fmtTime={C.fmtTime}
            onOpen={() => nav.push("orders.refills.detail", { batchKey: batch.batchKey, title: "Refill" })} />)}
            {!C.crList.rows.length && <State icon="shirt" title="None for This Shop" text="No open requests for the shop you chose." />}</div>
          : empty || <State icon="check" title="No Open Requests" text="Shop refill requests appear here. Resolved ones move to History." />)
          : H.clothingCompletedBatches.length === 0 ? empty || <State icon="clock" title="Nothing Resolved Recently" />
            : C.shownCompleted.length === 0 ? <State icon="shirt" title="None for This Shop" text="No completed clothing refills for the shop you chose." />
              : <div data-testid="cr-history"><Days section="clothing-done" items={C.shownCompleted} dateOf={(b) => b.resolvedAt || b.createdAt} render={(b) => <DoneRow key={b.batchKey} H={H} batch={b} products={products} fmtTime={C.fmtTime} />} /></div>}</div>
      </Page>
      {open && scr.top && scr.active && <NewBar count={C.crList.newCount} onShow={C.crList.showNew} />}
      {scr.top && <Photos photos={H.crPhoto} onClose={() => H.setCrPhoto(null)} />}
    </>
  );
}
function OpenRow({ H, batch, row, left, products, hubLabel, fmtTime, onOpen }) {
  const E = useCRFulfillEngine({ batch, hubCells: H.crHubCells, hubLabel, canFulfil: H.canFulfilCR, onFulfill: H.fulfillCRBatch, onViewPhoto: H.setCrPhoto, products, fmtTime, open: false, onToggle: () => {}, focusOrderKey: H.focusOrderKey });
  const label = row.gone ? (left?.label || "No longer open") : null, units = pendingUnits(E.pending);
  const pic = <ProductPic product={E.product || { productType: "clothing", photoUrl: batch.productPhotoUrl }} size={60} />;
  return (
    <div className="nx-item nx-order" data-glide={batch.batchKey} data-stable-key={row.key} data-stable-done={label ? (left?.label ? "done" : "gone") : undefined} data-order-card={E.focusKeys} data-focus={E.focusedHere ? "" : undefined}>
      <button type="button" className="nx-item__tap" disabled={!!label} aria-label={`${batch.productName}${batch.destShop ? ` for ${shopName(batch.destShop)}` : ""}, ${plural(E.pending.length, "size")}`} onClick={onOpen} data-act="open-refill" />
      {E.hasPhotos && !label ? <button type="button" className="nx-live" style={{ borderRadius: 10 }} aria-label="View photo" onClick={() => H.setCrPhoto(E.photos)}>{pic}</button> : <span style={{ opacity: label ? .4 : 1 }}>{pic}</span>}
      <span className="nx-order__t">
        <span className="nx-t-sub nx-clip2" style={{ fontWeight: 600, opacity: label ? .4 : 1 }}>{batch.productName}</span>
        <span className="nx-t-fn nx-l2" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", opacity: label ? .4 : 1 }}>{batch.destShop ? `${shopName(batch.destShop)} · ` : ""}{ago(batch.createdAt) || clock(batch.createdAt)}<Tags batch={batch} /></span>
        <span className="nx-order__f nx-live">
          {label ? <><span className="nx-t-fn" role="status" data-testid="row-left" style={{ fontWeight: 600 }}>{label}</span><span style={{ flex: 1 }} />{(left?.recs || []).map((rec) => <UndoCap key={rec.batchKey} H={H} batch={rec} />)}</>
            : <><span className="nx-t-fn nx-l2 nx-num">{plural(E.pending.length, "size")} · {plural(units, "unit")}{E.resolved.length ? ` · ${E.resolved.length} done` : ""}</span><span style={{ flex: 1 }} /><Icon name="chevron" size={15} className="nx-l3" /></>}
        </span>
      </span>
    </div>
  );
}
function UndoCap({ H, batch }) {
  const U = useCRUndoEngine({ batch, onUndo: H.undoClothingRefill });
  return <><Untested job="crUndo" /><button type="button" className="nx-cap nx-cap--grey" data-act="cr-undo" disabled={U.busy || !mayWrite("crUndo")} onClick={() => { if (!mayWrite("crUndo")) return; U.run(); }}>{U.busy ? "Undoing…" : "Undo"}</button></>;
}
function DoneRow({ H, batch, products, fmtTime }) {
  const st = batch.status, look = st === "rejected" ? ["Rejected", "nx-red"] : st === "partial" ? ["Partial", "nx-yellow"] : ["Fulfilled", "nx-green"];
  const product = products.find((p) => p.id === batch.productId);
  return (
    <div className="nx-item nx-order" data-batch={batch.batchKey}>
      <span><ProductPic product={product || { productType: "clothing", photoUrl: batch.productPhotoUrl }} size={60} /></span>
      <span className="nx-order__t">
        <span className="nx-order__h"><span className="nx-t-sub nx-clip" style={{ fontWeight: 600 }}>{batch.productName}</span></span>
        <span className="nx-t-fn nx-l2">Submitted {clock(batch.createdAt) || "—"}{batch.destShop ? ` · to ${shopName(batch.destShop)}` : ""}</span>
        <SizeChips items={batch.items} />
        <span className="nx-order__f nx-live"><span className={`nx-dot nx-t-fn ${look[1]}`}>{look[0]}</span><span style={{ flex: 1 }} /><UndoCap H={H} batch={batch} /></span>
      </span>
    </div>
  );
}

// ─── orders.refills.detail ───────────────────────────────────────────────────
export function ClothingRefill({ batchKey }) {
  const H = useHub(), gate = useHubGate("clothing", "Clothing Refill", CLOTHING_AT, { large: false }); const last = useRef(null);
  const live = H?.clothingActiveBatches.find((b) => b.batchKey === batchKey); if (live) last.current = live; const batch = live || last.current;
  if (gate) return gate;
  if (!batch) return <Page title="Clothing Refill" large={false}><State icon="shirt" title="This Refill Is No Longer Open" /></Page>;
  // A refill that has left the open list (sent here, or resolved elsewhere) is shown read-only, as today's card is
  // once it has left (StableRow: every control off). Sending it again would act on lines already resolved.
  return <Fulfil H={H} batch={batch} gone={!live} />;
}
function Fulfil({ H, batch, gone }) {
  useMainTab(H, "clothing");
  const app = useRoot(), nav = useNav(), scr = useScreen(); const products = app?.products || [];
  const fmtTime = (iso) => (iso ? clock(iso) : "—");
  const E = useCRFulfillEngine({ batch, hubCells: H.crHubCells, hubLabel: HUB_LABELS[H.selectedHub] || H.selectedHub, canFulfil: H.canFulfilCR, onFulfill: H.fulfillCRBatch, onViewPhoto: H.setCrPhoto, products, fmtTime, open: true, onToggle: () => {}, focusOrderKey: H.focusOrderKey });
  // Sent with nothing to say: back to the list, where the card shows "Sent ✓" and its Undo, as today's card does.
  const was = useRef(false);
  useEffect(() => { if (was.current && !E.busy && !E.msg && scr.top) nav.pop(); was.current = E.busy; }, [E.busy]);   // eslint-disable-line react-hooks/exhaustive-deps
  const to = batch.destShop ? shopName(batch.destShop) : "the shop";
  const say = E.totalSend > 0 ? `Send ${plural(E.totalSend, "Unit")}` : E.totalReject > 0 ? `Reject ${plural(E.totalReject, "Size")}` : "Send";
  const note = H.canFulfilCR ? `${plural(E.totalSend, "unit")} to ${to}${E.totalReject ? `, ${plural(E.totalReject, "size")} rejected` : ""}.` : "No stock role. You can reject sizes; sending needs a warehouse or admin stock role.";
  const pic = <ProductPic product={E.product || { productType: "clothing", photoUrl: batch.productPhotoUrl }} size={76} />;
  return (
    <>
      <Page title="Refill" back="Clothing Refills" large={false}
        footer={!batch.shadow && <div className="nx-foot"><div className="nx-t-fn nx-l2" data-testid="cr-note">{note} <Untested job="crSend" /></div><Button data-act="cr-send" disabled={gone || E.busy || !E.canSend || !mayWrite("crSend")} onClick={() => { if (!mayWrite("crSend") || gone) return; E.send(); }}>{E.busy ? "Sending…" : gone ? "No Longer Open" : say}</Button></div>}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px var(--m-side) 16px" }} data-order-card={E.focusKeys}>
          <span style={{ flex: "none", width: 76 }}>{E.hasPhotos ? <button type="button" className="nx-live" style={{ borderRadius: 10 }} aria-label="View photo" onClick={() => H.setCrPhoto(E.photos)}>{pic}</button> : pic}</span>
          <span style={{ display: "grid", gap: 4, minWidth: 0, flex: "1 1 0" }}>
            <span className="nx-t-t3" style={{ fontWeight: 600 }}>{batch.productName}</span>
            <span className="nx-t-fn nx-l2">{batch.destShop ? `For ${shopName(batch.destShop)} · ` : ""}{ago(batch.createdAt) || fmtTime(batch.createdAt)}</span>
            <span style={{ display: "flex", flexWrap: "wrap", gap: 6 }}><Tags batch={batch} /></span>
          </span>
        </div>
        {!batch.shadow && <CurrentAppRow screen="orders.refills" may={[mayWrite("crSend")]} />}
        {gone && <div className="nx-t-fn nx-yellow" role="status" data-testid="cr-gone" style={{ padding: "0 var(--m-side) 12px", fontWeight: 600 }}>No longer open. Nothing more can be sent from here.</div>}
        {batch.shadow ? <Group header="Sizes" footer="Shadow preview. The engine would create this request for real in Live Mode. Nothing to do yet.">
          {E.pending.map((it) => <Row key={it.orderId} title={<SizeOf size={it.size} item={it} />} value={`× ${it.qty}`} />)}
        </Group> : <>
          {E.resolved.length > 0 && <Group header="Done"><div style={{ padding: "12px 16px" }}><SizeChips items={E.resolved} /></div></Group>}
          <Group header="Sizes" footer={E.msg ? <Warn text={E.msg} /> : null}>
            {E.pending.map((it) => <SizeLine key={it.orderId} H={H} E={E} it={it} off={gone} />)}
          </Group>
        </>}
      </Page>
      {scr.top && <Photos photos={H.crPhoto} onClose={() => H.setCrPhoto(null)} />}
    </>
  );
}
function SizeLine({ H, E, it, off }) {
  const cap = E.capOf(it), q = E.displayQ(it), rejected = !!E.rejects[it.orderId], size = sizeWords(it.size, it);
  return (
    <Row title={<span style={{ display: "flex", gap: 6, alignItems: "center" }}><b><SizeOf size={it.size} item={it} /></b>{it.webRef && <span className="nx-t-fn" data-web-ref style={{ color: "var(--m-green)" }}>{it.webRef}</span>}</span>} sub={`${it.qty} asked`} data-line={it.orderId}
      right={<span style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, width: 156, justifyContent: "flex-end" }}>
          {rejected ? <span className="nx-red nx-t-sub" style={{ fontWeight: 600 }}>Rejected</span> : <>
            <input type="number" inputMode="numeric" min="0" max={cap} value={q || ""} placeholder="0" aria-label={`Units of size ${size}`} data-act="cr-qty"
              disabled={off || !H.canFulfilCR || cap <= 0} onChange={(e) => E.setQ(it.orderId, e.target.value, cap)} className="nx-num"
              style={{ width: 56, height: 36, borderRadius: 8, border: 0, background: "var(--m-f1)", color: "var(--m-l1)", font: "600 17px var(--m-font)", textAlign: "center", padding: 0 }} />
            <Stepper label={`size ${size}`} minusOff={off || q <= 0} plusOff={off || q >= cap || !H.canFulfilCR} onMinus={() => E.setQ(it.orderId, q - 1, cap)} onPlus={() => E.setQ(it.orderId, q + 1, cap)} />
          </>}
        </span>
        <IconButton icon={rejected ? "returns" : "close"} label={rejected ? `Undo reject, size ${size}` : `Reject size ${size}`} aria-pressed={rejected} data-act="cr-reject" size={20} disabled={off}
          style={{ color: rejected ? "var(--m-l2)" : "var(--m-red)", marginRight: -10 }} onClick={() => E.toggleReject(it.orderId)} />
      </span>} />
  );
}

// ─── orders.display ──────────────────────────────────────────────────────────
export function DisplayRefills() {
  const H = useHub(), gate = useHubGate("refills", "Display Refills", DISPLAY_AT);
  return gate || <Display H={H} />;
}
function Display({ H }) {
  useMainTab(H, "refills");
  const box = useGlide(); const [sheet, setSheet] = useState(null);   // { order, options, picked }: the size question
  const due = H.dueWithRevived, done = H.completedSansRevived, show = H.showRefilledCompleted; const { failed, loading } = loadState(H);
  // Stock Depleted on a revived card also puts it aside on this device: the person's judgement overrides the probe (as today).
  const setStatus = (order, status, size) => { if (order._revivedDepleted && status === "stockDepleted") H.setDismissedRevived((d) => ({ ...d, [order.id]: true })); H.setDisplayRefillStatus(order, status, size); };
  // Footwear always asks which size is going on the display, with nothing chosen. Clothing and one-size keep the direct action.
  const refilled = (order) => { const r = orderRules(H, order); if (productIsFootwear(r.product)) setSheet({ order, options: r.sizes, picked: null }); else setStatus(order, "refilled", order.sentSize || order.size || null); };
  const nothing = !due.length && !done.length;
  const dueNow = due.filter((o) => !o._revivedDepleted), revived = due.filter((o) => o._revivedDepleted);
  const dueRow = (o) => <DueRow key={o.id} H={H} o={o} onRefilled={() => refilled(o)} onDepleted={() => setStatus(o, "stockDepleted")} />;
  return (
    <>
      <Page title="Display Refills" back={hubName(H.selectedHub)}>
        <HubLists here="refills" />
        <CurrentAppRow screen="orders.display" may={["displayRefilled", "displayDepleted", "displayUndo"].map(mayWrite)} />
        {nothing ? (loading ? <SkeletonRows n={6} photo={60} /> : failed ? <State icon="warning" title="The Refills Could Not Be Loaded" text="Check the connection. They appear here by themselves when it is back." />
          : <State icon="swap" title="No Display Refills Pending" text={`Partner orders sent from ${hubName(H.selectedHub)} appear here 15 minutes after they are marked sent.`} />) : <>
          {due.length > 0 && <div className="nx-t-fn nx-l2" style={{ padding: "4px var(--m-side) 8px" }} data-testid="due-head"><b className="nx-amber nx-t-h nx-num">{due.length}</b> {due.length === 1 ? "Display Refill" : "Display Refills"} due. Put each item back on the display shelf, then tap Refilled.</div>}
          {!due.length && !show && <State icon="check" title="All Caught Up" text={`${plural(done.length, "task")} resolved.`} />}
          <div ref={box} data-testid="due">{dueNow.length > 0 && <Days section="refills-due" items={dueNow} older dateOf={(o) => o.displayRefillScheduledAt} render={dueRow} />}</div>
          {revived.length > 0 && <div data-testid="due-revived"><div className="nx-t-fn nx-l2" style={{ padding: "12px var(--m-side) 4px", fontWeight: 600 }}>Stock Has Arrived</div>{revived.map(dueRow)}</div>}
          {done.length > 0 && <div data-testid="done-toggle"><Group><Row button title={`${show ? "Hide" : "Show"} Completed (${done.length})`} data-act="show-completed" onClick={() => H.setShowRefilledCompleted((v) => !v)} /></Group></div>}
          {show && done.length > 0 && <div data-testid="done"><Days section="refills-done" items={done} older dateOf={(o) => o.displayRefilledAt || o.displayRefillStockDepletedAt} render={(o) => <DoneDisplayRow key={o.id} H={H} o={o} />} /></div>}
        </>}
      </Page>
      <SizeSheet sheet={sheet} setSheet={setSheet} onSend={(order, size) => { setSheet(null); setStatus(order, "refilled", size); }} />
    </>
  );
}
const waiting = (iso, now) => { const m = Math.floor((now - new Date(iso).getTime()) / 60000); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`; };
const SizeChip = ({ o }) => { const sz = o.sentSize || o.size; return sz ? <span className="nx-tag" data-testid="display-size">{realSize(sz) ? <>{"Size\u00a0"}<SizeOf size={sz} item={o} /></> : "One Size"}</span> : null; };
function DueRow({ H, o, onRefilled, onDepleted }) {
  return (
    <div className="nx-item nx-order" data-glide={o.id} data-refill={o.id}>
      <span><OrderPic order={o} product={H.whProductsById[o.productId]} size={60} /></span>
      <span className="nx-order__t">
        <span className="nx-order__h" style={{ flexWrap: "wrap" }}><b className="nx-num">{o.id}</b><span className="nx-tag">Partner</span><SizeChip o={o} />{o.wallWalk === true && <span className="nx-tag" style={{ color: "var(--m-accent-text)" }}>{displayRequestBadge(o, labelFor)}</span>}<span style={{ flex: 1 }} /><span className="nx-t-fn nx-l2 nx-num" style={{ whiteSpace: "nowrap" }}>waiting {waiting(o.displayRefillScheduledAt, H.nowTick)}</span></span>
        <span className="nx-t-sub nx-clip2">{o.productName}</span>
        {o._revivedDepleted && <span className="nx-t-fn nx-green" style={{ fontWeight: 600 }}>Stock has arrived. This display was waiting on stock. Put a pair on the display and tap Refilled.</span>}
        {o.displayPairRequest === true && o.displayPairStore && o.displayPairStore !== o.destShop && <span className="nx-t-fn nx-yellow" style={{ fontWeight: 600 }}>The display this refill replaces is on {labelFor(o.displayPairStore)}'s floor. The new pair goes there.</span>}
        <span className="nx-order__f nx-live" style={{ flexWrap: "wrap", justifyContent: "flex-end", rowGap: 8 }}><span style={{ flex: 1 }} /><Untested job="displayDepleted" />
          <button type="button" className="nx-cap nx-cap--grey" data-act="depleted" aria-label={`${o.id}: stock depleted`} disabled={!mayWrite("displayDepleted")} onClick={() => { if (!mayWrite("displayDepleted")) return; onDepleted(); }}>Stock Depleted</button>
          <Untested job="displayRefilled" /><button type="button" className="nx-cap" data-act="refilled" aria-label={`${o.id}: refilled`} disabled={!mayWrite("displayRefilled")} onClick={() => { if (!mayWrite("displayRefilled")) return; onRefilled(); }}>Refilled</button>
        </span>
      </span>
    </div>
  );
}
function DoneDisplayRow({ H, o }) {
  const dep = o.displayRefillStatus === "stockDepleted";
  return (
    <div className="nx-item nx-order" data-done={o.id}>
      <span><OrderPic order={o} product={H.whProductsById[o.productId]} size={60} /></span>
      <span className="nx-order__t">
        <span className="nx-order__h"><b className="nx-num">{o.id}</b><span className={`nx-dot nx-t-fn ${dep ? "nx-red" : "nx-green"}`}>{dep ? "Stock Depleted" : "Refilled"}</span><SizeChip o={o} /></span>
        <span className="nx-t-sub nx-clip2">{o.productName}</span>
        <span className="nx-order__f nx-live"><span style={{ flex: 1 }} /><Untested job="displayUndo" /><button type="button" className="nx-cap nx-cap--grey" data-act="display-undo" disabled={!mayWrite("displayUndo")} onClick={() => { if (!mayWrite("displayUndo")) return; H.undoDisplayRefill(o); }}>Undo</button></span>
      </span>
    </div>
  );
}
/** orders.displaysize: which size is going on the display. Nothing is chosen when it opens; nothing is written before the button. */
function SizeSheet({ sheet, setSheet, onSend }) {
  const s = sheet; const picked = s?.picked;
  return (
    <Sheet open={!!s} onClose={() => setSheet(null)} title="Size on the Display" detent="medium"
      footer={<div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 8 }}><Button kind="grey" onClick={() => setSheet(null)}>Cancel</Button><Button data-act="display-size-send" disabled={!picked || !mayWrite("displayRefilled")} onClick={() => { if (!mayWrite("displayRefilled")) return; onSend(s.order, picked); }}>{picked ? `Size ${formatSize(picked)} Is on the Display` : "Pick a Size"}</Button></div>}>
      {s && <>
        <p className="nx-t-sub nx-l2" style={{ margin: "0 0 14px" }}>{s.order.id} · {s.order.productName}. The size of the pair you are putting out now, not the one that was sent. It goes on the display register, and the till uses it to take the sale off the right hub.</p>
        {s.options.length ? <div className="nx-sizes">{s.options.map((sz) => <button type="button" key={sz} className="nx-sz" data-size={sz} aria-pressed={picked === sz} onClick={() => setSheet((v) => ({ ...v, picked: sz }))}><b><SizeTag size={sz} item={s.order} /></b></button>)}</div>
          : <p className="nx-t-sub nx-yellow">This product has no sizes on record. Fix the product first.</p>}
      </>}
    </Sheet>
  );
}
