// ─── CUSTOMERS AND GROUP BROADCAST, DRAWN (P27-customers) ───────────────────
// Only drawing. Every number, list and action comes in as `E`: what the lifted
// CustomersView or BroadcastGroupsView engine returned (hosts/P27-customers.jsx).
// Nothing here reads, writes or works out anything the old screens do not; the
// only arithmetic is the old drawing's own percentages, written again the same.
// That keeps this file testable on made-up values (P27-customers.test.jsx).
import React, { useState } from "react";
import { Alert, Button, Group, Icon, IconButton, Photo, Row, Search, Segmented, SkeletonRows, SplitBar, State, Switch, Warn, cx } from "../kit";
import { CheckRow, TextArea } from "../parts";
import { useGrow } from "./shared";
import { writeSwitch } from "../writes";

/** The one write switch (src/next/writes.js). A job is true here only with a named passed same-writes test AND a
 *  review. Until then each control is off with "Not tested yet", and its handler refuses too.
 *    opt-in          the marketing switch: setCustomerOptIn → customers/{key}
 *    send-customers  Send to N Customers: sendWhatsApp per opted-in customer, then /broadcasts
 *    add-media       Add (group broadcast): uploadBroadcastMedia → Storage
 *    send-broadcast  Send Broadcast: opens the confirmation
 *    confirm-send    Confirm & Send / Retry: sendBroadcast, then /broadcastHistory */
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (iso) => new Date(iso).toLocaleDateString([], { day: "numeric", month: "short" });
const NOT_TESTED = "Not tested yet";
/** "Not tested yet" beside a control that is off until its same-writes job and review pass. */
export const NotTested = () => <span className="nx-t-fn nx-l2" data-testid="not-tested">{NOT_TESTED}</span>;

/** A heading over rows that are not in a block. */
const Head = ({ children, note }) => <div style={{ padding: "18px var(--m-side) 2px", display: "grid", gap: 2 }}><span className="nx-t-h">{children}</span>{note && <span className="nx-t-fn nx-l2">{note}</span>}</div>;
/** A bar of value against the largest, the kit's thin bar. */
const Bar = ({ value, max }) => <SplitBar thin parts={[[value, "amber", "value"], [Math.max(0, (max || 1) - value), undefined, "rest"]]} />;

/** Still waiting for a read (never an empty list). After a while it says so: the all-time read is large and can be
 *  slow; the old hooks give no error to tell a failure apart, and the log window keeps trying by itself. */
export function NotYet({ late, photo = 40 }) {
  if (!late) return <SkeletonRows n={8} photo={photo} />;
  return <State icon="clock" title="Still Loading" text="This takes longer on a slow connection. It keeps trying by itself." />;
}

// ── A009: the customer list ──
/** One customer: name, phone, orders and dates, and the marketing switch with its word, as today. */
function CustomerRow({ c, fmt, onOptIn }) {
  return (
    <div className="nx-item" data-customer={c.phone || c.name} style={{ minHeight: 76 }}>
      <span className="nx-row__t" style={{ minWidth: 0, flex: 1 }}>
        <span className="nx-clip">{c.name}</span>
        <span className="nx-t-fn nx-l2 nx-clip">{c.phone || "No phone"}</span>
        <span className="nx-t-fn nx-l3">{plural(c.orderCount, "order")} · First: {fmt(c.firstOrderAt)} · Last: {fmt(c.lastOrderAt)}</span>
      </span>
      <span className="nx-live" style={{ flex: "none", display: "grid", justifyItems: "center", gap: 2, minWidth: 84 }}>
        <Switch on={c.optedIn} label={`Marketing for ${c.name}`} disabled={!mayWrite("opt-in")} onChange={(v) => { if (!mayWrite("opt-in")) return; onOptIn(c.phone, v); }} />
        <span className={cx("nx-t-c1", c.optedIn ? "nx-amber" : "nx-l3")}>{c.optedIn ? "Marketing on" : "No marketing"}</span>
      </span>
    </div>
  );
}
/** search: the old screen's own; list: its displayList; all: its customerList. onOptIn: the old setCustomerOptIn. */
export function CustomerList({ E, ready, late, onOptIn }) {
  const [n, end] = useGrow(E.displayList.length, E.search);
  if (!ready) return <NotYet late={late} />;
  return (
    <>
      {!mayWrite("opt-in") && <Group footer="The switches show each customer's choice. Changing one is done in today's app until this is tested."><Row title="Marketing Switches" value={<NotTested />} /></Group>}
      {E.displayList.length === 0
        ? <State icon="people" title={E.customerList.length === 0 ? "No Customers Yet" : "No Results"} text={E.customerList.length === 0 ? "Orders will appear here." : "No customers match your search."} />
        : <div data-testid="customer-list">{E.displayList.slice(0, n).map((c, i) => <CustomerRow key={`${c.phone}:${i}`} c={c} fmt={E.fmt} onOptIn={onOptIn} />)}{end}</div>}
    </>
  );
}
export const CustomerSearch = ({ E }) => <Search value={E.search} onChange={E.setSearch} placeholder="Search by name or phone" />;

