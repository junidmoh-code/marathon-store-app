// ─── CUSTOMERS AND GROUP BROADCAST (P27-customers) ──────────────────────────
// you.customers         today's CustomersView: segments List, Insights, Broadcast (A005-A007, A009, A010)
// you.customers.detail  today's CustomerDrillModal: one customer's orders and returns (A008)
// you.broadcast         today's BroadcastGroupsView with its confirmation (A130-A132)
// All logic is the old code, lifted word for word (scripts/diag/newapp/lift/P27-customers.json) and run by
// the hosts in hosts/P27-customers.jsx; the drawing is in P27-customers-draw.jsx. Reads exactly what the old
// screens read, while one of these screens is open in the tab in front.
// Every button that sends or writes is OFF with "Not tested yet" beside it until its same-writes job and a
// review have passed (the one write switch, src/next/writes.js; the jobs are listed in P27-customers-draw.jsx).
// No real message is ever sent by a test.
import React, { useEffect, useRef, useState } from "react";
import { MAX_PHOTOS, MAX_VIDEOS, bcastRelTime, setCustomerOptIn } from "../../engine/core";
import { useCustomerDrillEngine } from "../../engine/customerDrill";
import { useBroadcast, useCustomers } from "../hosts/P27-customers";
import { Page, Segmented, Sheet, SkeletonRows, State } from "../kit";
import { CurrentAppRow } from "../parts";
import { useNav } from "../nav";
import {
  ConfirmBody, ConfirmFooter, CustomerBroadcast, CustomerDetailView, CustomerInsights, CustomerList, CustomerSearch, GroupBroadcastView, GroupSendBar, mayWrite,
} from "./P27-customers-draw";

const TABS = [["list", "List"], ["insights", "Insights"], ["broadcast", "Broadcast"]];
/** True once `ms` have gone by since the screen opened: then a read that has not answered is said, not waited for. */
function useLate(ms = 10000) {
  const [late, setLate] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLate(true), ms); return () => clearTimeout(t); }, [ms]);
  return late;
}

// ── you.customers ──
export function Customers() {
  const E = useCustomers(), nav = useNav(), late = useLate();
  if (!E) return <Page title="Customers" under={<Segmented label="Customers" options={TABS} value="insights" onChange={() => {}} />}><SkeletonRows n={8} photo={40} /></Page>;
  const a = E.answered, listReady = a.insightsLog && a.customersDb;
  const tab = TABS.some(([k]) => k === E.tab) ? E.tab : "insights";
  const drill = (c) => { E.setDrill(c); nav.push("you.customers.detail", { title: "Customers" }); };
  const under = <>
    <Segmented label="Customers" options={TABS} value={tab} onChange={E.setTab} />
    {tab === "list" && <CustomerSearch E={E} />}
  </>;
  return (
    <Page title="Customers" under={under} context={listReady ? <div className="nx-t-fn nx-l2 nx-num" data-testid="counts">{E.customerList.length} · {E.optedInList.length} opt-in</div> : <div className="nx-t-fn">&nbsp;</div>}>
      {tab !== "insights" && <CurrentAppRow screen="you.customers" may={[mayWrite(tab === "list" ? "opt-in" : "send-customers")]} />}
      {tab === "list" && <CustomerList E={E} ready={listReady} late={late} onOptIn={setCustomerOptIn} />}
      {tab === "insights" && <CustomerInsights E={E} ready={a.insightsLog && a.returnsLog} late={late} onDrill={drill} />}
      {tab === "broadcast" && <CustomerBroadcast E={E} ready={listReady} historyReady={a.broadcasts} late={late} />}
    </Page>
  );
}

// ── you.customers.detail ──
export function CustomerDetail() {
  const E = useCustomers();
  const R = useCustomerDrillEngine({ drill: E?.drill, detail: E?.drillDetail, onClose: () => E?.setDrill(null), fmt: E?.fmt });
  // Leaving the customer closes it, as closing the old sheet did (setDrill(null)).
  const close = useRef(null); close.current = E?.setDrill;
  useEffect(() => () => close.current?.(null), []);
  if (!E) return <Page title="Customer" large={false}><SkeletonRows n={6} photo={0} /></Page>;
  if (!E.drill) return <Page title="Customer" large={false}><State icon="people" title="No Customer" text="Go back and choose a customer." /></Page>;
  return (
    <Page title={E.drill.name || "Unknown"} large={false}>
      <CustomerDetailView drill={E.drill} orders={R.orders} rets={R.rets} fmt={E.fmt} />
    </Page>
  );
}

// ── you.broadcast ──
export function GroupBroadcast() {
  const E = useBroadcast(), late = useLate();
  if (!E) return <Page title="Group Broadcast"><SkeletonRows n={6} photo={0} /></Page>;
  return (
    <Page title="Group Broadcast" footer={<GroupSendBar E={E} />}>
      <CurrentAppRow screen="you.broadcast" may={[mayWrite("add-media"), mayWrite("send-broadcast"), mayWrite("confirm-send")]} />
      <GroupBroadcastView E={E} rel={bcastRelTime} maxPhotos={MAX_PHOTOS} maxVideos={MAX_VIDEOS} historyReady={E.answered.history} late={late} />
      <Sheet open={E.showConfirm} onClose={E.closeModal} title={E.sendSuccess ? "Broadcast Sent" : "Confirm Broadcast"} detent="content" scrimCloses={false} footer={<ConfirmFooter E={E} />}>
        <ConfirmBody E={E} />
      </Sheet>
    </Page>
  );
}
