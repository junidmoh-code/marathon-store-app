// ─── IN TRANSIT (stock.transit, C101) ────────────────────────────────────────
// Today: src/components/stock/InTransit.jsx. Every read and write is its engine's (InTransit.engine.jsx):
// receive() lands each line through applyMovement and records it on the transfer; flipTransit() is the
// admin's switch. The one write left in the old drawing, "Adjustment booked — close record (admin)"
// (InTransit.jsx, the inline handler after the short-received note), is copied word for word (hosts/P10-moves-drawn.jsx).
import React, { useEffect } from "react";
import { flatLines, receivedQtyOf } from "../../components/stock/InTransit.engine.jsx";
import { labelFor } from "../../components/stock/locations";
import { STALE_TRANSIT_HOURS } from "../../components/stock/transitLanes";
import { decodeSizeKey } from "../../utils/sizeKey";
import { serverNowMs } from "../../utils/serverTime";
import { Button, Group, Page, Row, SkeletonRows, State, Stepper, Switch, Warn, showToast } from "../kit";
import { closeShortRecord } from "../hosts/P10-moves-drawn.jsx";
import { Untested, tested } from "../hosts/P10-moves-tested.js";
import { useTransit } from "../hosts/P10-moves.jsx";

const sizeText = (sizeKey) => { const s = decodeSizeKey(sizeKey); return s === "_" || s == null || s === "" ? "One Size" : `Size ${s}`; };
const STATUS = { dispatched: ["In Transit", "nx-l2"], partially_received: ["Partly Received, Try Again", "nx-amber"], discrepancy: ["Short Received", "nx-red"] };
const sentText = (createdAt) => {
  const t = Date.parse(createdAt || ""); if (!Number.isFinite(t)) return { text: "Sent —", h: null };
  const h = Math.max(0, (serverNowMs() - t) / 3600e3);
  return { text: h < 1 ? "Sent under an hour ago." : `Sent ${Math.floor(h)} h ago.`, h };
};
const pad = { padding: "0 var(--m-side)", margin: "-14px 0 26px", display: "grid", gap: 8 };

/** The engine's own messages, shown as the app's toast. */
function useEngineToast(toast) {
  useEffect(() => { if (toast) showToast({ text: toast.text, bad: toast.kind === "err", icon: toast.kind === "err" ? "warning" : "check" }, 3500); }, [toast]);
}

function TransferGroup({ E, t }) {
  const from = labelFor(t.from, E.registry), to = labelFor(t.to, E.registry);
  const [word, tone] = STATUS[t.status] || STATUS.dispatched;
  const rows = flatLines(t.lines), sent = sentText(t.createdAt);
  const stale = (t.status === "dispatched" || t.status === "partially_received") && sent.h != null && sent.h > STALE_TRANSIT_HOURS;
  const allSettled = rows.length > 0 && rows.every((r) => receivedQtyOf(t, r) != null);
  const busy = E.busyId === t.id, admin = E.actorRole === "admin";
  return (
    <div data-transfer={t.id}>
      <Group header={<>{from} → {to} · <span className={tone}>{word}</span></>}
        footer={stale ? <Warn text={`Over ${STALE_TRANSIT_HOURS} h in transit. Chase it. ${sent.text}`} /> : sent.text}>
        {rows.map((r) => {
          const name = E.byId.get(r.pid)?.name || r.pid, got = receivedQtyOf(t, r);
          if (got != null) {
            const n = Number(got) || 0, short = n < r.qty;
            return <Row key={r.rowId} title={<span className="nx-clip">{name}</span>} sub={`${sizeText(r.sizeKey)} · sent ${r.qty}`}
              right={<span className={`nx-t-sub nx-num ${short ? "nx-red" : "nx-green"}`}>{short ? `Got ${n} of ${r.qty}` : `Received ${n}`}</span>} />;
          }
          const want = Math.max(0, Math.min(Number(E.edits[t.id]?.[r.rowId] ?? r.qty), r.qty));
          return <Row key={r.rowId} title={<span className="nx-clip">{name}</span>} sub={`${sizeText(r.sizeKey)} · sent ${r.qty}`}
            right={<><b className="nx-num nx-t-h" aria-label={`${want} arrived`} style={{ minWidth: "2ch", textAlign: "right" }}>{want}</b>
              <Stepper label={`${name}, ${sizeText(r.sizeKey)}`} minusOff={busy || want <= 0} plusOff={busy || want >= r.qty}
                onMinus={() => E.setEdit(t.id, r.rowId, want - 1, r.qty)} onPlus={() => E.setEdit(t.id, r.rowId, want + 1, r.qty)} /></>} />;
        })}
      </Group>
      <div style={pad}>
        {!allSettled && <Button kind="tint" busy={busy} disabled={!tested("transit.receive")} data-act="receive" onClick={() => E.receive(t)}>Receive into {to}</Button>}
        {/* Every line landed but the record's status did not: the same receive() only stamps it. */}
        {allSettled && (t.status === "dispatched" || t.status === "partially_received") && <Button kind="tint" busy={busy} disabled={!tested("transit.receive")} data-act="finalize" onClick={() => E.receive(t)}>Finalize Record</Button>}
        <Untested name="transit.receive" />
        {allSettled && t.status === "discrepancy" && <>
          <Warn text="Short received. The missing units are still held In Transit. Book the correcting adjustment first (Stock, Adjust, location In Transit). Closing the record does not move stock." />
          {admin && <><Button kind="grey" disabled={!tested("transit.closeShort")} data-act="close-short" onClick={() => closeShortRecord(t, E.flash)}>Adjustment Booked: Close Record</Button><Untested name="transit.closeShort" /></>}
        </>}
      </div>
    </div>
  );
}

export function InTransitScreen() {
  const E = useTransit();
  useEngineToast(E?.toast);
  if (!E) return <Page title="In Transit"><SkeletonRows n={5} photo={0} /></Page>;
  const admin = E.actorRole === "admin";
  return (
    <Page title="In Transit">
      {admin && (
        <Group footer={E.transitOn ? "Cross-building sends from Central travel in transit until received." : "Paused. Cross-building sends move at once, as before. Anything already in transit below still needs receiving."}>
          <Row title="Transit Lanes" sub={<Untested name="transit.switch" />} right={<Switch on={E.transitOn} onChange={E.flipTransit} disabled={E.switching || !tested("transit.switch")} label="Transit Lanes" />} />
        </Group>
      )}
      {!E.open.length
        ? <State icon="truck" title="Nothing in Transit" text="Cross-building sends from Central show here until they are received." />
        : E.open.map((t) => <TransferGroup key={t.id} E={E} t={t} />)}
    </Page>
  );
}