// ── A007: insights ──
/** The new-customer trend (the old area chart), in the kit's colours. data: [{ label, value }] */
function Trend({ data }) {
  const W = 320, H = 120, P = 6, n = data.length, max = Math.max(1, ...data.map((d) => d.value));
  const X = (i) => (n === 1 ? W / 2 : P + (i / (n - 1)) * (W - 2 * P)), Y = (v) => P + (H - 2 * P) - (v / max) * (H - 2 * P);
  const d = data.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.value).toFixed(1)}`).join(" ");
  const ends = n <= 12 ? data.map((_, i) => i).filter((i) => n <= 7 || i % 3 === 0 || i === n - 1) : data.map((_, i) => i).filter((i) => i % 3 === 0);
  return (
    <div style={{ padding: "8px var(--m-side) 10px" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: "block" }} role="img" aria-label={data.map((p) => `${p.label} ${p.value}`).join(", ")}>
        <line x1={0} x2={W} y1={H - P} y2={H - P} stroke="var(--m-sep)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {n > 0 && <path d={`${d} L${X(n - 1).toFixed(1)} ${H - P} L${X(0).toFixed(1)} ${H - P} Z`} fill="var(--m-accent)" opacity=".18" />}
        {n > 0 && <path d={d} fill="none" stroke="var(--m-accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
      </svg>
      <div className="nx-t-c1 nx-l3" style={{ position: "relative", height: 16 }}>{ends.map((i) => <span key={i} style={{ position: "absolute", left: `${(X(i) / W) * 100}%`, transform: `translateX(${i === 0 ? "0" : i === n - 1 ? "-100%" : "-50%"})`, whiteSpace: "nowrap" }}>{data[i].label}</span>)}</div>
    </div>
  );
}
/** A leaderboard: rows that open the customer (the old board and rankRow). */
function Board({ title, note, items, render, onDrill }) {
  return (
    <>
      <Head note={note}>{title}</Head>
      <Group>
        {items.length === 0
          ? <Row title={<span className="nx-l2">Nothing yet in this window.</span>} />
          : items.map((c, i) => { const r = render(c); return <Row key={`${i}:${c.key}`} title={<span style={{ display: "inline-flex", gap: 10, minWidth: 0 }}><span className={cx("nx-num", i < 3 ? "nx-amber" : "nx-l3")} style={{ width: 18, textAlign: "right", flex: "none" }}>{i + 1}</span><span className="nx-clip">{c.name}</span></span>} sub={r.sub} value={<span className="nx-num">{r.value}</span>} chevron onClick={() => onDrill(c)} data-act="drill" data-board={title} />; })}
      </Group>
    </>
  );
}
export function CustomerInsights({ E, ready, late, onDrill }) {
  if (!ready) return <NotYet late={late} />;
  const { stats, period, DOW, fmt } = E, month = period === "month";
  const repeatPct = stats.total ? Math.round(stats.repeat.length / stats.total * 100) : 0;   // as the old CustomerInsights
  return (
    <div data-testid="customer-insights" style={{ paddingBottom: 24 }}>
      <div style={{ padding: "4px var(--m-side) 8px" }}><Segmented label="Period" options={[["all", "All Time"], ["month", "This Month"]]} value={period} onChange={E.setPeriod} /></div>
      <Group>
        <Row title="Total Customers" sub="all time" value={<span className="nx-num">{stats.total}</span>} />
        <Row title={month ? "New This Month" : "New (All Time)"} sub={month ? "joined this month" : "distinct customers"} value={<span className="nx-num">{stats.newInPeriod.length}</span>} />
        <Row title="New / Day" sub={month ? "avg this month" : "avg all time"} value={<span className="nx-num">{stats.avgNewPerDay.toFixed(1)}</span>} />
        <Row title="Repeat Rate" sub={`${stats.repeat.length} with 2+ orders`} value={<span className="nx-num">{repeatPct}%</span>} />
      </Group>
      <Head note={month ? "This month, by day" : "Last 12 months"}>New Customers Over Time</Head>
      <Trend data={stats.trend} />
      <Head note={<>Busiest: <b className="nx-amber">{stats.newInPeriod.length ? DOW[stats.peakDow] : "—"}</b></>}>By Weekday</Head>
      <Group>
        {stats.dow.map((v, d) => { const peak = d === stats.peakDow && v > 0;
          return <Row key={DOW[d]} title={<span className={peak ? "nx-amber" : undefined} style={{ display: "grid", gap: 6 }}>{DOW[d]}<Bar value={v} max={stats.dowMax} /></span>} value={<span className={cx("nx-num", peak && "nx-amber")}>{v || ""}</span>} />; })}
      </Group>
      <Board title="Most Orders" note="Top customers. Tap to dig in." items={stats.mostOrders} onDrill={onDrill} render={(c) => ({ sub: c.phone || "no phone", value: c[stats.orderKey] })} />
      <Board title="Most Returns" note="Returns per customer. Tap to dig in." items={stats.mostReturns} onDrill={onDrill}
        render={(c) => ({ sub: `${plural(c.all, "order")} · ${Math.round(c.returns / Math.max(1, c.all) * 100)}% returned`, value: c.returns })} />
      <Board title="Newest Customers" note={month ? "Joined this month" : "Most recent first order"} items={stats.newest} onDrill={onDrill} render={(c) => ({ sub: fmt(c.first), value: `${c.all}×` })} />
      <Board title="Recently Active" note="Last order first" items={stats.recentActive} onDrill={onDrill} render={(c) => ({ sub: fmt(c.last), value: `${c.all}×` })} />
    </div>
  );
}

// ── A010: the old broadcast to opted-in customers ──
/** The send button sends a WhatsApp to every opted-in customer: off with "Not tested yet" until "send-customers" passes. */
export function CustomerBroadcast({ E, ready, historyReady, late }) {
  const canSend = mayWrite("send-customers");
  if (!ready) return <NotYet late={late} />;
  const n = E.optedInList.length, can = canSend && !!E.broadcastMsg.trim() && n > 0 && !E.sending;
  return (
    <div data-testid="customer-broadcast" style={{ paddingBottom: 24 }}>
      <Group footer={<Warn text="Broadcasts use the WhatsApp template marathon_broadcast, with your message as its first value. Create this template in Meta Business Manager to enable sending." />}>
        <Row title="Opted-in Customers" sub="These customers will receive your broadcast" value={<span className="nx-num">{n}</span>} />
      </Group>
      <Group header="Message">
        <div className="nx-form" style={{ padding: "4px 0" }}><TextArea value={E.broadcastMsg} onChange={E.setBroadcastMsg} rows={4} placeholder="Type your broadcast message here" /></div>
      </Group>
      <div style={{ padding: "0 var(--m-side)", display: "grid", gap: 8, justifyItems: "center" }}>
        <Button busy={E.sending} disabled={!can} data-act="customer-send" onClick={canSend ? () => { if (!mayWrite("send-customers")) return; E.sendBroadcast(); } : undefined} style={{ width: "100%" }}>{`Send to ${plural(n, "Customer")}`}</Button>
        {!canSend && <NotTested />}
        <span className="nx-t-fn nx-green" style={{ minHeight: 18 }} aria-live="polite">{E.sendResult || ""}</span>
      </div>
      <Head>Broadcast History</Head>
      {!historyReady ? <NotYet late={late} photo={0} />
        : E.broadcasts.length === 0 ? <Group><Row title={<span className="nx-l2">No broadcasts sent yet</span>} /></Group>
        : <Group>{E.broadcasts.map((b, i) => (
          <Row key={i} title={<span className="nx-clip2">{b.message}</span>} sub={new Date(b.sentAt).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} value={<span className="nx-num">{b.recipientCount} sent</span>} />))}</Group>}
    </div>
  );
}

// ── A008: one customer (the old drill-in sheet) ──
/** drill: the customer; detail: the old drillDetail { orders, rets }; orders/rets as the lifted CustomerDrillModal gives them. */
export function CustomerDetailView({ drill, orders, rets, fmt }) {
  return (
    <div data-testid="customer-detail" style={{ paddingBottom: 24 }}>
      <Group>
        <Row title="Phone" value={drill.phone || "No phone on file"} />
        <Row title="Orders" value={<span className="nx-num">{orders.length}</span>} />
        <Row title="Returns" value={<span className="nx-num">{rets.length}</span>} />
        <Row title="First" value={orders.length ? fmt(orders[orders.length - 1].timestamp) : "—"} />
        <Row title="Last" value={orders.length ? fmt(orders[0].timestamp) : "—"} />
      </Group>
      <Group header="Orders">
        {orders.length === 0 ? <Row title={<span className="nx-l2">No orders on record.</span>} />
          : orders.slice(0, 40).map((o, i) => <Row key={i} title={<span className="nx-clip">{o.productName}{o.size ? ` · Sz ${o.size}` : ""}</span>} sub={`#${o.orderNumber || "—"}`} value={day(o.timestamp)} />)}
      </Group>
      {rets.length > 0 && (
        <Group header="Returns">
          {rets.slice(0, 20).map((r, i) => <Row key={i} red title={<span className="nx-clip">{r.productName}{r.size ? ` · Sz ${r.size}` : ""}</span>} sub={`#${r.orderNumber || "—"}`} value={r.timestamp ? day(r.timestamp) : ""} />)}
        </Group>
      )}
    </div>
  );
}

