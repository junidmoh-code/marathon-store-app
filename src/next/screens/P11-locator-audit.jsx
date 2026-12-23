// ─── STOCK AUDIT (S145-REDESIGN, package P11-locator) ────────────────────────
// Today's screen: src/components/stock/StockAuditView.jsx (line C156).
// Reads: the snapshot and that day's results of the hub or shop on screen, the paths of
// config/stockAudit.js, one pair at a time, as today, and only while the Stock tab is in
// front. Writes: only today's markHubRowFixed and markRotationRowFixed, with the same
// arguments. Photos come from the product list already in memory. Nothing moves stock.
import React, { useEffect, useMemo, useState } from "react";
import { usePathState } from "../../components/stock/useStock";
import { markHubRowFixed, markRotationRowFixed } from "../../components/stock/stockAuditStore";
import {
  AUDIT_HUBS, AUDIT_STORES, auditStoresForViewer, hubResultsPath, hubSnapshotPath, locationLabel, resultsPath, saDateOf, snapshotPath,
} from "../../config/stockAudit";
import { formatSize } from "../../utils/sizeLabel";
import { serverNowMs } from "../../utils/serverTime";
import { useRoot } from "../engine";
import { Icon, Page, Segmented, SkeletonRows, State, showToast } from "../kit";
import { useNav } from "../nav";
import { ProductPic, useGlide } from "./shared";

// Today's short words for a hub's answer, and today's one line per row (StockAuditView.jsx 87, 256-268): text from values.
const ANSWER = { out_of_stock: "Sold out", coming_tomorrow: "Tomorrow" };
const hubDetail = (r) => [`${ANSWER[r.r] || r.r} · ${formatSize(r.s)}`, `${locationLabel(r.w)} says ${r.q}`, ...(r.c > 1 ? [`${r.c} customers`] : [])].join(" · ");
const rotationDetail = (r) => { const sizes = (r.z || []).map((z) => `${formatSize(z.s)} ${z.q}`).join(", "); return r.slow ? `${sizes} · slow` : sizes; };

/** The SA day, server-anchored, following midnight while the screen stays open (looked at once a minute). */
function useSaDate() {
  const [d, setD] = useState(() => saDateOf(serverNowMs()));
  useEffect(() => { const t = setInterval(() => setD(saDateOf(serverNowMs())), 60000); return () => clearInterval(t); }, []);
  return d;
}

export function StockAudit() {
  const app = useRoot(), front = useNav().tab === "stock", box = useGlide();
  // myShop: a one-shop account sees only its own shop's Audit list (as today).
  const stores = auditStoresForViewer(AUDIT_STORES, app?.myShop ?? null);
  const [tab, setTab] = useState("oos");
  const [hub, setHub] = useState(AUDIT_HUBS[0].id);
  const [picked, setStore] = useState(stores[0]?.id ?? null);
  const store = stores.some((s) => s.id === picked) ? picked : stores[0]?.id ?? null;
  const [busy, setBusy] = useState(null);
  const saDate = useSaDate();

  const onHubs = tab === "oos";
  const scope = onHubs ? hub : store;
  // ONE pair of reads, following the segment that is up; none for a viewer with no audit shop.
  const snap = usePathState(onHubs ? hubSnapshotPath(hub) : store ? snapshotPath(store) : null, front);
  const results = usePathState(onHubs ? hubResultsPath(hub, saDate) : store ? resultsPath(store, saDate) : null, front);
  const byId = useMemo(() => new Map((app?.products || []).filter((p) => p && p.id).map((p) => [p.id, p])), [app?.products]);

  const data = snap.value;
  const done = results.value || {};
  const resultsKnown = results.settled && !results.error;
  const rows = useMemo(() => {
    if (!data) return [];
    return onHubs ? (data.oos?.rows || []).filter((r) => !done[r.k]) : (data.rotation?.rows || []).filter((r) => !done[r.p]);
  }, [data, done, onHubs]);

  const act = async (key, fn) => {
    if (busy) return;   // today's guard: one save at a time
    setBusy(key);
    try {
      const res = await fn();
      if (!res?.ok) showToast({ bad: true, text: res?.reason === "not_authenticated" ? "Signed out. Sign in and try again." : "Not saved. Try again." });
    } catch (e) {
      showToast({ bad: true, text: e?.message || "Not saved. Try again." });
    } finally { setBusy(null); }
  };

  const chips = onHubs ? AUDIT_HUBS : stores;
  const stale = data && data.saDate && data.saDate !== saDate;
  const count = snap.settled && data ? rows.length : null;
  const under = <>
    <Segmented label="List" value={tab} onChange={setTab} options={[["oos", "Out of Stock"], ["rot", "Audit"]]} />
    {chips.length > 1 && <Segmented label={onHubs ? "Hub" : "Shop"} value={scope} onChange={(v) => (onHubs ? setHub(v) : setStore(v))} options={chips.map((x) => [x.id, x.label, x.id === scope ? count : null])} />}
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
    const key = onHubs ? r.k : r.p;
    return (
      <div key={key} role="listitem" className="nx-item" data-glide={key} data-row={key} style={{ "--nx-ph": "56px", minHeight: 72 }}>
        <ProductPic product={byId.get(r.p) || { id: r.p }} size={56} />
        <span className="nx-row__t"><span className="nx-clip">{r.n}</span><span className="nx-t-fn nx-l2 nx-clip2">{onHubs ? hubDetail(r) : rotationDetail(r)}</span></span>
        <button type="button" className="nx-cap nx-cap--tint" data-act="fixed" disabled={busy === key || !resultsKnown}
          onClick={() => act(key, () => (onHubs ? markHubRowFixed({ hub, row: r }) : markRotationRowFixed({ store, row: r })))}>Fixed</button>
      </div>
    );
  })}</div>;

  return (
    <Page title="Stock Audit" under={under}>
      {/* The list rides on the nightly scan, which can stand down: a list days old says so. */}
      {stale && <p className="nx-t-fn nx-l2" style={{ margin: "0 var(--m-side) 8px" }} data-testid="audit-stale">Built {data.saDate}</p>}
      {results.settled && results.error && <div className="nx-note" role="status"><Icon name="warning" size={20} className="nx-red" /><div className="nx-t-sub" style={{ flex: 1, minWidth: 0 }}>Cannot read today’s checks. This list may show work already done.</div></div>}
      {body}
    </Page>
  );
}
