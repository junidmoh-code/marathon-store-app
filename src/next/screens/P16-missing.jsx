// ─── P16-missing: Missing Products and Send to Shops (S145-REDESIGN) ─────────
// Drawing only. Everything this screen reads, works out and writes is today's own code, lifted word for word:
//   hosts/P16-missing-engine.jsx      the reads, the rows, the frozen order, the choices, Solve (with its solve
//                                     claim), Hide, the division mark, Not Listed, every Undo, the toast's clock;
//   MissingRow.engine.jsx              the two-tap division button of a card;
//   HiddenProducts.engine.jsx          the hidden list, its filter and sort, Unhide;
//   AutoSolveHistory.engine.jsx        the solve history and its Undo.
// The host (hosts/P16-missing.jsx) runs them; this file only draws what they return and calls their handlers.
// The few lines of old DRAWING that carry a guard (which tap goes through) are written as they are in the old file,
// with the file and line beside them.
import React, { useEffect, useRef, useState } from "react";
import { Button, Cover, Group, Icon, IconButton, Page, Row, Search, Segmented, SkeletonRows, State, Warn } from "../kit";
import { useNav } from "../nav";
import { useLeave } from "./lead-exits";
import { Photos, ProductPic } from "./shared";
import { useMissing } from "../hosts/P16-missing.jsx";
import { AutoSolveHistory, HiddenProducts, NotListed } from "./P16-missing-more.jsx";
import { NOT_TESTED, mayWrite, undoJob } from "../packages/P16-missing.js";
import { KINDS, NO_PICK, PAGE } from "../hosts/P16-missing-engine.jsx";
import { useMissingRowEngine } from "../../components/stock/MissingRow.engine.jsx";
import { sectionName } from "../../utils/networkRegistry";
import { formatSize } from "../../utils/sizeLabel";
// The Hidden view's entrance, as today: the unlabelled press-and-hold spot (HiddenProducts.jsx HoldSpot, C080). It draws
// nothing, so a customer over the counter sees no "Hidden" button; a 600 ms hold opens it, a scroll cancels it.
import { HoldSpot } from "../../components/stock/HiddenProducts";

const ROW_H = 132;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// While a card's writes are off (the one switch), it offers today's app instead, so Missing Products stays usable.
const cardOn = () => ["solve", "hide"].every((k) => mayWrite(k));

// The words on the Not Listed buttons (NotListed.jsx ACTION_LABEL).
const ACTION_LABEL = { unhide: "Unhide", unmark: "Unmark", policy: "Engine Policy" };
const ACTION_JOB = { unhide: "unhide", unmark: "unmark", policy: null };

function Loading({ title = "Missing Products" }) {
  return <Page title={title}><SkeletonRows n={6} photo={60} /></Page>;
}

// ── One card's buttons, with today's guards (MissingRow.jsx, the old drawing's onClick handlers) ──
function useCard(B, d) {
  const row = d.row, live = d.state === "live";
  const product = B.byId.get(row.pid);
  const E = useMissingRowEngine({
    row, product, twinProduct: row.twin ? B.byId.get(row.twin) : null,
    selected: live ? B.chosen(row) : NO_PICK, busy: !!B.busy[d.key], canAct: B.canAct, onPick: B.onPick, onSolve: B.onSolve,
    divisionLabel: B.divisionLabelFor(row), onDivision: B.onDivision, onPhoto: B.onPhoto, onHide: B.canAct && row.restock ? B.onHide : null,
    settled: d.label, onUndo: d.undo ? B.onCardUndo : null, undoBusy: d.undoBusy,
  });
  const busy = !!B.busy[d.key], selected = live ? B.chosen(row) : NO_PICK, divisionLabel = B.divisionLabelFor(row);
  const onHide = B.canAct && row.restock ? B.onHide : null, onUndo = d.undo ? B.onCardUndo : null;
  // The old drawing's four tap handlers sit inline in its JSX, where the lifter cannot reach them. They are kept
  // here in the very same characters, under the same names (armed, disarm, ready, busy, onPick, onSolve, onHide,
  // onUndo, undoBusy, row, d); hosts/P16-missing-engine.copy.test.js finds each one unchanged in MissingRow.jsx, at
  // its line. Solve, Hide and Undo are behind the one switch with their own keys (pick writes nothing: no key), on the
  // button and inside the handler; while off, the card offers "Open in the Current App".
  const { armed, disarm, ready } = E, onPick = B.onPick, onSolve = B.onSolve, undoBusy = d.undoBusy;
  const old = {
    // copy of src/components/stock/MissingRow.jsx line 195 (the Hide button's onClick)
    hide: () => { if (armed) disarm(); if (!busy) onHide(row); },
    // copy of src/components/stock/MissingRow.jsx line 221 (a shop chip's onClick; d is that chip)
    pick: (d) => () => { if (armed) disarm(); if (!busy) onPick?.(row, d.id); },
    // copy of src/components/stock/MissingRow.jsx line 229 (the Solve button's onClick)
    solve: () => { if (armed) disarm(); if (ready) onSolve?.(row); },
    // copy of src/components/stock/MissingRow.jsx line 245 (the card Undo's onClick)
    undo: () => { if (!undoBusy) onUndo(row); },
  };
  return {
    E, row, product, busy, selected, divisionLabel, onHide, onUndo,
    // pick writes nothing (it only changes the choice held in memory), so it needs no key and stays on.
    pick: (x) => old.pick(x)(),
    solve: () => { if (!mayWrite("solve")) return; old.solve(); },
    hide: () => { if (!mayWrite("hide")) return; old.hide(); },
    undo: () => { if (!mayWrite(undoJob(d.label))) return; old.undo(); },
    // the division button: its first tap only arms (no write); the guard keeps the second from marking
    division: () => { if (!mayWrite("division")) return; E.tapDivision(); },
  };
}

