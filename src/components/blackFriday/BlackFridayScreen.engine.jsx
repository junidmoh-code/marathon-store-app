// ─── ENGINE of BlackFridayScreen.jsx ───
// Moved out of BlackFridayScreen.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useBlackFridayEngine: the Black Friday card: lists, taps, photos, queue, selection
// useBfRowEngine: one Black Friday row: its buttons, long press, total stock
// useBfViewerEngine: the opened photos of one product
// useBfViewImgEngine: one opened photo, from the phone's copy
// useBfZoomEngine: pinch and double tap on an opened photo
// useBfPostNowEngine: Done approving: post, pause, resume
// useBfSchedulingEngine: the Scheduling panel's values
// makeApproveBig: Approve all 30+
// makeMoveSlot: move one posting time
// makeSaveAlbumMax: save the album size
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { setUpdateBusy, setUpdateBannerHost, onUpdateAvailable, applyUpdate } from "../../update/updateChecker";
import { loadUi, saveUi, loadList, saveList, loadListIdb, saveListIdb, loadFind, saveFind, pickSelection, visibleAnchor, scrollToAnchor } from "./cardState";
import { serverNowMs } from "../../utils/serverTime";
import { stableView, barText, settledLabel } from "./stableRows";
import { createTotalsStore } from "./stockTotal";
import { useStageAsk } from "../shared/StageAsk";
import { usePullToRefresh } from "../shared/usePullToRefresh";
import { useAutoBoxes } from "../shared/FindBox";
import { startLookFor, defaultLookForAll, concreteCapable, MARATHON_ONLY_NOTE, concretePlateNeed } from "../../utils/genLook";
import { GREEN, GRAY, AMBER, RED, bGreen, bGray } from "../stock/ui";

/*@lift core1*/        // drawn before anything can be measured (and in tests)
const QUIET_AFTER_HIDDEN_MS = 10 * 60 * 1000; // back after this long: the list is refreshed quietly, in place
const TAP_REFRESH_MS = 4000;  // after taps: one quiet refresh of totals, this long after the last tap
const UNDO_MS = 6000;
const BAR_ARM_MS = 700;      // the "N new" bar takes taps only this long after it appears
const UNDONE_HOLD_MS = 10_000;/*@end core1*/
/*@lift core2*/            // the selection bar
const BUSY_MAX_MS = 20_000;  // a tap with no answer: its buttons come back after this
const QUEUE_POLL_MS = 10_000; // while photos are being made, how often the card asks
const NA_PREFETCH_PAGES = 17; // New Arrivals pages read ahead for their photos (25 rows each)
const NA_AHEAD_KEY = "bf-na-ahead-at";
const NA_AHEAD_EVERY_MS = 6 * 3600_000;
const QUEUE_CHUNK = 200;     // the most the queue takes in one call
export const STEP_ARM_MS = 700; // after the opened photo moves to the next product, Approve / Regenerate wait this long
const BULK_CHUNK = 100;      // a bulk action goes to the server this many at a time, with progress
const SAVE_MS = 400;/*@end core2*/
/*@lift core3*/ // bar + toast: the last row always stays clear of both
const BACK_REFRESH_MS = 60 * 1000;    // back after this long: one quiet check of the server's list (changed rows only)
// THE CARD UPDATES BY ITSELF (Junid, 15 Dec 2026): while it is open and looked at, the server's list is checked this
// often. New rows are put in by themselves only while he is at the top and has not touched the screen for IDLE_MS
// (and has nothing ticked, approved, open or on its way): otherwise they wait behind the "N new" bar, as before.
export const LIVE_CHECK_MS = 30 * 1000;
export const IDLE_MS = 10 * 1000;
const FRESH_LIST_MS = 10 * 60 * 1000; // ↻: the server's ready list is used as it is when no older than this
export const ERROR_RETRY_MS = 5 * 1000; // a list that could not be loaded is asked for again by itself
const MORE_AHEAD_PX = 1500;  // the next rows are fetched when the end of the loaded ones is this close
const SOON_TRIES = 6;/*@end core3*/
/*@lift core4*/

/** Approved or Posted: an approved product (Posted = approved and already posted by the brain). Pure. */
export const isApprovedTab = (tab) => tab === "approved" || tab === "posted";
/** …and its approval stands. Posted by a sale without one (needsApproval): the row offers what To review offers. Pure. */
export const isApprovedRow = (r) => isApprovedTab(r.tab) && !r.needsApproval;

/**
 * Which buttons a product offers. Pure.
 * Approve is never greyed out on a generated photo (only while one is being made).
 * A kind whose AI look Junid has not approved yet offers "Use current photo" as the
 * safe default, with Generate still there.
 */
export function rowActions(r) {
  // APPROVED = PHOTOS WITH SELECT AND REMOVE ONLY (Junid, 30 Nov 2026): Remove sends it back to To review (nothing is
  // posted, nothing deleted). Photo changes happen in To review; the Posted tab keeps its own buttons.
  if (r.tab === "approved") {
    return { approve: false, approveDisabled: false, noPrice: !!r.noPrice, reject: false, backToReview: false, remove: true, useCurrent: false, useCurrentPrimary: false, useAi: false, generate: false, regenerate: false, replace: false, findOnline: false };
  }
  const na = r.tab === "newArrivals";
  const review = r.tab === "review" || na || !!r.needsApproval;
  const noPrice = !!r.noPrice;
  // A New Arrival with no Black Friday photo chosen: its buttons are New Arrivals' own.
  const naOwn = na && !r.bfPhoto && !r.srcId;
  // The photo the row shows is not his own photo yet: "Use current photo" switches to it (= the replaced one).
  const toSource = !!r.srcId && r.sig !== r.srcId;
  return {
    // NO PRICE, NO APPROVE (Junid, 20 Nov): the row says "No price, set price first" instead.
    approve: review && !noPrice,
    approveDisabled: !!r.generating,
    noPrice,
    reject: true,
    backToReview: !review,
    // naOwn: "Use current photo" approves it with the app's photo (New Arrivals' own button). With his own photo
    // on the card it is THAT photo. On the Approved tab, photos are switched from the photo viewer (tap the photo).
    useCurrent: review && (toSource || (!r.srcId && (naOwn ? !noPrice : r.use === "generated"))),
    useCurrentPrimary: review && (toSource || (naOwn && !r.generatedUrl)),
    useAi: review && !!r.aiGenId && r.sig !== r.aiGenId && !naOwn,
    // GENERATE ON EVERY ROW (Junid, 20 Nov): every tab, every kind — no category gate.
    generate: !r.generations,
    regenerate: r.generations > 0,
    replace: true,
    findOnline: true,
    // Posted: Repost puts it back in the queue (back to Approved until it goes out). Nothing reposts by itself.
    repost: r.tab === "posted" && !r.repostQueued && !r.needsApproval,
  };
}

/** The id of the photo the row shows, as the photo viewer names them ("app", "na", or a photo id). Pure. */
export function shownId(r) {
  if (r.tab === "newArrivals" && !r.bfPhoto) return r.generatedUrl ? "na" : "app";
  if (r.src === "na" && isApprovedRow(r)) return r.shown === r.photo ? "app" : "na";
  return r.use === "generated" && r.sig && r.sig !== "current" ? r.sig : "app";
}/*@end core4*/
/*@lift core5*/
/**
 * The photo he picked, as base64 at FULL resolution: a JPEG, PNG or WebP exactly as the phone gave it; any
 * other format (HEIC from Files, …) decoded by the browser and re-encoded as a JPEG at the same size.
 */
export async function photoToBase64(file) {
  const asIs = /^image\/(jpe?g|png|webp)$/i.test(file.type || "") || (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name || ""));
  let blob = file;
  if (!asIs) {
    const bmp = await createImageBitmap(file);
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    c.getContext("2d").drawImage(bmp, 0, 0);
    blob = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("That photo could not be read — choose a JPEG or PNG."))), "image/jpeg", 0.95));
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * What Approve in the opened photo does with the photo on screen: null = nothing to approve. Pure.
 * review: the product is on the "new photos" review list (an approved product can take its new photo there).
 */
export function viewerApproveKind(r, g, { review = false } = {}) {
  if (!r || !g || r.noPrice) return null;
  const same = g.id === shownId(r);
  if (r.tab === "approved" && !review) return null;
  if (isApprovedRow(r) && same) return null;
  if (same) return "shown";
  if (g.id === "na") return r.tab === "newArrivals" ? "naBack" : null;
  if (g.id === "app") return r.tab === "newArrivals" ? "naApp" : "app";
  return "gen";
}

const SWIPE_PX = 50;
const AHEAD = 6;             // the next products' photos are downloaded before he gets to them

/** The photos of one product's opened view: its generated one (when it has one) and the original. Pure. */
export function viewPhotos(r) {
  if (!r) return [];
  const made = (r.use === "generated" && r.shown) || r.generatedUrl || null;
  return [...new Set([made, r.photo || (!made ? r.shown : null)].filter(Boolean))];
}
/** The generated photos among rows (with the originals shown beside them), for the background download. Pure. */
export const generatedPhotos = (rows) => (rows || []).filter((r) => r && ((r.use === "generated" && r.shown) || r.generatedUrl)).flatMap(viewPhotos);/*@end core5*/
/*@lift core6*/
// ── ZOOM (Junid, 11 Dec 2026): tap a photo in the opened view → full screen; pinch up to 4x, drag to pan, double-tap
// toggles, ✕ closes back to the same product. Pure maths here; the view below only feeds it touches.
export const ZOOM_MAX = 4;
export const ZOOM_DOUBLE = 2.5;
const DOUBLE_TAP_MS = 320, TAP_PX = 10;
/** Keep the picture covering the screen: pan limited to what the zoom makes bigger than the box. Pure. */
export function clampZoom(z, w, h) {
  const k = Math.min(ZOOM_MAX, Math.max(1, z.k));
  const mx = (w * (k - 1)) / 2, my = (h * (k - 1)) / 2;
  return { k, x: k === 1 ? 0 : Math.min(mx, Math.max(-mx, z.x)), y: k === 1 ? 0 : Math.min(my, Math.max(-my, z.y)) };
}
/** Zoom to k keeping the point (px, py), measured from the box centre, where it is. Pure. */
export function zoomAbout(z, k, px, py, w, h) {
  const nk = Math.min(ZOOM_MAX, Math.max(1, k));
  const r = nk / z.k;
  return clampZoom({ k: nk, x: px - (px - z.x) * r, y: py - (py - z.y) * r }, w, h);
}/*@end core6*/
/*@lift core7*/

// Long-press (iPhone Safari, Chrome, a mouse held down): 500 ms opens the quick popup.
const LONG_PRESS_MS = 500;
const MOVE_PX = 10;           // a finger that moves more than this is scrolling, not pressing
const SWALLOW_MS = 700;       // the click that follows a long-press is swallowed
export function useLongPress(onLong) {
  const timer = useRef(null);
  const firedAt = useRef(0);
  const lastTouch = useRef(0);
  const origin = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const fire = () => { firedAt.current = Date.now(); onLong(); };
  // A press that starts on a button is that button's tap — never a long-press.
  const onButton = (e) => !!(e && e.target && e.target.closest && e.target.closest("button"));
  const start = (e, x, y) => { if (onButton(e)) return; origin.current = { x, y }; clearTimeout(timer.current); timer.current = setTimeout(fire, LONG_PRESS_MS); };
  const stop = () => clearTimeout(timer.current);
  return {
    onTouchStart: (e) => { lastTouch.current = Date.now(); const t = e.touches && e.touches[0]; start(e, t ? t.clientX : 0, t ? t.clientY : 0); },
    onTouchMove: (e) => { const t = e.touches && e.touches[0]; if (!t || !origin.current || Math.hypot(t.clientX - origin.current.x, t.clientY - origin.current.y) > MOVE_PX) stop(); },
    onTouchEnd: (e) => { stop(); if (Date.now() - firedAt.current < SWALLOW_MS && e.cancelable) e.preventDefault(); },
    onTouchCancel: stop,
    // A mouse held down (desktop); the mouse events a phone emulates after a touch are ignored.
    onMouseDown: (e) => { if (Date.now() - lastTouch.current > 800) start(e, e.clientX, e.clientY); },
    onMouseUp: stop, onMouseLeave: stop,
    // The phone's own image menu (save / share / copy) never opens on a product.
    onContextMenu: (e) => { e.preventDefault(); if (onButton(e)) return; if (Date.now() - firedAt.current > SWALLOW_MS) fire(); },
    wasLong: () => Date.now() - firedAt.current < SWALLOW_MS,
  };
}
/**
 * The website status of an approved row (Junid, 20 Nov 2026: published on the website before it posts).
 * r.web = { s: "live" | "pub" | "fail" | "oos", why? } from the server; none yet = just approved = publishing.
 * → { text, color } | null (not approved). Pure.
 */
export function webLabel(r) {
  if (!r || !isApprovedRow(r)) return null;
  const w = r.web || { s: "pub" };
  if (w.s === "live") return { text: "On website ✓", color: GREEN };
  if (w.s === "fail" || w.s === "oos") return { text: `Website failed: ${w.why || (w.s === "oos" ? "out of stock" : "no reason given")}`, color: RED };
  return { text: "Publishing…", color: GRAY };
}

