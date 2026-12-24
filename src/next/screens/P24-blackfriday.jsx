// ─── P24 BLACK FRIDAY (products.bf): Junid's Black Friday card, in the new app (S145-REDESIGN) ──────────────
// Everything it knows and does is the old card's own engine (BlackFridayScreen.engine.jsx, run by the P24 host):
// the same lists, counts, taps, undo, queue and saved place. This file only draws it with the kit.
// BUTTONS THAT WRITE are off, each with "Not tested yet", until its same-writes job and review pass (PASSED in
// P24-blackfriday-parts.jsx). Reading, the tabs, Select and ticking, the photos and the Scheduling view work.
import React from "react";
import { createPortal } from "react-dom";
import { ActionSheet, Button, Cover, Group, IconButton, Page, Row, Segmented, Sheet, SkeletonRows, State, SwitchRow, Warn, cx } from "../kit";
import { LongList } from "../parts";
import { useNav, useScreen } from "../nav";
import { SCREENS } from "../registry";
import { useBlackFriday } from "../hosts/P24-blackfriday.jsx";
import { Act, NOT_TESTED, NotOpened, NotTestedNote, WHOLE, guard, tested, useWindowIsPage } from "./P24-blackfriday-parts.jsx";
import { BfBoxTools } from "./P24-blackfriday-box.jsx";
import { BfStageSheet } from "./P24-blackfriday-generate.jsx";
import { ApproveAll30 } from "./P24-blackfriday-approveall.jsx";
import { BfFailedLine, BfMaxPerWindow } from "./P24-blackfriday-more.jsx";
import { useBfRowEngine, useBfViewerEngine, useBfViewImgEngine, useBfZoomEngine, useBfPostNowEngine, useBfSchedulingEngine, isApprovedRow, rowsOf, makeApproveBig, makeMoveSlot, makeSaveAlbumMax } from "../../components/blackFriday/BlackFridayScreen.engine.jsx";
import { SENDING_STALE_MS, naTitle } from "../../components/blackFriday/BlackFridayScreen.jsx";
import { totalText } from "../../components/blackFriday/stockTotal";
import { receiveText } from "../../components/newArrivals/newArrivalsView";
import { LOOK_LABEL } from "../../utils/genLook";
import { serverNowMs } from "../../utils/serverTime";

// The old card's own small words (BlackFridayScreen.jsx).
const rand = (n) => `R${(Number(n) || 0).toFixed(2)}`;
const price = (p) => (Number.isInteger(Number(p)) ? `R${Number(p)}` : `R${Number(p).toFixed(2)}`);
const dayLabel = (ms) => (ms ? new Date(ms).toLocaleDateString("en-ZA", { day: "numeric", month: "short", timeZone: "Africa/Johannesburg" }) : "");
const SOURCE_BADGE = { upload: "YOURS", web: "WEB" };
// Every action that saves, posts or makes a photo, by the name it is switched on with.
const WRITES = ["approve", "reject", "reset", "repost", "use", "generate", "replace", "findOnline", "approve-all", "bulk", "undo", "postNow", "schedule"];


export default BlackFriday;
export function BlackFriday() {
  const E = useBlackFriday();
  const nav = useNav();
  useWindowIsPage(!!(E && E.d));
  useSavePlaceAfterDraw(E);
  const [barH, setBarH] = React.useState(0);   // the Select bar's height: the float stack is lifted above it
  if (E && E.off) return <NotOpened title="Black Friday" screenKey="products.bf" />;
  if (!E || !E.d) {
    return (
      <Page title="Black Friday">
        {E?.error ? <State icon="warning" title="Could not load the list" text={E.error} action={{ text: "Try Again", onClick: () => E.load({ force: true }) }} /> : <SkeletonRows n={6} photo={72} />}
      </Page>
    );
  }
  const { d, t, tab } = E;
  const styles = SCREENS["products.settings.styles"] ? () => nav.push("products.settings.styles") : null;
  return (
    <>
      <Page title="Black Friday" stick={52}
        trail={<>
          {styles && <IconButton icon="sparkle" label="House Styles" onClick={styles} data-testid="house-styles-link" />}
          <IconButton icon="returns" label="Refresh" disabled={E.busy} onClick={E.refreshAll} data-testid="refresh" />
          <button type="button" className="nx-ib" style={{ width: "auto", padding: "0 8px" }} aria-pressed={E.selectMode} data-testid="select-toggle" disabled={!tested("bf.select")} onClick={guard("bf.select", () => { E.setSelectMode(!E.selectMode); E.clearSel(); })}>{E.selectMode ? "Done" : "Select"}</button>
          {!tested("bf.select") && <span className="nx-t-fn nx-l3" data-testid="select-not-tested">{NOT_TESTED}</span>}
        </>}
        under={<>
          {E.pull > 0 && <div className="nx-t-fn nx-l2" data-testid="pull" role="status" style={{ textAlign: "center" }}>{E.pull >= 1 ? "Release to refresh" : "Pull to refresh"}</div>}
          <div className="nx-t-sub nx-l2 nx-num" data-testid="totals">To review {t.review} · Approved {t.approved}{t.posted != null ? ` · Posted ${t.posted}` : ""} · AI spend {rand(t.spentZar)}{d.cached && <span data-testid="updating"> · updating…</span>}</div>
          <Segmented label="Black Friday lists" value={tab} onChange={E.goTab}
            options={[["newArrivals", "New", E.nNew], ["review", "To review", E.nReview], ["approved", "Approved", E.nApproved], ["posted", "Posted", E.nPosted]]} />
        </>}
        footer={E.selectMode && E.selected.size > 0 ? <SelectBar E={E} onHeight={setBarH} /> : null}>
        <NotTestedNote actions={WRITES} />
        <TabTop E={E} />
        <Lists E={E} />
        {!E.tabDone && <div ref={E.moreRef} data-testid="more" className="nx-t-fn nx-l2" style={{ textAlign: "center", padding: "14px 0" }}>Loading more… ({rowsOf(d, tab).length} of {E.cn ? E.cn[tab] : "…"})</div>}
        {d.rejected.length > 0 && <Rejected E={E} />}
      </Page>
      {tested("replace") && <input ref={E.fileRef} data-testid="replace-input" type="file" accept="image/*" hidden onChange={guard("replace", (e) => E.uploadPicked(e.target.files && e.target.files[0]))} />}
      <Quick E={E} />
      {E.viewer && E.viewerRow && <Viewer key={E.viewer.pid} E={E} />}
      <FindOnline E={E} />
      <BfStageSheet req={E.lookSheet || null} />
      <Float E={E} barH={barH} />
    </>
  );
}


