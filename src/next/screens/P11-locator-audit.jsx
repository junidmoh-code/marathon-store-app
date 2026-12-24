// ─── STOCK AUDIT (S145-REDESIGN, package P11-locator) ────────────────────────
// Today's screen: src/components/stock/StockAuditView.jsx (line C156).
// All logic is today's, lifted word for word into StockAuditView.engine.jsx and run by the host
// while Stock Audit is in the Stock tab in front: the shops this viewer may audit, the SA day and
// its exact midnight change, the one pair of reads, the rows still to do, the one-at-a-time
// "Fixed" with its red note. The Fixed button calls today's markHubRowFixed / markRotationRowFixed
// with the same arguments as today's drawing (StockAuditView.jsx 244-245). Here: drawing only.
import React from "react";
import { markHubRowFixed, markRotationRowFixed } from "../../components/stock/stockAuditStore";
import { locationLabel } from "../../config/stockAudit";
import { formatSize } from "../../utils/sizeLabel";
import { useAudit } from "../hosts/P11-locator.jsx";
import { writeSwitch } from "../writes";
import { Icon, Page, Segmented, SkeletonRows, State } from "../kit";
import { CurrentAppRow } from "../parts";
import { ProductPic, useGlide } from "./shared";

// Today's short words for a hub's answer, and today's one line per row (StockAuditView.jsx 87, 256-268): text from values.
// "no_stock" has no word today (the raw code shows); here it reads "No stock", the same answer in plain words.
const ANSWER = { out_of_stock: "Sold out", coming_tomorrow: "Tomorrow", no_stock: "No stock" };
const hubDetail = (r) => [`${ANSWER[r.r] || r.r} · ${formatSize(r.s)}`, `${locationLabel(r.w)} says ${r.q}`, ...(r.c > 1 ? [`${r.c} customers`] : [])].join(" · ");
const rotationDetail = (r) => { const sizes = (r.z || []).map((z) => `${formatSize(z.s)} ${z.q}`).join(", "); return r.slow ? `${sizes} · slow` : sizes; };
// THE ONE WRITE SWITCH (src/next/writes.js): each "Fixed" stays off, with "Not tested yet" beside it, until
// its same-writes test and its review have passed. One key per write job:
//   fixedHub       markHubRowFixed       (writes/P11-locator.mjs "audit: out of stock line fixed, ...")
//   fixedRotation  markRotationRowFixed  (writes/P11-locator.mjs "audit: audit line fixed, ...")
const PASSED = {
  // jobs "P11-locator/audit: out of stock line fixed, hub 1" and "... hub 2"; run 51461979195 (batch 3, provisional; must pass again on batch 4 version B); review R1 keys-P11-P16.md PASS
  fixedHub: true,
  // jobs "P11-locator/audit: audit line fixed, first shop", "... Trophy" and "one-shop viewer, audit line fixed"; run 51461979195 (batch 3, provisional; must pass again on batch 4 version B); review R1 keys-P11-P16.md PASS
  fixedRotation: true,
};
const mayWrite = writeSwitch(PASSED);
const RedLine = ({ text, testid }) => <div className="nx-note" role="alert" data-testid={testid}><Icon name="warning" size={20} className="nx-red" /><div className="nx-t-sub nx-red" style={{ flex: 1, minWidth: 0 }}>{text}</div></div>;

export function StockAudit() {
  const A = useAudit(), box = useGlide();
  const tabs = <Segmented label="List" value={A?.tab ?? "oos"} onChange={(v) => A?.setTab(v)} options={[["oos", "Out of Stock"], ["rot", "Audit"]]} />;
  if (!A) return <Page title="Stock Audit" under={tabs}><SkeletonRows n={6} photo={56} /></Page>;
  const { onHubs, hub, store, scope, chips, snap, results, data, rows, busy, resultsKnown, stale, note } = A;
  const count = snap.settled && data ? rows.length : null;   // today's number beside the chips
  const under = <>
    {tabs}
    {chips.length > 1 ? <Segmented label={onHubs ? "Hub" : "Shop"} value={scope} onChange={(v) => (onHubs ? A.setHub(v) : A.setStore(v))} options={chips.map((x) => [x.id, x.label, x.id === scope ? count : null])} />
      // One shop (or hub): today's chip row still shows its name and the lines left; the space is kept while it loads.
      : chips.length === 1 && <div className="nx-t-sub nx-l2 nx-num" data-testid="audit-count" style={{ display: "flex", justifyContent: "space-between", minHeight: 22 }}><span>{chips[0].label}</span><span style={{ visibility: count == null ? "hidden" : "visible" }}>{count ?? 0} left</span></div>}
  </>;

  let body;
  if (!onHubs && !store) body = <State icon="shop" title="No Audit List" text="There is no Audit list for your shop." />;
  else if (!snap.settled || !results.settled) body = <SkeletonRows n={6} photo={56} />;
  else if (snap.error) body = <State icon="warning" title="This List Did Not Load" text="Cannot read this list. Check the connection. It comes back by itself." />;
  else if (!data) body = <State icon="clock" title="Nothing Yet" text="The list has not been made yet." />;
  else if (!rows.length) body = <State icon="check" title={onHubs ? (data.oos?.total ? "All Checked" : "Nothing to Check")
    : data.rotation?.walked ? "Batch Done" : data.rotation?.rows?.length ? "All Checked" : "Nothing to Check"}
    text={!onHubs && data.rotation?.walked ? `${data.rotation.walked} checked.` : undefined} />;
  else body = <div ref={box} role="list">{rows.map((r) => {
    const key = onHubs ? r.k : r.p, job = onHubs ? "fixedHub" : "fixedRotation", on = mayWrite(job);
    return (
      <div key={key} role="listitem" className="nx-item" data-glide={key} data-row={key} style={{ "--nx-ph": "56px", minHeight: 72 }}>
        <ProductPic product={{ id: r.p, photoUrl: A.photoById.get(r.p) }} size={56} />
        <span className="nx-row__t"><span className="nx-clip2">{r.n}</span><span className="nx-t-fn nx-l2 nx-clip2">{onHubs ? hubDetail(r) : rotationDetail(r)}</span></span>
        {!on && <span className="nx-t-c1 nx-l3" data-testid="not-tested">Not tested yet</span>}
        <button type="button" className="nx-cap nx-cap--tint" data-act="fixed" disabled={!on || busy === key || !resultsKnown}
          onClick={() => { if (!mayWrite(job)) return; A.act(key, () => (onHubs ? markHubRowFixed({ hub, row: r }) : markRotationRowFixed({ store, row: r }))); }}>Fixed</button>
      </div>
    );
  })}</div>;

  return (
    <Page title="Stock Audit" under={under}>
      <CurrentAppRow screen="stock.audit" may={["fixedHub", "fixedRotation"].map(mayWrite)} />
      {/* The list rides on the nightly scan, which can stand down: a list days old says so. */}
      {stale && <p className="nx-t-fn nx-l2" style={{ margin: "0 var(--m-side) 8px" }} data-testid="audit-stale">Built {data.saDate}</p>}
      {results.settled && results.error && <RedLine text="Cannot read today’s checks. This list may show work already done." />}
      {/* Today's note after a failed Fixed: it stays until the next try (act clears it). */}
      {note && <RedLine text={note} testid="audit-note" />}
      {body}
    </Page>
  );
}
