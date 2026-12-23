// ─── WEBSITE ORDERS (P30-network: orders.online) ─────────────────────────────
// Today's screen: src/components/admin/OnlineOrdersSettingsCard.jsx, #admin/online-orders (lines A148, C204),
// with the shelf checks progress under it (src/components/online/ShelfProgressCard.jsx, line C240).
// Owner only: the card's own check is in its hook (the host), and the route's is the registry's card.
//
// Nothing here reads or writes: the switch, the three lists and every write are the card's hook,
// lifted word for word (useOnlineOrdersSettingsEngine, run by the host). The two-tap escape hatches and
// the release ask first, as today, with the same number of taps: the first tap is the card's own first
// call (it marks the line), the Alert's button its second.
import React, { useState } from "react";
import { KIND_WORDS, saWhen } from "../../components/admin/OnlineOrdersSettingsCard.engine.jsx";
import { useShelfProgressEngine } from "../../components/online/ShelfProgressCard.engine.jsx";
import { progressRow } from "../../components/online/ShelfProgressCard.jsx";
import { OPEN_STATUSES, resolveLabel } from "../../components/onlineOrders/attention";
import { useOnlineOrders } from "../hosts/P30-network.jsx";
import { Alert, Group, Page, Row, SkeletonRows, Switch, Warn } from "../kit";
import { CurrentAppRow } from "../parts";
import { Lines, mayWrite, NotTested, only, Stopped, useAllAnswered, useMsgToast, Waiting, withNote, writeGate } from "./P30-network-bits.jsx";

const TITLE = "Website Orders";
const count = (s) => (s.settled && !s.error ? s.rows.length : null);

/** One order or line in a list: its words on the left, its buttons on the right. */
function Item({ children, actions, ...p }) {
  return (
    <div className="nx-item" style={{ "--nx-ph": "0px", alignItems: "flex-start", paddingBlock: 10, gap: 10 }} {...p}>
      <span className="nx-row__t" style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{children}</span>
      {actions && <span style={{ display: "grid", gap: 14, justifyItems: "end", paddingTop: 4 }}>{actions}</span>}
    </div>
  );
}

function ShelfProgress() {
  const { state, load } = useShelfProgressEngine();
  const word = state.status === "loading" ? "Loading…" : state.status === "ready" ? "Refresh" : "Show";
  const places = state.status === "ready" ? (state.data?.places || []).map((p) => progressRow(p, state.data.saDate)) : [];
  return (
    <>
      <Group header="Shelf Checks: Progress per Place" data-testid="shelf-progress"
        footer={state.status === "error" ? <Warn text="Could not load. Try again." />
          : state.status === "ready" ? `Each place gets up to ${state.data.perDay} shelves a day, website rejections first. Unchecked ones roll over. "Corrected" = the count was changed.` : null}>
        <Row button title={word} disabled={state.status === "loading"} onClick={load} data-act="shelf-progress" />
      </Group>
      {places.map((r) => (
        <Group key={r.place} header={r.on ? r.place : `${r.place} · switched off`} data-testid="shelf-progress-row">
          <Row title="On the List" sub={r.list} value={String(r.open ?? "")} />
          <Row title="Checked Today" value={r.today} />
          <Row title="Found / Corrected" value={`${r.todayFound} / ${r.todayFixed}`} />
          <Row title="Units" value={String(r.todayUnits)} />
          <Row title="14 Days" sub={`${r.wrong14} wrong${r.wrongPct != null ? ` (${r.wrongPct}%)` : ""}`} value={String(r.checked14 ?? "")} />
          <Lines>{r.weeks.length ? r.weeks.map((w) => <span key={w.week} style={{ display: "block" }}>w/c {w.week.slice(5)}: {w.text}{w.pct != null ? ` (${w.pct}%)` : ""}</span>) : "Week by week: —"}</Lines>
        </Group>
      ))}
    </>
  );
}