/**
 * THE SAVED PLACE AFTER THE ROWS ARE DRAWN (X1). Today's engine saves bf.card.ui (anchor = the first [data-row-pid] whose
 * bottom is below the top of the screen, cardState.js visibleAnchor) in its own effect when the tab, Select, the ticks,
 * Show under 13, only-these, the opened photo or Find online change (BlackFridayScreen.engine.jsx:776). In today's card
 * that effect runs after the card has drawn the change. Here the engine runs in the host (hosts/P24-blackfriday.jsx), and
 * its value reaches this screen only through the host's store after the host's own commit (engine.jsx createHost /
 * useHost): React runs the engine's effect first, so it read the rows still drawn from BEFORE the change (after a change
 * to Approved, To review's first row). Here the same save runs once more when one of those changes has been drawn,
 * two frames on (LongList has laid out its rows). Never on the first draw: that saves nothing in today's card either.
 */
export function useSavePlaceAfterDraw(E) {
  const on = !!(E && E.d && typeof E.savePlace === "function");
  const keys = on ? [E.tab, E.selectMode, E.showUnder, E.onlySel, E.selLabel, E.viewer, E.find, E.selected] : null;
  const last = React.useRef(null), save = React.useRef(null), frame = React.useRef(0);
  save.current = on ? E.savePlace : null;
  React.useEffect(() => () => { if (frame.current && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame.current); }, []);
  React.useEffect(() => {
    const was = last.current; last.current = keys;
    if (!keys || !was || keys.every((k, i) => Object.is(k, was[i]))) return;
    if (typeof requestAnimationFrame !== "function") { save.current?.(); return; }
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => { frame.current = requestAnimationFrame(() => { frame.current = 0; save.current?.(); }); });
  });
}

/** What sits above the lists on each tab: the recovered ticks, Approved's posting controls, the empty and not-loaded words. */
function TabTop({ E }) {
  const { d, tab, error, mainRows, naRows } = E;
  return (
    <>
      {E.selLabel && E.selected.size > 0 && (tab === "review" || tab === "newArrivals") && (
        <Group footer="All ticked. Untick any mistakes, then Approve all.">
          <Row title={`${E.selLabel} (${E.selected.size})`} value={E.onlySel ? "Show all" : "Show only these"} button onClick={() => E.setOnlySel(!E.onlySel)} data-testid="recovered-toggle" />
        </Group>
      )}
      {tab === "approved" && !E.sched && (
        <>
          <Group footer={<>Approved photos post only when you tap Done approving{d.brain && d.brain.paused ? <b className="nx-yellow"> · posting is OFF</b> : null}.</>}>
            <Row icon="clock" title="Scheduling" chevron onClick={() => E.setSched(true)} data-testid="scheduling-open" />
          </Group>
          <PostNow E={E} />
        </>
      )}
      {E.sched && <Scheduling E={E} />}
      {tab === "review" && (
        <Group>
          <SwitchRow title={`Show under 13${E.t.underReview != null ? ` (${E.t.underReview} to review)` : d.meta.under ? ` (${d.meta.under})` : ""}`} on={E.showUnder} onChange={(v) => { E.setShowUnder(v); guard("bf.select", E.clearSel)(); }} />
          <ApproveAll30 E={E} lift={makeApproveBig} />
        </Group>
      )}
      {/* An empty tab is only ever called empty on the SERVER's word (S89). */}
      {mainRows.length === 0 && (d.cached || error) && <p className="nx-note nx-t-sub nx-l2" data-testid="not-loaded">{error ? "Could not load the latest list. Trying again…" : "Loading the latest list…"}</p>}
      {tab === "newArrivals" && naRows.length === 0 && !d.cached && !error && <State icon="tray" title="No New Arrivals waiting" text={`Everything uploaded in the past 20 days${d?.restockWindowDays ? ` or received at Central in the past ${d.restockWindowDays} days` : ""} has been approved or rejected.`} />}
      {tab === "posted" && <p className="nx-t-fn nx-l2" style={{ margin: "0 16px 8px" }} data-testid="posted-split">Already posted to the groups — never posted again unless you tick it and tap Repost (it moves back to Approved until it goes out).</p>}
      {tab === "posted" && mainRows.length === 0 && E.tabDone && !d.cached && !error && <State icon="send" title="Nothing posted yet" />}
      {E.showUnder && !E.under && <SkeletonRows n={2} photo={72} />}
    </>
  );
}

