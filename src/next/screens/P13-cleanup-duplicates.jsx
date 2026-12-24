// ─── DUPLICATES (P13-cleanup: stock.duplicates.review, stock.duplicates) ─────
// Today:
//   stock.duplicates.review  src/components/stock/DuplicatesReview.jsx, the "Duplicates" segment of the
//                            Duplicates card (DuplicatesHome.jsx, card hub_count).
//   stock.duplicates         src/components/stock/DuplicatesTab.jsx, the Stock console's Duplicates tab,
//                            stock admins only (card stock_admin).
// Every read, keeper default, call and what-follows-a-merge is the old code, lifted word for word into
// DuplicatesReview.engine.jsx / DuplicatesTab.engine.jsx. This file only draws. Nothing merges here: MERGE and
// "Open Merge" open stock.duplicates.merge, whose own confirm is still the only thing that merges.
// Lines marked "as today, line N" are the old drawing's own glue, copied word for word (they could not be lifted:
// they sit inside the old JSX). src/next/screens/P13-cleanup.test.js finds each of them unchanged in the old file.
import React, { useState } from "react";
import { PAGE_SIZE, matchLine, whatWillHappen, formatPrice, relativeTime } from "../../components/stock/duplicatesReviewCore";
import { SINCE_LABEL } from "../../components/stock/duplicateSales";
import { locationsHolding } from "../../components/stock/hubCleanupCore";
import { labelFor } from "../../components/stock/locations";
import { decodeSizeKey } from "../../utils/sizeKey";
import { formatSize } from "../../utils/sizeLabel";
import { formatStyleCodeForDisplay } from "../../utils/styleCode";
import { useRoot } from "../engine";
import { useRecords, useReview } from "../hosts/P13-cleanup.jsx";
import { Alert, Button, Group, NavRow, Page, Photo, SkeletonRows, State, Warn } from "../kit";
import { CurrentAppRow } from "../parts";
import { SCREENS } from "../registry";
import { Photos, ProductPic } from "./shared";
import { MoreButton, mayWrite, Untested, useOfferMerge } from "./P13-cleanup-shared";

const COL = 150;   // photo size in a column: two columns fit a 320 phone

// ── stock.duplicates.review (C034, and the two segments of C033) ─────────────
export function DuplicatesReviewScreen() {
  const app = useRoot(), E = useReview();
  const products = app?.products || [];
  const [asking, setAsking] = useState(null);   // the group whose "not the same" waits for Yes or Cancel, as today
  // As today, line 268: MergeProducts is drawn while merge is set and both products are in the catalogue.
  const m = E && E.merge && E.productById.get(E.merge.loser) && E.productById.get(E.merge.keeper) ? E.merge : null;
  useOfferMerge(m ? {
    initialLoser: E.productById.get(m.loser), initialSurvivor: E.productById.get(m.keeper),
    products, allStock: E.allStock, registry: E.registry,
    onClose: () => E.setMerge(null), onMerged: E.afterMerged,
  } : null, "Duplicates");

  if (!E) return <Page title="Possible Duplicates"><SkeletonRows n={3} photo={COL} /></Page>;
  const head = E.ready === undefined ? "Loading the list…"
    : `${E.groups.length} possible duplicate${E.groups.length === 1 ? "" : "s"}${E.ready?.updatedAt ? ` · Updated ${relativeTime(E.ready.updatedAt)}` : ""}`;
  return (
    <>
      <Page title="Possible Duplicates" context={<span className="nx-t-fn nx-l2" data-testid="dup-head">{head}</span>}>
        {E.groups?.length > 0 && <CurrentAppRow screen="stock.count" may={[mayWrite("notSame"), mayWrite("notThisOne")]} />}
        {/* Today's other segment of this card, "Hub count & displays", stays one tap away. */}
        {SCREENS["stock.cleanup"] && app?.access?.canOpen("stock.cleanup") && <Group><NavRow to="stock.cleanup" icon="count" title="Hub Count & Displays" /></Group>}
        {E.loadError && <Group footer={<Warn text={`Could not read the list. ${E.loadError}`} />}><div /></Group>}
        {E.ready === undefined ? <SkeletonRows n={3} photo={COL} />
          : E.groups.length === 0 ? (
            <State icon="check" title="No Possible Duplicates Right Now" text={<>New products are checked for duplicates every night.{E.stats && <span data-testid="dup-stats" style={{ display: "block", marginTop: 8 }}>Scanned {(E.stats.scanned?.footwear || 0) + (E.stats.scanned?.rest || 0)} · waiting {E.stats.waiting || 0}</span>}</>} />
          ) : (
            <>
              {E.shown.map((g) => <ReviewGroup key={g.id} g={g} E={E} products={products} onNotSame={() => setAsking(g)} />)}
              {E.groups.length > E.shown.length && <MoreButton onClick={() => E.setLimit((n) => n + PAGE_SIZE)}>Show More · {E.groups.length - E.shown.length} Left</MoreButton>}
            </>
          )}
      </Page>
      <Alert open={!!asking} title="Different products — never suggest this again?"
        buttons={[{ text: "Cancel", onClick: () => setAsking(null) }, { text: "Yes", red: true, bold: true, onClick: () => { if (!mayWrite("notSame")) return; const g = asking; setAsking(null); E.notSame(g); } }]} />
      <Photos photos={E.zoom ? [E.zoom] : null} onClose={() => E.setZoom(null)} />
    </>
  );
}