export function WebsiteOrders() {
  const E = useOnlineOrders();
  const [lastEsc, setLastEsc] = useState(null);   // the line whose hatch asks "are you sure"
  useMsgToast(E?.engineReady ? E.msg : null);
  // Drawn once the switch and the three lists have answered: "Reading…" turning "On", and two skeleton rows turning
  // into the list, each pushed everything under them about.
  const answered = useAllAnswered(E?.engineReady === true && !!E.cfg?.settled && !!E.att?.settled && !!E.esc?.settled
    && OPEN_STATUSES.every((st) => st in (E.open || {})));
  if (E?.engineReady !== true) return <Stopped title={TITLE} v={E} />;
  if (!answered) return <Waiting title={TITLE} />;
  const { cfg, att, esc, busy, confirmEsc, openRows, releasing } = E;
  const lineBusy = (r) => typeof busy === "string" && busy.startsWith(`${r.key}|`);
  const hatch = (r, kind) => { setLastEsc(r); E.escHatch(r, kind); };
  const asking = confirmEsc && lastEsc && confirmEsc.startsWith(`${lastEsc.key}|`) ? confirmEsc.slice(lastEsc.key.length + 1) : null;
  const releasingRow = openRows.find((r) => r.orderId === releasing);
  // One switch per write (P30-network-bits.jsx): each stays off, with "Not tested yet", until its own same-writes job and review pass.
  const G = { feeds: writeGate("online.feeds"), resolve: writeGate("online.resolve"), esc: writeGate("online.escalation"), release: writeGate("online.release") };
  // The card listens to each open status on its own; until every one has answered, the count is not known yet.
  const openSettled = OPEN_STATUSES.every((st) => st in (E.open || {}));

  return (
    <Page title={TITLE}>
      <CurrentAppRow screen="orders.online" may={["feeds", "resolve", "escalation", "release"].map((j) => mayWrite(`online.${j}`))} />
      <Group header="Staff Feeds" footer={cfg.error ? <Warn text="The switch could not be read. The rule for /config/onlineOrders may be missing." /> : "Hub picks, shop floor entries and the walk-in guard. Website orders come in and hold stock either way."}>
        <Row title="Website Orders for Staff" value={withNote(!cfg.settled ? "Reading…" : cfg.enabled ? "On" : "Off", G.feeds.note)}
          right={<Switch on={cfg.enabled} label="Toggle online orders" disabled={G.feeds.off || !cfg.settled || busy === "switch"} onChange={only("online.feeds", () => E.setConfirming(true))} />} />
      </Group>

      <Group header="Order Numbers and Codes" footer="A website order is its Shopify number everywhere. Each pair a hub sends gets its own three-letter code (never I or O) as its hub order number: letters mean website, digits mean walk-in.">
        <Row title={<span className="nx-num">#1768 · QGZ</span>} />
      </Group>

      <Group header={`Needs Attention${count(att) != null ? ` (${count(att)})` : ""}`}
        footer={att.error ? <Warn text={'The list could not be read. The rule (and ".indexOn": ["attentionOpen"]) for /online_orders may be missing.'} /> : null}>
        {!att.settled ? <SkeletonRows n={2} photo={0} />
          : !att.error && att.rows.length === 0 ? <Row title="Nothing needs you." />
          : att.rows.map((r) => {
            const act = resolveLabel(r.kind);
            return (
              <Item key={r.orderId} data-testid="attention-row" actions={act && (<>
                <button type="button" className="nx-cap nx-cap--grey" data-act="resolve" disabled={G.resolve.off || busy === r.orderId} onClick={only("online.resolve", () => E.resolve(r))}>{busy === r.orderId ? "Saving…" : act}</button><NotTested note={G.resolve.note} /></>)}>
                <span><b>{r.ref}</b> <span className="nx-l2">· {r.customer}</span></span>
                <span className="nx-t-fn nx-amber">{KIND_WORDS[r.kind] || r.kind}</span>
                {r.reason && <span className="nx-t-fn">{r.reason}</span>}
                {r.at && <span className="nx-t-c1 nx-l2">{saWhen(r.at)}</span>}
              </Item>
            );
          })}
      </Group>

      <Group header={`Escalations${count(esc) != null ? ` (${count(esc)})` : ""}`}
        footer={esc.error ? <Warn text="The list could not be read. The rule for /online_escalations may be missing (docs/ONLINE-ORDERS-RULES.json)." /> : "Lines a shop or hub could not find, being asked of Hub 2 and Central, then of the customer."}>
        {!esc.settled ? <SkeletonRows n={2} photo={0} />
          : !esc.error && esc.rows.length === 0 ? <Row title="Nothing is being escalated." />
          : esc.rows.map((r) => (
            <Item key={r.key} data-testid="escalation-row" actions={<>
              {r.canMarkUnavailable && <button type="button" className="nx-cap nx-cap--grey" data-act="esc-unavailable" disabled={G.esc.off || lineBusy(r)} onClick={only("online.escalation", () => hatch(r, "unavailable"))}>Mark Unavailable</button>}
              <button type="button" className="nx-cap nx-cap--grey" data-act="esc-resolved" disabled={G.esc.off || lineBusy(r)} onClick={only("online.escalation", () => hatch(r, "resolved"))}>Resolved by Hand</button><NotTested note={G.esc.note} />
            </>}>
              <span><b>{r.ref}</b> <span className="nx-l2">· line {r.lineIndex + 1} · {r.title}{r.size ? ` size ${r.size}` : ""}{r.qty > 1 ? ` ×${r.qty}` : ""}</span></span>
              <span className="nx-t-fn">{r.where}</span>
              <span className="nx-t-fn nx-l2">Next: {r.next}{r.nextAt ? ` · ${saWhen(r.nextAt)}` : ""}</span>
              {r.agent && <span className="nx-t-fn nx-amber">{r.agent}</span>}
            </Item>
          ))}
      </Group>

      <Group header={`Open Orders (${openSettled ? openRows.length : "…"})`} footer="An order already rung at a till by hand must not be packed as well. Release it here and its picks and holds go.">
        {!openSettled && openRows.length === 0 && <Row title="Reading…" />}
        {openRows.map((r) => (
          <Item key={r.orderId} data-testid="open-order-row" actions={<>
            <button type="button" className="nx-cap nx-cap--grey" data-act="rung-by-hand" disabled={G.release.off || busy === r.orderId} onClick={only("online.release", () => E.setReleasing(r.orderId))}>{busy === r.orderId ? "Saving…" : "Rung by Hand"}</button><NotTested note={G.release.note} /></>}>
            <span><b>{r.ref}</b> <span className="nx-l2">· {r.customer} · {r.lines} line{r.lines === 1 ? "" : "s"}</span></span>
            <span className="nx-t-c1 nx-l2">{r.status}{r.createdAt ? ` · ${saWhen(r.createdAt)}` : ""}</span>
          </Item>
        ))}
      </Group>

      <ShelfProgress />

      <Alert open={E.confirming} title={cfg.enabled ? "Turn Website Orders Off for Staff?" : "Turn Website Orders On for Staff?"}
        message={cfg.enabled ? "Orders still come in and hold stock; staff see nothing." : "Hubs and shops then see website picks."}
        buttons={[{ text: "Cancel", onClick: () => E.setConfirming(false) }, { text: cfg.enabled ? "Turn Off" : "Turn On", bold: true, red: cfg.enabled, disabled: G.feeds.off || busy === "switch", onClick: only("online.feeds", E.flip) }]} />
      <Alert open={!!asking} title={asking === "unavailable" ? "Mark Unavailable Now?" : "Resolved by Hand?"}
        message={lastEsc ? `${lastEsc.ref} line ${lastEsc.lineIndex + 1}. ${asking === "unavailable" ? "The chain stops and the customer is asked." : "The chain and the customer agent stop; nothing more is sent."}` : ""}
        buttons={[{ text: "Cancel", onClick: () => E.setConfirmEsc(null) }, { text: asking === "unavailable" ? "Ask the Customer" : "Stop Everything", red: true, bold: true, disabled: G.esc.off, onClick: () => mayWrite("online.escalation") && lastEsc && E.escHatch(lastEsc, asking) }]} />
      <Alert open={!!releasingRow} title={`Release ${releasingRow?.ref || ""}?`} message="It was rung at a till by hand. Its picks and holds go; it is never packed."
        buttons={[{ text: "Cancel", onClick: () => E.setReleasing(null) }, { text: "Release It", red: true, bold: true, disabled: G.release.off || busy === releasing, onClick: only("online.release", () => E.release(releasingRow)) }]} />
    </Page>
  );
}
