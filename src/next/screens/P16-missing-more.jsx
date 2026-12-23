// ─── P16-missing: the three side views of Missing Products (S145-REDESIGN) ───
// Hidden (HiddenProducts.jsx), History (AutoSolveHistory.jsx) and Not Listed (NotListed.jsx), drawn again.
// Drawing only. What they read, work out and write is today's own code:
//   HiddenProducts.engine.jsx       the hidden list, its reason filter and sort, Unhide (lifted word for word);
//   AutoSolveHistory.engine.jsx     the solve history, Show older and its Undo (lifted word for word);
//   hosts/P16-missing-engine.jsx      the Not Listed rows, who may do what (nlCan), their busy marks and the
//                                   one action function (act.current.notListed), reached through useMissing();
//   NotListed.engine.jsx            useNotListedRowEngine (Row, lifted): which button a reason gets, and who may.
// Each view comes two ways:
//   HiddenProducts / AutoSolveHistory / NotListed   the body alone, for a Cover inside Missing (as today's
//                                                   screen swaps its list for them);
// Every button that writes is off with "Not tested yet" until its same-writes test and review pass: the one switch, src/next/writes.js (S145-ANSWERS answer 1).
import React, { useLayoutEffect, useRef } from "react";
import { Group, Row, Search, SkeletonRows, State, Warn } from "../kit";
import { ProductPic } from "./shared";
import { NOT_TESTED, mayWrite } from "../packages/P16-missing.js";
import { useNotListedRowEngine } from "../../components/stock/NotListed.engine.jsx";
import { useLeave } from "./lead-exits";
import { fmtAt, useHiddenProductsEngine } from "../../components/stock/HiddenProducts.engine.jsx";
import { useAutoSolveHistoryEngine, when } from "../../components/stock/AutoSolveHistory.engine.jsx";
import { HIDE_REASONS, reasonLabel } from "../../components/stock/hiddenProductsCore";


// The words on the Not Listed buttons (NotListed.jsx line 45, ACTION_LABEL; a constant, not exported).
const ACTION_LABEL = { unhide: "Unhide", unmark: "Unmark", policy: "Engine Policy" };
// Which write-switch key a Not Listed action waits for. "policy" only opens Engine Policy: it writes nothing.
const ACTION_JOB = { unhide: "unhide", unmark: "unmark", policy: null };
// Show more on Not Listed: today's drawing adds 200 (MissingProductsScreen.jsx line 226, the onMore it passes).
const NL_STEP = 200;
// The element that scrolls a view (the Cover's sheet body, or the page).
const scrollerOf = (el) => { for (let n = el?.parentElement; n; n = n.parentElement) { const o = getComputedStyle(n).overflowY; if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight) return n; } return document.scrollingElement; };
// A reason chip drawn at its whole tap size (40 tall, at least 54 wide), so what is drawn is what answers: no
// invisible margin round a smaller pill (the press check, missing-hidden). The look of the kit's grey and tint capsules.
const chipAt = (on) => ({ height: 40, minWidth: 54, padding: "0 14px", borderRadius: 999, border: 0, font: "700 .9375rem/40px var(--m-font)",
  background: on ? "var(--m-accent-soft)" : "var(--m-f2)", color: on ? "var(--m-accent-text)" : "var(--m-l1)" });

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
          <button key={k} type="button" aria-pressed={H.reasonFilter === k}
            data-reason={k} onClick={() => H.setReasonFilter(k)} style={chipAt(H.reasonFilter === k)}>{label}</button>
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
  // SHOW OLDER KEEPS THE PLACE (drawing only; the same loadMore, no new read): the first row on screen is noted with its
  // top before the older rows come, and after they are drawn the scroller is moved by however far that row moved, so
  // the rows already there stay where they were and the older ones appear below.
  const boxRef = useRef(null), anchor = useRef(null);
  const older = () => {
    const box = boxRef.current, sc = scrollerOf(box);
    const top = sc ? sc.getBoundingClientRect().top : 0;
    const el = box && [...box.querySelectorAll("[data-history-row]")].find((r) => r.getBoundingClientRect().bottom > top);
    anchor.current = el && sc ? { key: el.getAttribute("data-history-row"), top: el.getBoundingClientRect().top, sc, at: sc.scrollTop } : null;
    H.log.loadMore();
  };
  useLayoutEffect(() => {
    const a = anchor.current;
    if (!a) return;
    anchor.current = null;
    const el = [...(boxRef.current?.querySelectorAll("[data-history-row]") || [])].find((r) => r.getAttribute("data-history-row") === a.key);
    if (!el) { a.sc.scrollTop = a.at; return; }
    const moved = el.getBoundingClientRect().top - a.top;
    if (moved) a.sc.scrollTop += moved;
  }, [H.rows.length]);
  // A failed read says so (the log store keeps its error), instead of looking like an empty history.
  if (!H.rows.length && H.log.error) return <State icon="warning" title="Couldn't Load the History" text={H.log.error} />;
  if (!H.rows.length) return H.log.settled ? <State icon="clock" title="Nothing Solved Yet" /> : <SkeletonRows n={5} photo={44} />;
  const undoOn = mayWrite("historyUndo");
  let anyUndo = false;
  return (
    <div data-history ref={boxRef}>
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
      {H.log.hasMore ? <Group><Row title="Show Older" button onClick={older} data-act="older" /></Group> : null}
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
  const page = rows.slice(0, B.nlLimit);
  // The switched-off note: shown while this viewer may Unhide or Unmark and that key is off.
  const offShown = (B.nlCan.unhide && !mayWrite("unhide")) || (B.nlCan.unmark && !mayWrite("unmark"));
  const list = page.map((r) => <NotListedRow key={r.pid} B={B} r={r} />);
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

// One Not Listed row: a component of its own, so the lifted row engine is called once per render at the top.
function NotListedRow({ B, r }) {
    // NotListed.jsx Row, lifted (NotListed.engine.jsx useNotListedRowEngine): which action, and whether this viewer may do it.
    const { act, allowed } = useNotListedRowEngine({ row: r, can: B.nlCan });
    const { held } = useLeave();   // Engine Policy may open today's app: not while a cart is held (lead-exits)
    const job = act && ACTION_JOB[act];
    const busy = !!B.nlBusy[r.pid];
    const untested = !!job && !mayWrite(job);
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
            disabled={busy || untested || (act === "policy" && held)} onClick={() => { if (job && !mayWrite(job)) return; B.onNotListed(act, r); }}>{busy ? "…" : ACTION_LABEL[act]}</button>
        )}
      </div>
  );
}
