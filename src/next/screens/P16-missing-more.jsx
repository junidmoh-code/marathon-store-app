// ─── P16-missing: the three side views of Missing Products (S145-REDESIGN) ───
// Hidden (HiddenProducts.jsx), History (AutoSolveHistory.jsx) and Not Listed (NotListed.jsx), drawn again.
// Drawing only. What they read, work out and write is today's own code:
//   HiddenProducts.engine.jsx       the hidden list, its reason filter and sort, Unhide (lifted word for word);
//   AutoSolveHistory.engine.jsx     the solve history, Show older and its Undo (lifted word for word);
//   MissingProductsScreen.engine.jsx  the Not Listed rows, who may do what (nlCan), their busy marks and the
//                                   one action function (act.current.notListed), reached through useMissing();
//   NotListed.engine.jsx            useNotListedRowEngine (Row, lifted): which button a reason gets, and who may.
// Each view comes two ways:
//   HiddenProducts / AutoSolveHistory / NotListed   the body alone, for a Cover inside Missing (as today's
//                                                   screen swaps its list for them);
//   MissingHidden / MissingHistory / MissingNotListed  a whole screen (stock.missing.hidden …), which, while it is
//                                                   open, puts the engine's `view` where today's screen has it
//                                                   ("hidden" / "history" / "notlisted"), and back to "list" on
//                                                   leaving, so the list underneath stops and starts as today.
// Use ONE of the two ways: a screen sets `view`, and Missing's own Covers open on that same `view`.
// Every button that writes is off with "Not tested yet" until its same-writes test and review pass: the one switch, src/next/writes.js (S145-ANSWERS answer 1).
import React, { useEffect } from "react";
import { Group, Page, Row, Search, SkeletonRows, State, Warn } from "../kit";
import { ProductPic } from "./shared";
import { useMissing } from "../hosts/P16-missing.jsx";
import { NOT_TESTED, mayWrite } from "../packages/P16-missing.js";
import { useNotListedRowEngine } from "../../components/stock/NotListed.engine.jsx";
import { fmtAt, useHiddenProductsEngine } from "../../components/stock/HiddenProducts.engine.jsx";
import { useAutoSolveHistoryEngine, when } from "../../components/stock/AutoSolveHistory.engine.jsx";
import { HIDE_REASONS, reasonLabel } from "../../components/stock/hiddenProductsCore";
import { sectionName } from "../../utils/networkRegistry";


// The words on the Not Listed buttons (NotListed.jsx line 45, ACTION_LABEL; a constant, not exported).
const ACTION_LABEL = { unhide: "Unhide", unmark: "Unmark", policy: "Engine Policy" };
// Which write-switch key a Not Listed action waits for. "policy" only opens Engine Policy: it writes nothing.
const ACTION_JOB = { unhide: "unhide", unmark: "unmark", policy: null };
// Show more on Not Listed: today's drawing adds 200 (MissingProductsScreen.jsx line 226, the onMore it passes).
const NL_STEP = 200;

const off = (text) => <div className="nx-note nx-t-fn" data-not-tested><Warn text={`${NOT_TESTED}. ${text}`} /></div>;