// No callout, no selection, no drag on product photos (iPhone's image menu suppressed).
const NO_CALLOUT = { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" };

// FIXED HEIGHTS (Junid, 6 Dec 2026): the buttons sit in two strips of one fixed height each — the main actions,
// then the photo tools — that never wrap: what does not fit scrolls sideways. Nothing that arrives late (the Find
// box offer, a new button after a photo lands) can make a row taller, and Select mode keeps the same room.
export const STRIP_H = 30;/*@end core7*/
/*@lift core8*/
/** Does this tab's row have the photo-tools strip? (Decided by the tab alone, so it never appears late.) Pure. */
export const hasToolStrip = (tab) => tab !== "approved";

/** The row's stock number, from the shared totals store (live, keyed reads per product). */
function useTotal(store, pid) {
  const [, bump] = useState(0);
  useEffect(() => (store ? store.subscribe(() => bump((n) => n + 1)) : undefined), [store]);
  return store ? store.get(pid) : undefined;
}/*@end core8*/
/*@lift core9*/
// NO FROZEN CARD (S38, Junid 7 Dec 2026 22:31): the longest a card waits for a photo before its buttons come back
// (a photo takes about a minute), and how long away from the app (and waiting) before it stops waiting at once.
export const GEN_STUCK_MS = 3 * 60 * 1000;
export const GEN_BACK_MS = 90 * 1000;
const GEN_STUCK = Symbol("stuck");
export const GEN_STUCK_NOTE = "no answer from the photo service yet, so the card stopped waiting. If the photo is still being made it appears on the card by itself; if nothing comes, tap Generate again.";
export const TABS3 = Object.freeze(["newArrivals", "review", "approved", "posted"]);
export const rowsOf = (d, tab) => ((d && d[tab]) || []);
/** Every row on the card, across all tabs. Pure. */
export const allRowsOf = (d) => TABS3.flatMap((tb) => rowsOf(d, tb));
/** Every row of this tab is on the card. Pure. */
export function isComplete(d, tab) {
  if (!d) return false;
  if (d.full || !d.counts) return true;
  if (d.partial === tab) return false; // its older rows are still to be read again
  return !!(d.ends && d.ends[tab]) || rowsOf(d, tab).length >= (Number(d.counts[tab]) || 0);
}/*@end core9*/
/*@lift core10*/
export function fromHead(h) {
  const { first = {}, at, ...rest } = h || {};
  return { ...rest, at, indexAt: at, newArrivals: first.newArrivals || [], review: first.review || [], approved: first.approved || [], posted: first.posted || [], pages: { newArrivals: 1, review: 1, approved: 1, posted: 1 }, ends: {} };
}
/**
 * More rows of one tab (res = { tab, from, at, pages, n }) added to the card's model. Pure.
 * → null when the server's list has been rebuilt since (the caller refreshes), the same d for a late
 * or duplicate answer.
 */
export function addPages(d, res) {
  if (!d || !res) return d;
  if (d.full || d.partial === res.tab) return d; // (partial: that tab's older rows are being re-read by load)
  if (res.rebuilt || (res.at && res.at !== d.indexAt) || (res.pages || []).some((p) => p.at !== d.indexAt)) return null;
  const tab = res.tab;
  if (!TABS3.includes(tab) || ((d.pages && d.pages[tab]) || 0) !== res.from) return d;
  const have = new Set(rowsOf(d, tab).map((r) => r.pid));
  const add = (res.pages || []).flatMap((p) => p.rows || []).filter((r) => !have.has(r.pid));
  const ended = (res.pages || []).length < (Number(res.n) || 1);
  return { ...d, [tab]: [...rowsOf(d, tab), ...add], pages: { ...d.pages, [tab]: res.from + (res.pages || []).length }, ends: { ...(d.ends || {}), ...(ended ? { [tab]: true } : {}) } };
}
/** When a product last went out to the groups (the Posted tab's order, newest first). Pure. */
const outAt = (r) => Math.max(Number(r.postedLast) || 0, Number(r.sendingAt) || 0);
/** The count a row adds to: its tab's and its block's ("big", "mid", "apprNoPrice", "apprNa", "apprNormal", "postNoPrice", …). Pure. */
export function countKeys(r) {
  if (!r || !TABS3.includes(r.tab)) return [];
  if (r.tab === "review") return ["review", r.big ? "big" : "mid"];
  if (r.tab === "approved") return ["approved", r.noPrice ? "apprNoPrice" : r.na ? "apprNa" : "apprNormal"];
  if (r.tab === "posted") return ["posted", r.noPrice ? "postNoPrice" : r.na ? "postNa" : "postNormal"];
  return ["newArrivals"];
}
/** Counts after a row left (old) and arrived as (row). Pure. */
export function moveCounts(counts, old, row) {
  if (!counts) return counts;
  const c = { ...counts };
  for (const k of countKeys(old)) c[k] = Math.max(0, (Number(c[k]) || 0) - 1);
  for (const k of countKeys(row)) c[k] = (Number(c[k]) || 0) + 1;
  return c;
}

/**
 * A product's new row (after a tap) put in its tab — or taken out (rejected). Pure. The tab and block counts
 * move with it when its old row was on the card. always: put it in even when its old row is not loaded yet
 * (a tap re-applied over a list the server built before the tap).
 */
export function applyRow(d, pid, row, rejected, { always = false } = {}) {
  if (!d) return d;
  const nas = d.newArrivals || [];
  const old = allRowsOf(d).find((x) => x.pid === pid);
  if (!old && !always) return d;
  const rest = (list) => (list || []).filter((x) => x.pid !== pid);
  const review = rest(d.review), approved = rest(d.approved), posted = rest(d.posted), newArrivals = rest(nas);
  if (!rejected && row) (row.tab === "approved" ? approved : row.tab === "posted" ? posted : row.tab === "newArrivals" ? newArrivals : review).push(row);
  const order = (l) => l.sort((x, y) => (Number(y.big) - Number(x.big)) || (y.qty - x.qty) || String(x.name).localeCompare(String(y.name)));
  newArrivals.sort((x, y) => (y.sortAt || y.uploadedAt || 0) - (x.sortAt || x.uploadedAt || 0));
  return { ...d, newArrivals, review: order(review), approved: order(approved), posted: [...posted].sort((a, b) => outAt(b) - outAt(a)), ...(d.counts && old ? { counts: moveCounts(d.counts, old, rejected ? null : row) } : {}) };
}
const PATCH_SKEW_MS = 2000;
/**
 * The taps the server's list may not hold yet, put back over it: a tap made after (or just before) the list
 * was built stays as he left it; an older one is in the list and is forgotten. patches: Map pid → { row,
 * rejected, at }. Pure on d; prunes patches.
 */
export function withPatches(d, patches, builtAt) {
  if (!d || !patches || !patches.size) return d;
  let out = d;
  for (const [pid, p] of [...patches]) {
    if (builtAt && p.at + PATCH_SKEW_MS < builtAt) { patches.delete(pid); continue; }
    out = applyRow(out, pid, p.row, p.rejected, { always: true });
  }
  return out;
}/*@end core10*/
/*@lift core11*/


/**
 * DONE APPROVING - POST NOW (Junid, 11 Dec 2026): the only thing that starts group posting. Double tap: the first tap
 * arms it ("Tap again to post"), a second tap within 4 seconds confirms, otherwise it disarms. One press posts
 * everything approved up to that moment; anything approved after it waits for the next press.
 * ONE BUTTON, START / PAUSE / RESUME (S71-POSTTOGGLE, Junid 11 Dec 2026): while a run posts it is "Pause posting"
 * with a live count; a double tap pauses after the album being sent (never half an album). Paused with a run left it
 * is "Resume posting": the rest of that run plus anything approved since, by the same album rules (a new press).
 * Its state is the poster's real one, read live every few seconds (paused anywhere else shows here too).
 */
export const POST_NOW_ARM_MS = 4000;
export const RUN_POLL_MS = 8000;
const RUN_MODE = { posting: "pause", starting: "pause", paused: "resume" };/*@end core11*/

export {
  QUIET_AFTER_HIDDEN_MS, TAP_REFRESH_MS, UNDO_MS, BAR_ARM_MS, UNDONE_HOLD_MS, BUSY_MAX_MS, QUEUE_POLL_MS, NA_PREFETCH_PAGES, NA_AHEAD_KEY,
  NA_AHEAD_EVERY_MS, QUEUE_CHUNK, BULK_CHUNK, SAVE_MS, BACK_REFRESH_MS, FRESH_LIST_MS, MORE_AHEAD_PX, SOON_TRIES, SWIPE_PX, AHEAD, DOUBLE_TAP_MS,
  TAP_PX, LONG_PRESS_MS, MOVE_PX, SWALLOW_MS, NO_CALLOUT, useTotal, GEN_STUCK, outAt, PATCH_SKEW_MS, RUN_MODE,
};

export function useBlackFridayEngine({ api, onExit }) {/*@lift useBlackFridayEngine*/
  // Where Junid was, if iOS closed the card (cardState.js): put back before the first paint.
  const savedUi = useRef(undefined);
  if (savedUi.current === undefined) savedUi.current = loadUi();
  const su = savedUi.current || {};
  const heights = useRef(null);
  if (!heights.current) heights.current = new Map(Object.entries(su.heights || {}).filter(([, h]) => Number(h) > 0).map(([k, h]) => [k, Number(h)]));
  // The last list, drawn at once (then refreshed quietly in the background). cached: drawn from the phone,
  // the server has not answered yet.
  const [main, setMainState] = useState(() => { const l = savedUi.current ? loadList() : null; return l ? { ...l, cached: true } : null; });
  // AUTO MODE (Find box): shoe rows whose photo shows a plain/brown box and whose brand has a box picked already.
  const boxOffers = useAutoBoxes(api, main ? allRowsOf(main) : []);
  // mainRef: the model as it is now (paging and refreshes read it between renders).
  const mainRef = useRef(main);
  const setMain = useCallback((v) => setMainState((p) => { const n = typeof v === "function" ? v(p) : v; mainRef.current = n; return n; }), []);
  const useIndex = typeof api.head === "function" && typeof api.pages === "function";
  const [under, setUnder] = useState(null);
  const [showUnder, setShowUnder] = useState(!!su.showUnder);
  // Opens on New Arrivals when any are waiting, else on To review.
  const [tabPicked, setTab] = useState(su.tab || null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(() => new Set()); // products with a tap on its way to the server
  const [note, setNote] = useState(null);
  // THE GENERATE QUEUE (genQueue.js): made in the cloud; the card only asks how it is going.
  const useQueue = typeof api.genQueue === "function" && typeof api.genStatus === "function";
  const [queue, setQueue] = useState({ queued: [], review: [] });
  const [gens, setGens] = useState({});
  const [sched, setSched] = useState(false); // the Scheduling tab (from the Approved tab)
  // THE HOUSE STYLE, ASKED AT EVERY TAP (Junid, 30 Nov 2026): Marathon (as it is) or Concrete (the fixed plate).
  const { ask: askStages, sheet: lookSheet } = useStageAsk({ plateStatus: api.plateStatus, stagesApi: api.stages || null });
  // A batch, or a row whose photo service runs Gemini alone: the same sheet, Photoroom's tiles saying so.
  const askLook = async (o) => (await askStages({ ...o, photoroom: false }))?.look || null;
  const [showRejected, setShowRejected] = useState(false);
  const [selectMode, setSelectMode] = useState(!!su.selectMode);
  // notEdit: selections the card made itself (the first empty one, ticks put back, the server's copy, rows
  // filled in) — never stamped as his change, never saved by themselves.
  const notEdit = useRef(null);
  if (!notEdit.current) notEdit.current = new WeakSet();
  const [selected, setSelected] = useState(() => { const m = new Map(); notEdit.current.add(m); return m; }); // pid → row
  const [toast, setToast] = useState(null); // { text, undo }
  // NOTHING MOVES UNDER HIS FINGER (Junid, 6 Dec 2026 — stableRows.js). settled: pid → { label, undo, row, key }
  // (a row he approved / rejected / sent back, kept in place greyed with Undo); frozen: per tab ("under" for the
  // under-13 list) the order on screen; touched: rows he acted on (their new state shows at once).
  const [settled, setSettled] = useState(() => new Map());
  const frozen = useRef({});
  const touched = useRef(new Set());
  const [syncN, setSyncN] = useState(0);
  const barAt = useRef(0);
  // TOTAL STOCK: one store for the rows on screen (keyed reads per product, kept a minute).
  const totals = useMemo(() => (typeof api.stockTotals === "function" ? createTotalsStore(api.stockTotals, { ttlMs: 3 * 60_000 }) : null), [api]);
  const [quick, setQuick] = useState(null); // the long-pressed row
  const [viewer, setViewer] = useState(null); // the row whose photos are open
  const [find, setFind] = useState(null); // { r, loading, error, result, picking }
  const fileRef = useRef(null);
  const replaceFor = useRef(null); // the row a picked photo is for
  const [progress, setProgress] = useState(null); // "Approving 230/574" while a bulk action runs
  const [selSaved, setSelSaved] = useState(true); // false while a save is pending or failed
  const [selLabel, setSelLabel] = useState(su.selLabel || null); // e.g. "Recovered selection": shown on its own, pre-ticked
  const [onlySel, setOnlySel] = useState(!!su.onlySel);
  const [updateReady, setUpdateReady] = useState(false);
  const viewerAt = useRef(su.viewer ? su.viewer.id : null); // the photo open in the viewer
  const restored = useRef(false); // the saved selection has been put back (never saved over before that)
  const toastTimer = useRef(null);
  const tab = tabPicked || (main && ((main.counts && main.counts.newArrivals) || (main.newArrivals && main.newArrivals.length)) ? "newArrivals" : "review");
  const tabRef = useRef(tab);
  tabRef.current = tab;
  // Chosen once, on the first load: approving the last New Arrival never flips the screen to another tab.
  // (the server's first answer, never the phone's older copy: yesterday's copy says "no New Arrivals")
  useEffect(() => { if (main && !main.cached && !tabPicked) setTab(tab); }, [main]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving a tab, refresh, pull to refresh, the "N new" bar: the settled rows go and the order is taken afresh.
  const resync = (keys) => {
    const ks = new Set(keys);
    for (const k of ks) delete frozen.current[k];
    setSettled((m) => { if (![...m.values()].some((e) => ks.has(e.key))) return m; const n = new Map(m); for (const [pid, e] of m) if (ks.has(e.key)) n.delete(pid); return n; });
    touched.current = new Set();
    setSyncN((n) => n + 1);
  };
  const goTab = (next) => { resync([tabRef.current, next, "under"]); setTab(next); setSched(false); clearSel(); };
  // Every Approve, Reject and bulk action: a toast with Undo for 6 seconds that fully reverses it.
  const showToast = (text, undo) => {
    clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(null), UNDO_MS);
  };
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const ticket = useRef(0);
  // Every re-read is QUIET: the rows are replaced in place and the screen stays on the same row.
  const keepAnchor = useRef(null);
  const patches = useRef(new Map()); // taps the server's list may not hold yet (withPatches)
  // BACK AFTER A LONG TIME AWAY (13 Dec 2026): the held order is hours old — 63 New Arrivals sat behind the
  // "N new" bar and the tab looked like 4. Away QUIET_AFTER_HIDDEN_MS or more: the read made on coming back
  // (and only that one) takes the newest order, as on opening the card — while he is still at the top with
  // nothing ticked, tapped, approved or changed on screen. Otherwise nothing moves (the bar), and Undo stays.
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const lastTouch = useRef(0);    // his last touch or scroll (a finger on the screen: nothing moves)
  const openNow = useRef(false);  // a photo, popup, the stage sheet, Scheduling or Select mode is open
  const boxesOpen = useRef(0);    // Find box / Upload box panels open on the rows
  const tapRef = useRef(false); // a tap still on its way to the server (its row is not settled yet)
  tapRef.current = busy || pending.size > 0;
  // retake: true (coming back to the card), or the ms without a touch it needs, judged when the answer is in hand
  const mayRetake = (retake) => !openNow.current && boxesOpen.current === 0 && Date.now() - lastTouch.current >= (retake === true ? 1500 : retake) && !tapRef.current && !selectedRef.current.size && !settledRef.current.size && !touched.current.size && !(typeof window !== "undefined" && (window.scrollY || 0) >= 50);
  // The first paint was the phone's own copy and he has done nothing on it yet: the server's answer may take the order.
  const untouchedAtTop = () => !settledRef.current.size && !touched.current.size && !selectedRef.current.size && !(typeof window !== "undefined" && (window.scrollY || 0) >= 50) && !(Number(su.scrollY) >= 50 && !placeApplied.current);
  // (the data first, then the order let go: the other way round, a render in between would freeze the old rows again)
  const swapIn = (d, wantRetake = false) => { const retake = wantRetake && mayRetake(wantRetake); keepAnchor.current = retake ? null : visibleAnchor(); setMain(d); setError(null); if (retake) resync([tabRef.current, "under"]); };
  // The whole main view computed now (bfCampaignList, no view): after an action whose answer carries no row
  // (bulk, Approve all 30+, Undo, a new photo), on ↻, and when the precomputed list cannot be read.
  const reading = useRef(0); // reads on their way: the live check never overtakes (and so drops) one on a slow line
  const counted = (p) => { reading.current += 1; return p.finally(() => { reading.current -= 1; }); };
  const loadFull = useCallback(({ retake = false } = {}) => {
    const t = ++ticket.current;
    const asked = serverNowMs();
    return counted(api.list("main").then((d) => {
      if (t !== ticket.current) return null;
      for (const [pid, p] of [...patches.current]) if (p.at < asked) patches.current.delete(pid); // computed after those taps
      swapIn(withPatches({ ...d, full: true }, patches.current, null), retake);
      return null;
    }, (e) => { if (t === ticket.current) setError(e?.message || String(e)); return null; }));
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  // The precomputed list: the head (counts + first page of each tab). On a refresh, the pages that were on
  // the card come back too and swap in one go; when the server's list has not changed, no rows are read.
  // → the head (or null).
  const load = useCallback(({ force = false, again = false, retake = false, headRetry = false, noFull = false, fullIf = null } = {}) => {
    if (!useIndex) return loadFull({ retake });
    const t = ++ticket.current;
    return counted(api.head().then(async (h) => {
      if (t !== ticket.current) return h;
      // A server without the precomputed list answers with the whole list: use it as it is.
      if (!h || !h.first || !h.counts) {
        if (h && Array.isArray(h.review)) { swapIn({ ...h, full: true }, retake); return null; }
        throw new Error("no list");
      }
      const base = mainRef.current;
      const live = { selection: h.selection || null, brain: h.brain || null, dirty: !!h.dirty };
      if (base && !base.full && !base.partial && base.indexAt === h.at && !force) {
        const letGo = retake && mayRetake(retake); // no newer list, but rows may still be held back from before
        setMain((d) => (d ? { ...d, ...live, totals: h.totals || d.totals, cached: false } : d));
        setError(null);
        if (letGo) resync([tabRef.current, "under"]);
        return h;
      }
      // SHOWN THE MOMENT IT ARRIVES (S89, 17 Dec 2026). This used to wait until every row ever loaded, in every tab,
      // had been read again: 2,022 Posted rows, ~4 MB in 12 steps, one after the other. On 16 Dec none of those runs
      // finished before he left or refreshed (each retry began again from nothing), so the day's new stock was in his
      // phone's hand and never drawn. Now the answer is drawn at once. Only the tab he is LOOKING AT has its further
      // rows read again (its older ones stay below meanwhile); the other tabs load theirs as he scrolls, as on opening.
      const cur = tabRef.current;
      const size = Number(h.pageSize) || 25;
      const want = base ? Math.min(Math.ceil((Number(h.counts && h.counts[cur]) || 0) / size), Math.ceil(rowsOf(base, cur).length / size)) : 1;
      const fresh = fromHead(h);
      // The order is about to be taken afresh (nothing on screen to keep): no older rows are needed below.
      const atStart = !base || (base.cached ? untouchedAtTop() : !!retake && mayRetake(retake));
      const full = !!fullIf && fullIf(h); // (↻ on a list that is behind: the whole list comes next, so no pages are read for it)
      if (want <= 1 || atStart) { swapIn(withPatches(fresh, patches.current, h.at), retake); if (full) await loadFull(); return h; }
      const inHead = new Set(allRowsOf(fresh).map((r) => r.pid));
      swapIn(withPatches({ ...fresh, partial: cur, headRows: rowsOf(fresh, cur).length, [cur]: [...rowsOf(fresh, cur), ...rowsOf(base, cur).filter((r) => !inHead.has(r.pid))] }, patches.current, h.at), retake);
      if (full) { await loadFull(); return h; }
      try {
        let next = fresh;
        for (let from = 1; from < want; from += 8) {
          const n = Math.min(8, want - from);
          const res = await api.pages(cur, from, n);
          if (t !== ticket.current) return h;
          const nx = addPages(next, { ...res, n });
          if (nx === null) return again ? h : load({ force, again: true, retake, noFull }); // rebuilt meanwhile: once more
          next = nx;
        }
        // Onto the card as it is now: another tab may have loaded more of its rows meanwhile.
        const now = mainRef.current;
        swapIn(withPatches({ ...now, [cur]: next[cur], pages: { ...now.pages, [cur]: next.pages[cur] }, ends: { ...(now.ends || {}), [cur]: !!(next.ends && next.ends[cur]) }, partial: null }, patches.current, h.at), retake);
      } catch { /* the new list is on the card already; the older rows are read again at the next check */ }
      return h;
    }).catch((e) => {
      if (t !== ticket.current) return null;
      if (noFull) { setError(e?.message || String(e)); return null; } // (its own retry: the 4 MB list is not asked for each time)
      return headRetry ? loadFull({ retake }) : load({ force, again, retake, fullIf, headRetry: true });
    }));
  }, [api, useIndex, loadFull]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (keepAnchor.current) { scrollToAnchor(keepAnchor.current); keepAnchor.current = null; } }, [main, syncN]);
  // More rows of a tab as he scrolls (n pages at a time). A list rebuilt meanwhile: one quiet refresh.
  const loadingMore = useRef({});
  const loadMore = useCallback(async (tb, n = 2) => {
    const d = mainRef.current;
    if (!useIndex || !d || isComplete(d, tb) || loadingMore.current[tb]) return;
    // This tab's older rows are still to be read again: load does it (one already on its way is left to finish).
    if (d.partial === tb) { if (reading.current > 0) return; loadingMore.current[tb] = true; try { await load(); } finally { loadingMore.current[tb] = false; } return; }
    loadingMore.current[tb] = true;
    try {
      const from = (d.pages && d.pages[tb]) || 0;
      const res = await api.pages(tb, from, n);
      const added = addPages(mainRef.current, { ...res, n });
      if (added === null) { await load(); return; }
      if (added !== mainRef.current) setMain(withPatches(added, patches.current, added.indexAt));
    } catch (e) { setNote(e?.message || String(e)); }
    finally { loadingMore.current[tb] = false; }
  }, [api, useIndex, load]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Every row of a tab (before Approve all 30+, a recovered selection on its own, or a row to come back to). */
  const ensureAll = useCallback(async (tb) => {
    // (waiting for a read already on its way counts less: a slow line is not a failure)
    for (let i = 0; i < 60 && !isComplete(mainRef.current, tb); i += reading.current > 0 ? 0.25 : 1) {
      const before = rowsOf(mainRef.current, tb).length;
      await loadMore(tb, 8);
      if (rowsOf(mainRef.current, tb).length === before && !isComplete(mainRef.current, tb)) await new Promise((r) => setTimeout(r, 300));
    }
    return isComplete(mainRef.current, tb);
  }, [loadMore]);
  // The "Loading more…" line under the last loaded row: when it comes within MORE_AHEAD_PX, the next pages.
  const moreRef = useRef(null);
  const checkMore = useCallback(() => {
    const el = moreRef.current;
    if (!el || typeof el.getBoundingClientRect !== "function" || typeof window === "undefined") return;
    if (el.getBoundingClientRect().top < (window.innerHeight || 800) + MORE_AHEAD_PX) loadMore(tabRef.current);
  }, [loadMore]);
  useEffect(() => {
    if (typeof window === "undefined" || typeof requestAnimationFrame === "undefined") return undefined;
    let raf = 0;
    const on = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; checkMore(); }); };
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); if (raf) cancelAnimationFrame(raf); };
  }, [checkMore]);
  // After taps, one quiet check of the server's list a moment after the last tap — and again while the
  // server is still rebuilding it (the tap's row is already patched in place).
  const soonTimer = useRef(null);
  const loadSoon = useCallback((tries = 0) => {
    clearTimeout(soonTimer.current);
    soonTimer.current = setTimeout(() => {
      Promise.resolve(load()).then((h) => { if (useIndex && h && h.dirty && tries < SOON_TRIES) loadSoon(tries + 1); });
    }, TAP_REFRESH_MS);
  }, [load, useIndex]);
  useEffect(() => () => clearTimeout(soonTimer.current), []);
  useEffect(() => { checkMore(); }, [main, tab, checkMore]);
  const underTicket = useRef(0);
  const loadUnder = useCallback(() => {
    const t = ++underTicket.current;
    return api.list("under").then((d) => { if (t === underTicket.current) setUnder(d); }, (e) => setNote(e?.message || String(e)));
  }, [api]);
  useEffect(() => { load(); }, [load]);
  // Reopened after the app was closed: the last list from the phone, drawn at once (the server's answer
  // replaces it quietly, changed rows only).
  useEffect(() => {
    let live = true;
    if (!mainRef.current) loadListIdb().then((d) => { if (live && d && !mainRef.current) setMain({ ...d, cached: true }); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // A refresh, crash or deploy never loses the ticks: the saved selection comes back on load.
  const tickRows = (d, sigs) => {
    const rows = new Map(allRowsOf(d).map((r) => [r.pid, { ...r, section: "main" }]));
    const m = new Map();
    for (const [pid, sig] of Object.entries(sigs)) m.set(pid, { ...(rows.get(pid) || { pid, name: pid }), sig });
    return m;
  };
  const serverSelSeen = useRef(false);
  useEffect(() => {
    if (!main) return;
    if (!restored.current) {
      // A list drawn from the phone carries an old copy of the server's ticks: wait for the server's own
      // answer, unless the phone holds this card's ticks.
      const deviceSel = su.sel && su.sel.sigs && Object.keys(su.sel.sigs).length ? su.sel : null;
      if (main.cached && !deviceSel) return;
      restored.current = true;
      if (!main.cached) serverSelSeen.current = true;
      // The device's copy of the ticks when it is newer than the server's.
      const pickedSel = pickSelection(main.cached ? null : main.selection, su.sel);
      const saved = pickedSel ? pickedSel.sigs : null;
      if (!saved || !Object.keys(saved).length) return;
      const m = tickRows(main, saved);
      notEdit.current.add(m);
      selAt.current = Number(pickedSel.at) || 0; // the ticks' own time, not now
      setSelected(m);
      // The phone's ticks won over the server's answer: they go up now.
      if (serverSelSeen.current && su.sel && pickedSel.sigs === su.sel.sigs && api.selSave) { pendingSel.current = { sigs: saved, label: pickedSel.label || null }; flushSel(); }
      setSelectMode(true);
      // Back on the tab that holds the ticks (a recovered selection is shown on To review) — unless the card
      // is coming back to the exact tab he was on.
      const naPids = new Set((main.newArrivals || []).map((r) => r.pid));
      const allNa = [...m.keys()].every((pid) => naPids.has(pid));
      const onlyIn = (tb) => (main[tb] || []).some((r) => m.has(r.pid)) && ![...m.keys()].some((pid) => (main.review || []).some((r) => r.pid === pid) || naPids.has(pid));
      if (!su.tab) setTab(allNa ? "newArrivals" : onlyIn("approved") ? "approved" : onlyIn("posted") ? "posted" : "review");
      if (pickedSel.label) { setSelLabel(pickedSel.label); if (!savedUi.current) setOnlySel(true); }
      else if (!savedUi.current) setNote(`${m.size} selected — your selection was kept`);
      return;
    }
    // The ticks were put back from the phone; the server's copy, once it answers, wins when it is newer.
    if (!main.cached && !serverSelSeen.current) {
      serverSelSeen.current = true;
      const sv = main.selection;
      if (sv && sv.sigs && Object.keys(sv.sigs).length && Number(sv.at || 0) > selAt.current) {
        const m = tickRows(main, sv.sigs);
        notEdit.current.add(m);
        selAt.current = Number(sv.at) || 0;
        setSelected(m);
        setSelectMode(true);
        if (sv.label) setSelLabel(sv.label);
      } else if (selected.size && api.selSave) {
        // The phone's ticks are the newer: now they go to the server.
        pendingSel.current = { sigs: Object.fromEntries([...selected.values()].map((r) => [r.pid, sigOfRow(r)])), label: selLabel };
        flushSel();
      }
    }
  }, [main]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (showUnder && !under) loadUnder(); }, [showUnder, under, loadUnder]);

  // A tap answers with the product's new row: it moves between tabs (or leaves, if rejected) at once.
  const patch = (pid, row, rejected) => {
    const fix = (d) => applyRow(d, pid, row, rejected);
    // A list read already on its way predates this tap: it must not bring the row back (review, PR #945).
    ticket.current++; underTicket.current++;
    // Kept until the server's precomputed list holds it (a list built before the tap never undoes it).
    patches.current.set(pid, { row, rejected: !!rejected, at: serverNowMs() });
    setMain(fix); setUnder(fix);
  };
  // pid: only that product's buttons wait. Either way they come back after BUSY_MAX_MS, answer or no answer.
  const hold = (pid) => {
    if (pid) setPending((s) => new Set(s).add(pid)); else setBusy(true);
    let done = false;
    const free = () => { if (done) return; done = true; clearTimeout(t); if (pid) setPending((s) => { const n = new Set(s); n.delete(pid); return n; }); else setBusy(false); };
    const t = setTimeout(free, BUSY_MAX_MS);
    return free;
  };
  const run = async (fn, { reload = false, undo = null, pid = null } = {}) => {
    const free = hold(pid); setNote(null);
    try {
      const r = await fn();
      // The photo truly changed since he looked (stale): that one card reloads in place with the photo it shows now.
      if (r && r.ok === false) { setNote(r.refusal); if (r.stale && r.pid && r.row) { touched.current.add(r.pid); patch(r.pid, r.row, false); } }
      else {
        if (r && r.pid) {
          const old = findRow(r.pid);
          patch(r.pid, r.row, r.rejected);
          // Sent to another tab (or rejected): it stays where it was, greyed, with what happened and Undo.
          if (old && (r.rejected || !r.row || r.row.tab !== old.tab)) settle([{ pid: r.pid, row: old, label: settledLabel(r.row, r.rejected), undo: r.undo ? undoWith(r.undo) : null }]);
          else touched.current.add(r.pid);
        }
        if (undo) { const u = undo(r); if (u) showToast(u.text, u.reverse); }
      }
      // The row was patched in place; the main view (totals, Approved tab) is re-read quietly a moment after
      // the last tap — never the long under-13 list, never a reload.
      if (reload) loadFull(); else if (r && r.pid) loadSoon();
      if (reload && showUnder) loadUnder();
    } catch (e) { setNote(e?.message || String(e)); loadFull(); }
    finally { free(); }
  };
  // The row as the card shows it now (main tabs or the under-13 list), before a tap changes it.
  const findRow = (pid) => {
    const m = allRowsOf(mainRef.current).find((x) => x.pid === pid);
    if (m) return { ...m, section: "main" };
    const u = ((under && under.review) || []).find((x) => x.pid === pid);
    return u ? { ...u, section: "under" } : null;
  };
  const settle = (entries) => {
    setSettled((m) => {
      const n = new Map(m);
      for (const e of entries) n.set(e.pid, { label: e.label, undo: e.undo || null, row: e.row, key: e.row && e.row.section === "under" ? "under" : tabRef.current });
      return n;
    });
    // A settled row is never still ticked (a later bulk action would send it again).
    setSelected((m) => (entries.some((e) => m.has(e.pid)) ? new Map([...m].filter(([pid]) => !entries.some((e) => e.pid === pid))) : m));
  };
  const settledRef = useRef(settled);
  settledRef.current = settled;
  // An undone row leaves its grey state once the list really shows it back where it was (a dropped, stale re-read
  // never clears it early).
  useEffect(() => {
    if (!main) return;
    const back = [...settled].filter(([pid, e]) => e.undone && (rowsOf(main, e.row && e.row.tab).some((x) => x.pid === pid) || (e.key === "under" && ((under && under.review) || []).some((x) => x.pid === pid))));
    if (!back.length) return;
    setSettled((m) => { const n = new Map(m); for (const [pid] of back) { n.delete(pid); touched.current.add(pid); } return n; });
  }, [main, under, settled]); // eslint-disable-line react-hooks/exhaustive-deps
  // Undo puts each product back to exactly what it was (and refuses one that changed since). From the toast or from
  // the settled row itself; the row comes back to life in the same place once the list is re-read.
  const undoWith = (items) => async () => {
    setToast(null);
    const pids = Object.keys(items || {});
    const mark = (fn) => setSettled((m) => { if (!pids.some((p) => m.has(p))) return m; const n = new Map(m); for (const p of pids) if (n.has(p)) fn(n, p); return n; });
    mark((n, p) => n.set(p, { ...n.get(p), undoing: true }));
    const free = hold(null); setNote(null);
    let refused = new Set(), failed = false;
    try {
      const r = await api.undo(items);
      if (r && r.ok === false) { failed = true; setNote(r.refusal || "Not undone — try again"); }
      else {
        refused = new Set(((r && r.refused) || []).map((x) => (x && x.pid) || x));
        if (refused.size) setNote(`${refused.size} not undone — changed since`);
      }
    } catch (e) { failed = true; setNote(e?.message || String(e)); }
    // Failed: the row keeps its Undo, to try again. Refused (changed since): no Undo. Done: grey until the list
    // shows it back (the effect above).
    mark((n, p) => n.set(p, failed ? { ...n.get(p), undoing: false } : refused.has(p) ? { ...n.get(p), undoing: false, undo: null } : { ...n.get(p), undone: true, undoing: false, undo: null, label: "Undone ✓" }));
    if (!failed) setTimeout(() => setSettled((m) => { const n = new Map(m); let ch = false; for (const p of pids) { const e = n.get(p); if (e && e.undone) { n.delete(p); touched.current.add(p); ch = true; } } return ch ? n : m; }), UNDONE_HOLD_MS);
    try { await loadFull(); if (showUnder) await loadUnder(); } finally { free(); }
  };
  const undoOne = (items, pid) => (items && items[pid] ? undoWith({ [pid]: items[pid] }) : null);
  const sigOfRow = (r) => r.sig || (r.use === "generated" ? r.genId : "current");
  // Never auto-reloaded onto a new deploy while anything is ticked or a bulk action runs (a deploy once wiped 574 ticks).
  useEffect(() => { setUpdateBusy("bf-selection", selected.size > 0 || !!progress); }, [selected, progress]);
  useEffect(() => () => setUpdateBusy("bf-selection", false), []);
  // NEVER reloaded under Junid while the card is open — not on a new deploy, not when he switches apps. A new
  // version shows "Update ready, tap to refresh" at the top instead (the app's own pill stays hidden here).
  useEffect(() => {
    setUpdateBusy("bf-card-open", true);
    setUpdateBannerHost("bf-card", true);
    const off = onUpdateAvailable(setUpdateReady);
    return () => { off(); setUpdateBusy("bf-card-open", false); setUpdateBannerHost("bf-card", false); };
  }, []);
  // ── his place, kept on the device ────────────────────────────────────────
  // The ticks' own time: stamped when the selection CHANGES (never by a scroll), so an old phone copy never
  // beats a newer server selection after a kill (review, PR #945).
  const selAt = useRef(su.sel ? Number(su.sel.at) || 0 : 0);
  const selFirst = useRef(true);
  useEffect(() => { if (selFirst.current) { selFirst.current = false; return; } if (!notEdit.current.has(selected)) selAt.current = serverNowMs(); }, [selected]);
  const placeApplied = useRef(!savedUi.current); // nothing to put back: saving may start at once
  const place = useRef({});
  place.current = { tab, selectMode, showUnder, onlySel, selLabel, viewer, find, selected };
  const savePlace = useCallback(() => {
    if (!restored.current || !placeApplied.current) return; // never save over the place before it has been put back
    const p = place.current;
    const hs = {};
    for (const [k, h] of heights.current) hs[k] = h;
    saveUi({
      tab: p.tab, scrollY: typeof window !== "undefined" ? Math.round(window.scrollY || 0) : 0, anchor: visibleAnchor(),
      selectMode: !!p.selectMode, showUnder: !!p.showUnder, onlySel: !!p.onlySel, selLabel: p.selLabel || null,
      sel: { at: selAt.current, sigs: Object.fromEntries([...p.selected.values()].map((r) => [r.pid, r.sig || (r.use === "generated" ? r.genId : "current")])), label: p.selLabel || null },
      viewer: p.viewer ? { pid: p.viewer.pid, id: viewerAt.current } : null,
      findPid: p.find && p.find.result ? p.find.r.pid : null,
      heights: hs,
    });
  }, []);
  useEffect(() => { savePlace(); }, [tab, selectMode, showUnder, onlySel, selLabel, viewer, find, selected, savePlace]);
  useEffect(() => { if (find && find.result) saveFind(find.r.pid, find.result); }, [find]);
  // The list the server last sent, for an instant first paint after a reload (saved a moment after it changes).
  // Also kept in IndexedDB, so reopening the app draws it at once.
  const listToKeep = (d) => { const { cached, headRows, ...rest } = d; const p = rest.partial; return p ? { ...rest, partial: null, [p]: rowsOf(rest, p).slice(0, headRows) } : rest; }; // eslint-disable-line no-unused-vars
  useEffect(() => { if (!main || main.cached) return undefined; const t = setTimeout(() => { const k = listToKeep(main); saveList(k); saveListIdb(k); }, 1500); return () => clearTimeout(t); }, [main]);
  const hiddenAt = useRef(null);
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return undefined;
    let t = null;
    const onScroll = () => { clearTimeout(t); t = setTimeout(savePlace, 400); };
    const onVis = () => {
      if (document.visibilityState === "hidden") { hiddenAt.current = Date.now(); savePlace(); flushSel(); return; }
      // Back: nothing is reloaded. After a minute away, one quiet check of the server's precomputed list:
      // when it changed, the rows on the card are swapped in place (same tab, same row, same ticks).
      const away = hiddenAt.current ? Date.now() - hiddenAt.current : 0;
      hiddenAt.current = null;
      // A photo waited for since before he left, for longer than a photo takes: the card stops waiting (NO FROZEN CARD).
      if (away >= GEN_BACK_MS) for (const [, g] of genRelease.current) if (Date.now() - g.at >= GEN_BACK_MS) g.release();
      if (away >= (useIndex ? BACK_REFRESH_MS : QUIET_AFTER_HIDDEN_MS)) load({ retake: away >= QUIET_AFTER_HIDDEN_MS });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    const onHide = () => { savePlace(); flushSel(); };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVis);
    return () => { clearTimeout(t); window.removeEventListener("scroll", onScroll); window.removeEventListener("pagehide", onHide); document.removeEventListener("visibilitychange", onVis); };
  }, [savePlace, load]); // eslint-disable-line react-hooks/exhaustive-deps
  // Put him back on the same row, with the photo or popup he had open (once, on the first list).
  const placeBack = useRef(false);
  useEffect(() => {
    // With "Show under 13" open the page is only full height once that list is here.
    if (placeBack.current || !main || !savedUi.current || (su.showUnder && !under)) return;
    const all = allRowsOf(main).map((r) => ({ ...r, section: "main" }))
      .concat(((under && under.review) || []).map((r) => ({ ...r, section: "under" })));
    // The row (or open photo) he was on is further down than the rows loaded so far: load that tab first.
    const need = [su.anchor && su.anchor.pid, su.viewer && su.viewer.pid].filter(Boolean);
    const sTab = su.tab || tab;
    if (need.some((pid) => !all.some((r) => r.pid === pid)) && !isComplete(main, sTab)) { ensureAll(sTab); return; }
    placeBack.current = true;
    if (su.viewer) { const r = all.find((x) => x.pid === su.viewer.pid); if (r) setViewer({ ...r, startId: su.viewer.id }); }
    if (su.findPid) { const r = all.find((x) => x.pid === su.findPid); const res = loadFind(su.findPid); if (r && res) setFind({ r, result: res }); }
    if (typeof window === "undefined" || typeof requestAnimationFrame === "undefined") { placeApplied.current = true; return; }
    if (su.scrollY) window.scrollTo(0, su.scrollY);
    // The anchored row is drawn once the list has laid out: try for a few frames, then saving resumes.
    let tries = 0;
    const settle = () => {
      const found = scrollToAnchor(su.anchor);
      if ((!found || tries < 2) && tries++ < 20) { if (!found && su.scrollY) window.scrollTo(0, su.scrollY); requestAnimationFrame(settle); return; }
      placeApplied.current = true;
    };
    requestAnimationFrame(settle);
  }, [main, under]); // eslint-disable-line react-hooks/exhaustive-deps
  const refreshForUpdate = () => { savePlace(); saveList(main); applyUpdate(); };
  // EVERY TICK IS SAVED ON THE SERVER (selection/{uid}): a moment after the last tick, and at once when
  // the card is hidden (he switched apps) or closed.
  const saveTimer = useRef(null);
  const pendingSel = useRef(null); // the newest selection not yet on the server
  const selInFlight = useRef(false);
  // One save at a time; a newer selection waits and goes next; a failed save is retried only while it is
  // still the newest (an older answer never brings back older ticks).
  const flushSel = useCallback(() => {
    clearTimeout(saveTimer.current);
    if (selInFlight.current || !api.selSave) return;
    const p = pendingSel.current;
    if (!p) return;
    pendingSel.current = null;
    selInFlight.current = true;
    api.selSave(p.sigs, p.label).then(() => {
      selInFlight.current = false;
      if (pendingSel.current) flushSel(); else setSelSaved(true);
    }, () => {
      selInFlight.current = false;
      if (pendingSel.current) { flushSel(); return; }
      pendingSel.current = p;
      saveTimer.current = setTimeout(flushSel, 5000);
    });
  }, [api]);
  useEffect(() => {
    if (!restored.current || !api.selSave) return undefined;
    // A selection the card made itself (ticks put back, the server's copy, rows filled in) is not saved by
    // itself: the server already has it, or (put back from the phone) it may be older than the server's.
    if (notEdit.current.has(selected)) return undefined;
    setSelSaved(false);
    pendingSel.current = { sigs: Object.fromEntries([...selected.values()].map((r) => [r.pid, sigOfRow(r)])), label: selected.size ? selLabel : null };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flushSel, SAVE_MS);
    return undefined;
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ticks put back before their rows were loaded are filled in as the rows arrive (Generate needs the row).
  useEffect(() => {
    if (!main || !selected.size) return;
    const rows = new Map(allRowsOf(main).map((r) => [r.pid, r]));
    let changed = false;
    const m = new Map();
    for (const [pid, r] of selected) {
      const full = !r.tab && rows.get(pid);
      if (full) { changed = true; m.set(pid, { ...full, section: "main", sig: r.sig }); } else m.set(pid, r);
    }
    if (!changed) return;
    notEdit.current.add(m);
    setSelected(m);
  }, [main]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the card (←) with a tick not yet sent: sent now.
  useEffect(() => () => { flushSel(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // look: chosen once for a bulk batch; a single tap (row button, Failed-retry, long-press sheet) asks here.
  // boxKey (Find box): Black Friday's Generate with the brand box he picked in place of the plain/brown box.
  // A Find box photo that failed: its Retry uses the same brand box (kept on this device for this visit).
  const lastBox = useRef({});
  // ONE TAP = ONE PAID PHOTO (Junid, 6 Dec 2026): a second tap on the same product while its first is still being
  // asked for or made does nothing (the server's claim refuses a second call too, before anything is paid).
  const genRunning = useRef(new Set());
  // NO FROZEN CARD (S38, Junid 7 Dec 2026 22:31): pid → release() for a photo being waited for. Called when he comes
  // back to the app after a while away (a phone's connection often dies in the background without ending).
  const genRelease = useRef(new Map());
  // The screen closed: no wait timer is left running, and nothing that lands later touches it (CodeRabbit, PR #1138).
  const genLive = useRef(true);
  useEffect(() => { genLive.current = true; const m = genRelease.current; return () => { genLive.current = false; for (const [, g] of m) { clearTimeout(g.timer); g.release(); } m.clear(); }; }, []);
  const generate = async (r, chosen, boxKey = null) => {
    touched.current.add(r.pid);
    if (genRunning.current.has(r.pid)) {
      // Already being made (a tap while a batch had it queued): the batch's "Queued…" is not left on the card.
      setGens((x) => { if (x[r.pid] !== "Queued…") return x; const n = { ...x }; delete n[r.pid]; return n; });
      return;
    }
    genRunning.current.add(r.pid);
    try { await generateOnce(r, chosen, boxKey); } finally { genRunning.current.delete(r.pid); genRelease.current.delete(r.pid); }
  };
  const generateOnce = async (r, chosen, boxKey = null) => {
    // Concrete is clothing only: anything else is made in Marathon straight away, and the card says so.
    const clothing = concreteCapable(r);
    // A New Arrival's photo is made by New Arrivals' own studio — the one that runs the stages (Photoroom + Gemini).
    // (A Find box photo is always made by Black Friday's Generate — the one that takes the box.)
    const na = !boxKey && r.tab === "newArrivals" && r.naStudio && !!api.generateNa;
    // THE STAGE SHEET AT EVERY SINGLE TAP (3 Dec 2026): the three tiles, with the house style in Gemini's. Concrete is
    // clothing only (anything else: Marathon alone). A batch asked once (chosen) is not asked again per row.
    // Regenerate starts on the house the product last used; a first Generate on its division.
    const picked = chosen ? { look: clothing ? chosen : "marathon", pipeline: null }
      : await askStages({ defaultLook: clothing ? startLookFor(r) : "marathon", name: r.name, need: concretePlateNeed(r), concrete: clothing });
    const look = picked ? picked.look : null;
    // The stages go to WHICHEVER generator makes the photo (3 Dec 2026): Ironing and Ghost on every product — bags,
    // caps, sneakers with his own photo — not only on a New Arrival made by New Arrivals' studio.
    const pipeline = picked ? picked.pipeline : null;
    if (!look) { setGens((x) => { if (x[r.pid] !== "Queued…") return x; const n = { ...x }; delete n[r.pid]; return n; }); return; }
    setGens((x) => ({ ...x, [r.pid]: "Starting…" }));
    // A notice about this product's LAST attempt (a trial, a failure) is not left standing over the new one.
    setNote((n) => (typeof n === "string" && n.startsWith(`${r.name}:`) ? null : n));
    // A New Arrival's photo is made by New Arrivals' own studio, on the New Arrivals item.
    // Every other row (any kind, or one with his own photo / a Black Friday photo): Black Friday's Generate —
    // the same shared generator. r.naStudio is set by the server.
    const make = na ? (pid, _s, o) => api.generateNa(pid, o) : api.generate;
    // NO FROZEN CARD (S38, Junid 7 Dec 2026 22:31): the card waits for the photo at most GEN_STUCK_MS (a photo takes
    // about a minute), or until he comes back to the app after a while away. Then its buttons are back, with a plain
    // line; a photo still being made lands on the card by itself (the server's claim still stops a second paid one).
    let stuckTimer = null;
    // waiting: this attempt still owns the card's progress line (CodeRabbit, PR #1138) — once the card stopped
    // waiting, a late progress message never puts "Thinking…" (and the disabled buttons) back.
    let waiting = true;
    const stuck = new Promise((res) => {
      stuckTimer = setTimeout(() => res(GEN_STUCK), GEN_STUCK_MS);
      genRelease.current.set(r.pid, { at: Date.now(), timer: stuckTimer, release: () => res(GEN_STUCK) });
    });
    const reread = () => { if (!genLive.current) return; loadFull(); if (showUnder) loadUnder(); };
    try {
      const running = make(r.pid, r.section, { look, ...(pipeline ? { pipeline } : {}), ...(boxKey ? { boxKey } : {}), onEvent: (ev) => { if (!waiting || !genLive.current) return; if (ev && ev.text && ev.type !== "thought") setGens((x) => ({ ...x, [r.pid]: String(ev.text).slice(0, 80) })); else if (ev && ev.type === "thought") setGens((x) => (x[r.pid] === "Thinking…" ? x : { ...x, [r.pid]: "Thinking…" })); } });
      Promise.resolve(running).catch(() => {}); // a late failure after the card stopped waiting is not an unhandled error
      const res = await Promise.race([running, stuck]);
      if (res === GEN_STUCK) {
        waiting = false;
        if (!genLive.current) return; // the screen was closed while it waited
        setNote(`${r.name}: ${GEN_STUCK_NOTE}`);
        setGens((x) => { const n = { ...x }; delete n[r.pid]; return n; });
        // When the photo lands — or fails — later, the list is read again so the row shows it (and is not left busy).
        Promise.resolve(running).then(reread, reread);
        reread();
        return;
      }
      // (S38-BOXFIX, 6 Dec 2026: Gemini's thought text — "**Verifying Instruction Compliance** I've confirmed…" — was
      // drawn over the photo while it worked and looked like the photo itself. Only plain status words go there now.)
      delete lastBox.current[r.pid];
      // WHAT THE RUN COST, on every result (Junid, 3 Dec 2026).
      const zar = Number(res?.costZar);
      const cost = Number.isFinite(zar) && zar > 0 ? ` Cost: ${res.costEstimated ? "~" : ""}R${zar.toFixed(2)}.` : "";
      if (pipeline && res && !Array.isArray(res.ran) && pipeline.stages.some((s) => s.enabled && s.stage !== "gemini")) setNote(`${r.name}: only Gemini ran — the stages you chose were NOT applied.${cost}`);
      else if (cost) setNote(`${r.name}: photo made.${cost}`);
    }
    catch (e) { setNote(`${r.name}: ${e?.message || String(e)}`); if (boxKey) lastBox.current[r.pid] = boxKey; }
    finally { waiting = false; clearTimeout(stuckTimer); }
    if (!genLive.current) return;
    setGens((x) => { const n = { ...x }; delete n[r.pid]; return n; });
    loadFull(); if (showUnder) loadUnder();
  };
  const sec = (s) => (r) => ({ ...r, section: s });
  const on = {
    pending,
    approve: (r) => run(() => api.approve(r.pid, r.section, sigOfRow(r)), { pid: r.pid, undo: (x) => (x && x.undo ? { text: `Approved ${r.name}`, reverse: undoWith(x.undo) } : null) }),
    reject: (r) => run(() => api.reject(r.pid, r.section), { pid: r.pid, undo: (x) => (x && x.undo ? { text: `Rejected ${r.name}`, reverse: undoWith(x.undo) } : null) }),
    reset: (r) => run(() => api.reset(r.pid), { pid: r.pid }),
    repost: (r) => run(() => api.repost([r.pid]), { reload: true, pid: r.pid }),
    use: (r, use) => {
      // With his own photo on the card, "Use current photo" is THAT photo (= the replaced one); on a New Arrival it approves it.
      if (use === "current" && r.srcId && r.sig !== r.srcId) {
        if (r.tab === "newArrivals") return run(async () => { const u = await api.use(r.pid, "generated", r.srcId, r.section); if (u && u.ok === false) return u; return api.approve(r.pid, r.section, r.srcId); }, { pid: r.pid, undo: (x) => (x && x.undo ? { text: `Approved ${r.name} (your photo)`, reverse: undoWith(x.undo) } : null) });
        return run(() => api.use(r.pid, "generated", r.srcId, r.section), { pid: r.pid });
      }
      // A New Arrival: "Use current photo" approves it with the app's photo, as on the New Arrivals card (with Undo).
      if (r.tab === "newArrivals" && use === "current") return run(() => api.approve(r.pid, r.section, "current"), { pid: r.pid, undo: (x) => (x && x.undo ? { text: `Approved ${r.name} (current photo)`, reverse: undoWith(x.undo) } : null) });
      return run(() => api.use(r.pid, use, use === "generated" ? (r.aiGenId || r.genId) : null, r.section), { pid: r.pid });
    },
    generate: (r, chosen, boxKey = null) => (useQueue ? askThenQueue(r, boxKey) : generate(r, chosen, boxKey)),
    retry: (r) => on.generate(r, null, lastBox.current[r.pid] || null),
    boxApi: api.boxFind ? api : null,
    boxOpen: (o) => { boxesOpen.current += o ? 1 : -1; },
    boxOffers,
    gallery: (r) => { viewerAt.current = null; setNote(null); setViewer(r); },
    thumb: api.thumb,
    // Replace photo: the iPhone's own picker (Photo Library, Take Photo, Choose File).
    replace: (r) => { replaceFor.current = r; if (fileRef.current) { fileRef.current.value = ""; fileRef.current.click(); } },
    findOnline: (r) => {
      setFind({ r, loading: true });
      api.findOnline(r.pid).then((res) => setFind((f) => (f && f.r.pid === r.pid ? { r, result: res } : f)), (e) => setFind((f) => (f && f.r.pid === r.pid ? { r, error: e?.message || String(e) } : f)));
    },
    totals,
    toggle: (r) => setSelected((m) => { const n = new Map(m); if (n.has(r.pid)) n.delete(r.pid); else n.set(r.pid, r); return n; }),
    longPress: (r) => setQuick(r),
  };
  const uploadPicked = async (file) => {
    const r = replaceFor.current;
    replaceFor.current = null;
    if (!r || !file) return;
    touched.current.add(r.pid);
    setGens((x) => ({ ...x, [r.pid]: "Uploading your photo…" }));
    try {
      const b64 = await photoToBase64(file);
      const res = await api.photoUpload(r.pid, b64);
      setNote(res && res.kept ? `${r.name}: your photo is saved — it is approved with another photo, so tap its photo to switch.` : null);
    } catch (e) { setNote(`${r.name}: ${e?.message || String(e)}`); }
    setGens((x) => { const n = { ...x }; delete n[r.pid]; return n; });
    loadFull(); if (showUnder) loadUnder();
  };
  const pickOnline = async (r, c) => {
    touched.current.add(r.pid);
    setFind((f) => (f ? { ...f, picking: c.imageUrl } : f));
    try {
      const res = await api.pickOnline(r.pid, c);
      setFind(null);
      setNote(res && res.kept ? `${r.name}: the photo from ${c.site} is saved — it is approved with another photo, so tap its photo to switch.` : null);
      loadFull(); if (showUnder) loadUnder();
    } catch (e) { setFind((f) => (f ? { ...f, picking: null, error: e?.message || String(e) } : f)); }
  };
  const useFromViewer = (r, g, kind, { stay = false } = {}) => {
    if (!stay) setViewer(null);
    touched.current.add(r.pid);
    const approved = isApprovedRow(r);
    const undoOf = (text) => (x) => (x && x.undo ? { text, reverse: undoWith(x.undo) } : null);
    if (kind === "naApp") return run(async () => { if (r.bfPhoto || r.srcId) { const u = await api.use(r.pid, "current", null, r.section, { app: true }); if (u && u.ok === false) return u; } return api.approve(r.pid, r.section, "current"); }, { pid: r.pid, undo: undoOf(`Approved ${r.name} (app photo)`) });
    if (kind === "naBack") return run(() => api.use(r.pid, "current", null, r.section, { app: true }), { pid: r.pid });
    if (kind === "app") return run(() => api.use(r.pid, "current", null, r.section, { app: true, approve: approved }), { pid: r.pid, undo: approved ? undoOf(`Approved ${r.name} with the app photo`) : null });
    return run(() => api.use(r.pid, "generated", g.id, r.section, { approve: approved }), { pid: r.pid, undo: approved ? undoOf(`Approved ${r.name} with ${g.label}`) : null });
  };
  // Approve in the opened photo: exactly the photo on screen, then on to the next product.
  // A DOUBLE TAP never reaches the next product: it has just appeared under the same button, unseen.
  const steppedAt = useRef(0);
  const tooSoon = () => Date.now() - steppedAt.current < STEP_ARM_MS;
  const approveInViewer = (r, g, kind) => {
    if (tooSoon()) return null;
    steppedAt.current = Date.now();
    const undo = (x) => (x && x.undo ? { text: `Approved ${r.name}`, reverse: undoWith(x.undo) } : null);
    touched.current.add(r.pid);
    stepViewer(1, { orClose: true });
    dropReview(r.pid);
    if (kind === "shown") return on.approve(r);
    if (kind === "naApp") return useFromViewer(r, g, kind, { stay: true });
    if (kind === "naBack") return run(async () => { const u = await api.use(r.pid, "current", null, r.section, { app: true }); if (u && u.ok === false) return u; return api.approve(r.pid, r.section, u && u.row ? sigOfRow(u.row) : "na"); }, { pid: r.pid, undo });
    if (kind === "app") return run(() => api.use(r.pid, "current", null, r.section, { app: true, approve: true }), { pid: r.pid, undo });
    return run(() => api.use(r.pid, "generated", g.id, r.section, { approve: true }), { pid: r.pid, undo });
  };
  // THE STAGE SHEET AT EVERY SINGLE TAP (Junid, 3 Dec 2026): Photoroom Ironing, Photoroom Ghost, Gemini (with the
  // house style). He picks, taps Generate, and that is what the queue runs.
  const askMode = (r) => {
    const clothing = concreteCapable(r);
    return askStages({ defaultLook: clothing ? startLookFor(r) : "marathon", name: r.name, need: concretePlateNeed(r), concrete: clothing });
  };
  const askThenQueue = async (r, boxKey = null) => {
    if (genRunning.current.has(r.pid) || r.generating) return;
    const chosen = await askMode(r);
    if (chosen && chosen.look) await enqueue([r], { chosen, boxKey });
  };
  const stepRef = useRef(null);
  const regenerateInViewer = async (r) => {
    if (tooSoon()) return;
    const chosen = await askMode(r);
    if (!chosen || !chosen.look) return;
    steppedAt.current = Date.now();
    stepRef.current(1);
    dropReview(r.pid);
    enqueue([r], { chosen });
  };

  // ── the generate queue ─────────────────────────────────────────────────────
  // ── photos downloaded before he asks for them (photoStore.js) ───────────────
  const walk = useRef({ list: [], ix: -1 });
  // The open product and the next few, ahead of everything else.
  useEffect(() => {
    const { list, ix } = walk.current;
    if (!api.photos || !viewer || ix < 0) return;
    api.photos.want(list.slice(ix, ix + 1 + AHEAD).concat(list.slice(Math.max(0, ix - 1), ix)).flatMap(viewPhotos), { urgent: true });
  }, [api, viewer && viewer.pid]); // eslint-disable-line react-hooks/exhaustive-deps
  // Every generated photo on the card, as soon as it is there.
  useEffect(() => {
    if (!api.photos || !main) return;
    api.photos.want(generatedPhotos(queue.review.map((e) => e.row).concat(rowsOf(main, "newArrivals"), rowsOf(main, "review"), (under && under.review) || [])));
  }, [api, main, under, queue.review]); // eslint-disable-line react-hooks/exhaustive-deps
  // New Arrivals beyond the first page: their rows are read once (not drawn), for their photos.
  const naFetched = useRef(false);
  useEffect(() => {
    if (!api.photos || !useIndex || !main || main.cached || main.full || naFetched.current || isComplete(main, "newArrivals")) return;
    if (api.photos.ok && !api.photos.ok()) return;
    naFetched.current = true;
    // It reads the server (cost): once in NA_AHEAD_EVERY_MS on this phone, not at every open of the card.
    try {
      if (Date.now() - Number(globalThis.localStorage.getItem(NA_AHEAD_KEY) || 0) < NA_AHEAD_EVERY_MS) return;
      globalThis.localStorage.setItem(NA_AHEAD_KEY, String(Date.now()));
    } catch { /* no storage: once per open of the card */ }
    const at = main.indexAt;
    (async () => {
      for (let from = (main.pages && main.pages.newArrivals) || 1; from < NA_PREFETCH_PAGES; from += 8) {
        const res = await api.pages("newArrivals", from, 8);
        if (!res || res.rebuilt || (res.at && res.at !== at)) return;
        api.photos.want(generatedPhotos((res.pages || []).flatMap((p) => p.rows || [])));
        if ((res.pages || []).length < 8) return;
      }
    })().catch(() => {});
  }, [api, main, useIndex]);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const statusTicket = useRef(0);
  const waitingFor = useRef(new Set()); // queued as far as this phone knows
  const seenReview = useRef(new Map()); // pid → the finish time already put on the card
  const checkQueue = async () => {
    if (!useQueue) return;
    const t = ++statusTicket.current;
    let s;
    try { s = await api.genStatus(); } catch { return; } // offline: the cloud carries on; asked again later
    if (!s || t !== statusTicket.current) return;
    const queued = s.queued || [], review = s.review || [];
    // Every finished photo goes onto its row NOW, not when the server's list is next rebuilt.
    for (const e of review) {
      if (seenReview.current.get(e.pid) === e.at) continue;
      seenReview.current.set(e.pid, e.at);
      touched.current.add(e.pid);
      if (e.row) patch(e.pid, e.row, false);
    }
    const finished = [...waitingFor.current].filter((pid) => !queued.includes(pid));
    // WHAT THE RUN COST, on every result (Junid, 3 Dec 2026).
    const costs = review.filter((e) => finished.includes(e.pid) && Number(e.costZar) > 0).map((e) => `${e.row?.name || e.pid}: photo made. Cost: ${e.costEstimated ? "~" : ""}R${Number(e.costZar).toFixed(2)}.`);
    if (costs.length) setNote(costs.join(" "));
    waitingFor.current = new Set(queued);
    for (const pid of finished) touched.current.add(pid);
    queueRef.current = { queued, review };
    setQueue({ queued, review });
    if (finished.length) { loadFull(); if (showUnder) loadUnder(); }
  };
  const checkRef = useRef(checkQueue);
  checkRef.current = checkQueue;
  useEffect(() => {
    if (!useQueue) return undefined;
    checkRef.current();
    const vis = () => { if (typeof document !== "undefined" && document.visibilityState === "visible") checkRef.current(); };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", vis);
    return () => { if (typeof document !== "undefined") document.removeEventListener("visibilitychange", vis); };
  }, [useQueue]);
  useEffect(() => {
    if (!useQueue || !queue.queued.length) return undefined;
    const t = setInterval(() => { if (typeof document === "undefined" || document.visibilityState !== "hidden") checkRef.current(); }, QUEUE_POLL_MS);
    return () => clearInterval(t);
  }, [useQueue, queue.queued.length]);
  // chosen: { look, pipeline } as picked on the sheet.
  const enqueue = async (list, { chosen, boxKey = null }) => {
    const rows = list.filter((r) => !genRunning.current.has(r.pid) && !r.generating);
    if (!rows.length) return;
    for (const r of rows) { genRunning.current.add(r.pid); touched.current.add(r.pid); }
    const items = rows.map((r) => {
      const look = concreteCapable(r) ? chosen.look : "marathon";
      // A Find box photo that fails: its Retry uses the same brand box.
      if (boxKey) lastBox.current[r.pid] = boxKey; else delete lastBox.current[r.pid];
      return { pid: r.pid, section: r.section || "main", na: !boxKey && r.tab === "newArrivals" && !!r.naStudio, style: look, ...(chosen.pipeline ? { pipeline: chosen.pipeline } : {}), ...(boxKey ? { boxKey } : {}) };
    });
    setNote(null);
    setGens((x) => ({ ...x, ...Object.fromEntries(rows.map((r) => [r.pid, "Queued…"])) }));
    const clear = () => setGens((x) => { const n = { ...x }; for (const r of rows) delete n[r.pid]; return n; });
    try {
      for (let i = 0; i < items.length; i += QUEUE_CHUNK) {
        const res = await api.genQueue(items.slice(i, i + QUEUE_CHUNK));
        if (!res || res.ok === false) throw new Error((res && res.refusal) || "not queued — tap again");
      }
      for (const r of rows) {
        waitingFor.current.add(r.pid);
        const now = findRow(r.pid) || r;
        const { failed, ...rest } = now; // eslint-disable-line no-unused-vars
        patch(r.pid, { ...rest, queued: true, generating: true }, false);
      }
      setQueue((q) => ({ queued: [...new Set([...q.queued, ...rows.map((r) => r.pid)])], review: q.review.filter((e) => !rows.some((r) => r.pid === e.pid)) }));
      statusTicket.current++; // an answer asked for before this was queued is out of date
      checkRef.current();
    } catch (e) { setNote(`${rows.length === 1 ? rows[0].name : `${rows.length} products`}: ${e?.message || String(e)}`); }
    finally { clear(); for (const r of rows) genRunning.current.delete(r.pid); }
  };
  const dropReview = (pid) => {
    if (!queueRef.current.review.some((e) => e.pid === pid)) return;
    setQueue((q) => ({ ...q, review: q.review.filter((e) => e.pid !== pid) }));
  };
  const openReview = () => {
    const list = queueRef.current.review;
    if (!list.length) return;
    viewerAt.current = null;
    setNote(null);
    const rows = new Map(list.map((e) => [e.pid, { ...e.row, section: findRow(e.pid)?.section || "main", startId: e.startId }]));
    setViewer({ ...rows.get(list[0].pid), review: { pids: list.map((e) => e.pid), rows } });
  };

  // ── multi-select ───────────────────────────────────────────────────────────
  const picked = [...selected.values()];
  const clearSel = () => { setSelected(new Map()); setSelLabel(null); setOnlySel(false); };
  useEffect(() => { if (!selected.size && !settled.size && selLabel && !progress) { setSelLabel(null); setOnlySel(false); } }, [selected, settled, selLabel, progress]);
  // A recovered selection shown on its own needs every row of the tab.
  useEffect(() => { if (onlySel && selLabel && selected.size) ensureAll(tab); }, [onlySel, selLabel, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  // A bulk action, BULK_CHUNK at a time with progress ("Approving 230/574"). Only what the server confirmed
  // leaves the selection; on any failure the rest stays selected and the card says what failed — never silent.
  // Undo gets every product's entry from every chunk.
  const bulk = async ({ ing, ed, button, call, label }) => {
    const rows = [...selected.values()].filter((r) => !settledRef.current.has(r.pid) && !r._gone);
    const total = rows.length;
    const names = new Map(rows.map((r) => [r.pid, r.name || r.pid]));
    const undo = {}, refused = [];
    let doneN = 0, through = 0, failure = null;
    setBusy(true); setNote(null); setProgress(`${ing} 0/${total}`);
    try {
      for (let i = 0; i < total; i += BULK_CHUNK) {
        const part = rows.slice(i, i + BULK_CHUNK);
        let r;
        try { r = await call(part); } catch (e) { failure = e?.message || String(e); break; }
        if (!r || r.ok === false) { failure = (r && r.refusal) || "no answer from the server"; break; }
        const no = new Set((r.refused || []).map((x) => x.pid));
        refused.push(...(r.refused || []));
        Object.assign(undo, r.undo || {});
        doneN += (r.done || []).length;
        through += part.length;
        setSelected((m) => { const n = new Map(m); for (const row of part) if (!no.has(row.pid)) n.delete(row.pid); return n; });
        // Each one done stays where it was, greyed, with its own Undo.
        const ok = part.filter((row) => !no.has(row.pid));
        settle(ok.map((row) => ({ pid: row.pid, row: findRow(row.pid) || row, label, undo: undoOne(r.undo, row.pid) })));
        setProgress(`${ing} ${through}/${total}`);
      }
    } finally { setBusy(false); setProgress(null); }
    const say = [];
    if (failure) say.push(`${ed} ${doneN} of ${total}, then it stopped: ${failure}. The other ${total - through} are still selected — tap ${button} again.`);
    if (refused.length) say.push(`${refused.length} not ${ed.toLowerCase()} (still selected): ${refused.slice(0, 8).map((y) => `${names.get(y.pid) || y.pid}: ${y.refusal}`).join(" · ")}${refused.length > 8 ? " …" : ""}`);
    if (say.length) setNote(say.join(" "));
    if (Object.keys(undo).length) showToast(`${ed} ${doneN}`, undoWith(undo));
    loadFull(); if (showUnder) loadUnder();
  };
  const bulkApprove = () => bulk({ ing: "Approving", ed: "Approved", button: "Approve", label: "Approved ✓", call: (part) => api.approveMany(Object.fromEntries(part.map((r) => [r.pid, sigOfRow(r)]))) });
  const bulkRepost = () => bulk({ ing: "Queuing", ed: "Queued for repost", button: "Repost", label: "Repost queued ✓", call: (part) => api.repost(part.map((r) => r.pid)).then((r) => (r && r.ok ? { ...r, undo: {} } : r)) });
  const bulkRemove = () => bulk({ ing: "Removing", ed: "Back to To review", button: "Remove", label: "Back to To review ✓", call: (part) => api.resetMany(part.map((r) => r.pid)) });
  const bulkReject = () => bulk({ ing: "Rejecting", ed: "Rejected", button: "Reject", label: "Rejected ✓", call: (part) => api.rejectMany(part.map((r) => r.pid)) });
  // Generate for every selected product: queued, two at a time; AI spend updates as each lands.
  const bulkGenerate = async () => {
    // Never the same product twice: skip any already queued or being made.
    const queue = picked.filter((r) => !gens[r.pid] && !r.generating);
    if (!queue.length) return;
    // One question for the whole batch (none when nothing in it is clothing: all Marathon).
    const clothes = queue.filter(concreteCapable);
    const look = await askLook({ defaultLook: !clothes.length ? "marathon" : clothes.every((x) => startLookFor(x) === "concrete") ? "concrete" : defaultLookForAll(clothes), count: queue.length, concrete: clothes.length > 0 });
    if (!look) return;
    const marathonOnly = look === "concrete" && clothes.length < queue.length ? `${queue.length - clothes.length} not clothing: ${MARATHON_ONLY_NOTE}.` : null;
    if (marathonOnly) setNote(marathonOnly);
    clearSel();
    if (useQueue) { await enqueue(queue, { chosen: { look, pipeline: null } }); if (marathonOnly) setNote(marathonOnly); return; }
    setGens((g) => ({ ...g, ...Object.fromEntries(queue.map((r) => [r.pid, "Queued…"])) }));
    const worker = async () => { while (queue.length) { const x = queue.shift(); await generate(x, concreteCapable(x) ? look : "marathon"); } };
    await Promise.all([worker(), worker()]);
  };

  // ↻ and pull to refresh: the list read again, the settled rows go, the order is taken afresh.
  const refreshAll = async () => {
    if (totals) totals.stale();
    // The short list first (the counts and the first rows of every tab, in one small answer): on screen at once. The
    // whole list (4 MB) is computed only when the short one is behind, or old enough to miss a stock change.
    const fullIf = (h) => { resync([tabRef.current, "under"]); return !!h.dirty || serverNowMs() - Number(h.at || 0) >= FRESH_LIST_MS; };
    await Promise.all([load({ force: true, fullIf }), showUnder ? loadUnder() : null]);
    if (!useIndex || mayRetake(true)) resync([tabRef.current, "under"]);
  };
  const pull = usePullToRefresh(() => { if (!busy) refreshAll(); }, { enabled: !viewer && !find && !quick && !lookSheet });
  // The live check (LIVE_CHECK_MS). Only the precomputed list is asked: unchanged, it reads no rows.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const on = () => { lastTouch.current = Date.now(); };
    const evs = ["pointerdown", "touchstart", "touchmove", "wheel", "keydown", "scroll"];
    for (const e of evs) window.addEventListener(e, on, { passive: true });
    return () => { for (const e of evs) window.removeEventListener(e, on); };
  }, []);
  openNow.current = !!(viewer || find || quick || lookSheet || sched || selectMode);
  useEffect(() => {
    if (!useIndex) return undefined;
    const iv = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (reading.current > 0 || tapRef.current) return;
      load({ retake: IDLE_MS });
    }, LIVE_CHECK_MS);
    return () => clearInterval(iv);
  }, [useIndex, load]);
  // Could not load: asked again by itself, not left for him to refresh (the short list only; 5 s, 10 s … 60 s apart).
  // The same for older rows whose re-read stopped half way (main.partial).
  const partial = main ? main.partial || null : null;
  const errTry = useRef({ n: 0, at: 0 });
  useEffect(() => {
    if (!error && !partial) { errTry.current = { n: 0, at: 0 }; return undefined; }
    const iv = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (reading.current > 0 || tapRef.current || Date.now() < errTry.current.at) return;
      const n = errTry.current.n;
      errTry.current = { n: n + 1, at: Date.now() + Math.min(60_000, ERROR_RETRY_MS * 2 ** n) };
      load({ noFull: true });
    }, ERROR_RETRY_MS);
    return () => clearInterval(iv);
  }, [error, partial, load]);
  const d = main;
  const t = d?.totals || {};
  // The tab as it stands still (stableRows.js): frozen order, settled rows in place, late changes held for the bar.
  const viewOf = (key, rows) => {
    let fz = frozen.current[key];
    // The first paint came from the phone's copy: the server's first answer may still re-order it, before he
    // has touched or scrolled anything.
    // Decided ONCE, on the server's first answer (review, PR #1126): re-frozen only if he has not acted, ticked or
    // scrolled yet; otherwise the order he sees stays and the changes wait behind the bar.
    if (fz && fz.cached && d && !d.cached) {
      if (!settled.size && !touched.current.size && !selected.size && (typeof window === "undefined" || (window.scrollY || 0) < 50)) fz = null;
      else fz = { ...fz, cached: false };
    }
    const v = stableView(fz, rows, { settled, touched: touched.current });
    if (!fz) v.fz.cached = !!(d && d.cached);
    frozen.current[key] = v.fz;
    return v;
  };
  const mainView = d && !sched ? viewOf(tab, rowsOf(d, tab).map(sec("main"))) : { rows: [], fresh: 0, changed: 0 };
  const allMain = mainView.rows;
  // The recovered selection on its own: only its rows, so mistakes are easy to untick.
  // (Rows he just approved from it stay on it, greyed, until he leaves the tab — review, PR #1126.)
  const mainRows = sched ? [] : onlySel && selLabel && (selected.size || settled.size) ? allMain.filter((r) => selected.has(r.pid) || r._settled) : allMain;
  // The Approved tab comes from the main view, which already carries every under-13 approval.
  const underView = showUnder && under && tab === "review" ? viewOf("under", under.review.map(sec("under"))) : { rows: [], fresh: 0, changed: 0 };
  const underRows = underView.rows;
  const bar = barText(mainView.fresh + underView.fresh, mainView.changed + underView.changed);
  // THE PRODUCTS NEXT / SWIPE WALK THROUGH: the review list he opened, else the tab as it is drawn, block by block.
  const tabOrder = () => {
    const seen = new Set();
    const blocks = tab === "newArrivals" ? [mainRows]
      : tab === "posted" ? [mainRows]
      : tab === "approved" ? [mainRows.filter((r) => r.noPrice), mainRows.filter((r) => !r.noPrice && r.na), mainRows.filter((r) => !r.noPrice && !r.na)]
      : [mainRows.filter((r) => r.big), mainRows.filter((r) => !r.big), underRows];
    return blocks.flat().filter((r) => !r._gone && !seen.has(r.pid) && seen.add(r.pid));
  };
  const viewerList = !viewer ? [] : viewer.review ? viewer.review.pids.map((pid) => viewer.review.rows.get(pid)) : tabOrder();
  const viewerIx = viewer ? viewerList.findIndex((r) => r.pid === viewer.pid) : -1;
  walk.current = { list: viewerList, ix: viewerIx };
  // The row as it is NOW (never the copy taken when it was opened — that is how an old photo stayed on screen).
  const viewerRow = viewer ? (() => {
    const live = (d && findRow(viewer.pid)) || (viewer.review && viewer.review.rows.get(viewer.pid));
    const fresh = viewer.review && queue.review.find((e) => e.pid === viewer.pid);
    return { ...viewer, ...(live || {}), ...(fresh ? fresh.row : {}), section: (live && live.section) || viewer.section, startId: viewer.startId };
  })() : null;
  stepRef.current = stepViewer;
  function stepViewer(by, { orClose = false } = {}) {
    const next = viewerList[viewerIx + by];
    if (next) steppedAt.current = Date.now();
    viewerAt.current = null;
    setNote(null);
    if (viewerIx < 0 || !next) { if (orClose) setViewer(null); return; }
    setViewer(viewer.review ? { ...next, review: viewer.review } : { ...next, startId: null });
    // Near the end of what is loaded: the next page is fetched.
    if (!viewer.review && by > 0 && viewerIx + by >= viewerList.length - 5) loadMore(tab);
  }
  // A bar that has only just appeared takes no tap: a thumb on its way to a row's button never lands on it by accident.
  if (bar && !barAt.current) barAt.current = Date.now();
  if (!bar) barAt.current = 0;
  const showHeld = () => { if (Date.now() - barAt.current < BAR_ARM_MS) return; keepAnchor.current = visibleAnchor(); resync([tab, "under"]); };
  const big = tab === "review" ? mainRows.filter((r) => r.big) : [], mid = tab === "review" ? mainRows.filter((r) => !r.big) : [];
  const naRows = tab === "newArrivals" ? mainRows : [];
  // Approved with no price: held back from posting, listed on their own (Junid, 20 Nov).
  const apprNoPrice = tab === "approved" ? mainRows.filter((r) => r.noPrice) : [];
  const apprNa = tab === "approved" ? mainRows.filter((r) => r.na && !r.noPrice) : [], apprNormal = tab === "approved" ? mainRows.filter((r) => !r.na && !r.noPrice) : [];
  // Posted: one list, newest first (Junid, 17 Dec 2026).
  const postRows = tab === "posted" ? mainRows : [];
  const cn = (d && d.counts) || null;
  const bigToReview = d ? (cn && !isComplete(d, "review") ? cn.big : d.review.filter((r) => r.big).length) : 0;
  const nReview = t.review ?? 0;
  const nApproved = cn ? cn.approved : (d?.approved.length || 0);
  const nPosted = cn ? (Number(cn.posted) || 0) : ((d && d.posted) || []).length;
  const nNew = t.newArrivals ?? (cn ? cn.newArrivals : (d?.newArrivals || []).length);
  const shared = { busy, gens, on, selectMode, selected, heights: heights.current };
  // The block counts are the server's while a tab is still loading (never on a selection shown on its own).
  const tot = (k) => (cn && !(onlySel && selLabel && selected.size) ? cn[k] : null);
  const tabDone = isComplete(d, tab);/*@end useBlackFridayEngine*/
  return {
    savedUi, su, heights, main, setMainState, boxOffers, mainRef, setMain, useIndex, under, setUnder, showUnder, setShowUnder, tabPicked, setTab, error,
    setError, busy, setBusy, pending, setPending, note, setNote, useQueue, queue, setQueue, gens, setGens, sched, setSched, askStages, lookSheet,
    askLook, showRejected, setShowRejected, selectMode, setSelectMode, notEdit, selected, setSelected, toast, setToast, settled, setSettled, frozen,
    touched, syncN, setSyncN, barAt, totals, quick, setQuick, viewer, setViewer, find, setFind, fileRef, replaceFor, progress, setProgress, selSaved,
    setSelSaved, selLabel, setSelLabel, onlySel, setOnlySel, updateReady, setUpdateReady, viewerAt, restored, toastTimer, tab, tabRef, resync, goTab,
    showToast, ticket, keepAnchor, patches, selectedRef, lastTouch, openNow, boxesOpen, tapRef, mayRetake, untouchedAtTop, swapIn, reading, counted,
    loadFull, load, loadingMore, loadMore, ensureAll, moreRef, checkMore, soonTimer, loadSoon, underTicket, loadUnder, tickRows, serverSelSeen, patch,
    hold, run, findRow, settle, settledRef, undoWith, undoOne, sigOfRow, selAt, selFirst, placeApplied, place, savePlace, listToKeep, hiddenAt,
    placeBack, refreshForUpdate, saveTimer, pendingSel, selInFlight, flushSel, lastBox, genRunning, genRelease, genLive, generate, generateOnce, sec, on,
    uploadPicked, pickOnline, useFromViewer, steppedAt, tooSoon, approveInViewer, askMode, askThenQueue, stepRef, regenerateInViewer, walk, naFetched,
    queueRef, statusTicket, waitingFor, seenReview, checkQueue, checkRef, enqueue, dropReview, openReview, picked, clearSel, bulk, bulkApprove,
    bulkRepost, bulkRemove, bulkReject, bulkGenerate, refreshAll, pull, partial, errTry, d, t, viewOf, mainView, allMain, mainRows, underView, underRows,
    bar, tabOrder, viewerList, viewerIx, viewerRow, stepViewer, showHeld, big, mid, naRows, apprNoPrice, apprNa, apprNormal, postRows, cn, bigToReview,
    nReview, nApproved, nPosted, nNew, shared, tot, tabDone,
  };
}

export function useBfRowEngine({ r, busy: allBusy, gen: working, on, selectMode, selected }) {/*@lift useBfRowEngine*/
  // Only THIS product waits for its own tap (Junid, 10 Dec 2026: buttons went dead while any request was in flight).
  const busy = allBusy || !!(on.pending && on.pending.has(r.pid));
  const gen = working || (r.queued ? "Queued…" : null);
  const a = rowActions(r);
  const web = webLabel(r);
  const sm = { ...bGray, padding: "4px 8px", fontSize: 11, minHeight: 28, flex: "0 0 auto", whiteSpace: "nowrap" };
  const lp = useLongPress(() => on.longPress(r));
  const { wasLong, ...press } = lp;
  const total = useTotal(on.totals, r.pid);
  const [panelEl, setPanelEl] = useState(null);
  const done = r._settled || null;
  const gone = !done && !!r._gone;
  const still = done || gone;
  const tools = hasToolStrip(r.tab);
  const stripsH = STRIP_H * (tools ? 2 : 1) + (tools ? 4 : 0);
  const btn = (base) => ({ ...base, flex: "0 0 auto", whiteSpace: "nowrap" });/*@end useBfRowEngine*/
  return {
    busy, gen, a, web, sm, lp, wasLong, press, total, panelEl, setPanelEl, done, gone, still, tools, stripsH, btn,
  };
}

export function useBfViewerEngine({ r, busy, onUse, onClose, onPlace = null, onNext = null, onPrev = null, onApprove = null, onRegenerate = null, review = false, startId = null, position = "", message = null, photos = null, thumb = null }) {/*@lift useBfViewerEngine*/
  const items = r.gallery && r.gallery.length ? r.gallery : (r.shown ? [{ id: "app", url: r.shown, label: "Photo" }] : []);
  const showing = shownId(r);
  // The product's original (the app photo), shown beside every other photo.
  const original = items.find((g) => g.id === "app") || null;
  const has = (id) => !!id && items.some((g) => g.id === id);
  // Opens on: the photo asked for, else the one the row shows — and when that is the original, the newest other one.
  const others = items.filter((g) => g.id !== "app");
  const first = [startId, r.startId].find(has) || (showing !== "app" && has(showing) ? showing : others.length ? others[others.length - 1].id : "app");
  const [sel, setSel] = useState(first);
  const [zoom, setZoom] = useState(null);   // { url, alt } while a photo is open full screen
  // A NEW PHOTO REPLACES THE OLD ONE AT ONCE (Junid, 10 Dec 2026): when one lands while the product is open, it shows.
  const latest = `${r.aiGenId || ""}|${r.generatedUrl || ""}`;
  const seen = useRef(latest);
  useEffect(() => {
    if (seen.current === latest) return;
    seen.current = latest;
    const id = has(r.aiGenId) ? r.aiGenId : has("na") ? "na" : null;
    if (id) setSel(id);
  }, [latest]); // eslint-disable-line react-hooks/exhaustive-deps
  const i = Math.max(0, items.findIndex((g) => g.id === (has(sel) ? sel : first)));
  const g = items[i] || null;
  useEffect(() => { if (onPlace) onPlace(g ? g.id : null); }, [g && g.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (n) => { const k = Math.max(0, Math.min(items.length - 1, n)); if (items[k]) setSel(items[k].id); };
  const na = r.tab === "newArrivals";
  // What "Use this photo" does for the photo on screen (null = nothing to do).
  // Approved = Select and Remove only (30 Nov 2026): the viewer only shows the photos there.
  const use = !g || g.id === showing || r.tab === "approved" ? null
    : g.id === "app" && na ? { label: r.noPrice ? null : "Approve with this photo", kind: "naApp" }
    : g.id === "na" ? (na ? { label: "Use this photo", kind: "naBack" } : null)
    : { label: isApprovedRow(r) ? "Use this photo (approves it)" : "Use this photo", kind: g.id === "app" ? "app" : "gen" };
  const kind = onApprove ? viewerApproveKind(r, g, { review }) : null;
  const a = rowActions(r);
  const canRegen = !!onRegenerate && (a.generate || a.regenerate || (review && r.tab === "approved"));
  const showUse = !!(use && use.label);
  const touch = useRef(null);
  const onTouchStart = (e) => { const t = e.touches && e.touches[0]; touch.current = t && e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null; };
  const onTouchEnd = (e) => {
    const from = touch.current; touch.current = null;
    const t = e.changedTouches && e.changedTouches[0];
    if (!from || !t) return;
    const dx = t.clientX - from.x, dy = t.clientY - from.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return;
    const f = dx < 0 ? onNext : onPrev;
    if (f) f();
  };
  const img = { objectFit: "contain", pointerEvents: "none", WebkitUserDrag: "none", ...NO_CALLOUT };/*@end useBfViewerEngine*/
  return {
    items, showing, original, has, others, first, sel, setSel, zoom, setZoom, latest, seen, i, g, go, na, use, kind, a, canRegen, showUse, touch,
    onTouchStart, onTouchEnd, img,
  };
}

export function useBfViewImgEngine({ url, photos, thumb, alt, style }) {/*@lift useBfViewImgEngine*/
  const [got, setGot] = useState(() => ({ url, src: photos ? photos.peek(url) : url }));
  useEffect(() => {
    if (!photos) return undefined;
    let live = true;
    photos.get(url).then((src) => { if (live) setGot({ url, src }); }, () => { if (live) setGot({ url, src: url }); });
    return () => { live = false; };
  }, [url, photos]);
  const ready = !photos ? url : got.url === url && got.src ? got.src : photos.peek(url);/*@end useBfViewImgEngine*/
  return {
    got, setGot, ready,
  };
}

export function useBfZoomEngine({ url, alt, photos, thumb, onClose }) {/*@lift useBfZoomEngine*/
  const [z, setZ] = useState({ k: 1, x: 0, y: 0 });
  const box = useRef(null);
  const g = useRef({ mode: null });   // current gesture
  const last = useRef({ at: 0, x: 0, y: 0 });
  const zr = useRef(z); zr.current = z;
  const size = () => { const b = box.current && box.current.getBoundingClientRect ? box.current.getBoundingClientRect() : null; return { w: (b && b.width) || 1, h: (b && b.height) || 1, l: (b && b.left) || 0, t: (b && b.top) || 0 }; };
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const onStart = (e) => {
    const t = e.touches || [];
    if (t.length === 2) { g.current = { mode: "pinch", d: dist(t) || 1, z: zr.current }; return; }
    if (t.length === 1) g.current = { mode: "pan", x: t[0].clientX, y: t[0].clientY, z: zr.current, moved: false };
  };
  const onMove = (e) => {
    const t = e.touches || [], c = g.current, { w, h, l, t: top } = size();
    if (c.mode === "pinch" && t.length === 2) {
      const mx = (t[0].clientX + t[1].clientX) / 2 - l - w / 2, my = (t[0].clientY + t[1].clientY) / 2 - top - h / 2;
      setZ(zoomAbout(c.z, c.z.k * (dist(t) / c.d), mx, my, w, h));
    } else if (c.mode === "pan" && t.length === 1) {
      const dx = t[0].clientX - c.x, dy = t[0].clientY - c.y;
      if (Math.hypot(dx, dy) > TAP_PX) c.moved = true;
      if (c.z.k > 1) setZ(clampZoom({ k: c.z.k, x: c.z.x + dx, y: c.z.y + dy }, w, h));
    }
  };
  const onEnd = (e) => {
    const c = g.current, left = (e.touches || []).length;
    if (c.mode === "pan" && !c.moved && left === 0) {
      // A tap: the second one close behind the first toggles the zoom, about the finger.
      const p = (e.changedTouches || [])[0] || { clientX: c.x, clientY: c.y };
      const now = Date.now(), { w, h, l, t: top } = size();
      if (now - last.current.at < DOUBLE_TAP_MS && Math.hypot(p.clientX - last.current.x, p.clientY - last.current.y) < 40) {
        const cur = zr.current;
        setZ(cur.k > 1 ? { k: 1, x: 0, y: 0 } : zoomAbout(cur, ZOOM_DOUBLE, p.clientX - l - w / 2, p.clientY - top - h / 2, w, h));
        last.current = { at: 0, x: 0, y: 0 };
      } else last.current = { at: now, x: p.clientX, y: p.clientY };
    }
    if (left === 1) { const t = e.touches[0]; g.current = { mode: "pan", x: t.clientX, y: t.clientY, z: zr.current, moved: true }; }
    else if (left === 0) { g.current = { mode: null }; setZ((cur) => (cur.k <= 1.02 ? { k: 1, x: 0, y: 0 } : cur)); }
  };/*@end useBfZoomEngine*/
  return {
    z, setZ, box, g, last, zr, size, dist, onStart, onMove, onEnd,
  };
}

export function useBfPostNowEngine({ api, busy, run, lastAt, runState = null }) {/*@lift useBfPostNowEngine*/
  const [armed, setArmed] = useState(false);
  const [live, setLive] = useState(runState);
  useEffect(() => { if (runState) setLive(runState); }, [runState]);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), POST_NOW_ARM_MS);
    return () => clearTimeout(t);
  }, [armed]);
  // Live: the poster's state now (a pause from the Scheduling switch or the Mac shows at once too). A check that
  // started before his last tap is dropped (it would flip the button back to the old state); coming back to the
  // page checks at once.
  const taps = useRef(0);
  useEffect(() => {
    if (!api || typeof api.brainRun !== "function") return undefined;
    let stop = false;
    const poll = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const seq = taps.current;
      try { const r = await api.brainRun(); if (!stop && r && seq === taps.current) setLive(r); } catch (e) { /* the next poll tries again */ }
    };
    poll();
    const t = setInterval(poll, RUN_POLL_MS);
    const onVis = () => { if (document.visibilityState === "visible") poll(); };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVis);
    return () => { stop = true; clearInterval(t); if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVis); };
  }, [api]);
  const [note, setNote] = useState(null);
  const mode = RUN_MODE[live && live.state] || "post";
  const tap = () => {
    if (!armed) { setArmed(true); return; }
    setArmed(false);
    taps.current += 1;
    if (mode === "pause") {
      run(async () => { const r = await api.brainPauseRun(); setNote(null); if (r && r.run) setLive(r.run); return r; }, { reload: false });
      return;
    }
    run(async () => {
      const r = await api.brainPostNow();
      setNote(r && r.heldFor ? r.heldFor : null);
      setLive((l) => ({ ...(l || {}), state: r && r.heldFor ? "paused" : "starting" }));
      return r;
    }, { reload: true });
  };
  const when = Number(lastAt) > 0 ? new Date(Number(lastAt)).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null;
  const count = live && Number(live.total) > 0 ? `${Number(live.sent) || 0} of ${Number(live.total)}` : null;
  const label = mode === "pause" ? (armed ? "Tap again to pause" : "Pause posting")
    : mode === "resume" ? (armed ? "Tap again to resume" : "Resume posting")
    : (armed ? "Tap again to post" : "Done approving - post now");
  const later = live && live.waitsTill ? ` - continues at ${live.waitsTill}` : "";
  const status = mode === "pause" ? (live.state === "starting" || !count ? `Starting${later} - tap twice to pause` : `Posting ${count}${later} - tap twice to pause`)
    : mode === "resume" ? `Paused${count ? `: ${count} posted` : ""}. Nothing more goes out${live.pausedFor === "button" ? " (an album already being sent finishes first)" : ""}. Resume posts the rest and anything approved since.`
    : null;
  const look = armed ? { ...bGreen, background: AMBER, color: "#111" } : mode === "pause" ? { ...bGray, color: AMBER, border: `1px solid ${AMBER}` } : bGreen;/*@end useBfPostNowEngine*/
  return {
    armed, setArmed, live, setLive, taps, note, setNote, mode, tap, when, count, label, later, status, look,
  };
}