/** Every block of the tab, in the old card's order, as one list that draws only what is near the screen. */
function Lists({ E }) {
  const { d, tab } = E;
  const blocks = [
    ["na", naTitle(d?.restockWindowDays), E.naRows, E.tot("newArrivals")],
    ["noprice", "No price — not posting until a price is set (then Back to review and approve again)", E.apprNoPrice, E.tot("apprNoPrice")],
    ["appr-na", "New Arrivals", E.apprNa, E.tot("apprNa")],
    ["appr-normal", "Normal", E.apprNormal, E.tot("apprNormal")],
    ["posted", "Posted, newest first", E.postRows, E.tot("posted")],
    ["big", "30+ on hand", E.big, E.tot("big")],
    ["mid", "13–29 on hand", E.mid, E.tot("mid")],
    ["under", "Under 13", E.underRows, null],
  ];
  const sections = blocks.filter((b) => b[2].length).map(([key, label, items, total]) => ({ key, label, count: total != null && total > items.length ? total : items.length, items }));
  const gens = E.gens, sel = E.selected;
  if (!sections.length) return null;
  return <LongList sections={sections} keyOf={(r) => r.pid} Row={BfRow} estimate={150} id={`bf-${tab}`} reset={tab} label="Products"
    props={(r) => ({ r, gen: gens[r.pid] || null, picked: !!(sel && sel.has(r.pid)) })} />;
}