/** One group: its products side by side, what will happen, MERGE and NOT THE SAME. */
function ReviewGroup({ g, E, products, onNotSame }) {
  const keeper = E.keeperOf(g), busy = !!E.busy[g.id], stockLoaded = E.groupReady(g), many = g.pids.length > 2;
  const nameOf = (pid) => E.productById.get(pid)?.name || g.products?.[pid]?.name || pid;   // as today, line 66
  const lines = whatWillHappen(g, keeper, nameOf);
  return (
    <Group header={<span className="nx-green">{matchLine(g)}</span>}>
      <div data-testid="dup-group" style={{ padding: 12 }}>
        <div style={many ? { display: "flex", gap: 10, overflowX: "auto", paddingBottom: 6 } : { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {g.pids.map((pid) => <ReviewColumn key={pid} pid={pid} g={g} E={E} keep={pid === keeper} many={many} busy={busy} nameOf={nameOf} />)}
        </div>
        <div data-testid="dup-plan" className="nx-t-fn" style={{ marginTop: 10, padding: "10px 12px", borderRadius: 10, background: "var(--m-f4)" }}>
          <b style={{ display: "block", marginBottom: 2 }}>What Will Happen</b>
          {lines.map((l, i) => <span key={i} className="nx-l2" style={{ display: "block", marginTop: i ? 4 : 0 }}>{l}</span>)}
        </div>
        {E.errors[g.id] && <div className="nx-t-fn nx-yellow" style={{ marginTop: 8 }}>{E.errors[g.id]}</div>}
        <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
          <Button data-act="merge" disabled={busy || !stockLoaded} onClick={() => E.startMerge(g)}>{stockLoaded ? "Merge" : "Reading Stock…"}</Button>
          <Button kind="red" data-act="not-same" disabled={busy || !mayWrite("notSame")} onClick={onNotSame}>Not the Same</Button>
          {!mayWrite("notSame") && <Untested />}
        </div>
      </div>
    </Group>
  );
}

function ReviewColumn({ pid, g, E, keep, many, busy, nameOf }) {
  const meta = g.products?.[pid] || {}, p = E.productById.get(pid);
  const code = formatStyleCodeForDisplay(meta.code || p?.styleCodeNormalised || p?.styleCode || "");   // as today, line 77
  const price = formatPrice(meta.price ?? p?.price);
  return (
    <div data-testid="dup-col" data-keeper={keep ? "1" : "0"} style={{ position: "relative", padding: 8, borderRadius: 12, minWidth: many ? 170 : 0, flexShrink: many ? 0 : 1, background: keep ? "var(--m-accent-soft)" : "var(--m-f4)" }}>
      <button type="button" className="nx-item__tap" style={{ borderRadius: 12 }} aria-pressed={keep} aria-label={`Keep ${nameOf(pid)}`} data-act="keep" onClick={() => E.setPicked((x) => ({ ...x, [g.id]: pid }))} />
      <div style={{ position: "relative", pointerEvents: "none", display: "grid", gap: 4 }}>
        <span className={`nx-t-c1 ${keep ? "nx-amber" : "nx-l2"}`} style={{ fontWeight: 700 }}>{keep ? "KEEP" : "Tap to keep this one"}</span>
        {meta.photo
          ? <button type="button" aria-label="Show the photo larger" style={{ pointerEvents: "auto", padding: 0, width: COL, maxWidth: "100%" }} onClick={() => E.setZoom(meta.photo)}><Photo src={meta.photo} size={COL} radius={10} /></button>
          : <ProductPic product={p} size={COL} radius={10} />}
        <span className="nx-t-sub" style={{ fontWeight: 600 }}>{nameOf(pid)}</span>
        <span className="nx-t-fn nx-l2">{code ? `Code ${code}` : "No style code"}</span>
        {price && <span className="nx-t-fn nx-num">{price}</span>}
        <StockLines pid={pid} E={E} />
        {many && <button type="button" className="nx-btn nx-btn--plain" style={{ pointerEvents: "auto", minHeight: 44, padding: 0, justifyContent: "flex-start" }} data-act="not-this-one" disabled={busy || !mayWrite("notThisOne")} onClick={() => { if (!mayWrite("notThisOne")) return; E.notThisOne(g, pid); }}>Not This One{!mayWrite("notThisOne") ? " (not tested yet)" : ""}</button>}
      </div>
    </div>
  );
}

/** Today's StockLines: a failed read says so with Retry, and is never "no stock". */
function StockLines({ pid, E }) {
  if (E.isFailed(pid)) return <span className="nx-t-fn nx-yellow">Could not read stock. <button type="button" className="nx-amber" style={{ pointerEvents: "auto", minHeight: 44, padding: "0 4px" }} data-act="retry" onClick={() => E.retryPid(pid)}>Retry</button></span>;
  if (!E.isLoaded(pid)) return <span className="nx-t-fn nx-l3">Reading stock…</span>;
  const locs = locationsHolding(pid, E.allStock);
  if (!locs.length) return <span className="nx-t-fn nx-l2">No stock anywhere.</span>;
  return locs.map(({ loc, qty, sizes }) => (
    <span key={loc} className="nx-t-c1 nx-l2" style={{ display: "block" }}>
      <b className={qty < 0 ? "nx-red" : undefined} style={{ color: qty < 0 ? undefined : "var(--m-l1)" }}>{labelFor(loc, E.registry)} {qty}</b>{" "}
      {Object.entries(sizes).map(([k, q]) => `${formatSize(decodeSizeKey(k))}×${q}`).join(" ")}
    </span>
  ));
}

// ── stock.duplicates (C035): the Stock console's Duplicates tab, stock admins only ──
const when = (ms) => (ms ? new Date(ms).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "2-digit" }) : "never");   // as today, DuplicatesTab.jsx line 44