// ── Hidden (HiddenProducts.jsx) ──
export function HiddenProducts({ B }) {
  // The same three props today's screen gives it (MissingProductsScreen.jsx line 219).
  const H = useHiddenProductsEngine({ products: B.products, cards: B.hiddenCards, hiddenMap: B.hiddenMap });
  const filters = [["all", "All"], ...HIDE_REASONS.map((r) => [r.key, r.label]), ["none", "No reason"]];
  // The viewing-only line shows in both cases, the empty one included (HiddenProducts.jsx lines 42-47).
  const banner = !H.canAct && <div className="nx-note nx-t-fn" data-view-only><Warn text="Viewing only. You need a stock role to unhide." /></div>;
  if (!H.rows.length) return <>{banner}<State icon="check" title="Nothing Hidden" text="Every stranded product is showing in the main list." /></>;
  const unhideOn = mayWrite("unhide");
  return (
    <div data-hidden>
      {banner}
      {/* The reason filter, one tap as today (HiddenProducts.jsx chip row): a wrapping row of capsules. */}
      <div role="group" aria-label="Reason" data-act="reason" style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "4px var(--m-side) 12px" }}>
        {filters.map(([k, label]) => (
          <button key={k} type="button" className={H.reasonFilter === k ? "nx-cap nx-cap--tint" : "nx-cap nx-cap--grey"} aria-pressed={H.reasonFilter === k}
            data-reason={k} onClick={() => H.setReasonFilter(k)} style={{ minWidth: 0 }}>{label}</button>
        ))}
      </div>
      <Group>
        <Row title="Order" value={H.sort === "newest" ? "Newest First" : "Oldest First"} button data-act="sort" onClick={() => H.setSort(H.sort === "newest" ? "oldest" : "newest")} />
      </Group>
      {H.shown.map((r) => {
        const p = H.byId.get(r.pid);
        const busy = H.busyPid === r.pid;
        return (
          <div key={r.pid} className="nx-item" data-hidden-row={r.pid} data-resolved={r.resolved || undefined} style={{ "--nx-ph": "56px", minHeight: 80 }}>
            <ProductPic product={{ ...(p || { id: r.pid }), photoUrl: r.card?.photo || p?.photoUrl }} size={56} />
            <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}>
              <span className="nx-clip2">{r.card?.name || p?.name || r.pid}</span>
              <span className="nx-t-fn">{r.resolved ? <span className="nx-green">No Longer Missing</span> : <span className="nx-amber">Still Missing · {r.card.units} units at source</span>}</span>
              <span className="nx-t-fn nx-l2 nx-clip">{reasonLabel(r.reason)} · hidden {fmtAt(r.at)}</span>
              {H.errPid[r.pid] && <span className="nx-t-fn nx-red" role="alert">{H.errPid[r.pid]}</span>}
            </span>
            {H.canAct && (
              <button type="button" className="nx-cap nx-cap--tint" data-act="unhide" aria-busy={busy || undefined}
                disabled={busy || !unhideOn} onClick={() => { if (!mayWrite("unhide")) return; H.unhide(r.pid); }}>{busy ? "…" : "Unhide"}</button>
            )}
          </div>
        );
      })}
      {!H.shown.length && <State icon="search" title="No Match" text="Nothing hidden matches this filter." />}
      {H.canAct && !unhideOn && off("Unhide is switched off until its same-writes test and review pass.")}
    </div>
  );
}

// ── History (AutoSolveHistory.jsx). Today's screen draws <AutoSolveHistory /> (line 220): canUndo is its default, true. ──
export function AutoSolveHistory({ canUndo = true }) {
  const H = useAutoSolveHistoryEngine({ canUndo });
  if (!H.rows.length) return H.log.settled ? <State icon="clock" title="Nothing Solved Yet" /> : <SkeletonRows n={5} photo={44} />;
  const undoOn = mayWrite("historyUndo");
  let anyUndo = false;
  return (
    <div data-history>
      {H.rows.map((u) => {
        const auto = u.kind === "autosolve";
        const undone = u.status === "undone" || H.ui[u.key]?.done;
        const busy = !!H.ui[u.key]?.busy;
        const canRow = auto && !undone && canUndo;
        if (canRow) anyUndo = true;
        return (
          <div key={u.key} className="nx-item" data-history-row={u.key} data-kind={u.kind} style={{ "--nx-ph": "44px", minHeight: 72, opacity: undone ? 0.55 : 1 }}>
            <ProductPic product={{ id: u.pid, photoUrl: u.photo }} size={44} />
            <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}>
              <span className="nx-clip">{auto ? "Auto-solved: " : u.kind === "concrete" ? "Concrete: " : "Solved: "}{u.name}</span>
              <span className="nx-t-fn nx-l2">{auto ? u.msg || u.reason : u.msg || ""}</span>
              <span className="nx-t-c1 nx-l3">{[u.byName, when(u.at)].filter(Boolean).join(" · ")}{undone ? " · Undone" : ""}</span>
              {H.ui[u.key]?.err ? <span className="nx-t-fn nx-red" role="alert">{H.ui[u.key].err}</span> : null}
            </span>
            {canRow ? (
              <button type="button" className="nx-cap nx-cap--tint" data-undo={u.key} aria-busy={busy || undefined}
                disabled={busy || !undoOn} onClick={() => { if (!mayWrite("historyUndo")) return; H.onUndo(u); }}>{busy ? "…" : "Undo"}</button>
            ) : null}
          </div>
        );
      })}
      {H.log.hasMore ? <Group><Row title="Show Older" button onClick={H.log.loadMore} data-act="older" /></Group> : null}
      {anyUndo && !undoOn && off("Undo is switched off until its same-writes test and review pass.")}
    </div>
  );
}