/** One product: photo, words, and its buttons (the old Row, line for line). */
export function BfRow({ r, gen: working, picked }) {
  const E = useBlackFriday();
  const R = useBfRowEngine({ r, busy: E.busy, gen: working, on: E.on, selectMode: E.selectMode, selected: picked });
  const { busy, gen, a, web, done, still, wasLong, press } = R;
  const sm = E.selectMode;
  const badge = r.use === "generated" ? [SOURCE_BADGE[r.shownFrom] || "AI", r.houseStyle ? LOOK_LABEL[r.houseStyle] || r.houseStyle : null, r.blurred ? "Blurred bottom" : null].filter(Boolean).join(" · ") : null;
  const n = (r.gallery || []).length;
  return (
    <>
    <div role="listitem" className="nx-item nx-order" data-testid={`row-${r.pid}`} data-row-pid={r.pid} data-settled={done ? "1" : undefined} data-focus={sm && picked ? "" : undefined} style={{ "--nx-ph": "72px" }} {...(still ? {} : press)}>
      {sm && !still && <button type="button" className="nx-item__tap" role="checkbox" aria-checked={!!picked} aria-label={tested("bf.select") ? r.name : `${r.name}, ${NOT_TESTED}`} data-testid={`sel-${r.pid}`} disabled={!tested("bf.select")} onClick={guard("bf.select", () => { if (!wasLong()) E.on.toggle(r); })} />}
      <button type="button" className="nx-ph" style={{ width: 72, height: 96, padding: 0 }} data-testid={`thumb-${r.pid}`} aria-label={`Photos of ${r.name}`} disabled={!!still || sm} onClick={() => E.on.gallery(r)}>
        {r.shown && <img src={E.on.thumb ? E.on.thumb(r.shown) : r.shown} alt="" loading="lazy" decoding="async" style={WHOLE} data-testid={`thumb-img-${r.pid}`} draggable={false} onError={(e) => { if (e.currentTarget.src !== r.shown) e.currentTarget.src = r.shown; }} />}
      </button>
      <div className="nx-order__t">
        <span className={cx("nx-clip nx-t-h", still && "nx-l3")}>{r.name}</span>
        <span className="nx-t-fn nx-num nx-clip">{price(r.price)} · <span data-testid={`total-${r.pid}`}>{E.on.totals ? totalText(R.total) : totalText(r.qty)}</span>{r.na && !r.uploadedAt ? " · New" : ""}</span>
        {r.uploadedAt && <span className="nx-t-fn nx-l2" data-testid={`uploaded-${r.pid}`}>Uploaded {dayLabel(r.uploadedAt)}</span>}
        {receiveText(r.receive) && <span className={cx("nx-t-fn nx-clip", r.receive.restock && "nx-yellow")} data-testid={`received-${r.pid}`}>{receiveText(r.receive, { central: false })}</span>}
        {r.sizes && <span className="nx-t-fn nx-l2 nx-clip">{r.sizes}</span>}
        {(badge || n > 1) && <span className="nx-t-fn nx-l2 nx-clip" data-testid={badge ? `badge-${r.pid}` : undefined}>{[badge, n > 1 ? `${n} photos` : null].filter(Boolean).join(" · ")}</span>}
        {gen && !still && <span className="nx-t-fn nx-yellow" data-testid={`gen-${r.pid}`}>{gen}</span>}
        {r.changedSinceApproval && <span className="nx-t-fn nx-yellow">Photo changed — approve again</span>}
        <BfFailedLine r={r} gen={gen} still={still} onRetry={E.on.retry} />
        {r.postedN > 0 ? <span className="nx-t-fn nx-green nx-clip" data-testid={`posted-${r.pid}`}>Posted {r.postedN}× · last {dayLabel(r.postedLast)}{r.postedGroupsN ? ` · ${r.postedGroupsN} group${r.postedGroupsN === 1 ? "" : "s"}` : ""}</span>
          : r.posted ? <span className="nx-t-fn nx-green">Posted</span> : null}
        {Array.isArray(r.postedGroups) && r.postedGroups.length > 0 && r.postedN > 0 && <span className="nx-t-fn nx-l2 nx-clip" data-testid={`posted-groups-${r.pid}`}>{r.postedGroups.join(", ")}</span>}
        {r.sendingAt ? (serverNowMs() - Number(r.sendingAt) > SENDING_STALE_MS
          ? <span className="nx-t-fn nx-yellow nx-clip" data-testid={`sending-${r.pid}`}>Delivery not confirmed since {new Date(Number(r.sendingAt)).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · Repost to send again</span>
          : <span className="nx-t-fn nx-green" data-testid={`sending-${r.pid}`}>Being sent to the groups</span>) : null}
        {isApprovedRow(r) && <span className="nx-t-fn nx-l2 nx-clip" data-testid={web ? `web-${r.pid}` : undefined} style={{ minHeight: 16 }}>{web ? web.text : ""}</span>}
        {r.repostQueued && <span className="nx-t-fn nx-amber" data-testid={`repost-queued-${r.pid}`}>Repost queued — posts today</span>}
        {still ? (
          <div className="nx-live nx-order__f" data-testid={`settled-${r.pid}`}>
            <span className={cx("nx-t-sub", done ? (/Rejected/.test(done.label) ? "nx-red" : "nx-green") : "nx-l2")}><span className="nx-t-h">{done ? done.label : "Changed — tap the bar at the top to update"}</span></span>
            {done && done.undo && <Act act="undo" kind="tint" disabled={busy || !!done.undoing} onClick={done.undo} data-testid={`settled-undo-${r.pid}`}>{done.undoing ? "Undoing…" : "Undo"}</Act>}
          </div>
        ) : !sm && (
          <div className="nx-live nx-order__f" style={{ flexWrap: "wrap", gap: 8, padding: "6px 0" }} data-testid={`strip-${r.pid}`}>
            {/* style: until the kit has a wrapping action row (asked of S145-REDESIGN) */}
            {a.approve && <Act act="approve" kind="fill" disabled={busy || a.approveDisabled} onClick={() => E.on.approve(r)} data-testid={`approve-${r.pid}`}>Approve</Act>}
            {a.noPrice && <span className="nx-t-fn nx-yellow" data-testid={`noprice-${r.pid}`}>No price, set price first</span>}
            {a.backToReview && <Act act="reset" disabled={busy} onClick={() => E.on.reset(r)} data-testid={`back-${r.pid}`}>Back to review</Act>}
            {a.repost && <Act act="repost" kind="fill" disabled={busy} onClick={() => E.on.repost(r)} data-testid={`repost-${r.pid}`}>Repost</Act>}
            {a.remove && <Act act="reset" disabled={busy} onClick={() => E.on.reset(r)} data-testid={`remove-${r.pid}`}>Remove</Act>}
            {a.reject && <Act act="reject" red disabled={busy} onClick={() => E.on.reject(r)} data-testid={`reject-${r.pid}`}>Reject</Act>}
            {a.useCurrent && <Act act="use" kind={a.useCurrentPrimary ? "tint" : "grey"} disabled={busy} onClick={() => E.on.use(r, "current")} data-testid={`use-current-${r.pid}`}>Use current photo</Act>}
            {a.useAi && <Act act="use" disabled={busy} onClick={() => E.on.use(r, "generated")} data-testid={`use-ai-${r.pid}`}>Use AI photo</Act>}
            {(a.generate || a.regenerate) && <Act act="generate" kind={a.generate ? "tint" : "grey"} disabled={!!gen || r.generating} onClick={() => E.on.generate(r)} data-testid={`generate-${r.pid}`}>{a.regenerate ? "Regenerate" : "Generate"}{r.srcId ? " from your photo" : ""}</Act>}
            {a.replace && <Act act="replace" disabled={!!gen} onClick={() => E.on.replace(r)} data-testid={`replace-${r.pid}`}>Replace photo</Act>}
            {a.findOnline && <Act act="findOnline" disabled={!!gen} onClick={() => E.on.findOnline(r)} data-testid={`find-${r.pid}`}>Find online</Act>}
          </div>
        )}
      </div>
    </div>
    {/* The box cards under the row, on the page's own card grid (like Show under 13), not inside the text column. */}
    {!still && !sm && <BfBoxTools r={r} a={a} tools={R.tools} busy={busy} gen={gen} on={E.on} />}
    </>
  );
}

/** Done approving: post now, pause, resume (the old button's words and states). Posting: off until tested. */
function PostNow({ E }) {
  const P = useBfPostNowEngine({ api: E.api, busy: E.busy, run: E.run, lastAt: E.d.brain && E.d.brain.postNowAt, runState: (E.d.brain && E.d.brain.run) || null });
  const ok = tested("postNow");
  return (
    <Group footer={<>
      {P.status ? <span data-testid="post-now-status">{P.status} </span> : null}
      {P.note ? <span className="nx-yellow" data-testid="post-now-held">Pressed. Waiting: {P.note}. </span> : null}
      {P.when && P.mode === "post" ? <span data-testid="post-now-last">Last pressed {P.when}. Anything approved after that waits for the next press. </span> : null}
      {!ok && <span>{NOT_TESTED}.</span>}
    </>}>
      <div style={{ padding: 12 }}><Button kind={P.mode === "post" ? "fill" : "tint"} data-testid="post-now" data-mode={P.mode} aria-pressed={P.armed} disabled={!ok || E.busy} onClick={guard("postNow", P.tap)}>{P.label}</Button></div>
    </Group>
  );
}

/**
 * One posting time, as the old SchedulingPanel drew it: same-day pace → just the time; otherwise a tap opens a time
 * box (not on a sent one) and leaving the box moves the time (makeMoveSlot, made for this row's sl). Off with
 * "schedule" (KEEP_OFF): the box never opens and the move is guarded.
 */
export function SlotRow({ S, sl, E, sameDay, ok }) {
  const k = `${S.today[0]}|${sl.i}`;
  const move = makeMoveSlot({ setEditing: S.setEditing, sl, run: E.run, api: E.api, today: S.today });
  const value = `${sl.size} photos${sl.status === "done" ? " ✓ sent" : ""}`;
  if (ok && S.editing === k) {
    return (
      <label className="nx-field">
        <span>{value}</span>
        <input data-testid={`sched-time-${k}`} aria-label="Posting time" type="time" min="08:00" max="19:45" step="900" defaultValue={sl.at} onBlur={guard("schedule", move)} />
      </label>
    );
  }
  if (sameDay) return <Row title={sl.at} value={value} data-testid={`sched-slot-${k}`} />;
  return <Row title={sl.at} value={value} sub={ok ? null : NOT_TESTED} button disabled={!ok || !!E.busy || sl.status === "done"}
    onClick={guard("schedule", () => S.setEditing(k))} data-testid={`sched-slot-${k}`} data-act="schedule" />;
}

/** Scheduling: posting on or off, today's posting times, the most photos per album. Shown; its saves are off until tested. */
function Scheduling({ E }) {
  const brain = E.d.brain;
  const S = useBfSchedulingEngine({ brain, api: E.api, busy: E.busy, run: E.run, onClose: () => E.setSched(false) });
  const ok = tested("schedule");
  return (
    <div data-testid="scheduling">
      <Group><Row icon="back" title="Back to Approved" button onClick={() => E.setSched(false)} data-testid="scheduling-close" /></Group>
      {!brain ? <State icon="clock" title="The posting brain has not reported yet" /> : (
        <>
          <Group footer={brain.sameDay ? `Everything you approve is posted the same day, 08:00–20:00${brain.sameDay.pending ? ` · ${brain.sameDay.pending} to go, expected finish ${brain.sameDay.finishAt}` : " · nothing waiting"}.` : "Posts approved photos 08:00–20:00."}>
            <SwitchRow title="Posting" sub={ok ? null : NOT_TESTED} on={S.on} disabled={!ok || E.busy} onChange={guard("schedule", () => E.run(() => E.api.brainPause(S.on), { reload: true }))} />
            <Row title="Today" value={`posted ${brain.posted ?? 0} · remaining ${brain.remaining ?? 0} · ${brain.todayPhotos ?? 0} photos`} />
          </Group>
          <Group header={`Posting times${brain.sameDay ? " · set by the same-day pace" : ""}`}>
            {!S.today || !S.today[1] || !S.today[1].length ? <Row title="No posting windows left today." data-testid="scheduling-no-times" /> : S.today[1].map((sl) => <SlotRow key={`${S.today[0]}|${sl.i}`} S={S} sl={sl} E={E} sameDay={!!brain.sameDay} ok={ok} />)}
          </Group>
          <Group header="Max per window" footer="5–30. The poster also lowers it by itself if a big album has trouble sending.">
            <BfMaxPerWindow S={S} busy={E.busy} onSave={makeSaveAlbumMax({ maxDraft: S.maxDraft, setMaxDraft: S.setMaxDraft, run: E.run, api: E.api })} />
          </Group>
        </>
      )}
    </div>
  );
}

/** Rejected (n): the products he rejected, each with its undo. */
function Rejected({ E }) {
  const list = E.d.rejected;
  return (
    <Group footer={E.showRejected && !tested("reset") ? NOT_TESTED : null}>
      <Row title={`Rejected (${list.length})`} value={E.showRejected ? "Hide" : "Show"} button onClick={() => E.setShowRejected(!E.showRejected)} data-testid="rejected-link" />
      {E.showRejected ? list.map((x) => <Row key={x.pid} title={x.name} right={<Act act="reset" kind="tint" disabled={E.busy} onClick={() => E.run(() => E.api.reset(x.pid), { reload: true })} data-testid={`undo-${x.pid}`}>Undo</Act>} sub={tested("reset") ? null : NOT_TESTED} />) : null}
    </Group>
  );
}

/** Long press on a row: Generate and Approve. */
function Quick({ E }) {
  const q = E.quick;
  const items = !q ? [] : [
    q.tab !== "approved" && { text: `${q.generations ? "Regenerate" : "Generate"}${tested("generate") ? "" : ` (${NOT_TESTED})`}`, disabled: !tested("generate") || !!E.gens[q.pid] || q.generating, onClick: guard("generate", () => { E.setQuick(null); E.on.generate(q); }) },
    (q.tab === "review" || q.tab === "newArrivals") && !q.noPrice && { text: `Approve${tested("approve") ? "" : ` (${NOT_TESTED})`}`, disabled: !tested("approve") || E.busy || q.generating, onClick: guard("approve", () => { E.setQuick(null); E.on.approve(q); }) },
  ].filter(Boolean);
  return <ActionSheet open={!!q} onClose={() => E.setQuick(null)} title={q?.name} items={items} />;
}

/** One opened photo, from the phone's copy when it has one. */
function ViewImg({ url, photos, thumb, alt, style, "data-testid": testid }) {
  const { ready } = useBfViewImgEngine({ url, photos, thumb, alt, style });
  return <img src={ready || (thumb ? thumb(url) : url)} alt={alt} draggable={false} decoding="async" style={style} data-testid={testid} onError={(e) => { if (e.currentTarget.src !== url) e.currentTarget.src = url; }} />;
}
const FIT = { maxWidth: "100%", maxHeight: "100%", objectFit: "contain", display: "block" };
// The opened photo fills its whole box and is fitted inside it (contain), whatever the box's width: on a wide screen
// max-height alone left it unsized in the grid box (an empty box under a lit Approve). The box is .nx-ph (relative).
export const VIEW_FIT = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", display: "block" };

/** A photo of a product, opened: swipe for the next product, ‹ › for its other photos, tap to zoom. */
function Viewer({ E }) {
  const v = E.viewer, r = E.viewerRow, api = E.api;
  const V = useBfViewerEngine({
    r, busy: E.busy || E.pending.has(v.pid), onUse: E.useFromViewer, onClose: () => E.setViewer(null), onPlace: (id) => { E.viewerAt.current = id; E.savePlace(); },
    review: !!v.review, startId: v.startId || null, position: E.viewerIx >= 0 ? `${v.review ? "new photo " : ""}${E.viewerIx + 1} of ${E.viewerList.length}` : "", message: E.note,
    onNext: E.viewerIx >= 0 && E.viewerIx < E.viewerList.length - 1 ? () => E.stepViewer(1) : null, onPrev: E.viewerIx > 0 ? () => E.stepViewer(-1) : null,
    onApprove: E.approveInViewer, onRegenerate: E.useQueue ? E.regenerateInViewer : null, photos: api.photos || null, thumb: api.thumb || null,
  });
  const { items, showing, original, i, g, go, use, kind, a, canRegen, showUse } = V;
  const position = E.viewerIx >= 0 ? `${v.review ? "new photo " : ""}${E.viewerIx + 1} of ${E.viewerList.length}` : "";
  const busy = E.busy || E.pending.has(v.pid);
  return (
    <>
      <Cover open onClose={() => E.setViewer(null)} title={r.name}>
        <div data-testid="viewer">
          <p className="nx-t-fn nx-l2 nx-num" style={{ margin: "0 16px 8px" }} data-testid="viewer-sub">{price(r.price)}{position ? ` · ${position}` : ""}{r.queued || r.generating ? " · new photo being made" : ""}</p>
          <div data-testid="viewer-strip" onTouchStart={V.onTouchStart} onTouchEnd={V.onTouchEnd} style={{ height: "56vh", display: "flex", gap: 6, alignItems: "center", justifyContent: "center", padding: "0 8px", touchAction: "none" }}>
            {g && (original && g.id !== "app"
              ? [{ u: original.url, t: "Original" }, { u: g.url, t: g.label || "Generated" }].map((c, n) => (
                <button type="button" key={`${n}-${c.u}`} className="nx-ph" style={{ flex: "1 1 50%", height: "100%", padding: 0 }} aria-label={`Zoom ${c.t}`} data-testid={`viewer-tap-${n}`} onClick={() => V.setZoom({ url: c.u, alt: c.t })}>
                  <ViewImg key={c.u} url={c.u} photos={api.photos || null} thumb={api.thumb || null} alt={c.t} style={VIEW_FIT} data-testid="viewer-img" />
                </button>))
              : <button type="button" className="nx-ph" style={{ width: "100%", height: "100%", padding: 0 }} aria-label="Zoom" onClick={() => V.setZoom({ url: g.url, alt: g.label })}>
                  <ViewImg key={g.url} url={g.url} photos={api.photos || null} thumb={api.thumb || null} alt={g.label || ""} style={VIEW_FIT} data-testid="viewer-img" />
                </button>)}
          </div>
          {original && g && g.id !== "app" && <p className="nx-t-fn nx-l2" style={{ display: "flex", justifyContent: "space-around", margin: "4px 0 0" }}><span data-testid="compare-original">Original</span><span data-testid="compare-generated">{g.label || "Generated"}</span></p>}
          <div style={{ display: "flex", alignItems: "center", padding: "4px 8px" }}>
            <IconButton icon="back" label="Previous photo" disabled={i === 0} onClick={() => go(i - 1)} data-testid="viewer-prev" />
            <div className="nx-t-sub" style={{ flex: 1, minWidth: 0, textAlign: "center" }} data-testid="viewer-label">
              {g ? g.label : ""} · {i + 1}/{items.length}{g && g.id === showing ? " · showing" : ""}
              {g && g.pageUrl && <div className="nx-t-fn nx-l2 nx-clip">{g.pageUrl}</div>}
            </div>
            <IconButton icon="chevron" label="Next photo" disabled={i >= items.length - 1} onClick={() => go(i + 1)} data-testid="viewer-next" />
          </div>
          <div style={{ display: "grid", gap: 8, padding: "0 16px 16px" }}>
            {E.note && <p className="nx-t-fn nx-yellow" style={{ margin: 0, textAlign: "center" }} data-testid="viewer-message">{E.note}</p>}
            {showUse && <Button kind="grey" disabled={!tested("use") || busy} onClick={guard("use", () => E.useFromViewer(r, g, use.kind))} data-testid="viewer-use">{use.label}{tested("use") ? "" : ` (${NOT_TESTED})`}</Button>}
            {r.noPrice && <p className="nx-t-fn nx-yellow" style={{ margin: 0, textAlign: "center" }}>No price, set price first</p>}
            {canRegen && <Button kind="tint" disabled={!tested("generate") || busy || !!r.generating} onClick={guard("generate", () => E.regenerateInViewer(r))} data-testid="viewer-regenerate">{r.generating ? "Queued…" : a.generate ? "Generate" : "Regenerate"}{tested("generate") ? "" : ` (${NOT_TESTED})`}</Button>}
            {kind ? <Button disabled={!tested("approve") || busy || !!r.generating} onClick={guard("approve", () => E.approveInViewer(r, g, kind))} data-testid="viewer-approve">Approve{tested("approve") ? "" : ` (${NOT_TESTED})`}</Button>
              : isApprovedRow(r) ? <p className="nx-t-sub nx-green" style={{ margin: 0, textAlign: "center" }} data-testid="viewer-approved"><span className="nx-t-h">Approved ✓</span></p> : null}
            <div style={{ display: "flex", gap: 8 }}>
              <Button kind="grey" disabled={E.viewerIx <= 0} onClick={() => E.stepViewer(-1)} data-testid="viewer-back-product">Previous</Button>
              <Button kind="grey" disabled={!(E.viewerIx >= 0 && E.viewerIx < E.viewerList.length - 1)} onClick={() => E.stepViewer(1)} data-testid="viewer-next-product">Next product</Button>
            </div>
          </div>
        </div>
      </Cover>
      {V.zoom && <Zoom key={V.zoom.url} url={V.zoom.url} alt={V.zoom.alt} photos={api.photos || null} thumb={api.thumb || null} onClose={() => V.setZoom(null)} />}
    </>
  );
}

/** Pinch and double tap on one photo. */
function Zoom({ url, alt, photos, thumb, onClose }) {
  const Z = useBfZoomEngine({ url, alt, photos, thumb, onClose });
  return (
    <Cover open onClose={onClose} title={alt || "Photo"}>
      <div ref={Z.box} data-testid="zoom-box" onTouchStart={Z.onStart} onTouchMove={Z.onMove} onTouchEnd={Z.onEnd} onTouchCancel={Z.onEnd} style={{ height: "80vh", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", touchAction: "none" }}>
        <div data-testid="zoom-pic" data-k={Z.z.k.toFixed(2)} style={{ transform: `translate(${Z.z.x}px, ${Z.z.y}px) scale(${Z.z.k})`, maxWidth: "100%", maxHeight: "100%", display: "flex" }}>
          <ViewImg url={url} photos={photos} thumb={thumb} alt={alt} style={{ ...FIT, pointerEvents: "none" }} />
        </div>
      </div>
    </Cover>
  );
}

/** Find online: up to 6 photos of this product from the web. Nothing is used until one is tapped (off until tested). */
function FindOnline({ E }) {
  const f = E.find;
  const { loading, error, result, picking } = f || {};
  const ok = tested("findOnline");
  return (
    <Sheet open={!!f} onClose={() => E.setFind(null)} title="Find Online" label={f?.r?.name}>
      {f && <p className="nx-t-sub nx-l2 nx-clip" style={{ margin: "0 0 8px" }}>{f.r.name}</p>}
      {loading && <p className="nx-t-sub nx-l2" data-testid="find-loading">Searching the web for this exact product… (about 20 seconds)</p>}
      {error && <Warn text={String(error)} />}
      {result && <p className="nx-t-fn nx-l2">Searched: {result.query}. Tap the photo to use — nothing is used until you tap one.{ok ? "" : ` ${NOT_TESTED}.`}</p>}
      {result && !result.candidates.length && <p className="nx-t-sub nx-yellow" data-testid="find-none">No photos of this product were found online. Try Replace photo instead.</p>}
      {result && result.candidates.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {result.candidates.map((c, k) => (
            <button type="button" key={c.imageUrl} data-testid={`cand-${k}`} disabled={!ok || !!picking} onClick={guard("findOnline", () => E.pickOnline(f.r, c))} style={{ display: "grid", gap: 4, textAlign: "left", padding: 0 }}>
              <span className="nx-ph" style={{ width: "100%", aspectRatio: "1 / 1" }}><img src={c.thumb || c.imageUrl} alt={`From ${c.site}`} referrerPolicy="no-referrer" style={{ objectFit: "contain" }} /></span>
              <span className="nx-t-fn nx-clip" data-testid={`cand-site-${k}`}><span className="nx-t-h">{c.site}</span></span>
              <span className="nx-t-fn nx-l2">{picking === c.imageUrl ? "Saving at full size…" : `${c.width}×${c.height}`}</span>
            </button>
          ))}
        </div>
      )}
      {/* Google requires its search suggestions to be shown with results grounded on Google Search. */}
      {result && result.entryPoint && <iframe title="Google Search suggestions" data-testid="find-google" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={result.entryPoint} style={{ width: "100%", height: 64, border: "none", marginTop: 10 }} />}
    </Sheet>
  );
}

/** What comes and goes, over the list at the bottom: new photos to review, the queue, the held changes, the update,
 *  the error, the note and the Undo toast (the old card's float stack, in the app's float layer).
 *  With something ticked in Select the stack is lifted above the Select bar, as today's card lifts it (BlackFridayScreen.jsx
 *  :556, bottom BAR_H + 16): the float layer sits at the same bottom as the bar, so unlifted its note's close button lay
 *  over Clear. barH is the bar's measured height (SelectBar). Only the note leaves the stack then: it sits in the bar. */
export const BAR_FALLBACK = 150;   // the room next.css keeps under a screen with a .nx-foot, until the bar is measured
export function Float({ E, barH = 0 }) {
  const scr = useScreen();
  const el = typeof document !== "undefined" ? document.getElementById("nx-float") : null;
  const lift = E.selectMode && E.selected.size > 0;
  const any = E.bar || E.updateReady || E.error || (E.note && !lift) || E.toast || E.queue.review.length > 0 || E.queue.queued.length > 0;
  if (!el || !scr.active || !any) return null;
  return createPortal(
    <div className="nx-float" data-testid="float-stack" data-lift={lift ? "" : undefined} style={{ display: "grid", gap: 6, ...(lift ? { marginBottom: (barH > 0 ? barH : BAR_FALLBACK) + 10 } : null) }}>
      {E.queue.review.length > 0 && <Button kind="fill" onClick={E.openReview} data-testid="review-new">Review new photos ({E.queue.review.length})</Button>}
      {E.queue.queued.length > 0 && <p className="nx-note nx-t-fn nx-l2" style={{ margin: 0 }} data-testid="queue-count">{E.queue.queued.length} being made — you can close the app</p>}
      {E.bar && <Button kind="tint" onClick={E.showHeld} data-testid="new-bar">↑ {E.bar}</Button>}
      {E.updateReady && <Button kind="grey" onClick={E.refreshForUpdate} data-testid="update-ready">Update ready, tap to refresh — you come back to this exact spot</Button>}
      {E.error && <div className="nx-note" role="alert" style={{ margin: 0 }} data-testid="error"><span className="nx-t-sub nx-red" style={{ flex: 1 }}>{E.error}</span><button type="button" className="nx-cap nx-cap--grey" onClick={() => E.load({ force: true })}>Retry</button></div>}
      {!lift && <Note E={E} testid="note-box" />}
      {E.toast && <div className="nx-note" role="status" style={{ margin: 0, alignItems: "center" }} data-testid="toast"><span className="nx-t-sub nx-clip" style={{ flex: 1 }}>{E.toast.text}</span><Act act="undo" kind="tint" onClick={E.toast.undo} data-testid="toast-undo">Undo</Act></div>}
    </div>, el);
}

/** The engine's note and its close button: in the float layer, or (with something ticked) inside the Select bar. */
function Note({ E, testid }) {
  if (!E.note) return null;
  return <div className="nx-note" role="status" style={{ margin: 0 }} data-testid={testid}><span className="nx-t-sub nx-yellow" style={{ flex: 1, maxHeight: 96, overflowY: "auto" }} data-testid="note">{E.note}</span><IconButton icon="close" size={16} label="Close" onClick={() => E.setNote(null)} data-testid="note-close" /></div>;
}

/** The ticked products' bar: what can be done to all of them at once. Its note sits in the bar, above its buttons.
 *  It tells its height (onHeight), so the float stack is lifted just above it. */
function SelectBar({ E, onHeight }) {
  const { tab, busy } = E;
  const ok = tested("bulk");
  const box = React.useRef(null);
  React.useLayoutEffect(() => {
    const el = box.current;
    const tell = () => { const h = el && typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect().height : 0; if (h > 0) onHeight(Math.round(h)); };
    tell();
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(tell); ro.observe(el);
    return () => ro.disconnect();
  }, [onHeight]);
  return (
    <div ref={box} className="nx-foot" data-testid="select-bar">
      <Note E={E} testid="bulk-note" />
      <div className="nx-t-sub" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span className="nx-t-h" style={{ flex: 1 }} data-testid="select-count">{E.progress || `${E.selected.size} selected`}{!E.progress && !E.selSaved && <span className="nx-t-fn nx-l2" data-testid="sel-saving"> · saving…</span>}</span>
        {!ok && <span className="nx-t-fn nx-l3">{NOT_TESTED}</span>}
        <button type="button" className="nx-cap nx-cap--grey" disabled={!tested("bf.select")} onClick={guard("bf.select", E.clearSel)} data-testid="bulk-clear">Clear</button>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {tab === "approved"
          ? <Act act="bulk" disabled={busy} onClick={E.bulkRemove} data-testid="bulk-remove">Remove</Act>
          : <>
            {tab === "posted"
              ? <Act act="repost" kind="fill" disabled={busy} onClick={E.bulkRepost} data-testid="bulk-repost">Repost</Act>
              : <Act act="bulk" kind="fill" disabled={busy} onClick={E.bulkApprove} data-testid="bulk-approve">{E.selLabel ? "Approve all" : "Approve"}</Act>}
            <Act act="generate" kind="tint" disabled={busy || !E.picked.some((r) => !E.gens[r.pid] && !r.generating)} onClick={E.bulkGenerate} data-testid="bulk-generate">Generate</Act>
            <Act act="bulk" red disabled={busy} onClick={E.bulkReject} data-testid="bulk-reject">Reject</Act>
          </>}
      </div>
    </div>
  );
}