const stockLine = (row) => (row.restock ? <span className="nx-amber">{row.restockText || "Restock"}</span> : `${row.sourceName} ${row.stock}`);

function Card({ B, d, nav }) {
  const C = useCard(B, d), { E, row } = C, { held, leave } = useLeave();
  const openCurrent = () => leave("stock.missing");   // through lead-exits: never while a cart is held
  const live = d.state === "live", settled = !!d.label;
  const chips = live ? B.chipsFor(row) : null;
  const dim = settled || d.state === "off" ? { opacity: 0.38 } : undefined;
  const open = () => nav.push("stock.missing.solve", { rowKey: d.key, title: "Missing" });
  return (
    <div className="nx-item" data-slot={d.key} data-slot-state={d.state} data-card={row.pid} data-card-kind={row.kind} data-settled={d.label || undefined}
      style={{ "--nx-ph": "60px", flexWrap: "wrap", alignItems: "flex-start", height: ROW_H, boxSizing: "border-box", rowGap: 8, alignContent: "flex-start" }}>
      <button type="button" className="nx-item__tap" aria-label={`Open ${row.name}`} onClick={open} disabled={settled} />
      <button type="button" className="nx-live" aria-label="Look at the photo" onClick={() => B.onPhoto(E.live)} style={{ padding: 0, ...dim }} disabled={settled}>
        <ProductPic product={E.live} size={60} />
      </button>
      <span className="nx-row__t" style={{ flex: 1, minWidth: 0, height: 60, ...dim }}>
        <span className="nx-clip2" data-name>{String(row.name).replace(/\u00a0/g, " ")}</span>
        <span className="nx-t-fn nx-l2 nx-clip" data-stock>{E.armed ? <span className="nx-amber">Tap again to move to {C.divisionLabel}</span> : stockLine(row)}</span>
      </span>
      {(row.twin || C.onHide || C.divisionLabel) && !settled && (
        <span className="nx-live" style={{ display: "flex", gap: 8, alignItems: "center", height: 44 }}>
          {row.twin && (
            <button type="button" data-same-name={row.twin} aria-label="Another record has this name. Look at its photo" onClick={() => B.onPhoto(B.byId.get(row.twin) || { id: row.twin })} style={{ padding: 0 }}>
              <ProductPic product={B.byId.get(row.twin) || { id: row.twin }} size={32} />
            </button>
          )}
          {C.onHide && <button type="button" className="nx-cap nx-cap--grey" data-act="hide" disabled={!mayWrite("hide")} onClick={C.hide} style={{ minWidth: 0, padding: "0 10px" }}>Hide</button>}
          {C.divisionLabel && (
            <button type="button" className={E.armed ? "nx-cap" : "nx-cap nx-cap--grey"} data-act="division" data-armed={E.armed || undefined} disabled={!mayWrite("division")}
              aria-label={E.armed ? `Tap again to move to ${C.divisionLabel}` : `Belongs to ${C.divisionLabel} only`} onClick={C.division} style={{ minWidth: 0, padding: "0 10px" }}>{C.divisionLabel}</button>
          )}
        </span>
      )}
      <span className="nx-live" style={{ display: "flex", gap: 8, alignItems: "center", width: "100%", height: 44 }}>
        {settled ? (
          <>
            <span className="nx-t-sub nx-l2 nx-clip" data-done-label style={{ flex: 1 }}>{d.undoBusy ? "Undoing…" : d.label}</span>
            {C.onUndo && <button type="button" className="nx-cap nx-cap--tint" data-act="card-undo" disabled={d.undoBusy || !mayWrite(undoJob(d.label))} onClick={C.undo}>Undo</button>}
          </>
        ) : d.state === "off" ? (
          <span className="nx-t-sub nx-l3" style={{ flex: 1 }}>Off the list</span>
        ) : B.canAct && !cardOn() ? (
          <button type="button" className="nx-cap nx-cap--grey" data-act="open-current-app" disabled={held} onClick={openCurrent}
            aria-label={`Open in the Current App (${NOT_TESTED})`} style={{ flex: 1, minWidth: 0 }}>Open in the Current App</button>
        ) : B.canAct ? (
          <>
            {(chips || row.dests).map((x) => (x.off
              ? <button key={x.id} type="button" className="nx-cap nx-cap--grey" data-dest-off={x.id} disabled aria-label={`${x.name} (not offered now)`} style={{ flex: "1 1 0", minWidth: 0, padding: "0 8px", opacity: 0.35, overflow: "hidden", textOverflow: "ellipsis" }}>{x.name}</button>
              : <button key={x.id} type="button" className={C.selected.includes(x.id) ? "nx-cap nx-cap--tint" : "nx-cap nx-cap--grey"} data-dest={x.id} aria-pressed={C.selected.includes(x.id)} onClick={() => C.pick(x)}
                style={{ flex: "1 1 0", minWidth: 0, padding: "0 8px", overflow: "hidden", textOverflow: "ellipsis" }}>{x.name}</button>))}
            <button type="button" className={E.ready ? "nx-cap" : "nx-cap nx-cap--grey"} data-act="solve" aria-disabled={!E.ready} aria-busy={C.busy || undefined}
              disabled={!mayWrite("solve")} onClick={C.solve} style={{ opacity: E.ready || C.busy ? 1 : 0.5 }}>Solve</button>
          </>
        ) : null}
      </span>
    </div>
  );
}

