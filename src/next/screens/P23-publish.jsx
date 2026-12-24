// ─── THE ONLINE SHOP: WHAT IS ON IT, AND WHAT WAITS (S145-REDESIGN, P23, lines C327-C330) ───
// Today: ShopifyPublishTabs over ShopifyPublishView. Every read, filter, selection rule and write is
// the old code, lifted word for word and run once by the host (hosts/P23-publish.jsx). This file
// only draws it. Nothing here writes: grades go through setCondition (useProductListRowEngine),
// publishing through publishProduct (runBatch), both in shopifyPublishStore.js, which writes an
// INTENT only; the reconciler, outside the app, is what talks to Shopify.
import React, { useEffect } from "react";
import "../parts/parts.css";
import { OFFERED_CONDITIONS, STATE_FILTERS, blockStatus, effectivePhotoList } from "../../components/shopify/shopifyPublishCore";
import { RECONCILE_MAX_APPLY } from "../../components/shopify/publishShared";
import { PAGE_SIZE, chipFor, useProductListRowEngine } from "../../components/shopify/ShopifyPublishView.engine.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
import { Button, Group, Icon, IconButton, Page, Photo, Row, Search, Segmented, Sheet, SkeletonRows, State } from "../kit";
import { CurrentAppRow } from "../parts";
import { useNav } from "../nav";
import { useRoot } from "../engine";
import { SCREENS } from "../registry";
import { writeSwitch } from "../writes";
import { useFront, usePublishTabs, usePublishView } from "../hosts/P23-publish.jsx";
import { ProductPic } from "./shared";
import { tickTitle } from "./P23-publish-more.jsx";