// ── Not Listed (NotListed.jsx's list and rows, drawn again; today drawn only with a division open, line 222) ──
export function NotListed({ B }) {
  const rows = B.notListed, searching = B.terms.length > 0;
  // Today's header keeps the search open on this view (MissingProductsScreen.jsx line 184: hidden only on "hidden").
  const search = <div className="nx-under"><Search value={B.query} onChange={B.setQuery} placeholder="Search" inputRef={B.searchRef} /></div>;
  if (B.section == null) return null;
  if (B.requestsError) return <State icon="warning" title="Couldn't Read the Refill Queue" />;
  if (!rows) return <>{search}<SkeletonRows n={6} photo={44} /></>;
  if (!rows.length) {
    return <>{search}<State icon={searching ? "search" : "check"} title={searching ? "Nothing Found" : "All Listed"} text={searching ? undefined : "Every product Central holds for this division is on the list."} /></>;
  }
  let offShown = false;
  const list = rows.slice(0, B.nlLimit).map((r) => {
    // NotListed.jsx Row, lifted (NotListed.engine.jsx useNotListedRowEngine): which action, and whether this viewer
    // may do it. It holds no React hook (two plain lines), so it is safe to call per row.
    const { act, allowed } = useNotListedRowEngine({ row: r, can: B.nlCan });
    const job = act && ACTION_JOB[act];
    const busy = !!B.nlBusy[r.pid];
    const untested = !!job && !mayWrite(job);
    if (allowed && untested) offShown = true;
    const p = B.byId.get(r.pid);
    return (
      <div key={r.pid} className="nx-item" data-not-listed-row={r.pid} data-reason={r.reason} style={{ "--nx-ph": "44px", minHeight: 68 }}>
        <ProductPic product={{ ...(p || { id: r.pid }), photoUrl: p?.photoUrl || r.photo }} size={44} />
        <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}>
          <span className="nx-clip">{r.name}</span>
          <span className="nx-t-fn nx-l2 nx-clip">
            <span className="nx-num" data-central-free={r.centralFree ?? r.centralUnits}>Central {r.centralFree ?? r.centralUnits} free{r.centralOwed > 0 ? ` · ${r.centralOwed} promised` : ""}</span>
            {" · "}<span data-reason-text className={r.group === "chosen" ? undefined : "nx-amber"}>{r.text}</span>
          </span>
        </span>
        {allowed && (
          <button type="button" className="nx-cap nx-cap--tint" data-act={`not-listed-${act}`} aria-label={ACTION_LABEL[act]} aria-busy={busy || undefined}
            disabled={busy || untested} onClick={() => { if (job && !mayWrite(job)) return; B.onNotListed(act, r); }}>{busy ? "…" : ACTION_LABEL[act]}</button>
        )}
      </div>
    );
  });
  return (
    <>
      {search}
      <div data-not-listed>
        {list}
        {rows.length > B.nlLimit && <Group><Row title="More" button onClick={() => B.setNlLimit((n) => n + NL_STEP)} data-act="not-listed-more" /></Group>}
        {offShown && off("Unhide and Unmark are switched off until their same-writes test and review pass.")}
      </div>
    </>
  );
}

// ── The same three as whole screens ──
// While open, the engine's `view` is what today's screen has for this view; leaving puts "list" back
// (today: ← Back on a side view is setView("list"), MissingProductsScreen.jsx line 140).
function useView(B, v) {
  const setView = B?.setView;
  useEffect(() => {
    if (!setView) return undefined;
    setView(v);
    return () => setView("list");
  }, [setView, v]);
}
const titleNotListed = (B) => `Not Listed${B.section != null ? ` · ${sectionName(B.network, B.section)}` : ""}${B.notListed ? ` (${B.notListed.length})` : ""}`;

export function MissingHidden() {
  const B = useMissing();
  useView(B, "hidden");
  if (!B) return <Page title="Hidden" large={false}><SkeletonRows n={6} photo={56} /></Page>;
  return <Page title={`Hidden (${B.hiddenCount})`} large={false}><HiddenProducts B={B} /></Page>;
}
export function MissingHistory() {
  const B = useMissing();
  useView(B, "history");
  return <Page title="History" large={false}>{B ? <AutoSolveHistory /> : <SkeletonRows n={5} photo={44} />}</Page>;
}
export function MissingNotListed() {
  const B = useMissing();
  useView(B, "notlisted");
  if (!B) return <Page title="Not Listed" large={false}><SkeletonRows n={6} photo={44} /></Page>;
  return <Page title={titleNotListed(B)} large={false}><NotListed B={B} /></Page>;
}