// ── Missing Products ──
export function Missing() {
  const B = useMissing(), nav = useNav();
  // Refresh answers the tap at once (drawing only): the button turns into a spinner, switched off, until the same
  // reload as before (act.current.refresh, no new read) has been drawn, and for at least 600 ms so the eye sees it.
  const [refreshing, setRefreshing] = useState(false);
  const refreshTimer = useRef(null);
  useEffect(() => () => clearTimeout(refreshTimer.current), []);
  const refresh = () => {
    if (refreshing || !B) return;
    setRefreshing(true);
    B.act.current.refresh();
    refreshTimer.current = setTimeout(() => setRefreshing(false), 600);
  };
  if (!B) return <Loading />;
  const { divisions, network, section, view } = B;
  const toList = () => B.setView("list");
  // Hidden's entrance, as today: hold a finger on the large title. The spot lies over the title and takes no room of its
  // own, so there is no empty strip above it (looks check 28).
  const hold = <div data-hold style={{ position: "relative", height: 0 }}><div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 52, zIndex: 1, display: "flex" }}><HoldSpot onTrigger={() => B.setView("hidden")} /></div></div>;
  const trail = (
    <>
      <button type="button" className="nx-ib" data-act="refresh" aria-label={refreshing ? "Refreshing the list" : "Refresh the list"}
        title="Refresh the list" aria-busy={refreshing || undefined} disabled={refreshing} onClick={refresh}>
        {refreshing ? <span className="nx-spin" role="status" aria-label="Refreshing" /> : <Icon name="reload" size={24} />}
      </button>
      <IconButton icon="clock" label="History" data-act="history" onClick={() => B.setView(view === "history" ? "list" : "history")} />
    </>
  );
  const under = divisions.length ? (
    <div ref={B.stickyRef} style={{ position: "relative", display: "grid", gap: 10 }}>
      {divisions.length > 1 && (
        <Segmented label="Division" value={section} onChange={(sec) => { B.setPick(sec); B.setView("list"); }}
          options={divisions.map((sec) => { const n = B.countOf(sec); return [sec, sectionName(network, sec), n == null ? undefined : n]; })} />
      )}
      <Segmented label="Kind" value={B.kind} onChange={(k) => { B.setKind(k); B.setView("list"); }} options={KINDS.map(([k, name]) => [k, name])} />
      <Search value={B.query} onChange={B.setQuery} placeholder="Search" inputRef={B.searchRef}
        onKeyDown={(e) => { if (e.key === "Escape") B.setQuery(""); else if (e.key === "Enter") e.currentTarget.blur(); }} />{/* MissingProductsScreen.jsx 1117 (original): Escape clears, Enter closes the keyboard */}
      {B.barShown && (
        <button type="button" className="nx-cap" data-act="show-new" data-new-count={B.queuedN} onClick={() => B.act.current.barTap()}
          style={{ position: "absolute", top: "calc(100% + 14px)", left: "50%", transform: "translateX(-50%)" }}>
          {B.queuedN > 0 ? `${B.queuedN} new, tap to show` : "List changed, tap to update"}
        </button>
      )}
    </div>
  ) : null;
  const anyWrites = ["solve", "division", "hide"].some((j) => !mayWrite(j));
  let body;
  if (!divisions.length) body = <State icon="question" title="No Division" text="No division is open to this account." />;
  else if (B.requestsError) body = <State icon="warning" title="Couldn't Read the Refill Queue" text="Nothing is listed while the queue cannot be read." action={{ text: "Retry", onClick: () => window.location.reload() }} />;
  else if (!B.sliced.complete[B.active]) body = <SkeletonRows n={6} photo={60} />;
  // Today says only "Nothing to send"; the line under it says why, in plain words (looks check 28).
  else if (!B.display.length) body = <State icon="check" title="Nothing to Send" text="No product at Central is missing from a shop right now." />;
  else if (!B.shown.length) body = <State icon="search" title="Nothing Found" action={B.otherFound > 0 ? { text: `${B.otherFound} under ${B.otherKindName}`, onClick: () => B.setKind(B.otherKind) } : undefined} />;
  else body = (
    <div data-list={B.active} style={{ overflowAnchor: "none" }}>
      {B.shown.slice(0, B.limit).map((d) => <Card key={d.key} B={B} d={d} nav={nav} />)}
    </div>
  );
  return (
    <Page title="Missing Products" trail={trail} under={under} stick={1} context={hold}>
      {anyWrites && divisions.length > 0 && <div className="nx-note nx-t-fn"><Warn text={`${NOT_TESTED}. Solve, Hide and the division mark are switched off until their same-writes test and review pass.`} /></div>}
      {body}
      {view === "list" && section != null && B.sliced.complete[B.active] && B.shown.length > B.limit && (
        <Group><button type="button" className="nx-row nx-row--button" ref={B.more} data-act="show-more" onClick={() => B.setShownN((m) => ({ ...m, [B.active]: B.limit + PAGE }))}><span className="nx-row__t"><span>More</span></span></button></Group>
      )}
      {B.notListed && B.shown.length <= B.limit && !(B.terms.length && !B.notListed.length) && (
        <Group><Row title="Not Listed" count={B.notListed.length || "0"} chevron data-act="not-listed" onClick={() => B.setView("notlisted")} /></Group>
      )}
      <Cover open={view === "hidden"} onClose={toList} title={`Hidden (${B.hiddenCount})`}>{view === "hidden" && <HiddenProducts B={B} />}</Cover>
      <Cover open={view === "history"} onClose={toList} title="History">{view === "history" && <AutoSolveHistory canUndo />}</Cover>
      <Cover open={view === "notlisted"} onClose={toList} title={`Not Listed${section != null ? ` · ${sectionName(network, section)}` : ""}${B.notListed ? ` (${B.notListed.length})` : ""}`}>
        {view === "notlisted" && <NotListed B={B} />}
      </Cover>
      <Photos photos={B.lightbox ? [B.lightbox] : null} onClose={() => B.setLightbox(null)} />
    </Page>
  );
}