export function DuplicateRecordsScreen() {
  const app = useRoot(), E = useRecords();
  const products = app?.products || [];
  const registry = E?.registry;   // what StockView reads and passes today (hosts/P13-cleanup.jsx)
  // As today, DuplicatesTab.jsx lines 133-139: the props, wired to the engine's own state and load.
  useOfferMerge(E && E.merge ? {
    initialLoser: E.merge.loser, initialSurvivor: E.merge.survivor, products, allStock: E.allStock, registry,
    // Today also onEnsureStock (loadAllStock in the old JSX, not liftable, not copied). It runs only while allStock is
    // missing, and this list exists only once allStock is loaded (the engine's groups wait for it), so it never runs.
    onClose: () => E.setMerge(null),
    onMerged: () => { E.setMerge(null); E.load(); },
  } : null, "Duplicates", "stock.duplicates.admerge");
  if (!E) return <Page title="Duplicates"><SkeletonRows n={4} photo={62} /></Page>;
  const groups = E.groups;
  const shown = groups ? groups.slice(0, E.limit) : [];
  return (
    <Page title="Duplicates" context={groups ? <span className="nx-t-fn nx-l2">{groups.length} groups</span> : null}>
      {/* Today the nightly check's list (Possible Duplicates) and Hub Clean-up are on the Duplicates card, a door this tab
          never had. Until the Stock home has rows for them, they are one tap away from here, for those with that card. */}
      {SCREENS["stock.duplicates.review"] && app?.access?.canOpen("stock.duplicates.review") && <Group><NavRow to="stock.duplicates.review" icon="swap" title="Possible Duplicates" sub="The nightly check's list, to merge or dismiss" />{SCREENS["stock.cleanup"] && app?.access?.canOpen("stock.cleanup") && <NavRow to="stock.cleanup" icon="count" title="Hub Clean-up" />}</Group>}
      {groups === null ? (
        <>
          {E.error && <Group footer={<Warn text={`Could not read stock. ${E.error}`} />}><div /></Group>}
          <div className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side)" }}>Reading stock and sales…</div>
          <SkeletonRows n={4} photo={62} />
        </>
      ) : (
        <>
          <p className="nx-t-fn nx-l2" style={{ margin: "0 var(--m-side) 14px" }}>
            Records that look like the same product, worst first: those whose stock is split across copies lead,
            because those lose sales at the till. Sold counts cover {SINCE_LABEL} onward. Nothing merges by itself:
            the recommended survivor is chosen, tap another row to swap, then open the merge and confirm there.
          </p>
          {groups.length === 0 && <State icon="check" title="No Duplicate Groups" text="Nothing to decide." />}
          {shown.map((g) => <RecordGroup key={g.key} g={g} E={E} registry={registry} />)}
          {groups.length > shown.length && <MoreButton onClick={() => E.setLimit((n) => n + 25)}>Show 25 More · {groups.length - shown.length} Left</MoreButton>}
        </>
      )}
    </Page>
  );
}