// THE ONE WRITE SWITCH (src/next/writes.js): a button that writes stays off and says "Not tested yet" until its
// same-writes job (scripts/diag/newapp/writes/P23-publish.mjs) AND its review have passed. Only then does its key go
// in PASSED, as `grade: true`. One key per write job. The made-up-data build turns all on by itself.
const PASSED = {
  "publish": true, // P23-publish/open a product, set its grade, publish it behind the confirmation; P23-publish/publish a product, then cancel the pending publish | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P23.tsv)
  "cancel-publish": true, // P23-publish/publish a product, then cancel the pending publish | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P23.tsv)
  "grade": true, // P23-publish-t/choose a department and a shelf, then grade the first product there; P23-publish-t/search by the original name, then grade what is found; P23-publish/set the condition grade on the first row of the list | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P23.tsv)
  "keep-name": true, // P23-publish-s/suggested name: keep the old one | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P23.tsv)
  "off-to-rename": true, // P23-publish/a live product: take it off the shop to rename it | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P23.tsv)
  "rrp": true, // P23-publish-t/a live product: choose the 65% RRP; P23-publish/a live product: choose the 70% RRP | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P23.tsv)
  "save-name": true, // P23-publish/save an edited listing name | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P23.tsv)
  "switch-off": true, // P23-publish/a live product: switch it off | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P23.tsv)
  "switch-on": true, // P23-publish-s/switched off before: put it on the shop again | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P23.tsv)
  "use-name": true, // P23-publish-s/suggested name: use it | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P23.tsv)
};
export const mayWrite = writeSwitch(PASSED);
/** A handler that writes: does nothing while its job may not write, so Enter or a double tap cannot get round it. */
export const gate = (k, fn) => (...a) => { if (!mayWrite(k)) return undefined; return fn(...a); };
export const NOT_TESTED = "Not tested yet";
/** The product of a #shopify/<pid> address (today's parseShopifyHash pattern), or null. */
export const shopifyPidOf = (hash) => { const m = String(hash || "").match(/^#shopify\/(.+)$/); return m ? m[1] : null; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// The row's state, in words (today's chip: STATE_BADGE in ShopifyPublishView.jsx).
const CHIP = {
  awaiting: ["Awaiting Review", "nx-l2"], approved: ["Approved", "nx-l2"], publishing: ["Publishing…", "nx-amber"], switching: ["Switching…", "nx-amber"],
  on: ["On the Shop", "nx-green"], off: ["Off", "nx-l2"], blocked: ["Blocked", "nx-red"],
};
const FILTER_TEXT = { live: "Live", awaiting: "Awaiting Review" };
const live = { pointerEvents: "auto" };

const Note = ({ icon, tone, onClose, children, testid }) => (
  <div className="nx-note" role="status" data-testid={testid}>
    <Icon name={icon} size={20} className={tone || "nx-l2"} />
    <div className="nx-t-sub" style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{children}</div>
    {onClose && <IconButton icon="close" size={16} label="Dismiss" onClick={onClose} style={{ margin: "-12px -12px -12px 0" }} />}
  </div>
);

/** The publisher's primary photo; the first of the publishing set when the product has none (today's Thumb). */
function Thumb({ p, node }) {
  if (primaryPhotoUrl(p)) return <ProductPic product={p} size={56} />;
  return <Photo src={effectivePhotoList(p, node).photos[0]} size={56} icon={p?.productType === "clothing" ? "shirt" : "shoe"} />;
}

/** The blocked line with its reason. The engine hands on only "blocked or not" (today's row draws "⛔ true", i.e. no
 *  reason); the reason is today's own blockStatus(node, name).reason, with plain words when the record has none. */
export const blockedLine = (node, name) => `Blocked: ${blockStatus(node, name).reason || "reason not given"}`;

/** One product. The whole row opens it; the tick (batch) and the grade stay on the row, as today. */
function PublishRow({ V, p, onOpen, go }) {
  const node = V.nodes[p.id] || null;
  const selection = V.selectionFor(p);
  const R = useProductListRowEngine({ product: p, node, onOpen, onChanged: V.applyWrite, selection });
  const [word, tone] = CHIP[chipFor(R.state, node)] || CHIP.awaiting;
  const tickOff = R.busy || !!selection?.blocker || (selection?.atCap && !selection?.selected);
  return (
    <div className="nx-item" data-publish-row={p.id} style={{ "--nx-ph": "56px", alignItems: "flex-start" }}>
      <button type="button" className="nx-item__tap" aria-label={`Open ${R.effective.name || p.name || p.id}`} onClick={() => onOpen(p.id)} />
      {selection && (
        // The kit's tick (parts: nx-tick, as CheckRow draws it) on a kit button (nx- class: no browser square), inside the row's margin.
        <button type="button" role="checkbox" className="nx-tickbtn" aria-checked={!!selection.selected} data-act="select" disabled={tickOff} title={tickTitle(selection)}
          aria-label={`Select ${p.name || p.id} for batch publish`} onClick={selection.onToggle}
          style={{ width: 44, minWidth: 44, height: 44, marginTop: 6, display: "grid", placeItems: "center", flex: "none", opacity: selection.blocker ? 0.4 : 1 }}>
          <span className="nx-tick" data-on={selection.selected ? "" : undefined}><Icon name="check" size={16} /></span>
        </button>
      )}
      <span style={{ marginTop: 6 }}><Thumb p={p} node={node} /></span>
      <span className="nx-row__t" style={{ gap: 3, padding: "4px 0" }}>
        <span className="nx-t-fn nx-l3 nx-clip">{p.name}</span>
        {R.effective.name
          ? <span className="nx-t-h" style={{ overflowWrap: "anywhere" }}>{R.effective.name}{!R.nameVerdict.ok && <span className="nx-t-fn nx-red"> {R.nameVerdict.problems.join(" · ")}</span>}</span>
          : <span className="nx-t-sub nx-l2">Needs a name{R.effective.reason ? `: ${R.effective.reason}` : ""}. Tap to fix.</span>}
        <span className="nx-t-fn nx-l2" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><span className={`nx-dot ${tone}`}>{word}</span><span>{plural(R.photoCount, "photo")}</span></span>
        {R.pending && <span className="nx-t-fn nx-amber">Saved. Waiting for the reconciler run to {R.state === "live" ? "update Shopify" : "send it to Shopify"}.</span>}
        {selection?.blocker && <span className="nx-t-fn nx-l2">Can't batch-select: {selection.blocker}.</span>}
        {node?.condition && R.state === "live" && R.on && <span className="nx-t-fn nx-l2">{node.condition}</span>}
        {R.state === "live" && (
          <span className="nx-t-fn nx-l2">
            {R.on ? (node?.liveAt ? `Went live ${new Date(node.liveAt).toLocaleDateString()}` : "Live") : (R.offStory?.text || "On Shopify, not published")}
            {node?.adminUrl && <> · <a href={node.adminUrl} target="_blank" rel="noreferrer" className="nx-amber" style={{ ...live, display: "inline-block", padding: "12px 0", margin: "-12px 0" }}>Shopify Admin</a></>}
          </span>
        )}
        {R.blocked && <span className="nx-t-fn nx-red" data-blocked="" style={{ fontWeight: 600 }}>{blockedLine(node, R.effective.name)}</span>}
        {R.staleNote && <span className="nx-t-fn nx-l2">{R.staleNote}</span>}
        {R.error && <span className="nx-t-fn nx-red" role="alert" style={{ fontWeight: 600 }}>{R.error}</span>}
        {/* The grade sits under the words (not in a column of its own), so on a phone the name keeps the row's width. */}
        {!(R.state === "live" && R.on) && (
        <span style={{ ...live, display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
          {OFFERED_CONDITIONS.map((c) => (
            <button key={c} type="button" className={`nx-cap ${node?.condition === c ? "" : "nx-cap--grey"}`} data-act="grade" disabled={R.busy || !mayWrite("grade")} title={mayWrite("grade") ? undefined : NOT_TESTED}
              aria-pressed={node?.condition === c} aria-label={`Condition ${c}`} onClick={gate("grade", () => go(R.setGrade)(c))}>{c.split(" — ")[0]}</button>
          ))}
        </span>
        )}
      </span>
    </div>
  );
}

/** The going-live list for a batch: every name once more, as today's BatchPublishConfirmDialog. */
function BatchConfirm({ V, go }) {
  const n = V.batchItems.length, close = () => { if (!V.batchBusy) V.setBatchConfirm(false); };
  return (
    <Sheet open={!!V.batchConfirm} onClose={close} title={`Put ${plural(n, "Product")} Live?`} detent="large" label="Put products on the public storefront?"
      footer={<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <Button kind="grey" disabled={V.batchBusy} onClick={close}>Cancel</Button>
        <Button data-act="batch-live" busy={V.batchBusy} disabled={!mayWrite("batch")} onClick={gate("batch", go(V.runBatch))}>{mayWrite("batch") ? `Put ${n} Live` : NOT_TESTED}</Button>
      </div>}>
      <Group footer="Every product above goes on the public online shop, under exactly the name shown. Check each name once more: the names are what the compliance rules protect.">
        {V.batchItems.map((it) => <Row key={it.pid} title={it.name || it.pid} sub={`${it.condition} · ${it.price}`} />)}
      </Group>
    </Sheet>
  );
}

export function PublishList({ hash } = {}) {
  const V = usePublishView(), T = usePublishTabs(), nav = useNav(), app = useRoot();
  const open = (pid) => nav.push("products.publish.detail", { pid, title: "Online Shop" });
  // Opened from #shopify/<pid>: App.jsx took it out of the address before this mounted (so the engine's stale-hash guard
  // never clears the address and pops the screen) and hands it on here. The product page shows "no longer here" itself.
  useEffect(() => { const pid = shopifyPidOf(hash); if (pid) open(pid); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // Every write first points the browser's one publish target at THIS screen's store (hosts/P23-publish.jsx, aimAt);
  // refused while other work holds it: the old words under the store switch, nothing written.
  const go = (fn) => (...a) => { const no = T?.aim(); if (no) { T.setBusyNote(no); return undefined; } return fn(...a); };
  const front = useFront("products.publish");
  useEffect(() => { if (front) T?.aim(); }, [front, T?.aim]);   // eslint-disable-line react-hooks/exhaustive-deps
  const store = T && (
    <>
      <Segmented label="Which online shop" value={T.tab} onChange={T.choose} options={[["marathon", "Marathon"], ["concrete", "Concrete", T.concreteProducts.length]]} />
      {T.busyNote && <div className="nx-t-fn nx-yellow" role="status">{T.busyNote}</div>}
    </>
  );
  const under = (
    <>
      {store}
      <Search value={V?.query || ""} onChange={(t) => V?.setQuery(t)} placeholder="Original name, as on the label" />
      {V && <Segmented label="Which products" value={V.filter} onChange={V.setFilter} options={STATE_FILTERS.map(({ key, label }) => [key, FILTER_TEXT[key] || label])} />}
    </>
  );
  if (!V || !T) return <Page title="Online Shop" under={under}><SkeletonRows n={8} photo={56} /></Page>;

  const awaiting = V.filter === "awaiting";
  // Today's department and shelf chips, one tap each. No kit part draws a wrapping chip row (named for
  // S145-REDESIGN), so they are kit rows with a tick: the same one tap, 44px, nothing sideways.
  const chips = awaiting && V.catalogueTops && V.catalogueTops.length > 0 && (
    <>
      <Group header="Department">
        <Row title="All Departments" check={V.catTop === "all"} aria-pressed={V.catTop === "all"} data-act="dept" onClick={() => V.pickTop("all")} />
        {V.catalogueTops.map(([top, n]) => <Row key={top} title={top} count={n} check={V.catTop === top} aria-pressed={V.catTop === top} data-act="dept" onClick={() => V.pickTop(top)} />)}
      </Group>
      {V.catalogueSubs && V.catalogueSubs.length > 1 && (
        <Group header="Shelf">
          <Row title={`All ${V.catTop.toLowerCase()}`} check={V.catSub === "all"} aria-pressed={V.catSub === "all"} data-act="shelf" onClick={() => V.setCatSub("all")} />
          {V.catalogueSubs.map(([sub, n]) => <Row key={sub} title={sub} count={n} check={V.catSub === sub} aria-pressed={V.catSub === sub} data-act="shelf" onClick={() => V.setCatSub(sub)} />)}
        </Group>
      )}
    </>
  );
  const loading = !V.loadError && (!V.keys || !V.pipeline);
  const list = V.fullList;
  const footer = V.selected.size > 0 && (
    <div className="nx-foot" data-testid="batch-bar">
      <div className="nx-t-fn nx-l2" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b className="nx-num" style={{ color: "var(--m-l1)" }}>{V.selected.size} of {RECONCILE_MAX_APPLY} selected</b><span>At most {RECONCILE_MAX_APPLY}, as one reconciler run</span></div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8 }}>
        <Button kind="grey" disabled={V.batchBusy} onClick={() => V.setSelected(new Set())}>Clear</Button>
        <Button data-act="batch" disabled={V.batchBusy || V.batchItems.length === 0 || !mayWrite("batch")} onClick={gate("batch", () => V.setBatchConfirm(true))}>{mayWrite("batch") ? "Publish Selected…" : NOT_TESTED}</Button>
      </div>
    </div>
  );

  return (
    <>
      <Page title={T.tab === "concrete" ? "Concrete Online Shop" : "Online Shop"} under={under} footer={footer}>
        <CurrentAppRow screen="products.publish" may={[mayWrite("grade"), mayWrite("batch")]} />
        {chips}
        {/* As today: the Concrete tab's House Styles (P22's screen), only where that screen exists and may be opened. */}
        {T.tab === "concrete" && SCREENS["products.settings.styles"] && app?.access?.canOpen("products.settings.styles") && (
          <Group><Row title="House Styles" icon="photos" chevron data-act="house-styles" onClick={() => nav.push("products.settings.styles", { house: "concrete" })} /></Group>
        )}
        {!mayWrite("grade") && <Note icon="info" testid="not-tested">{NOT_TESTED}: the condition grade and publishing are off on this screen until they are proven to save exactly what today's screen saves.</Note>}
        {awaiting && V.hiddenInReview > 0 && <p className="nx-t-fn nx-l2" style={{ margin: "0 var(--m-side) 8px" }}>{V.hiddenInReview === 1 ? "1 product with no stock online is hidden. It comes back when stock arrives." : `${V.hiddenInReview} products with no stock online are hidden. They come back when stock arrives.`}</p>}
        {V.batchNotice && <Note icon="info" testid="batch-notice" onClose={() => V.setBatchNotice(null)}>{V.batchNotice}</Note>}
        {V.sectionError && <Note icon="warning" tone="nx-red" testid="section-error">{V.sectionError}{V.failedBodies.size > 0 && <div><Button kind="plain" onClick={V.retryBodies} style={{ marginTop: 0, paddingInline: 0 }}>Try Again</Button></div>}</Note>}
        {V.loadError ? <State icon="warning" title="The Online Shop List Did Not Load" text={`Check the connection, then open it again. ${V.loadError}`} />
          : loading || !V.visible ? <SkeletonRows n={8} photo={56} />
          : list.length === 0 ? <State icon={V.q || (awaiting && V.catTop !== "all") ? "search" : "check"}
            title={V.q || (awaiting && V.catTop !== "all") ? "No Results" : V.filter === "live" ? "Nothing on the Shop Yet" : "Nothing Waiting"}
            text={V.q || (awaiting && V.catTop !== "all") ? "Nothing matches that search or department." : V.filter === "live" ? undefined : "Every product is on the shop."} />
          : V.pendingBodies !== 0 ? <SkeletonRows n={8} photo={56} />
          : <>
            <div className="nx-t-fn nx-l2" style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, padding: "0 var(--m-side)" }}>
              <span style={{ flex: 1 }} className="nx-num">{plural(list.length, "product")}{V.visible.length < list.length ? ` · showing ${V.visible.length}` : ""}</span>
              {V.selectableShown.length > 0 && <Button kind="plain" data-act="select-all" onClick={() => V.selectAllIn(V.selectableShown.map((p) => p.id))} style={{ marginTop: 0, paddingInline: 0, width: "auto" }}>Select All Shown</Button>}
            </div>
            <div role="list">{V.visible.map((p) => <PublishRow key={p.id} V={V} p={p} onOpen={open} go={go} />)}</div>
            {V.visible.length < list.length && <div style={{ padding: "16px var(--m-side)" }}><Button kind="grey" data-act="more" onClick={() => V.setShown((n) => n + PAGE_SIZE)}>Show {Math.min(PAGE_SIZE, list.length - V.visible.length)} More</Button></div>}
          </>}
      </Page>
      <BatchConfirm V={V} go={go} />
    </>
  );
}