// ── A130 A131: Group Broadcast ──
/** One picture or film waiting to go (the old BroadcastMediaThumb). */
function MediaThumb({ item, onRemove, onError }) {
  return (
    <span style={{ position: "relative", display: "inline-block", width: 72, height: 72, flex: "none" }} data-media={item.status}>
      {item.kind === "image" ? <Photo src={item.previewUrl} size={72} icon="photos" radius={10} /> : <Photo size={72} icon="camera" radius={10} />}
      {item.status === "uploading" && <span className="nx-t-c1 nx-amber" style={{ position: "absolute", left: 0, right: 0, bottom: 4, textAlign: "center" }}>Uploading…</span>}
      {item.status === "error" && <button type="button" className="nx-t-c1 nx-red" style={{ position: "absolute", inset: 0, background: "none", border: 0, font: "inherit" }} onClick={() => item.error && onError(item.error)} aria-label="Failed, show why">Failed</button>}
      <IconButton icon="close" size={14} label="Remove" style={{ position: "absolute", top: -12, right: -12 }} onClick={onRemove} />
    </span>
  );
}
/** One past group broadcast (the old BroadcastHistoryRow). rel: the old bcastRelTime. */
function HistoryRow({ item, rel }) {
  const errored = item.status && item.status !== "ok";
  return (
    <div className="nx-item" style={{ minHeight: 60 }}>
      <span className="nx-row__t" style={{ minWidth: 0, flex: 1 }}>
        <span className="nx-t-fn nx-l2">{item.timestamp ? rel(new Date(item.timestamp)) : ""}{errored && <b className="nx-red"> · FAILED</b>}</span>
        <span className="nx-t-fn nx-l2">{plural(item.groupCount || 0, "group")} · ~{(item.totalRecipients || 0).toLocaleString()} recipient{item.totalRecipients === 1 ? "" : "s"} · {item.mediaCount || 0} media</span>
        {item.captionPreview && <span className="nx-clip2" style={{ fontStyle: "italic" }}>"{item.captionPreview}"</span>}
      </span>
    </div>
  );
}
/** The page body. Add (media upload) is off with "Not tested yet" until "add-media" passes. */
export function GroupBroadcastView({ E, rel, maxPhotos, maxVideos, historyReady, late }) {
  const canMedia = mayWrite("add-media");
  const [why, setWhy] = useState(null);
  const { groups, loadError } = E;
  return (
    <div data-testid="group-broadcast" style={{ paddingBottom: 24 }}>
      <Group header={E.hasGroups ? `Groups · ${E.selectedIds.size} selected` : "Groups"}>
        {groups === null && !loadError ? <SkeletonRows n={4} photo={0} /> : null}
        {loadError ? <Row title={<span className="nx-red">{loadError}</span>} /> : null}
        {loadError ? <Row title="Try Again" button onClick={E.fetchGroups} data-act="retry-groups" /> : null}
        {groups && groups.length === 0 && !loadError ? <Row title={<span className="nx-l2">No groups returned by the broadcast service.</span>} /> : null}
        {(groups || []).map((g) => (
          <CheckRow key={g.id} on={E.selectedIds.has(g.id)} onChange={() => E.toggleGroup(g.id)} data-group={g.id}
            title={<span className="nx-clip">{g.name || g.id}</span>} sub={<>{(g.participantCount || 0).toLocaleString()} {g.participantCount === 1 ? "person" : "people"}{g.isAdmin && <span className="nx-amber"> · admin</span>}</>} />
        ))}
        {groups !== null && !loadError ? <Row title="Refresh Groups" button onClick={E.fetchGroups} data-act="refresh-groups" /> : null}
      </Group>
      <Group header="Caption">
        <div className="nx-form" style={{ padding: "4px 0" }}><TextArea value={E.caption} onChange={(v) => E.setCaption(v.slice(0, 1024))} rows={4} max={1024} hint={`${E.caption.length}/1024`} placeholder="Write your broadcast message" /></div>
      </Group>
      <Group header="Media" footer={E.media.length === 0 ? `Optional. Up to ${maxPhotos} photos (JPG/PNG/WEBP, 16 MB each) and ${maxVideos} videos (MP4/MOV, 200 MB each).` : undefined}>
        <Row title={<span className="nx-num">Photos: <span className={E.photoCount >= maxPhotos ? "nx-red" : undefined}>{E.photoCount}/{maxPhotos}</span> · Videos: <span className={E.videoCount >= maxVideos ? "nx-red" : undefined}>{E.videoCount}/{maxVideos}</span></span>}
          right={(E.photoCount < maxPhotos || E.videoCount < maxVideos) ? (canMedia ? <button type="button" className="nx-cap nx-cap--tint" data-act="add-media" onClick={() => { if (!mayWrite("add-media")) return; E.fileInputRef.current?.click(); }}>Add</button> : <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><NotTested /><button type="button" className="nx-cap nx-cap--tint" data-act="add-media" disabled>Add</button></span>) : null} />
        {E.media.length > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 16, padding: "16px var(--m-side)" }}>{E.media.map((m) => <MediaThumb key={m.id} item={m} onRemove={() => E.removeMedia(m.id)} onError={setWhy} />)}</div>}
      </Group>
      {canMedia && <input ref={E.fileInputRef} type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/3gpp,video/webm,.jpg,.jpeg,.png,.webp,.mp4,.mov,.3gp,.webm" onChange={(e) => { if (!mayWrite("add-media")) return; E.handleAddMedia(e); }} style={{ display: "none" }} />}
      <Head>Recent Broadcasts</Head>
      {!historyReady ? <NotYet late={late} photo={0} />
        : E.history.length === 0 ? <Group><Row title={<span className="nx-l2">No broadcasts yet.</span>} /></Group>
        : <div className="nx-group"><div className="nx-group__b">{E.history.map((item) => <HistoryRow key={item.id} item={item} rel={rel} />)}</div></div>}
      <Alert open={!!why} title="Upload Failed" message={why || ""} buttons={[{ text: "OK", bold: true, onClick: () => setWhy(null) }]} />
    </div>
  );
}
/** The fixed bottom: who it goes to, and Send Broadcast (opens the confirmation, as today). */
export function GroupSendBar({ E }) {
  const n = E.selectedIds.size, canSend = mayWrite("send-broadcast");
  return (
    <div className="nx-foot" style={{ display: "grid", gap: 6 }}>
      <span className="nx-t-fn nx-l2" style={{ textAlign: "center" }} data-testid="recipients">
        {E.hasGroups ? <>Sending to <b className="nx-amber">{n}</b> group{n === 1 ? "" : "s"} · ~<b className="nx-amber">{E.totalRecipients.toLocaleString()}</b> recipient{E.totalRecipients === 1 ? "" : "s"}</> : "Select at least one group to send."}
      </span>
      <Button disabled={!canSend || !E.canSend} data-act="open-send" onClick={canSend ? () => { if (!mayWrite("send-broadcast")) return; E.setShowConfirm(true); } : undefined}>{E.anyMediaPending ? "Uploading Media…" : "Send Broadcast"}</Button>
      {!canSend && <span style={{ textAlign: "center" }}><NotTested /></span>}
    </div>
  );
}
/** The old BroadcastConfirmModal's words, inside a sheet. */
export function ConfirmBody({ E }) {
  const g = E.selectedGroups, photos = E.media.filter((m) => m.status === "done" && m.kind === "image").length, videos = E.media.filter((m) => m.status === "done" && m.kind === "video").length;
  const caption = E.caption.trim();
  if (E.sendSuccess) return (
    <div data-testid="sent" style={{ display: "grid", gap: 8, padding: "8px var(--m-side)" }}>
      <span className="nx-green" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}><Icon name="check" size={20} />Broadcast queued successfully.</span>
      {E.sendSuccess.broadcastId && <span className="nx-t-fn nx-l2">Broadcast ID: <span className="nx-num">{E.sendSuccess.broadcastId}</span></span>}
      {E.sendSuccess.durationMs != null && <span className="nx-t-fn nx-l2">Took {(E.sendSuccess.durationMs / 1000).toFixed(1)} s</span>}
    </div>
  );
  return (
    <div data-testid="confirm" style={{ paddingBottom: 8 }}>
      <Group header={`Sending to ${g.length} group${g.length === 1 ? "" : "s"}, ~${E.totalRecipients.toLocaleString()} recipient${E.totalRecipients === 1 ? "" : "s"}`}>
        {g.map((x) => <Row key={x.id} title={<span className="nx-clip">{x.name || x.id}</span>} value={<span className="nx-num">{(x.participantCount || 0).toLocaleString()}</span>} />)}
      </Group>
      {caption && <Group header="Caption"><div className="nx-t-sub" style={{ padding: "12px var(--m-side)", whiteSpace: "pre-wrap" }}>{caption}</div></Group>}
      {(photos > 0 || videos > 0) && <Group><Row title="Media" value={`${plural(photos, "photo")}, ${plural(videos, "video")}`} /></Group>}
      {E.sendError && <div style={{ padding: "4px var(--m-side)" }} data-testid="send-error"><Warn text={`${E.sendError}`} /></div>}
    </div>
  );
}
/** Confirm & Send (and Retry) is off with "Not tested yet" until "confirm-send" passes, whatever opened the sheet. */
export function ConfirmFooter({ E }) {
  const canSend = mayWrite("confirm-send");
  if (E.sendSuccess) return <Button onClick={E.closeModal} data-act="done">Done</Button>;
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div style={{ display: "flex", gap: 10 }}>
        <Button kind="grey" disabled={E.sending} onClick={E.closeModal} style={{ flex: 1 }} data-act="cancel-send">Cancel</Button>
        <Button busy={E.sending} disabled={!canSend} onClick={canSend ? () => { if (!mayWrite("confirm-send")) return; E.handleConfirmSend(); } : undefined} style={{ flex: 1.4 }} data-act="confirm-send">{E.sendError ? "Retry" : "Confirm & Send"}</Button>
      </div>
      {!canSend && <span style={{ textAlign: "center" }}><NotTested /></span>}
    </div>
  );
}
