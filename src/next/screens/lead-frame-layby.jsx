// ─── MISSING LAYBY PARCELS, ON THE HUB (S145-REDESIGN, newapp/lead-frame) ─────
// Today's red banner (components/layby/LaybyTab.jsx, LaybyExceptionsBanner) and the
// list behind it. Same rule, same parcels: the hub engine's own H.laybys, no new read.
// Its row is always there, so the hub's lists never move when a parcel becomes late.
import React, { useState } from "react";
import { ageLabel, isLaybyException, storageHubOf } from "../../components/layby/contract";
import { labelFor } from "../../components/stock/locations";
import { Group, Row, Sheet, State } from "../kit";
import { useNav } from "../nav";

/** The parcels today's banner counts. It is not shown at the hub without layby (hubC has the queue alone). */
export const missingParcels = (H) => (H && H.selectedHub !== "hubC" ? (H.laybys || []).filter((l) => storageHubOf(l) === H.selectedHub && isLaybyException(l, H.nowTick)) : []);
/** An empty list also means "still loading" or "refused" (useLayby gives [] for all three). Only once a parcel of any
 *  hub or state has come do we know the answer, so only then may the words say that none is missing. */
export const answered = (H) => !!H?.laybys?.length;
export const missingText = (n, known) => (!known ? "Missing parcels show here" : n ? `${n} parcel${n > 1 ? "s" : ""} missing in transit, find ${n > 1 ? "them" : "it"} today` : "No parcels missing");

export function MissingParcels({ H }) {
  const nav = useNav(), [open, setOpen] = useState(false); const list = missingParcels(H), n = list.length, known = answered(H);
  if (H.selectedHub === "hubC") return null;
  // Where the Layby screen is drawn it has this list as its second half; until then the list opens here.
  // (Asked for on the tap: the list of screens itself imports this file.)
  const go = async () => { const { SCREEN_COMPONENTS } = await import("./index"); if (SCREEN_COMPONENTS["orders.layby"]) { H.setLaybySub("exceptions"); nav.push("orders.layby"); } else setOpen(true); };
  return (
    <>
      <Group inset={58}><Row icon={n ? "warning" : known ? "check" : "parcel"} data-testid="missing-parcels" data-act="missing" chevron={n > 0} onClick={n ? go : undefined}
        title={n ? <span className="nx-red" style={{ fontWeight: 600 }}>{n} Layby Parcel{n > 1 ? "s" : ""} Missing</span> : <span className="nx-l2">Layby Parcels</span>}
        sub={n ? `Not scanned in. Find ${n > 1 ? "them" : "it"} today.` /* one line, as tall as "None missing" */ : known ? "None missing in transit" : missingText(0, false)} /></Group>
      <Sheet open={open} onClose={() => setOpen(false)} title="Missing Parcels"><MissingList list={list} now={H.nowTick} /></Sheet>
    </>
  );
}
export function MissingList({ list, now }) {
  if (!list.length) return <State icon="check" title="No Parcels Missing" text="Every dispatched parcel is accounted for." />;
  return <>{list.map((l) => {
    const sent = ageLabel(l.createdAt, now);
    return <Group key={l.key} header={<span style={{ textTransform: "none" }}><b className="nx-num" style={{ color: "var(--m-l1)" }}>{l.invoiceNo || "—"}</b>  <span className="nx-red">overdue {ageLabel(l.scanDeadline, now)}</span></span>}>
      <Row title="From Store" value={labelFor(l.originStore)} /><Row title="Created By" value={l.createdBy || "—"} /><Row title="Customer" value={l.customerName || "—"} /><Row title="Dispatched" value={sent ? `${sent} ago` : "—"} />
    </Group>;
  })}</>;
}