function RecordGroup({ g, E, registry }) {
  const chosen = E.picked[g.key] || g.survivorId;   // as today, line 168
  const keepName = (g.members.find((m) => m.id === chosen) || {}).name;
  return (
    <Group header={<span className={g.split ? "nx-amber" : undefined}>{g.members.length} records · {g.units} units{g.split ? " · STOCK IS SPLIT" : ""}</span>}
      footer={<span className="nx-green">{g.reason}</span>}>
      {g.codesDiffer && <div className="nx-t-fn nx-yellow" style={{ padding: "10px var(--m-side) 0" }}>These carry different style codes ({g.codes.join(", ")}). A shared model name with different codes can be legitimate colourway siblings: check the photos before merging.</div>}
      {g.members.map((m) => {
        const on = m.id === chosen;
        return (
          <div key={m.id} className="nx-item" style={{ "--nx-ph": "62px", alignItems: "flex-start", background: on ? "var(--m-accent-soft)" : undefined }}>
            <button type="button" className="nx-item__tap" aria-pressed={on} aria-label={`Keep ${m.name}`} data-act="keep" onClick={() => E.setPicked((p) => ({ ...p, [g.key]: m.id }))} />
            <ProductPic product={m} size={62} />
            <span className="nx-row__t" style={{ gap: 3 }}>
              <span>{m.name}{m.deactivated && <span className="nx-tag" style={{ marginLeft: 6 }}>Deactivated</span>}</span>
              <span className="nx-t-fn nx-l2">{m.codes.length ? `Code ${m.codes.join(" · ")}` : "No style code"}{m.aliases.length ? ` · answers to ${m.aliases.slice(0, 3).join(", ")}` : ""}{!m.hasPhoto && " · no product photo"}</span>
              <span className={`nx-t-fn nx-num ${m.units > 0 ? "" : "nx-l2"}`}>{m.units} unit{m.units === 1 ? "" : "s"} · {m.sold} sold · last sold {when(m.lastSoldMs)}</span>
              {m.byLoc.length > 0 && <span style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>{m.byLoc.map((l) => (
                <span key={l.loc} className="nx-tag" style={{ height: "auto", whiteSpace: "normal" }}>{labelFor(l.loc, registry)} {l.qty}<span className="nx-l3" style={{ fontWeight: 400 }}>&nbsp;{l.sizes.map((s) => `${formatSize(decodeSizeKey(s.sizeKey))}×${s.qty}`).join(" ")}</span></span>))}</span>}
            </span>
            <span className="nx-t-c1" style={{ textAlign: "right", flex: "none", alignSelf: "center" }}>
              {on ? <b className="nx-amber">KEEP</b> : <span className="nx-l2">merge away</span>}
              {m.id === g.survivorId && !on && <span className="nx-l3" style={{ display: "block" }}>recommended</span>}
            </span>
          </div>
        );
      })}
      <div style={{ padding: "10px var(--m-side) 12px" }}>
        <Button kind="tint" data-act="open-merge" disabled={!E.canRetire} onClick={() => E.openMerge(g)}>
          {E.canRetire ? `Open Merge — Keep "${keepName}"` : "Merging needs a stock admin"}
        </Button>
      </div>
    </Group>
  );
}