// ── Send to Shops: one card, larger ──
export function MissingSolve({ rowKey }) {
  const B = useMissing();
  if (!B) return <Loading title="Send to Shops" />;
  const d = (B.display || []).find((x) => x.key === rowKey);
  if (!d) return <Page title="Send to Shops" large={false}><State icon="check" title="Not on the List" text="This product is no longer on the list you opened it from." /></Page>;
  return <SolveBody B={B} d={d} />;
}
function SolveBody({ B, d }) {
  const C = useCard(B, d), { E, row } = C, { held, leave } = useLeave();
  const openCurrent = () => leave("stock.missing");   // through lead-exits: never while a cart is held
  const live = d.state === "live", settled = !!d.label;
  const unit = row.kind === "sneakers" ? "pair" : "unit";
  const footer = (
    <div className="nx-foot">
      {settled ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className="nx-t-h" style={{ flex: 1 }} data-done-label>{d.undoBusy ? "Undoing…" : d.label}</span>
          {C.onUndo && <Button kind="tint" disabled={d.undoBusy || !mayWrite(undoJob(d.label))} onClick={C.undo} data-act="card-undo">Undo</Button>}
        </div>
      ) : d.state === "off" ? <span className="nx-t-sub nx-l2">Off the list</span> : B.canAct && !cardOn() ? (
        <>
          <div className="nx-t-fn nx-yellow">{NOT_TESTED}</div>
          <Button kind="tint" disabled={held} onClick={openCurrent} data-act="open-current-app">Open in the Current App</Button>
        </>
      ) : B.canAct ? (
        <>
          {!mayWrite("solve") && <div className="nx-t-fn nx-yellow">{NOT_TESTED}</div>}
          <Button busy={C.busy} disabled={!E.ready || !mayWrite("solve")} onClick={C.solve} data-act="solve">
            {C.selected.length ? `Solve to ${C.selected.map(B.label).join(" + ")}` : "Choose Where"}
          </Button>
        </>
      ) : null}
    </div>
  );
  return (
    <Page title="Send to Shops" large={false} footer={footer}>
      {/* A shorter photo, so the shops to send to are on the first screen (looks check 18). */}
      <button type="button" className="nx-hero" aria-label="Look at the photo" onClick={() => B.onPhoto(E.live)} style={{ display: "grid", placeItems: "center", height: 168 }}><ProductPic product={E.live} size={148} /></button>
      <div style={{ padding: "12px var(--m-side) 4px" }}>
        <div className="nx-t-t2">{String(row.name).replace(/\u00a0/g, " ")}</div>
        <div className="nx-t-sub nx-l2">{E.armed ? <span className="nx-amber">Tap again to move to {C.divisionLabel}</span> : stockLine(row)}</div>
      </div>
      {live && B.canAct && (
        <Group header="Send To">
          {row.dests.map((x) => (
            <Row key={x.id} title={x.name} sub={`${plural(x.units, unit)} · ${x.sizes.map((s) => formatSize(s)).join(", ")}`} check={C.selected.includes(x.id)}
              onClick={() => C.pick(x)} data-dest={x.id} aria-pressed={C.selected.includes(x.id)} />
          ))}
        </Group>
      )}
      {row.twin && (
        <Group footer="Another record has this name.">
          <Row icon="copy" title="Look at the Other Record" chevron onClick={() => B.onPhoto(B.byId.get(row.twin) || { id: row.twin })} data-same-name={row.twin} />
        </Group>
      )}
      {!settled && live && (C.onHide || C.divisionLabel) && (
        <Group footer={!mayWrite("division") || !mayWrite("hide") ? <Warn text={`${NOT_TESTED}.`} /> : undefined}>
          {C.onHide && <Row title="Hide Until Received Again" button disabled={!mayWrite("hide")} onClick={C.hide} data-act="hide" />}
          {C.divisionLabel && <Row title={E.armed ? `Tap Again to Move to ${C.divisionLabel}` : `Belongs to ${C.divisionLabel} Only`} button disabled={!mayWrite("division")} onClick={C.division} data-act="division" data-armed={E.armed || undefined} />}
        </Group>
      )}
      <Photos photos={B.lightbox ? [B.lightbox] : null} onClose={() => B.setLightbox(null)} />
    </Page>
  );
}
