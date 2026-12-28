// ─── BLACK FRIDAY 2026 — Junid's card (v3, 19 Nov evening) ───────────────────
// One row per product. Four tabs: New Arrivals, To review, Approved and Posted.
// NEW ARRIVALS (20 Nov) = the New Arrivals queue itself (uploaded in the past 20 days, or received at Central in
// the past settings/restockWindowDays days — 5 Dec — any quantity, no paper bags): its taps are New Arrivals' own approvals, so
// approving here or on the New Arrivals card is ONE approval; its photos are
// made by New Arrivals' own studio. Approved splits New Arrivals / Normal; once
// the posting brain has posted a product it moves to Posted (30 Nov 2026, still
// "Posted n× · last …", nothing deleted); Repost queues the ticked ones for the
// next slot (back in Approved until it goes out) — nothing reposts by itself. MAIN = 13 or more on
// hand: every 30+ product first (with "Approve all 30+"), then 13–29. "Show
// under 13" adds the rest. Per product: Approve, Reject, Use current photo,
// Generate / Regenerate. Reject removes it (and it stays rejected); undo from
// the small "Rejected (n)" link at the bottom. Grouping into albums happens
// only when posting. NOTHING POSTS until Junid confirms a schedule ("Schedule
// posting" on the Approved tab). Only the STOCK price is ever shown.
// JUNID, 20 NOV 2026: Generate / Regenerate on EVERY product in all three tabs,
// whatever its kind. "Replace photo" (his iPhone's picker, full resolution) and
// "Find online" (up to 6 photos of this exact product from the web, nothing
// used until he taps one) make that photo the product's source on the card;
// Generate then starts from it. Tap a product's photo to swipe through every
// photo it has (the app photo is always kept) and pick the one it posts with.
// A product with no stock price (R0) shows "No price, set price first" instead
// of Approve, and an approved one with no price is held back from posting.
import { SheetBack, useInnerBack } from "../sky/innerBack.js";
import DragSheet from "../sky/DragSheet.jsx";
import PhotoPair, { ViewImg, ZOOM_MAX, ZOOM_DOUBLE, DOUBLE_TAP_MS, TAP_PX, clampZoom, zoomAbout } from "./PhotoPair.jsx";
import { shownName } from "./shownName.js";
import "../../styles/new-arrivals.css";
import { reloadedOn, toTop } from "../sky/openAtTop.js";
import { keptValue, holdKept, placeMyself, useKept } from "../sky/wayBack.js";
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { setUpdateBusy, setUpdateBannerHost, onUpdateAvailable, applyUpdate } from "../../update/updateChecker";
import { standIn, SHAPES } from "./standIn";
import { loadUi, saveUi, loadList, saveList, loadListIdb, saveListIdb, loadFind, saveFind, pickSelection, visibleAnchor, scrollToAnchor, offAnchor, stepsTo } from "./cardState";
import { serverNowMs } from "../../utils/serverTime";
import { receiveText } from "../newArrivals/newArrivalsView";
import { stableView, freeze, barText, settledLabel, rowShape } from "./stableRows";
import { useStillRows, heightLearner, pageMoves, goTo, handCame, settleNow } from "../shared/stillRows";
import PinnedPhoto from "../sky/PinnedPhoto.jsx";
import { totalText, createTotalsStore } from "./stockTotal";
import { useStageAsk } from "../shared/StageAsk";
import { usePullToRefresh } from "../shared/usePullToRefresh";
import FindBox, { UploadBox, isShoeRow, hasBoxTools, boxKindOf, useAutoBoxes } from "../shared/FindBox";
import { startLookFor, defaultLookForAll, concreteCapable, MARATHON_ONLY_NOTE, plainFailure, LOOK_LABEL, concretePlateNeed } from "../../utils/genLook";
import { FONT, BG, GLASS, GREEN, GRAY, AMBER, RED, BLUE_L, bGreen, bGray, bBlue } from "../stock/ui";

// THE CARD STAYS ALIVE ON JUNID'S IPHONE (21 Nov 2026). iOS throws away a background tab that holds too much
// memory, and the card held 1,400+ rows with full-size photos. Now: only the rows on screen are drawn
// (EST_ROW until measured; shared/stillRows.js), the list shows 360 px thumbnails (api.thumb), the full
// photo loads only in the viewer, the card is never reloaded onto a new deploy while open (a banner instead),
// and its place — tab, row, Select mode, ticks, open photo or popup — is saved on the device and put back.
const EST_ROW = 215;         // a card of today; the real heights are learned from the first ones drawn
const FIRST_ROWS = 30;        // drawn before anything can be measured (and in tests)
const QUIET_AFTER_HIDDEN_MS = 10 * 60 * 1000; // back after this long: the list is refreshed quietly, in place
const TAP_REFRESH_MS = 4000;  // after taps: one quiet refresh of totals, this long after the last tap
const UNDO_MS = 6000;
const BAR_ARM_MS = 700;      // the "N new" bar takes taps only this long after it appears
const UNDONE_HOLD_MS = 10_000; // an undone row that never comes back (another tab now) stops waiting after this
const BAR_H = 64;            // the selection bar
const BUSY_MAX_MS = 20_000;  // a tap with no answer: its buttons come back after this
const QUEUE_POLL_MS = 10_000; // while photos are being made, how often the card asks
const NA_PREFETCH_PAGES = 17; // New Arrivals pages read ahead for their photos (25 rows each)
const NA_AHEAD_KEY = "bf-na-ahead-at";
const NA_AHEAD_EVERY_MS = 6 * 3600_000;
const QUEUE_CHUNK = 200;     // the most the queue takes in one call
export const STEP_ARM_MS = 700; // after the opened photo moves to the next product, Approve / Regenerate wait this long
const BULK_CHUNK = 100;      // a bulk action goes to the server this many at a time, with progress
const SAVE_MS = 400;         // the selection is saved this long after the last tick
const BOTTOM_ROOM = 64 + 80; // bar + toast: the last row always stays clear of both
const BACK_REFRESH_MS = 60 * 1000;    // back after this long: one quiet check of the server's list (changed rows only)
// THE CARD UPDATES BY ITSELF (Junid, 15 Dec 2026): while it is open and looked at, the server's list is checked this
// often. New rows are put in by themselves only while he is at the top and has not touched the screen for IDLE_MS
// (and has nothing ticked, approved, open or on its way): otherwise they wait behind the "N new" bar, as before.
export const LIVE_CHECK_MS = 30 * 1000;
export const IDLE_MS = 10 * 1000;
const FRESH_LIST_MS = 10 * 60 * 1000; // ↻: the server's ready list is used as it is when no older than this
export const ERROR_RETRY_MS = 5 * 1000; // a list that could not be loaded is asked for again by itself
const MORE_AHEAD_PX = 12_000; // the next rows are fetched when the end of the loaded ones is this close (a few hard flicks)
const MORE_PAGES = 8;        // pages (25 rows each) asked for at a time (the most the server gives)
const WHOLE_TAB = 600;       // a tab of up to this many is read to its end at once: scrolling never waits for it
const SOON_TRIES = 6;        // after a tap: re-check the server's list this many times while it is still being rebuilt
const price = (p) => (Number.isInteger(Number(p)) ? `R${Number(p)}` : `R${Number(p).toFixed(2)}`);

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
}

const SOURCE_BADGE = { upload: "YOURS", web: "WEB" };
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

const AHEAD = 6;             // the next products' photos are downloaded before he gets to them

/** The photos of one product's opened view: its generated one (when it has one) and the original. Pure. */
export function viewPhotos(r) {
  if (!r) return [];
  const made = (r.use === "generated" && r.shown) || r.generatedUrl || null;
  return [...new Set([made, r.photo || (!made ? r.shown : null)].filter(Boolean))];
}
/** The generated photos among rows (with the originals shown beside them), for the background download. Pure. */
export const generatedPhotos = (rows) => (rows || []).filter((r) => r && ((r.use === "generated" && r.shown) || r.generatedUrl)).flatMap(viewPhotos);

// ── ZOOM (Junid, 11 Dec 2026): the maths and the photo itself live in PhotoPair.jsx; ZoomView shows one photo on its own.
export { ZOOM_MAX, ZOOM_DOUBLE, clampZoom, zoomAbout };
function ZoomView({ url, alt, photos, thumb, onClose }) {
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
  };
  return (
    <div data-testid="zoom" onClick={(e) => e.stopPropagation()} className="npv" style={{ position: "fixed", inset: 0, zIndex: 70, display: "flex", flexDirection: "column", overscrollBehavior: "contain", ...NO_CALLOUT }}><SheetBack onClose={onClose} />
      <div style={{ display: "flex", justifyContent: "flex-end", padding: "calc(10px + env(safe-area-inset-top)) 12px 8px" }}>
        <button data-testid="zoom-close" className="npv-x" onClick={onClose} aria-label="Close zoom">✕</button>
      </div>
      <div ref={box} data-testid="zoom-box" onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd} onDragStart={(e) => e.preventDefault()}
        style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", touchAction: "none", padding: "0 8px calc(8px + env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
        <div data-testid="zoom-pic" data-k={z.k.toFixed(2)} style={{ transform: `translate(${z.x}px, ${z.y}px) scale(${z.k})`, transformOrigin: "center", maxWidth: "100%", maxHeight: "100%", display: "flex", willChange: "transform" }}>
          <ViewImg full url={url} photos={photos} thumb={thumb} alt={alt} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", pointerEvents: "none", WebkitUserDrag: "none", ...NO_CALLOUT }} />
        </div>
      </div>
    </div>
  );
}
/**
 * The opened photo, a screen of its own (Junid, 25 Dec 2026): the original and the photo on screen side by side (one
 * alone when there is no other), one zoom for both, then Regenerate, Approve and the products either side. Swipe = next /
 * previous PRODUCT at normal size; ‹ › = this product's other photos.
 */
