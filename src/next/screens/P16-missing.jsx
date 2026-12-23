// ─── P16-missing: Missing Products and Send to Shops (S145-REDESIGN) ─────────
// Drawing only. Everything this screen reads, works out and writes is today's own code, lifted word for word:
//   MissingProductsScreen.engine.jsx  the reads, the rows, the frozen order, the choices, Solve (with its solve
//                                     claim), Hide, the division mark, Not Listed, every Undo, the toast's clock;
//   MissingRow.engine.jsx              the two-tap division button of a card;
//   HiddenProducts.engine.jsx          the hidden list, its filter and sort, Unhide;
//   AutoSolveHistory.engine.jsx        the solve history and its Undo.
// The host (hosts/P16-missing.jsx) runs them; this file only draws what they return and calls their handlers.
// The few lines of old DRAWING that carry a guard (which tap goes through) are written as they are in the old file,
// with the file and line beside them.
import React from "react";
import { Button, Cover, Group, IconButton, Menu, Page, Row, Search, Segmented, SkeletonRows, State, Warn } from "../kit";
import { useNav } from "../nav";
import { Photos, ProductPic } from "./shared";
import { useMissing } from "../hosts/P16-missing.jsx";
import { NOT_TESTED, writesOn } from "../packages/P16-missing.js";
import { KINDS, NO_PICK, PAGE } from "../../components/stock/MissingProductsScreen.engine.jsx";
import { useMissingRowEngine } from "../../components/stock/MissingRow.engine.jsx";
import { fmtAt, useHiddenProductsEngine } from "../../components/stock/HiddenProducts.engine.jsx";
import { useAutoSolveHistoryEngine, when } from "../../components/stock/AutoSolveHistory.engine.jsx";
import { HIDE_REASONS, reasonLabel } from "../../components/stock/hiddenProductsCore";
import { actionFor } from "../../components/stock/NotListed";
import { sectionName } from "../../utils/networkRegistry";
import { formatSize } from "../../utils/sizeLabel";

const ROW_H = 132;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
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
  return {
    E, row, product, busy, selected, divisionLabel, onHide, onUndo,
    pick: (id) => { if (E.armed) E.disarm(); if (!busy) B.onPick(row, id); },                       // MissingRow.jsx 233
    solve: () => { if (E.armed) E.disarm(); if (E.ready) B.onSolve(row); },                          // MissingRow.jsx 243
    hide: () => { if (E.armed) E.disarm(); if (!busy) onHide(row); },                                // MissingRow.jsx 205
    undo: () => { if (!d.undoBusy) onUndo(row); },                                                   // MissingRow.jsx 262
  };
}

const stockLine = (row) => (row.restock ? <span className="nx-amber">{row.restockText || "Restock"}</span> : `${row.sourceName} ${row.stock}`);

