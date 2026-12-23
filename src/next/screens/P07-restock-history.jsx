// ─── REFILL HISTORY (P07-restock): stock.restock.history ─────────────────────
// Today: the last tab of the Source screen (src/components/stock/RefillHistory.jsx,
// a guarded file). One South African day at a time; the requests and the
// movements of that day, split by status; All / Hub 1 / Hub 2 / Shops.
// Everything read, worked out and worded comes from the host
// (src/next/hosts/P07-restock-history.jsx: imported from refillHistoryCore.js, or
// copied word for word from RefillHistory.jsx). This file only draws. It reads
// nothing and writes nothing.
//
// Old vs new, the same choices: the day steps back and forward (forward stops at
// today); a status shows its rows with a count beside every status; the location
// is All, Hub 1, Hub 2 or Shops. The location was an arrow that cycled; here it is
// four segments, so any location is one tap, never more than today.
import React from "react";
import { Group, IconButton, Page, Row, Segmented, SkeletonRows, State } from "../kit";
import { ProductPic, useGrow } from "./shared";
import {
  useRefillHistory, loc, tabLabel, qtyOf, hubNote, placeOf, hasWhy, reasonText, actorOf, raisedOf, explainOf, openNote,
  fmtTime, fmtDay, REQUESTS_INDEXED,
} from "../hosts/P07-restock-history";

function DayStep({ H }) {
  return (
    <div className="nx-item" data-testid="history-day">
      <IconButton icon="back" label="Previous day" data-act="day-back" disabled={!H.dayBack} onClick={H.goBack} />
      <span className="nx-row__t" style={{ textAlign: "center" }}>
        <span className="nx-t-h nx-clip">{H.dayTitle}</span>
        <span className="nx-t-fn nx-l2 nx-clip">{`${fmtDay(H.day)} · SA time`}</span>
      </span>
      <IconButton icon="chevron" label="Next day" data-act="day-forward" disabled={!H.dayForward} onClick={H.goForward} />
    </div>
  );
}

function HistoryRow({ r, H }) {
  const p = H.byId.get(r.productId);
  const bucket = H.bucketOf(r);
  return (
    <div className="nx-item" style={{ "--nx-ph": "56px", alignItems: "flex-start" }} data-testid="history-row" data-bucket={bucket}>
      <ProductPic product={p} size={56} />
      <span className="nx-row__t">
        <span className="nx-clip2">{p?.name || r.productId}</span>
        <span className="nx-t-sub nx-num">Size {r.size || "—"} · ×{qtyOf(r)}</span>
        <span className="nx-t-fn nx-l2">{loc(r.source)} <span aria-hidden="true">→</span><span className="nx-sr">to</span> {loc(r.dest)}</span>
        <span className="nx-t-fn nx-l2 nx-num">{fmtTime(r.ts)}{raisedOf(r)}</span>
        {hasWhy(r) && (
          <span className="nx-t-fn nx-l2">
            {r.status === "rejected" && <span className="nx-red">Rejected — marked not available on the shelf. </span>}
            {r.reason && <span>{reasonText(r)}. </span>}
            {(r.actorUid || r.actorRole) ? (
              <span>by <b>{r.actorRole || "staff"}</b>{actorOf(r)}. </span>
            ) : r.byEngine ? (
              <span>Withdrawn by <b>the engine</b>. </span>
            ) : null}
            {r.auto && !r.reason && <span>Raised automatically. </span>}
            {r.uncounted && <span className="nx-yellow">Sent uncounted — added at the hub with no deduction. </span>}
          </span>
        )}
      </span>
    </div>
  );
}

export function RefillHistory() {
  const H = useRefillHistory();
  const [n, end] = useGrow(H?.shown.length || 0, H ? `${H.day}|${H.hubIdx}|${H.tab}` : "");
  if (!H) return <Page title="Refill History"><SkeletonRows n={6} photo={56} /></Page>;

  const hubs = (
    <Segmented label="Location" value={H.hubIdx} onChange={H.setHubIdx}
      options={H.hubSteps.map((h, i) => [i, h.label])} />
  );
  const note = hubNote(H.hubStep);
  const explain = (
    <>
      {explainOf(H.tab)}{openNote(H.tab)}
      {!REQUESTS_INDEXED && <span className="nx-yellow"> · movements are date-ranged; request outcomes are filtered after a full read of /refill_requests, because that node has no date index yet.</span>}
    </>
  );

  return (
    <Page title="Refill History" under={hubs}>
      <Group footer={note ? `${H.hubStep.label}: ${note}` : null}><DayStep H={H} /></Group>

      <Group header="Status" footer={explain}>
        {H.TAB_KEYS.map((k) => (
          <Row key={k} title={tabLabel(k)} value={H.loading ? "…" : String(H.counts[k] || 0)} check={H.tab === k}
            aria-pressed={H.tab === k} data-act={`status-${k}`} onClick={() => H.setTab(k)} />
        ))}
      </Group>

      {(H.mvError || H.rrError) && (
        <Group>
          {H.mvError && <Row icon="warning" title="Movements Did Not Load" sub={`${H.mvError}. Request outcomes are still accurate; the physical-move rows are missing.`} />}
          {H.rrError && <Row icon="warning" title="Request Outcomes Did Not Load" sub={`${H.rrError}. If the date index was just added, reload.`} />}
        </Group>
      )}

      {H.loading ? <SkeletonRows n={5} photo={56} />
        : !H.shown.length ? (
          <State icon="clock" title="Nothing Here"
            text={`Nothing under “${tabLabel(H.tab)}” at ${placeOf(H.hubStep)} on this day.`} />
        ) : (
          <Group header={tabLabel(H.tab)}>
            {H.shown.slice(0, n).map((r) => <HistoryRow key={r.key} r={r} H={H} />)}
            {end}
          </Group>
        )}
    </Page>
  );
}