export function useBfSchedulingEngine({ brain, api, busy, run, onClose }) {/*@lift useBfSchedulingEngine*/
  const [editing, setEditing] = useState(null); // "day|i"
  const [maxDraft, setMaxDraft] = useState("");
  const days = Object.entries((brain && brain.days) || {});
  const today = days[0] || null;
  const albumMax = brain && Number(brain.albumMax) > 0 ? Number(brain.albumMax) : 30;
  const on = !!brain && !brain.paused;/*@end useBfSchedulingEngine*/
  return {
    editing, setEditing, maxDraft, setMaxDraft, days, today, albumMax, on,
  };
}

export function makeApproveBig({ ensureAll, setNote, mainRef, d, run, api, sigOfRow, settle, findRow, undoOne, undoWith }) {
  return /*@lift makeApproveBig*/async () => { if (!(await ensureAll("review"))) { setNote("Not every 30+ product could be loaded — nothing approved. Tap again."); return; } const dd = mainRef.current || d; run(() => api.approveBig(Object.fromEntries(dd.review.filter((x) => x.big).map((x) => [x.pid, sigOfRow(x)]))), { reload: true, undo: (x) => { if (!x || !x.pids || !x.pids.length) return null; settle(x.pids.map((pid) => ({ pid, row: findRow(pid) || { pid, name: pid, tab: "review", big: true }, label: "Approved ✓", undo: undoOne(x.undo, pid) }))); return { text: `Approved ${x.pids.length} with 30+`, reverse: undoWith(x.undo || {}) }; } }); }/*@end makeApproveBig*/;
}

export function makeMoveSlot({ setEditing, sl, run, api, today }) {
  return /*@lift makeMoveSlot*/(e) => { setEditing(null); if (e.target.value && e.target.value !== sl.at) run(() => api.brainSlot(today[0], sl.i, e.target.value), { reload: true }); }/*@end makeMoveSlot*/;
}

export function makeSaveAlbumMax({ maxDraft, setMaxDraft, run, api }) {
  return /*@lift makeSaveAlbumMax*/() => { const n = Math.round(Number(maxDraft)); setMaxDraft(""); run(() => api.brainAlbumMax(n), { reload: true }); }/*@end makeSaveAlbumMax*/;
}