function Card({ B, d, nav }) {
  const C = useCard(B, d), { E, row } = C;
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
          {C.onHide && <button type="button" className="nx-cap nx-cap--grey" data-act="hide" disabled={!writesOn("hide")} onClick={C.hide} style={{ minWidth: 0, padding: "0 10px" }}>Hide</button>}
          {C.divisionLabel && (
            <button type="button" className={E.armed ? "nx-cap" : "nx-cap nx-cap--grey"} data-act="division" data-armed={E.armed || undefined} disabled={!writesOn("division")}
              aria-label={E.armed ? `Tap again to move to ${C.divisionLabel}` : `Belongs to ${C.divisionLabel} only`} onClick={E.tapDivision} style={{ minWidth: 0, padding: "0 10px" }}>{C.divisionLabel}</button>
          )}
        </span>
      )}
      <span className="nx-live" style={{ display: "flex", gap: 8, alignItems: "center", width: "100%", height: 44 }}>
        {settled ? (
          <>
            <span className="nx-t-sub nx-l2 nx-clip" data-done-label style={{ flex: 1 }}>{d.undoBusy ? "Undoing…" : d.label}</span>
            {C.onUndo && <button type="button" className="nx-cap nx-cap--tint" data-act="card-undo" disabled={d.undoBusy || !writesOn("undo")} onClick={C.undo}>Undo</button>}
          </>
        ) : d.state === "off" ? (
          <span className="nx-t-sub nx-l3" style={{ flex: 1 }}>Off the list</span>
        ) : B.canAct ? (
          <>
            {(chips || row.dests).map((x) => (x.off
              ? <button key={x.id} type="button" className="nx-cap nx-cap--grey" data-dest-off={x.id} disabled aria-label={`${x.name} (not offered now)`} style={{ flex: "1 1 0", minWidth: 0, padding: "0 8px", opacity: 0.35, overflow: "hidden", textOverflow: "ellipsis" }}>{x.name}</button>
              : <button key={x.id} type="button" className={C.selected.includes(x.id) ? "nx-cap nx-cap--tint" : "nx-cap nx-cap--grey"} data-dest={x.id} aria-pressed={C.selected.includes(x.id)} onClick={() => C.pick(x.id)}
                style={{ flex: "1 1 0", minWidth: 0, padding: "0 8px", overflow: "hidden", textOverflow: "ellipsis" }}>{x.name}</button>))}
            <button type="button" className={E.ready ? "nx-cap" : "nx-cap nx-cap--grey"} data-act="solve" aria-disabled={!E.ready} aria-busy={C.busy || undefined}
              disabled={!writesOn("solve")} onClick={C.solve} style={{ opacity: E.ready || C.busy ? 1 : 0.5 }}>Solve</button>
          </>
        ) : null}
      </span>
    </div>
  );
}