export function PhotoViewer({ r, busy, onUse, onClose, onPlace = null, onNext = null, onPrev = null, onApprove = null, onRegenerate = null, review = false, startId = null, position = "", message = null, photos = null, thumb = null }) {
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
  const panes = !g ? [] : original && g.id !== "app" ? [{ url: original.url, label: "Original" }, { url: g.url, label: g.label || "AI" }] : [{ url: g.url, label: g.label || "Photo" }];
  return (
    <div data-testid="viewer" className="npv" onClick={(e) => e.stopPropagation()} style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", flexDirection: "column", overscrollBehavior: "contain" }}><SheetBack onClose={onClose} />
      <div className="npv-head">
        <div className="npv-line">
          <b>{r.name}</b>
          <span data-testid="viewer-sub"><b className="sky-money">{price(r.price)}</b>{position ? ` · ${position}` : ""}{r.queued || r.generating ? " · new photo being made" : ""}</span>
        </div>
        <button data-testid="viewer-close" className="npv-x" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <PhotoPair items={panes} photos={photos} thumb={thumb} onOpen={(c) => setZoom({ url: c.url, alt: c.label })} onSwipe={(n) => { const f = n > 0 ? onNext : onPrev; if (f) f(); }} />
      <div className="npv-foot">
        {message && <div data-testid="viewer-message" className="npv-note">{message}</div>}
        {(items.length > 1 || showUse || (g && g.pageUrl)) && <div className="npv-photos">
          <button data-testid="viewer-prev" className="npv-b npv-b--i" disabled={i === 0} onClick={() => go(i - 1)} aria-label="Previous photo">‹</button>
          <div data-testid="viewer-label">
            {g ? g.label : ""} · {i + 1}/{items.length}{g && g.id === showing ? " · showing" : ""}
            {g && g.pageUrl && <div className="npv-url">{g.pageUrl}</div>}
          </div>
          <button data-testid="viewer-next" className="npv-b npv-b--i" disabled={i >= items.length - 1} onClick={() => go(i + 1)} aria-label="Next photo">›</button>
          {showUse && <button data-testid="viewer-use" className={onApprove ? "npv-b" : "npv-b npv-b--main"} disabled={busy} onClick={() => onUse(r, g, use.kind)}>{use.label}</button>}
        </div>}
        {onApprove && r.noPrice && <div className="npv-note">No price, set price first</div>}
        {(onApprove || onNext) && <div className="npv-acts">
          <button data-testid="viewer-back-product" className="npv-b npv-b--i" disabled={!onPrev} onClick={() => onPrev && onPrev()} aria-label="Previous product">‹</button>
          {canRegen && <button data-testid="viewer-regenerate" className="npv-b npv-b--w" disabled={busy || !!r.generating} onClick={() => onRegenerate(r)}>{r.generating ? "Queued…" : a.generate ? "Generate" : "Regenerate"}</button>}
          {kind ? <button data-testid="viewer-approve" className="npv-b npv-b--w npv-b--main" disabled={busy || !!r.generating} onClick={() => onApprove(r, g, kind)}>Approve</button>
            : isApprovedRow(r) ? <div data-testid="viewer-approved" className="npv-done">Approved ✓</div> : null}
          <button data-testid="viewer-next-product" className="npv-b npv-b--i" disabled={!onNext} onClick={() => onNext && onNext()} aria-label="Next product">›</button>
        </div>}
      </div>
      {zoom && <ZoomView key={zoom.url} url={zoom.url} alt={zoom.alt} photos={photos} thumb={thumb} onClose={() => setZoom(null)} />}
    </div>
  );
}