// ── Missing Products ──
export function Missing() {
  const B = useMissing(), nav = useNav();
  if (!B) return <Loading />;
  const { divisions, network, section, view } = B;
  const toList = () => B.setView("list");
  const trail = (
    <>
      <IconButton icon="reload" label="Refresh the list" data-act="refresh" onClick={() => B.act.current.refresh()} />
      <IconButton icon="clock" label="History" data-act="history" onClick={() => B.setView(view === "history" ? "list" : "history")} />
      <Menu label="More" items={[{ text: `Hidden (${B.hiddenCount})`, icon: "box", onClick: () => B.setView("hidden") }]} />
    </>
  );
  const under = divisions.length ? (
    <div ref={B.stickyRef} style={{ position: "relative", display: "grid", gap: 10 }}>
      {divisions.length > 1 && (
        <Segmented label="Division" value={section} onChange={(sec) => { B.setPick(sec); B.setView("list"); }}
          options={divisions.map((sec) => { const n = B.countOf(sec); return [sec, sectionName(network, sec), n == null ? undefined : n]; })} />
      )}
      <Segmented label="Kind" value={B.kind} onChange={(k) => { B.setKind(k); B.setView("list"); }} options={KINDS.map(([k, name]) => [k, name])} />
      <Search value={B.query} onChange={B.setQuery} placeholder="Search" inputRef={B.searchRef} />
      {B.barShown && (
        <button type="button" className="nx-cap" data-act="show-new" data-new-count={B.queuedN} onClick={() => B.act.current.barTap()}
          style={{ position: "absolute", top: "calc(100% + 14px)", left: "50%", transform: "translateX(-50%)" }}>
          {B.queuedN > 0 ? `${B.queuedN} new, tap to show` : "List changed, tap to update"}
        </button>
      )}
    </div>
  ) : null;
  const anyWrites = ["solve", "division", "hide"].some((j) => !writesOn(j));
  let body;
  if (!divisions.length) body = <State icon="question" title="No Division" text="No division is open to this account." />;
  else if (B.requestsError) body = <State icon="warning" title="Couldn't Read the Refill Queue" text="Nothing is listed while the queue cannot be read." action={{ text: "Retry", onClick: () => window.location.reload() }} />;
  else if (!B.sliced.complete[B.active]) body = <SkeletonRows n={6} photo={60} />;
  else if (!B.display.length) body = <State icon="check" title="Nothing to Send" />;
  else if (!B.shown.length) body = <State icon="search" title="Nothing Found" action={B.otherFound > 0 ? { text: `${B.otherFound} under ${B.otherKindName}`, onClick: () => B.setKind(B.otherKind) } : undefined} />;
  else body = (
    <div data-list={B.active} style={{ overflowAnchor: "none" }}>
      {B.shown.slice(0, B.limit).map((d) => <Card key={d.key} B={B} d={d} nav={nav} />)}
    </div>
  );
  return (
    <Page title="Missing Products" trail={trail} under={under} stick={1}>
      {anyWrites && divisions.length > 0 && <div className="nx-note nx-t-fn"><Warn text={`${NOT_TESTED}. Solve, Hide and the division mark are switched off until their same-writes test and review pass.`} /></div>}
      {body}
      {view === "list" && section != null && B.sliced.complete[B.active] && B.shown.length > B.limit && (
        <Group><button type="button" className="nx-row nx-row--button" ref={B.more} data-act="show-more" onClick={() => B.setShownN((m) => ({ ...m, [B.active]: B.limit + PAGE }))}><span className="nx-row__t"><span>More</span></span></button></Group>
      )}
      {B.notListed && B.shown.length <= B.limit && !(B.terms.length && !B.notListed.length) && (
        <Group><Row title="Not Listed" count={B.notListed.length || "0"} chevron data-act="not-listed" onClick={() => B.setView("notlisted")} /></Group>
      )}
      <Cover open={view === "hidden"} onClose={toList} title={`Hidden (${B.hiddenCount})`}>{view === "hidden" && <Hidden B={B} />}</Cover>
      <Cover open={view === "history"} onClose={toList} title="History">{view === "history" && <History />}</Cover>
      <Cover open={view === "notlisted"} onClose={toList} title={`Not Listed${section != null ? ` · ${sectionName(network, section)}` : ""}${B.notListed ? ` (${B.notListed.length})` : ""}`}>
        {view === "notlisted" && <NotListedList B={B} />}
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
  const C = useCard(B, d), { E, row } = C;
  const live = d.state === "live", settled = !!d.label;
  const unit = row.kind === "sneakers" ? "pair" : "unit";
  const footer = (
    <div className="nx-foot">
      {settled ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className="nx-t-h" style={{ flex: 1 }} data-done-label>{d.undoBusy ? "Undoing…" : d.label}</span>
          {C.onUndo && <Button kind="tint" disabled={d.undoBusy || !writesOn("undo")} onClick={C.undo} data-act="card-undo">Undo</Button>}
        </div>
      ) : d.state === "off" ? <span className="nx-t-sub nx-l2">Off the list</span> : B.canAct ? (
        <>
          {!writesOn("solve") && <div className="nx-t-fn nx-yellow">{NOT_TESTED}</div>}
          <Button busy={C.busy} disabled={!E.ready || !writesOn("solve")} onClick={C.solve} data-act="solve">
            {C.selected.length ? `Solve to ${C.selected.map(B.label).join(" + ")}` : "Choose Where"}
          </Button>
        </>
      ) : null}
    </div>
  );
  return (
    <Page title="Send to Shops" large={false} footer={footer}>
      <button type="button" className="nx-hero" aria-label="Look at the photo" onClick={() => B.onPhoto(E.live)} style={{ display: "grid", placeItems: "center" }}><ProductPic product={E.live} size={240} /></button>
      <div style={{ padding: "12px var(--m-side) 4px" }}>
        <div className="nx-t-t2">{String(row.name).replace(/\u00a0/g, " ")}</div>
        <div className="nx-t-sub nx-l2">{E.armed ? <span className="nx-amber">Tap again to move to {C.divisionLabel}</span> : stockLine(row)}</div>
      </div>
      {live && B.canAct && (
        <Group header="Send To" footer={row.kind === "clothing" ? "One shop per product." : undefined}>
          {row.dests.map((x) => (
            <Row key={x.id} title={x.name} sub={`${plural(x.units, unit)} · ${x.sizes.map((s) => formatSize(s)).join(", ")}`} check={C.selected.includes(x.id)}
              onClick={() => C.pick(x.id)} data-dest={x.id} aria-pressed={C.selected.includes(x.id)} />
          ))}
        </Group>
      )}
      {row.twin && (
        <Group footer="Another record has this name.">
          <Row icon="copy" title="Look at the Other Record" chevron onClick={() => B.onPhoto(B.byId.get(row.twin) || { id: row.twin })} data-same-name={row.twin} />
        </Group>
      )}
      {!settled && live && (C.onHide || C.divisionLabel) && (
        <Group footer={!writesOn("division") || !writesOn("hide") ? <Warn text={`${NOT_TESTED}.`} /> : undefined}>
          {C.onHide && <Row title="Hide Until Received Again" button disabled={!writesOn("hide")} onClick={C.hide} data-act="hide" />}
          {C.divisionLabel && <Row title={E.armed ? `Tap Again to Move to ${C.divisionLabel}` : `Belongs to ${C.divisionLabel} Only`} button disabled={!writesOn("division")} onClick={E.tapDivision} data-act="division" data-armed={E.armed || undefined} />}
        </Group>
      )}
      <Photos photos={B.lightbox ? [B.lightbox] : null} onClose={() => B.setLightbox(null)} />
    </Page>
  );
}

// ── Hidden (HiddenProducts.jsx, lifted) ──
function Hidden({ B }) {
  const H = useHiddenProductsEngine({ products: B.products, cards: B.hiddenCards, hiddenMap: B.hiddenMap });
  const filters = [["all", "All"], ...HIDE_REASONS.map((r) => [r.key, r.label]), ["none", "No reason"]];
  const banner = !H.canAct && <div className="nx-note nx-t-fn"><Warn text="You need a stock role to unhide. Viewing only." /></div>;
  if (!H.rows.length) return <>{banner}<State icon="check" title="Nothing Hidden" text="Every stranded product is showing in the main list." /></>;
  return (
    <>
      {banner}
      <Group>
        <Row title="Show" value={filters.find(([k]) => k === H.reasonFilter)?.[1]} right={<Menu label="Reason" icon="sliders" items={filters.map(([k, label]) => ({ text: label, icon: H.reasonFilter === k ? "check" : undefined, onClick: () => H.setReasonFilter(k) }))} />} />
        <Row title={H.sort === "newest" ? "Newest First" : "Oldest First"} button onClick={() => H.setSort(H.sort === "newest" ? "oldest" : "newest")} data-act="sort" />
      </Group>
      {H.shown.map((r) => {
        const p = H.byId.get(r.pid);
        return (
          <div key={r.pid} className="nx-item" data-hidden-row={r.pid} style={{ "--nx-ph": "56px" }}>
            <ProductPic product={p || { id: r.pid, photoUrl: r.card?.photo }} size={56} />
            <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}>
              <span className="nx-clip2">{r.card?.name || p?.name || r.pid}</span>
              <span className="nx-t-fn">{r.resolved ? <span className="nx-green">No longer missing</span> : <span className="nx-amber">Still missing · {r.card.units} units at source</span>}</span>
              <span className="nx-t-fn nx-l2 nx-clip">{reasonLabel(r.reason)} · hidden {fmtAt(r.at)}</span>
              {H.errPid[r.pid] && <span className="nx-t-fn nx-red">{H.errPid[r.pid]}</span>}
            </span>
            {H.canAct && <button type="button" className="nx-cap nx-cap--tint" data-act="unhide" disabled={H.busyPid === r.pid || !writesOn("unhide")} onClick={() => H.unhide(r.pid)}>{H.busyPid === r.pid ? "…" : "Unhide"}</button>}
          </div>
        );
      })}
      {!H.shown.length && <State icon="search" title="No Match" text="Nothing hidden matches this filter." />}
      {H.canAct && !writesOn("unhide") && <div className="nx-note nx-t-fn"><Warn text={`${NOT_TESTED}. Unhide is switched off until its same-writes test and review pass.`} /></div>}
    </>
  );
}