/** "Find online": up to 6 photos of this product from the web, with the site under each. Nothing is used until he taps one. */
export function FindOnline({ r, state, onPick, onClose }) {
  const { loading, error, result, picking } = state || {};
  return (
    <DragSheet onDim={onClose} outer={{ "data-testid": "find" }} style={{ ...GLASS, background: "#151924", width: "100%", maxWidth: 560, maxHeight: "88vh", overflowY: "auto", padding: 14, borderRadius: "16px 16px 0 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <div style={{ flex: 1, fontSize: 14, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Find online · {r.name}</div>
          <button data-testid="find-close" onClick={onClose} style={{ ...bGray, minHeight: 36, padding: "0 12px" }} aria-label="Close">✕</button>
        </div>
        {loading && <div data-testid="find-loading" style={{ color: GRAY, fontSize: 13, padding: "24px 0", textAlign: "center" }}>Searching the web for this exact product… (about 20 seconds)</div>}
        {error && <div data-testid="find-error" style={{ color: RED, fontSize: 13 }}>{shownName(error)}</div>}
        {result && <div style={{ fontSize: 11, color: GRAY, marginBottom: 8 }}>Searched: {result.query}. Tap the photo to use — nothing is used until you tap one.</div>}
        {result && !result.candidates.length && <div data-testid="find-none" style={{ color: AMBER, fontSize: 13 }}>No photos of this product were found online. Try Replace photo instead.</div>}
        {result && result.candidates.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {result.candidates.map((c, k) => (
              <button key={c.imageUrl} data-testid={`cand-${k}`} disabled={!!picking} onClick={() => onPick(r, c)} style={{ background: "#0b0d12", border: `2px solid ${picking === c.imageUrl ? BLUE_L : "rgba(255,255,255,.08)"}`, borderRadius: 10, padding: 0, overflow: "hidden", color: "#fff", textAlign: "left", cursor: "pointer" }}>
                <div style={{ aspectRatio: "1 / 1", background: "var(--sky-img-bg, #fff)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <img src={c.thumb || c.imageUrl} alt={`From ${c.site}`} referrerPolicy="no-referrer" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                </div>
                <div style={{ padding: "4px 6px", fontSize: 11 }}>
                  <div data-testid={`cand-site-${k}`} style={{ fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.site}</div>
                  <div style={{ color: GRAY }}>{picking === c.imageUrl ? "Saving at full size…" : `${c.width}×${c.height}`}</div>
                </div>
              </button>
            ))}
          </div>
        )}
        {/* Google requires its search suggestions to be shown with results grounded on Google Search. */}
        {result && result.entryPoint && <iframe title="Google Search suggestions" data-testid="find-google" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={result.entryPoint} style={{ width: "100%", height: 64, border: "none", marginTop: 10, background: "transparent" }} />}
    </DragSheet>
  );
}

const dayLabel = (ms) => (ms ? new Date(ms).toLocaleDateString("en-ZA", { day: "numeric", month: "short", timeZone: "Africa/Johannesburg" }) : "");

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
export const STRIP_H = 40;
const STRIP = { display: "flex", flexWrap: "nowrap", gap: 4, height: STRIP_H, alignItems: "center", overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none", WebkitOverflowScrolling: "touch" };
/** Does this tab's row have the photo-tools strip? (Decided by the tab alone, so it never appears late.) Pure. */
export const hasToolStrip = (tab) => tab !== "approved";

/** The row's stock number, from the shared totals store (live, keyed reads per product). */
function useTotal(store, pid) {
  const [, bump] = useState(0);
  useEffect(() => (store ? store.subscribe(() => bump((n) => n + 1)) : undefined), [store]);
  return store ? store.get(pid) : undefined;
}

const Row = memo(function Row({ r, busy: allBusy, gen: working, on, selectMode, selected }) {
  // Only THIS product waits for its own tap (Junid, 10 Dec 2026: buttons went dead while any request was in flight).
  const busy = allBusy || !!(on.pending && on.pending.has(r.pid));
  const gen = working || (r.queued ? "Queued…" : null);
  const a = rowActions(r);
  const web = webLabel(r);
  const sm = { ...bGray, padding: "4px 8px", fontSize: 12.5, minHeight: 38, flex: "0 0 auto", whiteSpace: "nowrap" };
  const lp = useLongPress(() => on.longPress(r));
  const { wasLong, ...press } = lp;
  const total = useTotal(on.totals, r.pid);
  const [panelEl, setPanelEl] = useState(null);
  const done = r._settled || null;
  const gone = !done && !!r._gone;
  const still = done || gone;
  const tools = hasToolStrip(r.tab);
  const stripsH = STRIP_H * (tools ? 2 : 1) + (tools ? 4 : 0);
  const btn = (base) => ({ ...base, flex: "0 0 auto", whiteSpace: "nowrap" });
  // Three or more things in the row of actions (Find box is one, Upload box two: its button and its file field): the row takes the card's whole width.
  const many = !still && [a.approve, a.noPrice, a.backToReview, a.repost, a.remove, a.reject, a.useCurrent, a.useAi].filter(Boolean).length + (!tools && on.boxApi && hasBoxTools(r) ? 3 : 0) >= 3 ? "" : undefined;
  return (
    <div data-testid={`row-${r.pid}`} data-row-pid={r.pid} data-many={many} className="nar-card" data-settled={done ? "1" : undefined} {...(still ? {} : press)} onClick={() => { if (selectMode && !still && !wasLong()) on.toggle(r); }}
      style={{ display: "flex", gap: 10, padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,.06)", ...NO_CALLOUT, ...(selectMode && !still ? { cursor: "pointer", background: selected ? "var(--nar-ticked, var(--sky-fill))" : "transparent" } : {}) }}>
      {selectMode && <div data-testid={`sel-${r.pid}`} aria-checked={!!selected} role="checkbox" style={{ flex: "0 0 22px", alignSelf: "center", width: 22, height: 22, borderRadius: 6, border: `2px solid ${selected ? BLUE_L : GRAY}`, background: selected ? BLUE_L : "transparent", color: "#000", textAlign: "center", lineHeight: "18px", fontWeight: 800, visibility: still ? "hidden" : "visible" }}>{selected ? "✓" : ""}</div>}
      <button type="button" data-testid={`thumb-${r.pid}`} aria-label={`Photos of ${r.name}`} className="nar-ph" disabled={!!still} onClick={(e) => { if (selectMode || still) return; e.stopPropagation(); on.gallery(r); }}
        style={{ position: "relative", width: 72, height: 96, flex: "0 0 72px", borderRadius: 8, overflow: "hidden", background: "#0b0d12", border: "none", padding: 0, cursor: selectMode ? "inherit" : "pointer", pointerEvents: selectMode || still ? "none" : "auto", opacity: still ? 0.4 : 1, ...NO_CALLOUT }}>
        {r.shown && <img src={on.thumb ? on.thumb(r.shown) : r.shown} alt={r.name} loading="lazy" decoding="async" width={72} height={96} draggable={false} onContextMenu={(e) => e.preventDefault()}
          // No thumbnail (yet): the photo itself.
          onError={(e) => { if (e.currentTarget.src !== r.shown) e.currentTarget.src = r.shown; }}
          style={{ width: "100%", height: "100%", objectFit: "contain", display: "block", pointerEvents: "none", ...NO_CALLOUT }} />}
        {r.use === "generated" && <span data-testid={`badge-${r.pid}`} style={{ position: "absolute", top: 3, right: 3, background: SOURCE_BADGE[r.shownFrom] ? AMBER : BLUE_L, color: "#000", borderRadius: 5, padding: "0 4px", fontSize: 9, fontWeight: 700 }}>{SOURCE_BADGE[r.shownFrom] || "AI"}</span>}
        {/* The house style the shown AI photo was made in (Junid, 30 Nov 2026). */}
        {r.houseStyle && r.use === "generated" && <span data-testid={`house-${r.pid}`} style={{ position: "absolute", bottom: 3, right: 3, background: r.houseStyle === "concrete" ? "#E5E5E5" : BLUE_L, color: "#000", borderRadius: 5, padding: "0 4px", fontSize: 9, fontWeight: 700 }}>{LOOK_LABEL[r.houseStyle] || r.houseStyle}</span>}
        {r.blurred && r.use === "generated" && <span data-testid={`blurred-${r.pid}`} style={{ position: "absolute", left: 0, right: 0, bottom: 18, background: AMBER, color: "#000", padding: "1px 0", fontSize: 9, fontWeight: 700, textAlign: "center" }}>Blurred bottom</span>}
        {(r.gallery || []).length > 1 && <span style={{ position: "absolute", bottom: 3, left: 3, background: "rgba(0,0,0,.65)", color: "#fff", borderRadius: 5, padding: "0 4px", fontSize: 9 }}>{r.gallery.length} photos</span>}
        {gen && !still && <div data-testid={`gen-${r.pid}`} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.7)", display: "flex", alignItems: "center", justifyContent: "center", padding: 4, fontSize: 10, textAlign: "center" }}>{gen}</div>}
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="nar-tx" style={{ opacity: still ? 0.4 : 1 }}>
        <div className="nar-n" style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</div>
        {/* TOTAL STOCK (Junid, 6 Dec 2026): one number — every unit at Central, every hub and every shop. */}
        <div className="nar-p" style={{ fontSize: 12, color: "#dfe7ff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><b className="sky-money">{price(r.price)}</b> · <span data-testid={`total-${r.pid}`}>{on.totals ? totalText(total) : totalText(r.qty)}</span>{r.na && !r.uploadedAt ? " · New" : ""}</div>
        {r.uploadedAt && <div data-testid={`uploaded-${r.pid}`} style={{ fontSize: 11, color: GRAY }}>Uploaded {dayLabel(r.uploadedAt)}</div>}
        {/* What came in at Central (Junid, 5 Dec 2026): when and the sizes this time (the row's one total is above). */}
        {receiveText(r.receive) && <div data-testid={`received-${r.pid}`} style={{ fontSize: 11, fontWeight: 700, color: r.receive.restock ? AMBER : "#dfe7ff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{receiveText(r.receive, { central: false })}</div>}
        <div style={{ fontSize: 11, color: GRAY, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.sizes}</div>
        {r.changedSinceApproval && <div style={{ fontSize: 11, color: AMBER }}>Photo changed — approve again</div>}
        {r.failed && r.tab !== "approved" && <button data-testid={`failed-${r.pid}`} disabled={!!still || !!gen || !!r.generating} onClick={(e) => { e.stopPropagation(); if (!gen && !r.generating) on.retry(r); }} title={shownName(r.failed.reason)} style={{ display: "block", maxWidth: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", background: "none", border: "none", padding: 0, color: RED, fontSize: 11, textAlign: "left", cursor: "pointer", textDecoration: "underline", visibility: gen || r.generating ? "hidden" : "visible" }}>{r.failed.aiRejected ? "AI photo rejected — app photo used · tap to retry" : `Failed: ${plainFailure(shownName(r.failed.reason))} · tap to retry`}</button>}
        {r.postedN > 0 ? <div data-testid={`posted-${r.pid}`} style={{ fontSize: 11, color: GREEN }}>Posted {r.postedN}× · last {dayLabel(r.postedLast)}{r.postedGroupsN ? ` · ${r.postedGroupsN} group${r.postedGroupsN === 1 ? "" : "s"}` : ""}{Array.isArray(r.postedGroups) && r.postedGroups.length ? <span data-testid={`posted-groups-${r.pid}`} style={{ display: "block", color: GRAY, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.postedGroups.join(", ")}</span> : null}</div>
          : r.posted ? <div style={{ fontSize: 11, color: GREEN }}>Posted</div> : null}
        {/* The send in flight, beside the history (a Repost being sent keeps its "Posted n×" line). */}
        {/* A send marker older than 30 minutes is not a send in progress: delivery was never confirmed (the poster keeps
            the marker so it never reposts on its own) — said as such, with Repost the way to send it again. */}
        {r.sendingAt ? (serverNowMs() - Number(r.sendingAt) > SENDING_STALE_MS
            ? <div data-testid={`sending-${r.pid}`} style={{ fontSize: 11, color: AMBER, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Delivery not confirmed since {new Date(Number(r.sendingAt)).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · Repost to send again</div>
            : <div data-testid={`sending-${r.pid}`} style={{ fontSize: 11, color: GREEN }}>Being sent to the groups</div>) : null}
        {/* The website status: always one line on an Approved/Posted row (never appears late). */}
        {isApprovedRow(r) && <div data-testid={web ? `web-${r.pid}` : undefined} title={web ? web.text : ""} style={{ fontSize: 11, height: 15, color: web ? web.color : GRAY, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{web ? web.text : ""}</div>}
        {r.repostQueued && <div data-testid={`repost-queued-${r.pid}`} style={{ fontSize: 11, color: BLUE_L }}>Repost queued — posts today</div>}
        </div>
        {still ? (
          // SETTLED (Junid, 6 Dec 2026): the row stays where it was, greyed, with what happened and Undo — the same
          // room as the buttons it replaces. It leaves when he changes tab, taps refresh or pulls to refresh.
          <div data-testid={`settled-${r.pid}`} onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 8, height: stripsH, marginTop: 4 }}>
            <span style={{ fontSize: 13, fontWeight: 800, color: done ? (/Rejected/.test(done.label) ? RED : GREEN) : GRAY }}>{done ? done.label : "Changed — tap the bar at the top to update"}</span>
            {done && done.undo && <button data-testid={`settled-undo-${r.pid}`} disabled={busy || !!done.undoing} onClick={done.undo} style={{ ...bGray, padding: "4px 12px", fontSize: 12, minHeight: 28, color: BLUE_L, fontWeight: 700 }}>{done.undoing ? "Undoing…" : "Undo"}</button>}
          </div>
        ) : (
          <div onClick={(e) => e.stopPropagation()} style={{ marginTop: 4, visibility: selectMode ? "hidden" : "visible" }}>
            <div data-testid={`strip-${r.pid}`} className="nar-acts" data-many={many} style={STRIP}>
              {a.approve && <button data-testid={`approve-${r.pid}`} disabled={busy || a.approveDisabled} onClick={() => on.approve(r)} style={btn({ ...bGreen, padding: "4px 10px", fontSize: 11, minHeight: 28 })}>Approve</button>}
              {a.noPrice && <span data-testid={`noprice-${r.pid}`} style={{ flex: "0 0 auto", whiteSpace: "nowrap", color: AMBER, fontSize: 11, fontWeight: 700, padding: "0 4px" }}>No price, set price first</span>}
              {a.backToReview && <button data-testid={`back-${r.pid}`} disabled={busy} onClick={() => on.reset(r)} style={sm}>Back to review</button>}
              {a.repost && <button data-testid={`repost-${r.pid}`} disabled={busy} onClick={() => on.repost(r)} style={btn({ ...bGreen, padding: "4px 10px", fontSize: 11, minHeight: 28 })}>Repost</button>}
              {a.remove && <button data-testid={`remove-${r.pid}`} disabled={busy} onClick={() => on.reset(r)} title="Back to To review — it is not posted" style={sm}>Remove</button>}
              {/* APPROVED (Junid, 7 Dec 2026): Find box and Upload box here too — the box is kept for the product. */}
              {!tools && on.boxApi && hasBoxTools(r) && <FindBox r={r} kind={boxKindOf(r)} api={on.boxApi} disabled={busy} style={sm} panelTarget={panelEl} onOpenChange={on.boxOpen} />}
              {!tools && on.boxApi && hasBoxTools(r) && <UploadBox pid={r.pid} kind={boxKindOf(r)} api={on.boxApi} disabled={busy} style={sm} panelTarget={panelEl} onOpenChange={on.boxOpen} />}
              {a.reject && <button data-testid={`reject-${r.pid}`} disabled={busy} onClick={() => on.reject(r)} style={{ ...sm, color: RED }}>Reject</button>}
              {a.useCurrent && <button data-testid={`use-current-${r.pid}`} disabled={busy} onClick={() => on.use(r, "current")} style={a.useCurrentPrimary ? btn({ ...bBlue, padding: "4px 8px", fontSize: 11, minHeight: 28 }) : sm}>Use current photo</button>}
              {a.useAi && <button data-testid={`use-ai-${r.pid}`} disabled={busy} onClick={() => on.use(r, "generated")} style={sm}>Use AI photo</button>}
            </div>
            {tools && <div data-testid={`tools-${r.pid}`} className="bf-strip nar-tools" style={{ ...STRIP, marginTop: 4 }}>
              {(a.generate || a.regenerate) && <button data-testid={`generate-${r.pid}`} disabled={!!gen || r.generating} onClick={() => on.generate(r)} style={a.generate ? btn({ ...bBlue, padding: "4px 8px", fontSize: 11, minHeight: 28 }) : sm}>{a.regenerate ? "Regenerate" : "Generate"}{r.srcId ? " from your photo" : ""}</button>}
              {/* FIND BOX (Junid, 5 Dec 2026): the brand's box found online, 3 shown, the one he taps replaces the plain/brown box.
                  EVERY PRODUCT THAT IS NOT CLOTHING (Junid, 7 Dec 2026): watches, glasses, perfume, bags, caps, jewellery …
                  get Find box and Upload box too (their own kind of box). Generate with this box: shoes, as before. */}
              {on.boxApi && hasBoxTools(r) && <FindBox r={r} kind={boxKindOf(r)} api={on.boxApi} offer={isShoeRow(r) ? on.boxOffers && on.boxOffers[r.pid] : null} disabled={!!gen || r.generating} onGenerate={isShoeRow(r) && (a.generate || a.regenerate) ? (row, boxKey) => on.generate(row, null, boxKey) : null} style={sm} panelTarget={panelEl} onOpenChange={on.boxOpen} />}
              {on.boxApi && hasBoxTools(r) && <UploadBox pid={r.pid} kind={boxKindOf(r)} api={on.boxApi} disabled={!!gen || r.generating} style={sm} panelTarget={panelEl} onOpenChange={on.boxOpen} />}
              {a.replace && <button data-testid={`replace-${r.pid}`} disabled={!!gen} onClick={() => on.replace(r)} style={sm}>Replace<span className="id-w"> photo</span></button>}
              {a.findOnline && <button data-testid={`find-${r.pid}`} disabled={!!gen} onClick={() => on.findOnline(r)} style={sm}><span className="id-w">Find </span>Online</button>}
            </div>}
            {/* The Find box panel opens here, under the strips, on his tap. */}
            <div ref={setPanelEl} />
          </div>
        )}
      </div>
    </div>
  );
});

/** One row, measured while it is on screen (its height is kept so the list never jumps). */
// ── FAST OPEN (Junid, 21 Nov 2026) ────────────────────────────────────────────
// The card opens on the server's precomputed list (bfCampaignList view "head"): the counts and the first
// page of every tab. The rest of a tab comes in pages as he scrolls (view "pages"). d.counts = the server's
// counts, d.pages = pages loaded per tab, d.indexAt = the list's version, d.full = every row is here.
// POSTED (Junid, 30 Nov 2026): an approved product the posting brain already posted is listed under Posted, not
// Approved (nothing is deleted: it keeps its "Posted n×" line, and Repost moves it back to Approved until it posts).
// A "being sent" marker older than this is a delivery the poster could not confirm, not a send in progress.
export const SENDING_STALE_MS = 30 * 60 * 1000;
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
}
/** The card's model from the server's head. Pure. */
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
  const order = (l) => l.sort((x, y) => (Number(y.big) - Number(x.big)) || (y.qty - x.qty) || String(x.name).localeCompare(String(y.name)) || (x.pid < y.pid ? -1 : 1)); // (as the server sorts: core.cjs)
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
}

/** Rows that look alike are about equally tall: the height of a row not drawn yet is taken from its like. */
const looksOf = (r) => `${rowShape(r)}|${r.noPrice ? 1 : 0}${r.generations ? 1 : 0}${r._settled ? 1 : 0}|${String(r.name || "").length > 26 ? 1 : 0}`;
const pidOf = (r) => r.pid;
/** Room for cards still to come: quiet card shapes, never a bare page. `bare`: room for cards that are loaded but far away; it is
 *  tens of thousands of px tall and painting shapes in it cost time in every flick, so there `Hurry` shows them instead. */
/** In a very fast flick a phone shows the page before it has painted the cards. Then quiet card shapes stand still behind them,
 *  so there is never only the photo (seen on film, 27 Dec 2026). Shown by speed alone; nothing is redrawn. */
const FAST = 4000, FIRST = 60, FAST_MS = 240;          // px a second; after a rest the first step alone, in px; how long the shapes stay after the last fast step
function Hurry() {
  const box = useRef(null);
  useEffect(() => {
    if (typeof window === "undefined" || !window.addEventListener) return undefined;
    let y = window.scrollY, at = performance.now(), off = 0;
    const seen = () => {
      const t = performance.now(), dt = t - at, step = Math.abs(window.scrollY - y), v = step / Math.max(8, dt) * 1000; y = window.scrollY; at = t;
      if ((dt > 200 ? step < FIRST : v < FAST) || !box.current) return;
      box.current.style.opacity = "1"; clearTimeout(off); off = setTimeout(() => { if (box.current) box.current.style.opacity = "0"; }, FAST_MS);
    };
    window.addEventListener("scroll", seen, { passive: true });
    return () => { clearTimeout(off); window.removeEventListener("scroll", seen); };
  }, []);
  return <div ref={box} aria-hidden="true" className="nar-room nar-hurry" />;
}

const Room = ({ h, unit, bare = false, ...rest }) => <div aria-hidden="true" className={bare ? undefined : "nar-room"} {...rest} style={bare ? { height: h, overflowAnchor: "none" } : { height: h, "--nar-unit": `${unit}px` }} />;

// Every product in all blocks, drawn only while it is near the screen (a virtualised list on the page's own scroll).
function Block({ title, rows, testid, children, heights, learner, total = null, ...rest }) {
  const { box, s, e, above, below } = useStillRows({ rows, keyOf: pidOf, heights, learner, first: FIRST_ROWS });
  if (!rows.length) return null;
  const unit = learner.guess(rows[Math.min(s, rows.length - 1)]);
  return (
    // overflowAnchor none: the list keeps its own place (desktop browsers' scroll anchoring would correct twice).
    <div data-testid={testid} className="nar-block" style={{ ...GLASS, padding: "8px 12px", marginBottom: 10, overflowAnchor: "none" }}>
      {title && <div className="nar-bh" style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}>
        <div style={{ fontSize: 13, fontWeight: 800, flex: 1 }}>{title} ({total !== null && total !== undefined && total > rows.length ? total : rows.length})</div>
        {children}
      </div>}
      <div ref={box}>
        <Room h={above} unit={unit} bare />
        {rows.slice(s, e).map((r) => (
          // A decided card is greyed in its place and keeps its height: the next card's buttons do not move under the finger.
          <div key={r.pid} data-still={r.pid} className="nar-cell" style={r._settled && heights.get(r.pid) ? { boxSizing: "border-box", minHeight: heights.get(r.pid) } : undefined}>
            <Row r={r} {...rest} gen={rest.gens[r.pid]} selected={rest.selected && rest.selected.has(r.pid)} />
          </div>
        ))}
        <Room h={below} unit={unit} bare />
      </div>
    </div>
  );
}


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
const RUN_MODE = { posting: "pause", starting: "pause", paused: "resume" };
export function PostNowButton({ api, busy, run, lastAt, runState = null }) {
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
  const look = armed ? { ...bGreen, background: AMBER, color: "#111" } : mode === "pause" ? { ...bGray, color: AMBER, border: `1px solid ${AMBER}` } : bGreen;
  return (
    <div style={{ marginBottom: 10 }}>
      <button data-testid="post-now" data-mode={mode} aria-pressed={armed} disabled={busy} onClick={tap} style={{ ...look, width: "100%", padding: "12px 10px", fontSize: 15, fontWeight: 800 }}>
        {label}
      </button>
      {status ? <div data-testid="post-now-status" style={{ fontSize: 12, color: mode === "pause" ? "#dfe7ff" : AMBER, marginTop: 4, textAlign: "center" }}>{status}</div> : null}
      {note ? <div data-testid="post-now-held" style={{ fontSize: 12, color: AMBER, marginTop: 4, textAlign: "center" }}>Pressed. Waiting: {note}.</div> : null}
      {when && mode === "post" ? <div data-testid="post-now-last" style={{ fontSize: 11, color: GRAY, marginTop: 4, textAlign: "center" }}>Last pressed {when}. Anything approved after that waits for the next press.</div> : null}
    </div>
  );
}

/**
 * THE SCHEDULING TAB (Junid, 30 Nov 2026), opened from the Approved tab: posting on/off, the posting times, and the
 * most photos per album (one posting window). It reads the posting brain's existing settings (brain/view and
 * brain/control) and writes only those controls — Pause, a slot time, the album size. Same day: everything
 * approved is posted the same day.
 */
export function SchedulingPanel({ brain, api, busy, run, onClose }) {
  const [editing, setEditing] = useState(null); // "day|i"
  const [maxDraft, setMaxDraft] = useState("");
  const days = Object.entries((brain && brain.days) || {});
  const today = days[0] || null;
  const albumMax = brain && Number(brain.albumMax) > 0 ? Number(brain.albumMax) : 30;
  const on = !!brain && !brain.paused;
  return (
    <div data-testid="scheduling" style={{ ...GLASS, padding: 12, marginBottom: 12, fontSize: 13 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <button data-testid="scheduling-close" className="one-back" onClick={onClose} style={{ ...bGray, padding: "4px 10px", fontSize: 12 }} aria-label="Back to Approved">← Approved</button>
        <div style={{ flex: 1, fontWeight: 800 }}>Scheduling</div>
      </div>
      {!brain ? <div style={{ color: GRAY, fontSize: 12 }}>The posting brain has not reported yet.</div> : (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <div style={{ flex: 1 }}>Posting <b data-testid="scheduling-state" style={{ color: on ? GREEN : AMBER }}>{on ? "ON" : "OFF"}</b>
              <div style={{ fontSize: 11, color: GRAY }}>{brain.sameDay ? `Everything you approve is posted the same day, 08:00–20:00${brain.sameDay.pending ? ` · ${brain.sameDay.pending} to go, expected finish ${brain.sameDay.finishAt}` : " · nothing waiting"}.` : "Posts approved photos 08:00–20:00."}</div>
            </div>
            <button data-testid="scheduling-toggle" role="switch" aria-checked={on} disabled={busy} onClick={() => run(() => api.brainPause(on), { reload: true })} style={{ ...(on ? bGray : bGreen), padding: "6px 12px", fontSize: 12, color: on ? AMBER : undefined }}>{on ? "Turn off" : "Turn on"}</button>
          </div>
          <div style={{ fontSize: 12, color: "#dfe7ff", marginBottom: 10 }}>Today: posted {brain.posted ?? 0} · remaining {brain.remaining ?? 0} · {brain.todayPhotos ?? 0} photos</div>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Posting times{brain.sameDay ? <span style={{ fontWeight: 400, color: GRAY }}> · set by the same-day pace</span> : null}</div>
          {!today || !today[1] || !today[1].length ? <div data-testid="scheduling-no-times" style={{ fontSize: 12, color: GRAY, marginBottom: 10 }}>No posting windows left today.</div> : (
            <div data-testid="scheduling-times" style={{ marginBottom: 10 }}>
              {today[1].map((sl) => {
                const k = `${today[0]}|${sl.i}`;
                return (
                  <div key={k} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, padding: "3px 0", borderBottom: "1px solid rgba(255,255,255,.06)" }}>
                    {editing === k
                      ? <input data-testid={`sched-time-${k}`} type="time" min="08:00" max="19:45" step="900" defaultValue={sl.at} onBlur={(e) => { setEditing(null); if (e.target.value && e.target.value !== sl.at) run(() => api.brainSlot(today[0], sl.i, e.target.value), { reload: true }); }} style={{ width: 92 }} autoFocus />
                      : brain.sameDay
                        ? <span data-testid={`sched-slot-${k}`} style={{ ...bGray, padding: "2px 8px", fontSize: 12, minWidth: 64, display: "inline-block", textAlign: "center", opacity: 0.8 }}>{sl.at}</span>
                        : <button data-testid={`sched-slot-${k}`} disabled={busy || sl.status === "done"} onClick={() => setEditing(k)} title="Move this posting time" style={{ ...bGray, padding: "2px 8px", fontSize: 12, minWidth: 64 }}>{sl.at}</button>}
                    <div style={{ flex: 1 }}>{sl.size} photos{sl.status === "done" ? " ✓ sent" : ""}</div>
                  </div>
                );
              })}
            </div>
          )}
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Max per window</div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}>
            <span data-testid="scheduling-max">{albumMax} photos per album</span>
            <input data-testid="scheduling-max-input" type="number" min={5} max={30} step={1} inputMode="numeric" placeholder={String(albumMax)} value={maxDraft} onChange={(e) => setMaxDraft(e.target.value)} style={{ width: 64, fontSize: 12 }} />
            <button data-testid="scheduling-max-save" disabled={busy || !maxDraft || Number(maxDraft) === albumMax || !(Number(maxDraft) >= 5 && Number(maxDraft) <= 30)} onClick={() => { const n = Math.round(Number(maxDraft)); setMaxDraft(""); run(() => api.brainAlbumMax(n), { reload: true }); }} style={{ ...bGray, padding: "4px 10px", fontSize: 12 }}>Save</button>
          </div>
          <div style={{ fontSize: 10.5, color: GRAY, marginTop: 4 }}>5–30. The poster also lowers it by itself if a big album has trouble sending.</div>
        </>
      )}
    </div>
  );
}

// headerTools: the House Styles and Select buttons at the top. Junid took them off this screen (26 Dec 2026); what they
// do is kept (#house-styles, selecting several and its bar), so the screen only needs the flag to offer them again.
// Heights kept on the phone count only for the same cards: another width, look or card design has others.
const heightsOf = () => `still1|${typeof window === "undefined" ? 0 : window.innerWidth || 0}|${typeof document === "undefined" ? "" : document.documentElement?.dataset?.sky || ""}`;
export default function BlackFridayScreen({ api, onExit, headerTools = false }) {
  // Where Junid was, if iOS closed the card (cardState.js): put back before the first paint.
  const savedUi = useRef(undefined);
  if (savedUi.current === undefined) savedUi.current = loadUi();
  // Come back to with Back: put back on his card, by the same road as after a reload, not to the same pixel (new stock on top had moved
  // the list on by a card for each: 27 Dec 2026).
  const backTo = useRef(undefined);
  if (backTo.current === undefined) { backTo.current = keptValue("NewArrivals.place") || null; if (backTo.current) savedUi.current = { ...(savedUi.current || {}), ...backTo.current, viewer: null }; }
  // Opened from inside the app it starts at the top, like every screen (openAtTop.js). Only when the app itself was
  // reloaded on this screen (he had switched apps) is he put back on the row, or the photo, he was on.
  const openedHere = useRef(!reloadedOn(/^#(black-friday|new-arrivals)/));
  const kept = (openedHere.current && !backTo.current && savedUi.current ? { ...savedUi.current, scrollY: 0, anchor: null, viewer: null } : savedUi.current) || {};
  // Left at the very top: back at the very top. Held to the card that stood there, new stock on top of it opened the list further down
  // with the newest out of sight (27 Dec 2026).
  const su = kept.anchor && !(Number(kept.scrollY) >= 50) ? { ...kept, anchor: null } : kept;
  const heights = useRef(null);
  if (!heights.current) heights.current = new Map(Object.entries((su.heightsOf === heightsOf() && su.heights) || {}).filter(([, h]) => Number(h) > 0).map(([k, h]) => [k, Number(h)]));
  const learner = useRef(null); // the height of a card not drawn yet, learned over all blocks
  if (!learner.current) learner.current = heightLearner(looksOf, EST_ROW);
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
  useInnerBack(sched ? () => setSched(false) : null, "Black Friday"); // Back closes Scheduling first
  const [showRejected, setShowRejected] = useKept("NewArrivals.showRejected", false);
  const [selectOn, setSelectMode] = useState(!!su.selectMode);
  // notEdit: selections the card made itself (the first empty one, ticks put back, the server's copy, rows
  // filled in) — never stamped as his change, never saved by themselves.
  const notEdit = useRef(null);
  if (!notEdit.current) notEdit.current = new WeakSet();
  const [selected, setSelected] = useState(() => { const m = new Map(); notEdit.current.add(m); return m; }); // pid → row
  // Without the Select button there is no "Done": ticks that come back (kept on the server or this phone) show the bar,
  // and clearing them leaves selecting, so the screen can never be left holding empty tick boxes.
  const selectMode = selectOn && (headerTools || selected.size > 0);
  const [toast, setToast] = useState(null); // { text, undo }
  // NOTHING MOVES UNDER HIS FINGER (Junid, 6 Dec 2026 — stableRows.js). settled: pid → { label, undo, row, key }
  // (a row he approved / rejected / sent back, kept in place greyed with Undo); frozen: per tab ("under" for the
  // under-13 list) the order on screen; touched: rows he acted on (their new state shows at once).
  const [settled, setSettled] = useState(() => new Map());
  const frozen = useRef({});
  const touched = useRef(new Set());
  // Rows the APP put a finished photo on by itself: shown at once too, but nobody touched the screen. Counted as his, they made
  // every card go grey on opening with photos waiting for review (27 Dec 2026).
  const byApp = useRef(new Set());
  const paged = useRef(new Set()); // rows that came as the next page: they join the list at its end, they are never "new"
  const [syncN, setSyncN] = useState(0);
  const barAt = useRef(0);
  // TOTAL STOCK: one store for the rows on screen (keyed reads per product, kept a minute).
  const totals = useMemo(() => (typeof api.totalsStore === "function" ? api.totalsStore() : typeof api.stockTotals === "function" ? createTotalsStore(api.stockTotals, { ttlMs: 3 * 60_000 }) : null), [api]);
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
    byApp.current = new Set();
    setSyncN((n) => n + 1);
  };
  const goTab = (next) => { resync([tabRef.current, next, "under"]); setTab(next); setSched(false); clearSel(); toTop(); };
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
  // Standing at the very top he stays at the very top: held to the card that stood there, a refresh moved the page down by the height
  // of the new stock and hid it above the screen (27 Dec 2026). Further down the card he looks at is held.
  const anchorNow = () => (typeof window !== "undefined" && (window.scrollY || 0) < 50 ? null : visibleAnchor());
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
  const swapIn = (d, wantRetake = false) => { const retake = wantRetake && mayRetake(wantRetake); keepAnchor.current = retake ? null : anchorNow(); setMain(d); setError(null); if (retake) resync([tabRef.current, "under"]); };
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
      const fresh = fromHead(h);
      // What came in above pushes the last loaded rows down a page: that many rows more are read, or those cards would
      // count as gone (grey, no buttons) until the next page came.
      const had = new Set(rowsOf(base, cur).map((r) => r.pid)), count = Number(h.counts && h.counts[cur]) || 0;
      const come = base ? Math.max(rowsOf(fresh, cur).filter((r) => !had.has(r.pid)).length, count - (Number(base.counts && base.counts[cur]) || count)) : 0;
      const want = base ? Math.min(Math.ceil(count / size), Math.ceil((had.size + come) / size)) : 1;
      // The order is about to be taken afresh (nothing on screen to keep): no older rows are needed below.
      const atStart = !base || (base.cached ? untouchedAtTop() : !!retake && mayRetake(retake));
      const full = !!fullIf && fullIf(h); // (↻ on a list that is behind: the whole list comes next, so no pages are read for it)
      if (want <= 1 || atStart) {
        swapIn(withPatches(fresh, patches.current, h.at), retake);
        // Decided here, once: only the first page is put in, so the phone's older order goes with it. Asked again while drawing, a
        // tap or a scroll in between kept that order, and every card past the first page counted as gone.
        if (atStart && base && base.cached) { keepAnchor.current = null; resync([tabRef.current, "under"]); }
        if (full) await loadFull(); return h;
      }
      const inHead = new Set(allRowsOf(fresh).map((r) => r.pid));
      swapIn(withPatches({ ...fresh, partial: cur, headRows: rowsOf(fresh, cur).length, [cur]: [...rowsOf(fresh, cur), ...rowsOf(base, cur).filter((r) => !inHead.has(r.pid))] }, patches.current, h.at), retake);
      if (fullIf) resync([tabRef.current, "under"]); // (↻: the new stock on top now, not after the older rows are read)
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
  useLayoutEffect(() => { if (keepAnchor.current) { if (!pageMoves()) scrollToAnchor(keepAnchor.current); keepAnchor.current = null; } }, [main, syncN]); // (while the page moves the list keeps the place by itself: stillRows.js)
  // More rows of a tab as he scrolls (n pages at a time). A list rebuilt meanwhile: one quiet refresh.
  const loadingMore = useRef({});
  const loadMore = useCallback(async (tb, n = MORE_PAGES) => {
    const d = mainRef.current;
    if (!useIndex || !d || isComplete(d, tb) || loadingMore.current[tb]) return;
    // This tab's older rows are still to be read again: load does it (one already on its way is left to finish).
    if (d.partial === tb) { if (reading.current > 0) return; loadingMore.current[tb] = true; try { await load(); } finally { loadingMore.current[tb] = false; } return; }
    loadingMore.current[tb] = true;
    try {
      const from = (d.pages && d.pages[tb]) || 0;
      const res = await api.pages(tb, from, n);
      for (const p of res.pages || []) for (const r of p.rows || []) paged.current.add(r.pid);
      const added = addPages(mainRef.current, { ...res, n });
      if (added === null) {
        // The server's list was made again meanwhile (it is, after every approval). What has come is shown all the same,
        // below the rows he has; then the whole is read again. Thrown away, the page ended there until the next answer.
        const now = mainRef.current, come = (res.pages || []).flatMap((p) => p.rows || []);
        if (now && !now.full && come.length) { const have = new Set(allRowsOf(now).map((r) => r.pid)); setMain(withPatches({ ...now, [tb]: [...rowsOf(now, tb), ...come.filter((r) => !have.has(r.pid))] }, patches.current, now.indexAt)); }
        await load();
        return;
      }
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
    if (el.getBoundingClientRect().top < (window.innerHeight || 800) + MORE_AHEAD_PX || (Number(mainRef.current?.counts?.[tabRef.current]) || Infinity) <= WHOLE_TAB) loadMore(tabRef.current);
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
  const patch = (pid, row, rejected, { tap = true } = {}) => {
    const fix = (d) => applyRow(d, pid, row, rejected);
    // A list read already on its way predates this tap: it must not bring the row back (review, PR #945).
    // Not for a photo the app puts on by itself: the opening list's answer was thrown away for it and the phone's old copy stayed
    // (27 Dec 2026). The new row is laid over that answer from `patches`, so nothing is lost.
    if (tap) { ticket.current++; underTicket.current++; }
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
      heights: hs, heightsOf: heightsOf(),
    });
  }, []);
  // What Back brings him to: asked for at the moment the screen is left. Left again before he was back in his place: still that place.
  useEffect(() => holdKept("NewArrivals.place", { get current() {
    const at = placeApplied.current ? { scrollY: Math.round(window.scrollY || 0), anchor: visibleAnchor() } : { scrollY: Number(su.scrollY) || 0, anchor: su.anchor || null };
    return { ...at, tab: place.current.tab, showUnder: !!place.current.showUnder };
  } }), []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (backTo.current && Number(su.scrollY) >= 50) placeMyself(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { savePlace(); }, [tab, selectMode, showUnder, onlySel, selLabel, viewer, find, selected, savePlace]);
  useEffect(() => { if (find && find.result) saveFind(find.r.pid, find.result); }, [find]);
  // The list the server last sent, for an instant first paint after a reload (saved a moment after it changes).
  // Also kept in IndexedDB, so reopening the app draws it at once.
  // Closed while the older rows were being read again: they are kept too, still marked as such (partial), so the first answer after
  // opening reads them once more. Cut to the first page, a list left further down stood at its top until those pages had come, and
  // then jumped (27 Dec 2026).
  const listToKeep = (d) => { const { cached, ...rest } = d; return rest; }; // eslint-disable-line no-unused-vars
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
  const handOn = useRef(false);       // a finger, wheel or key since the screen opened: no jump to the old place any more
  const closed = useRef(false);       // the screen is gone: its search for the old place never scrolls the next screen
  useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);
  const orderNow = useRef(() => []);  // the rows as they are drawn, in order
  // Going there an iPhone shows nothing for a moment, and new stock above with heights not known yet takes more than one step. So what
  // he sees while the screen opens (header and shapes) stays up, on a layer of its own, until his card stands there (standIn.js).
  // It is put up before the first picture of the list, so the cards at the top, other products, are not seen first either.
  const cover = useRef(null), covered = useRef(false), shownBox = useRef(null);
  useLayoutEffect(() => () => { if (cover.current) cover.current.drop(); }, []);
  useLayoutEffect(() => {
    if (covered.current || !main || !savedUi.current) return;
    covered.current = true;
    if (Number(su.scrollY) >= 50 && !su.viewer && !handOn.current) cover.current = standIn(shownBox.current);
  }, [main]); // eslint-disable-line react-hooks/exhaustive-deps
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
    if (handOn.current) { placeApplied.current = true; if (cover.current) cover.current.drop(); return; }
    if (su.scrollY) goTo(Number(su.scrollY));
    // The anchored row is drawn once the list has laid out: looked at in every frame until it has stood still for a few, then saving
    // resumes. Always to a fixed place on the page, never "so much further": just after opening, an iPhone still reports the top
    // of the page for some frames after it was told to scroll, and the same distance was added two or three times (27 Dec 2026).
    let tries = 0, still = 0;
    let stood = null;
    const uncover = () => {
      const c = cover.current;
      if (!c || closed.current || !c.up()) return;
      // (his own finger moving the page is no reason to wait: the layer stayed for 1.7 s over a page he was already scrolling)
      if (stood !== null && !handOn.current && Math.abs(window.scrollY - stood) > 1) c.moved();
      stood = window.scrollY;
      if (!handOn.current) settleNow();
      if (c.ready(handOn.current)) c.drop(); else requestAnimationFrame(uncover);
    };
    const settle = () => {
      if (closed.current) return;
      if (cover.current && cover.current.up() && !handOn.current) settleNow(); // behind the layer everything is put right at once
      if (handOn.current) { placeApplied.current = true; uncover(); return; }
      // Not drawn there (other products stand at the old height since new stock came in above): its place is worked out from the rows
      // in between, then looked up once it is drawn.
      let by = offAnchor(su.anchor);
      const found = by !== null;
      if (!found) by = stepsTo(su.anchor, orderNow.current(), (x) => heights.current.get(x.pid) || learner.current.guess(x));
      const to = by === null ? Number(su.scrollY) || 0 : Math.max(0, Math.round((window.scrollY || 0) + by));
      if (Math.abs(to - (window.scrollY || 0)) > 1) { still = 0; goTo(to); if (cover.current) cover.current.moved(); } else if (found || !su.anchor) still++;
      if (still < 4 && tries++ < 60) { requestAnimationFrame(settle); return; }
      placeApplied.current = true;
      uncover();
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
      // NO COST ON THIS PAGE (Junid, 27 Dec 2026): what a photo costs is recorded as before and shown in Cost Watch only.
      if (pipeline && res && !Array.isArray(res.ran) && pipeline.stages.some((s) => s.enabled && s.stage !== "gemini")) setNote(`${r.name}: only Gemini ran — the stages you chose were NOT applied.`);
      else if (Number(res?.costZar) > 0) setNote(`${r.name}: photo made.`);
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
      byApp.current.add(e.pid);
      if (e.row) patch(e.pid, e.row, false, { tap: false });
    }
    const finished = [...waitingFor.current].filter((pid) => !queued.includes(pid));
    const made = review.filter((e) => finished.includes(e.pid) && Number(e.costZar) > 0).map((e) => `${e.row?.name || e.pid}: photo made.`);
    if (made.length) setNote(made.join(" "));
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
  // Generate for every selected product: queued, two at a time.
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
    const on = (e) => { lastTouch.current = Date.now(); if (e && e.type !== "scroll") { handOn.current = true; handCame(); if (cover.current && !placeBack.current) cover.current.drop(); } };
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
    const v = stableView(fz, rows, { settled, touched: byApp.current.size ? new Set([...touched.current, ...byApp.current]) : touched.current, paged: paged.current });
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
  orderNow.current = tabOrder;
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
  const pills = !!(toast || bar || updateReady || queue.review.length > 0 || queue.queued.length > 0);
  const showHeld = () => { if (Date.now() - barAt.current < BAR_ARM_MS) return; keepAnchor.current = anchorNow(); resync([tab, "under"]); };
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
  const shared = { busy, gens, on, selectMode, selected, heights: heights.current, learner: learner.current };
  // The block counts are the server's while a tab is still loading (never on a selection shown on its own).
  const tot = (k) => (cn && !(onlySel && selLabel && selected.size) ? cn[k] : null);
  const tabDone = isComplete(d, tab);
  const toComeUnit = tabDone || !d ? EST_ROW : learner.current.guess({ name: "" });
  return (
    // Bottom padding: the selection bar and the Undo toast never cover the last row.
    // overflowAnchor none on the whole card: the browser must never anchor on the "Loading more…" line (each
    // page that came in pushed the screen down by its own height, and loaded the next one).
    <div ref={shownBox} className="nar" style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT, padding: `14px 14px ${BOTTOM_ROOM}px`, paddingBottom: `calc(${BOTTOM_ROOM}px + env(safe-area-inset-bottom))`, overflowAnchor: "none" }}>
      <div style={{ maxWidth: 680, margin: "0 auto" }}>
        {/* What waits (new photos, new rows) stands in this row, held up under the header while he scrolls: never over a card
            (Junid, 27 Dec 2026). The row is always there, so nothing moves when a pill comes. */}
        <div className="nar-top" data-pills={pills ? "" : undefined} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6, ...(pills ? { position: "sticky", top: "env(safe-area-inset-top, 0px)", zIndex: 20 } : {}) }}>
          {pills && <PinnedPhoto />}
          {/* The Undo message takes this row for its six seconds: at the bottom it lay over a card's buttons. */}
          {toast ? <div className="nar-pills" data-testid="toast" role="status">
            <div className="nar-said">{toast.text}</div>
            <button data-testid="toast-undo" onClick={toast.undo} style={{ ...bGray, padding: "6px 12px", fontSize: 13, color: BLUE_L, fontWeight: 700 }}>Undo</button>
            {/* beside the message there is room for the first words only; the whole line is back when the message goes */}
            {bar && <button data-testid="new-bar" onClick={showHeld} style={{ ...bBlue }}>↑ {bar.split(",")[0]}<span className="nar-tail">, tap to show</span></button>}
          </div> : pills && <div className="nar-pills" data-testid="pills">
            {queue.review.length > 0 && <button data-testid="review-new" onClick={openReview} style={{ ...bGreen, color: "#000" }}>Review new photos ({queue.review.length})</button>}
            {bar && <button data-testid="new-bar" onClick={showHeld} style={{ ...bBlue }}>↑ {bar}</button>}
            {updateReady && <button data-testid="update-ready" onClick={refreshForUpdate} style={{ ...bGray, color: BLUE_L }}>Update ready, tap to refresh — you come back to this exact spot</button>}
            {queue.queued.length > 0 && <div data-testid="queue-count" style={{ color: GRAY }}>{queue.queued.length} being made — you can close the app</div>}
          </div>}
          <button className="b2-dup" onClick={onExit} style={{ ...bGray, minHeight: 40, padding: "0 12px" }} aria-label="Back">←</button>
          <div className="b2-dup" style={{ fontSize: 20, fontWeight: 800, flex: 1 }}>New Arrivals</div>
          {headerTools && <a data-testid="house-styles-link" href="#house-styles" style={{ ...bGray, minHeight: 40, padding: "0 12px", display: "inline-flex", alignItems: "center", fontSize: 12, fontWeight: 700, color: "#fff", textDecoration: "none" }}>House Styles</a>}
          {headerTools && d && <button data-testid="select-toggle" aria-pressed={selectMode} onClick={() => { setSelectMode(!selectMode); clearSel(); }} style={{ ...(selectMode ? bBlue : bGray), padding: "6px 12px", fontSize: 12 }}>{selectMode ? "Done" : "Select"}</button>}
          <button data-testid="refresh" disabled={busy} onClick={refreshAll} style={{ ...bGray, minHeight: 40, padding: "0 12px" }} aria-label="Refresh">↻</button>
        </div>
        {/* Pulling: a small floating sign at the top (it takes no taps). */}
        {pull > 0 && <div data-testid="pull" style={{ position: "fixed", left: 0, right: 0, top: "calc(env(safe-area-inset-top) + 8px)", zIndex: 45, display: "flex", justifyContent: "center", pointerEvents: "none" }}><div style={{ background: "#232a3b", border: "1px solid rgba(255,255,255,.12)", borderRadius: 999, padding: "6px 14px", fontSize: 12, fontWeight: 700, color: pull >= 1 ? GREEN : GRAY, opacity: Math.min(1, 0.3 + pull) }}>{pull >= 1 ? "Release to refresh" : "↓ Pull to refresh"}</div></div>}
        {!d && !error && <><div style={{ color: GRAY, marginBottom: 10 }}>Loading…</div><div data-testid="shapes" aria-hidden="true" style={{ height: 1400, overflow: "hidden", overflowAnchor: "none" }} dangerouslySetInnerHTML={{ __html: SHAPES }} /></>}
        {d && (
          <>
            <div className="nar-tot" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <div data-testid="totals" style={{ fontSize: 13, color: "#dfe7ff", flex: 1 }}>To review {t.review} · Approved {t.approved}{t.posted != null ? ` · Posted ${t.posted}` : ""}{d.cached && <span data-testid="updating" style={{ color: GRAY, fontSize: 11 }}> · updating…</span>}</div>
            </div>
            <div className="nar-tabs" style={{ display: "flex", gap: 6, marginBottom: 10 }}>
              <button data-testid="tab-new" className="bf-tab" aria-pressed={tab === "newArrivals"} onClick={() => goTab("newArrivals")} style={{ ...(tab === "newArrivals" ? bBlue : bGray), flex: 1, padding: "8px 4px", fontSize: 13 }} aria-label={`New Arrivals (${nNew})`}>New ({nNew})</button>
              <button data-testid="tab-review" className="bf-tab" aria-pressed={tab === "review"} onClick={() => goTab("review")} style={{ ...(tab === "review" ? bBlue : bGray), flex: 1, padding: "8px 4px", fontSize: 13 }}>To review ({nReview})</button>
              <button data-testid="tab-approved" className="bf-tab" aria-pressed={tab === "approved"} onClick={() => goTab("approved")} style={{ ...(tab === "approved" ? bBlue : bGray), flex: 1, padding: "8px 4px", fontSize: 13 }}>Approved ({nApproved})</button>
              <button data-testid="tab-posted" className="bf-tab" aria-pressed={tab === "posted"} onClick={() => goTab("posted")} style={{ ...(tab === "posted" ? bBlue : bGray), flex: 1, padding: "8px 4px", fontSize: 13 }}>Posted ({nPosted})</button>
            </div>
            {selLabel && (selected.size > 0 || onlySel) && (tab === "review" || tab === "newArrivals") && (
              <div data-testid="recovered" style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10, padding: "8px 10px", borderRadius: 10, background: "rgba(74,127,255,.14)", border: `1px solid ${BLUE_L}` }}>
                <div style={{ flex: 1, fontSize: 13, fontWeight: 700 }}>{selLabel} ({selected.size}) <span style={{ display: "block", fontSize: 11, fontWeight: 400, color: GRAY }}>{selected.size ? "All ticked. Untick any mistakes, then Approve all." : "Nothing is ticked now."}</span></div>
                <button data-testid="recovered-toggle" onClick={() => setOnlySel(!onlySel)} style={{ ...bGray, padding: "6px 10px", fontSize: 12 }}>{onlySel ? "Show all" : "Show only these"}</button>
              </div>
            )}
            {tab === "approved" && !sched && (
              // APPROVED CLEANUP (Junid, 30 Nov 2026): no daily plan, category rotation or time slots here — one
              // Scheduling button opens its own simple tab. Everything approved is posted the same day.
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <div className="sky-small" style={{ flex: 1, fontSize: 12, color: "#dfe7ff" }}>Approved photos post only when you tap Done approving{d.brain && d.brain.paused ? <b style={{ color: AMBER }}> · posting is OFF</b> : null}.</div>
                <button data-testid="scheduling-open" onClick={() => setSched(true)} style={{ ...bGray, padding: "6px 12px", fontSize: 12 }}>Scheduling</button>
              </div>
            )}
            {tab === "approved" && !sched && <PostNowButton api={api} busy={busy} run={run} lastAt={d.brain && d.brain.postNowAt} runState={(d.brain && d.brain.run) || null} />}
            {sched && <SchedulingPanel brain={d.brain} api={api} busy={busy} run={run} onClose={() => setSched(false)} />}
            {/* An empty tab is only ever called empty on the SERVER's word (S89): the phone's older copy, or a load that failed, says so. */}
            {mainRows.length === 0 && (d.cached || error) && <div data-testid="not-loaded" style={{ color: GRAY, fontSize: 13, margin: "10px 0" }}>{error ? "Could not load the latest list. Trying again…" : "Loading the latest list…"}</div>}
            {tab === "newArrivals" && naRows.length === 0 && !d.cached && !error && <div data-testid="na-empty" style={{ color: GRAY, fontSize: 13, margin: "10px 0" }}>No New Arrivals waiting — everything uploaded in the past 20 days{d?.restockWindowDays ? ` or received at Central in the past ${d.restockWindowDays} days` : ""} has been approved or rejected.</div>}
            <div className="nar-lists">
            <Hurry />
            <Block testid="block-na" rows={naRows} total={tot("newArrivals")} {...shared} />
            <Block testid="block-noprice" title="No price — not posting until a price is set (then Back to review and approve again)" rows={apprNoPrice} total={tot("apprNoPrice")} {...shared} />
            <Block testid="block-appr-na" title="New Arrivals" rows={apprNa} total={tot("apprNa")} {...shared} />
            <Block testid="block-appr-normal" title="Normal" rows={apprNormal} total={tot("apprNormal")} {...shared} />
            {tab === "posted" && <div data-testid="posted-split" style={{ fontSize: 12, color: "#dfe7ff", margin: "0 0 8px" }}>Already posted to the groups — never posted again unless you tap Repost (it moves back to Approved until it goes out).</div>}
            {tab === "posted" && mainRows.length === 0 && tabDone && !d.cached && !error && <div data-testid="posted-empty" style={{ color: GRAY, fontSize: 13, margin: "10px 0" }}>Nothing posted yet.</div>}
            <Block testid="block-posted" title="Posted, newest first" rows={postRows} total={tot("posted")} {...shared} />
            <Block testid="block-big" title="30+ on hand" rows={big} total={tot("big")} {...shared}>
              {tab === "review" && bigToReview > 0 && <button data-testid="approve-big" disabled={busy} onClick={async () => { if (!(await ensureAll("review"))) { setNote("Not every 30+ product could be loaded — nothing approved. Tap again."); return; } const dd = mainRef.current || d; run(() => api.approveBig(Object.fromEntries(dd.review.filter((x) => x.big).map((x) => [x.pid, sigOfRow(x)]))), { reload: true, undo: (x) => { if (!x || !x.pids || !x.pids.length) return null; settle(x.pids.map((pid) => ({ pid, row: findRow(pid) || { pid, name: pid, tab: "review", big: true }, label: "Approved ✓", undo: undoOne(x.undo, pid) }))); return { text: `Approved ${x.pids.length} with 30+`, reverse: undoWith(x.undo || {}) }; } }); }} style={{ ...bGreen, padding: "6px 10px", fontSize: 12 }}>Approve all 30+ ({bigToReview})</button>}
            </Block>
            <Block testid="block-mid" title="13–29 on hand" rows={mid} total={tot("mid")} {...shared} />
            {!tabDone && <div ref={moreRef} data-testid="more" style={{ color: GRAY, fontSize: 12, textAlign: "center", padding: cn && rowsOf(d, tab).length >= cn[tab] ? 0 : "14px 0", overflowAnchor: "none" }}>{cn && rowsOf(d, tab).length >= cn[tab] ? null : <>Loading more… ({rowsOf(d, tab).length} of {cn ? cn[tab] : "…"})</>}</div>}
            {!tabDone && cn && <Room h={Math.max(0, cn[tab] - rowsOf(d, tab).length) * toComeUnit} unit={toComeUnit} data-testid="to-come" />}
            </div>
            {tab === "review" && <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, margin: "8px 0" }}>
              <input data-testid="show-under" type="checkbox" checked={showUnder} onChange={(e) => { setShowUnder(e.target.checked); clearSel(); }} /> Show under 13{t.underReview != null ? ` (${t.underReview} to review)` : d.meta.under ? ` (${d.meta.under})` : ""}
            </label>}
            {showUnder && !under && <div style={{ color: GRAY, fontSize: 12 }}>Loading…</div>}
            <Block testid="block-under" title="Under 13" rows={underRows} {...shared} />
            {d.rejected.length > 0 && (
              <div style={{ marginTop: 20, fontSize: 11, color: GRAY }}>
                <button data-testid="rejected-link" onClick={() => setShowRejected(!showRejected)} style={{ background: "none", border: "none", color: GRAY, textDecoration: "underline", padding: 0, fontSize: 11, cursor: "pointer" }}>Rejected ({d.rejected.length})</button>
                {showRejected && <ul style={{ margin: "6px 0 0", paddingLeft: 16 }}>{d.rejected.map((x) => <li key={x.pid}>{x.name} <button data-testid={`undo-${x.pid}`} disabled={busy} onClick={() => run(() => api.reset(x.pid), { reload: true })} style={{ background: "none", border: "none", color: BLUE_L, padding: 0, fontSize: 11, cursor: "pointer" }}>undo</button></li>)}</ul>}
              </div>
            )}
          </>
        )}
      </div>
      {quick && (
        <DragSheet zIndex={50} onDim={() => setQuick(null)} outer={{ "data-testid": "quick" }} style={{ ...GLASS, background: "#151924", width: "100%", maxWidth: 520, padding: 16, borderRadius: "16px 16px 0 0" }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{quick.name}</div>
            <div style={{ display: "flex", gap: 10 }}>
              {quick.tab !== "approved" && <button data-testid="quick-generate" disabled={!!gens[quick.pid] || quick.generating} onClick={() => { const r = quick; setQuick(null); on.generate(r); }} style={{ ...bBlue, flex: 1, minHeight: 56, fontSize: 16 }}>{quick.generations ? "Regenerate" : "Generate"}</button>}
              {(quick.tab === "review" || quick.tab === "newArrivals") && !quick.noPrice && <button data-testid="quick-approve" disabled={busy || quick.generating} onClick={() => { const r = quick; setQuick(null); on.approve(r); }} style={{ ...bGreen, flex: 1, minHeight: 56, fontSize: 16 }}>Approve</button>}
            </div>
        </DragSheet>
      )}
      {lookSheet}
      <input ref={fileRef} data-testid="replace-input" type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => uploadPicked(e.target.files && e.target.files[0])} />
      {viewer && <PhotoViewer key={viewer.pid} r={viewerRow} busy={busy || pending.has(viewer.pid)} onUse={useFromViewer} onClose={() => setViewer(null)} onPlace={(id) => { viewerAt.current = id; savePlace(); }}
        review={!!viewer.review} startId={viewer.startId || null} position={viewerIx >= 0 ? `${viewer.review ? "new photo " : ""}${viewerIx + 1} of ${viewerList.length}` : ""} message={shownName(note)}
        onNext={viewerIx >= 0 && viewerIx < viewerList.length - 1 ? () => stepViewer(1) : null} onPrev={viewerIx > 0 ? () => stepViewer(-1) : null}
        onApprove={approveInViewer} onRegenerate={useQueue ? regenerateInViewer : null} photos={api.photos || null} thumb={api.thumb || null} />}
      {find && <FindOnline r={find.r} state={find} onPick={pickOnline} onClose={() => setFind(null)} />}
      {/* MESSAGES THAT COME AND GO float in one stack at the bottom, over the list (fixed), above the selection
          bar — never over the header or the tabs, never pushing a row (Junid, 6 Dec 2026). */}
      {(error || note) && (
        <div data-testid="float-stack" style={{ position: "fixed", left: 12, right: 12, bottom: `calc(${selectMode && selected.size ? BAR_H : 0}px + env(safe-area-inset-bottom) + 16px)`, margin: "0 auto", maxWidth: 520, zIndex: 40, display: "flex", flexDirection: "column", alignItems: "stretch", gap: 6, pointerEvents: "none" }}>
          {error && <div data-testid="error" style={{ pointerEvents: "auto", background: "#2a1616", border: `1px solid ${RED}`, borderRadius: 10, padding: "6px 10px", color: RED, fontSize: 13 }}>{shownName(error)} <button onClick={() => load({ force: true })} style={{ ...bGray, padding: "4px 8px", fontSize: 12 }}>Retry</button></div>}
          {note && (
            <div data-testid={selectMode && selected.size ? "bulk-note" : "note-box"} style={{ pointerEvents: "auto", background: "#2a2216", border: `1px solid ${AMBER}`, borderRadius: 10, padding: "8px 10px", fontSize: 12, display: "flex", gap: 8, alignItems: "flex-start", boxShadow: "0 6px 24px rgba(0,0,0,.4)" }}>
              <div data-testid="note" style={{ flex: 1, color: AMBER, maxHeight: 96, overflowY: "auto" }}>{shownName(note)}</div>
              <button data-testid="note-close" aria-label="Close" onClick={() => setNote(null)} style={{ background: "none", border: "none", color: GRAY, fontSize: 14, padding: "0 4px", cursor: "pointer" }}>✕</button>
            </div>
          )}
        </div>
      )}
      {selectMode && selected.size > 0 && (
        <div data-testid="select-bar" style={{ position: "fixed", left: 0, right: 0, bottom: 0, height: `calc(${BAR_H}px + env(safe-area-inset-bottom))`, boxSizing: "border-box", background: "var(--r3-box, #11151f)", borderTop: "1px solid rgba(255,255,255,.1)", display: "flex", alignItems: "center", gap: 6, padding: "0 12px", paddingBottom: "env(safe-area-inset-bottom)", zIndex: 30 }}>
          <div data-testid="select-count" style={{ fontSize: 13, fontWeight: 700, flex: 1 }}>{progress || `${selected.size} selected`}{!progress && !selSaved && <span data-testid="sel-saving" style={{ display: "block", fontSize: 10, fontWeight: 400, color: GRAY }}>saving…</span>}</div>
          {tab === "approved"
            // Approved: Remove only (back to To review).
            ? <button data-testid="bulk-remove" disabled={busy} onClick={bulkRemove} style={{ ...bGray, padding: "8px 10px", fontSize: 12 }}>Remove</button>
            : <>
              {tab === "posted"
                ? <button data-testid="bulk-repost" disabled={busy} onClick={bulkRepost} style={{ ...bGreen, padding: "8px 10px", fontSize: 12 }}>Repost</button>
                : <button data-testid="bulk-approve" disabled={busy} onClick={bulkApprove} style={{ ...bGreen, padding: "8px 10px", fontSize: 12 }}>{selLabel ? "Approve all" : "Approve"}</button>}
              <button data-testid="bulk-generate" disabled={busy || !picked.some((r) => !gens[r.pid] && !r.generating)} onClick={bulkGenerate} style={{ ...bBlue, padding: "8px 10px", fontSize: 12 }}>Generate</button>
              <button data-testid="bulk-reject" disabled={busy} onClick={bulkReject} style={{ ...bGray, padding: "8px 10px", fontSize: 12, color: RED }}>Reject</button>
            </>}
          <button data-testid="bulk-clear" onClick={clearSel} style={{ ...bGray, padding: "8px 10px", fontSize: 12 }}>Clear</button>
        </div>
      )}
    </div>
  );
}