// ── History (AutoSolveHistory.jsx, lifted; today's screen gives it no canUndo, so the default, true) ──
function History() {
  const canUndo = true;
  const H = useAutoSolveHistoryEngine({ canUndo });
  if (!H.rows.length) return H.log.settled ? <State icon="clock" title="Nothing Solved Yet" /> : <SkeletonRows n={5} photo={44} />;
  return (
    <div data-history>
      {H.rows.map((u) => {
        const auto = u.kind === "autosolve";
        const undone = u.status === "undone" || H.ui[u.key]?.done;
        return (
          <div key={u.key} className="nx-item" data-history-row={u.key} style={{ "--nx-ph": "44px", minHeight: 72, opacity: undone ? 0.55 : 1 }}>
            <ProductPic product={{ id: u.pid, photoUrl: u.photo }} size={44} />
            <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}>
              <span className="nx-clip">{auto ? "Auto-solved: " : u.kind === "concrete" ? "Concrete: " : "Solved: "}{u.name}</span>
              <span className="nx-t-fn nx-l2">{auto ? u.msg || u.reason : u.msg || ""}</span>
              <span className="nx-t-c1 nx-l3">{[u.byName, when(u.at)].filter(Boolean).join(" · ")}{undone ? " · Undone" : ""}</span>
              {H.ui[u.key]?.err ? <span className="nx-t-fn nx-red">{H.ui[u.key].err}</span> : null}
            </span>
            {auto && !undone && canUndo ? (
              <button type="button" className="nx-cap nx-cap--tint" data-undo={u.key} disabled={!!H.ui[u.key]?.busy || !writesOn("history")} onClick={() => H.onUndo(u)}>{H.ui[u.key]?.busy ? "…" : "Undo"}</button>
            ) : null}
          </div>
        );
      })}
      {H.log.hasMore ? <Group><Row title="Show Older" button onClick={H.log.loadMore} data-act="older" /></Group> : null}
      {!writesOn("history") && <div className="nx-note nx-t-fn"><Warn text={`${NOT_TESTED}. Undo is switched off until its same-writes test and review pass.`} /></div>}
    </div>
  );
}

// ── Not Listed (NotListed.jsx's rows, drawn again) ──
function NotListedList({ B }) {
  const rows = B.notListed;
  const search = <div className="nx-under"><Search value={B.query} onChange={B.setQuery} placeholder="Search" /></div>;
  if (B.requestsError) return <State icon="warning" title="Couldn't Read the Refill Queue" />;
  if (!rows) return <>{search}<SkeletonRows n={6} photo={44} /></>;
  if (!rows.length) return <>{search}<State icon={B.terms.length ? "search" : "check"} title={B.terms.length ? "Nothing Found" : "All Listed"} text={B.terms.length ? undefined : "Every product Central holds for this division is on the list."} /></>;
  return (
    <>
      {search}
      <div data-not-listed>
        {rows.slice(0, B.nlLimit).map((r) => {
          const act = actionFor(r.reason), allowed = act && B.nlCan[act], job = act && ACTION_JOB[act];
          const busy = !!B.nlBusy[r.pid];
          return (
            <div key={r.pid} className="nx-item" data-not-listed-row={r.pid} data-reason={r.reason} style={{ "--nx-ph": "44px", minHeight: 68 }}>
              <ProductPic product={B.byId.get(r.pid) || { id: r.pid, photoUrl: r.photo }} size={44} />
              <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}>
                <span className="nx-clip">{r.name}</span>
                <span className="nx-t-fn nx-l2 nx-clip">
                  <span className="nx-num" data-central-free={r.centralFree ?? r.centralUnits}>Central {r.centralFree ?? r.centralUnits} free{r.centralOwed > 0 ? ` · ${r.centralOwed} promised` : ""}</span>
                  {" · "}<span className={r.group === "chosen" ? undefined : "nx-amber"}>{r.text}</span>
                </span>
              </span>
              {allowed && (
                <button type="button" className="nx-cap nx-cap--tint" data-act={`not-listed-${act}`} disabled={busy || (job && !writesOn(job))} onClick={() => B.onNotListed(act, r)}>{busy ? "…" : ACTION_LABEL[act]}</button>
              )}
            </div>
          );
        })}
        {rows.length > B.nlLimit && <Group><Row title="More" button onClick={() => B.setNlLimit((n) => n + 200)} data-act="not-listed-more" /></Group>}
        {(!writesOn("unhide") || !writesOn("unmark")) && <div className="nx-note nx-t-fn"><Warn text={`${NOT_TESTED}. Unhide and Unmark are switched off until their same-writes test and review pass.`} /></div>}
      </div>
    </>
  );
}
