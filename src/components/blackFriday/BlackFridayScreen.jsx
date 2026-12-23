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
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { setUpdateBusy, setUpdateBannerHost, onUpdateAvailable, applyUpdate } from "../../update/updateChecker";
import { loadUi, saveUi, loadList, saveList, loadListIdb, saveListIdb, loadFind, saveFind, pickSelection, visibleAnchor, scrollToAnchor } from "./cardState";
import { serverNowMs } from "../../utils/serverTime";
import { receiveText } from "../newArrivals/newArrivalsView";
import { stableView, freeze, barText, settledLabel } from "./stableRows";
import { totalText, createTotalsStore } from "./stockTotal";
import { useStageAsk } from "../shared/StageAsk";
import { usePullToRefresh } from "../shared/usePullToRefresh";
import FindBox, { UploadBox, isShoeRow, hasBoxTools, boxKindOf, useAutoBoxes } from "../shared/FindBox";
import { startLookFor, defaultLookForAll, concreteCapable, MARATHON_ONLY_NOTE, plainFailure, LOOK_LABEL, concretePlateNeed } from "../../utils/genLook";
import { FONT, BG, GLASS, GREEN, GRAY, AMBER, RED, BLUE_L, bGreen, bGray, bBlue } from "../stock/ui";
/*@engine*/
import {
  NO_CALLOUT, isApprovedRow, STRIP_H, rowsOf, useBlackFridayEngine, useBfRowEngine, useBfViewerEngine, useBfViewImgEngine, useBfZoomEngine,
  useBfPostNowEngine, useBfSchedulingEngine,
} from "./BlackFridayScreen.engine.jsx";
export {
  STEP_ARM_MS, LIVE_CHECK_MS, IDLE_MS, ERROR_RETRY_MS, isApprovedTab, isApprovedRow, rowActions, shownId, photoToBase64, viewerApproveKind, viewPhotos,
  generatedPhotos, ZOOM_MAX, ZOOM_DOUBLE, clampZoom, zoomAbout, useLongPress, webLabel, STRIP_H, hasToolStrip, GEN_STUCK_MS, GEN_BACK_MS,
  GEN_STUCK_NOTE, TABS3, rowsOf, allRowsOf, isComplete, fromHead, addPages, countKeys, moveCounts, applyRow, withPatches, POST_NOW_ARM_MS, RUN_POLL_MS,
} from "./BlackFridayScreen.engine.jsx";
/*@engine end*/

// THE CARD STAYS ALIVE ON JUNID'S IPHONE (21 Nov 2026). iOS throws away a background tab that holds too much
// memory, and the card held 1,400+ rows with full-size photos. Now: only the rows on screen are drawn
// (EST_ROW until measured, OVERSCAN above and below), the list shows 360 px thumbnails (api.thumb), the full
// photo loads only in the viewer, the card is never reloaded onto a new deploy while open (a banner instead),
// and its place — tab, row, Select mode, ticks, open photo or popup — is saved on the device and put back.
const EST_ROW = 150;
const OVERSCAN = 1000;
const FIRST_ROWS = 30;
/*@lifted core1: QUIET_AFTER_HIDDEN_MS, TAP_REFRESH_MS, UNDO_MS, BAR_ARM_MS, UNDONE_HOLD_MS (BlackFridayScreen.engine.jsx)*/ // an undone row that never comes back (another tab now) stops waiting after this
const BAR_H = 64;
/*@lifted core2: BUSY_MAX_MS, QUEUE_POLL_MS, NA_PREFETCH_PAGES, NA_AHEAD_KEY, NA_AHEAD_EVERY_MS and 4 more (BlackFridayScreen.engine.jsx)*/         // the selection is saved this long after the last tick
const BOTTOM_ROOM = 64 + 80;
/*@lifted core3: BACK_REFRESH_MS, LIVE_CHECK_MS, IDLE_MS, FRESH_LIST_MS, ERROR_RETRY_MS and 2 more (BlackFridayScreen.engine.jsx)*/        // after a tap: re-check the server's list this many times while it is still being rebuilt
const rand = (n) => `R${(Number(n) || 0).toFixed(2)}`;
const price = (p) => (Number.isInteger(Number(p)) ? `R${Number(p)}` : `R${Number(p).toFixed(2)}`);
/*@lifted core4: isApprovedTab, isApprovedRow, rowActions, shownId (BlackFridayScreen.engine.jsx)*/

const SOURCE_BADGE = { upload: "YOURS", web: "WEB" };
/*@lifted core5: photoToBase64, viewerApproveKind, SWIPE_PX, AHEAD, viewPhotos, generatedPhotos (BlackFridayScreen.engine.jsx)*/

/**
 * One photo of the opened view: from the phone when it is there; else the small one it already has (the list's)
 * while the 1280 px copy arrives; the photo itself only when no copy can be had.
 */
function ViewImg({ url, photos, thumb, alt, style }) {/*@lifted useBfViewImgEngine (BlackFridayScreen.engine.jsx)*/
  const {
    ready,
  } = useBfViewImgEngine({ url, photos, thumb, alt, style });/*@back*/
  return <img src={ready || (thumb ? thumb(url) : url)} alt={alt} draggable={false} decoding="async" style={style}
    onError={(e) => { if (e.currentTarget.src !== url) e.currentTarget.src = url; }} />;
}
/*@lifted core6: ZOOM_MAX, ZOOM_DOUBLE, DOUBLE_TAP_MS, TAP_PX, clampZoom, zoomAbout (BlackFridayScreen.engine.jsx)*/
function ZoomView({ url, alt, photos, thumb, onClose }) {/*@lifted useBfZoomEngine (BlackFridayScreen.engine.jsx)*/
  const {
    z, box, onStart, onMove, onEnd,
  } = useBfZoomEngine({ url, alt, photos, thumb, onClose });/*@back*/
  return (
    <div data-testid="zoom" onClick={(e) => e.stopPropagation()} style={{ position: "fixed", inset: 0, background: "#000", zIndex: 70, display: "flex", flexDirection: "column", overscrollBehavior: "contain", ...NO_CALLOUT }}>
      <div style={{ display: "flex", justifyContent: "flex-end", padding: "calc(10px + env(safe-area-inset-top)) 12px 8px" }}>
        <button data-testid="zoom-close" onClick={onClose} style={{ ...bGray, minHeight: 44, minWidth: 44, padding: "0 14px" }} aria-label="Close zoom">✕</button>
      </div>
      <div ref={box} data-testid="zoom-box" onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd} onDragStart={(e) => e.preventDefault()}
        style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", touchAction: "none", padding: "0 8px calc(8px + env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
        <div data-testid="zoom-pic" data-k={z.k.toFixed(2)} style={{ transform: `translate(${z.x}px, ${z.y}px) scale(${z.k})`, transformOrigin: "center", maxWidth: "100%", maxHeight: "100%", display: "flex", willChange: "transform" }}>
          <ViewImg url={url} photos={photos} thumb={thumb} alt={alt} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", pointerEvents: "none", WebkitUserDrag: "none", ...NO_CALLOUT }} />
        </div>
      </div>
    </div>
  );
}
/**
 * The opened photo: the photo on screen beside the original (alone when there is no other), with Approve,
 * Regenerate and Next. Swipe = next / previous PRODUCT (Junid, 10 Dec 2026); ‹ › = this product's other photos.
 * Nothing here scrolls or drags: the photo opens where it is and stays there.
 */
export function PhotoViewer({ r, busy, onUse, onClose, onPlace = null, onNext = null, onPrev = null, onApprove = null, onRegenerate = null, review = false, startId = null, position = "", message = null, photos = null, thumb = null }) {/*@lifted useBfViewerEngine (BlackFridayScreen.engine.jsx)*/
  const {
    items, showing, original, zoom, setZoom, i, g, go, use, kind, a, canRegen, showUse, onTouchStart, onTouchEnd, img,
  } = useBfViewerEngine({ r, busy, onUse, onClose, onPlace, onNext, onPrev, onApprove, onRegenerate, review, startId, position, message, photos, thumb });/*@back*/
  return (
    <div data-testid="viewer" onClick={onClose} style={{ position: "fixed", inset: 0, background: "#000", zIndex: 60, display: "flex", flexDirection: "column", overscrollBehavior: "contain" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 8, padding: "calc(10px + env(safe-area-inset-top)) 12px 8px" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</div>
          <div data-testid="viewer-sub" style={{ fontSize: 11, color: GRAY }}>{price(r.price)}{position ? ` · ${position}` : ""}{r.queued || r.generating ? " · new photo being made" : ""}</div>
        </div>
        <button data-testid="viewer-close" onClick={onClose} style={{ ...bGray, minHeight: 36, padding: "0 12px" }} aria-label="Close">✕</button>
      </div>
      <div data-testid="viewer-strip" onClick={(e) => { e.stopPropagation(); if (!(original && g && g.id !== "app") && g) setZoom({ url: g.url, alt: g.label }); }} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onDragStart={(e) => e.preventDefault()}
        style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 8, boxSizing: "border-box", overflow: "hidden", touchAction: "none", ...NO_CALLOUT }}>
        {g && (original && g.id !== "app"
          // ORIGINAL | GENERATED side by side (Junid, 6 Dec 2026): every other photo is shown beside the original.
          ? <div data-testid="viewer-compare" style={{ display: "flex", gap: 6, width: "100%", height: "100%" }}>
              {[{ u: original.url, t: "Original" }, { u: g.url, t: g.label || "Generated" }].map((c, n) => (
                <div key={`${n}-${c.u}`} data-testid={`viewer-tap-${n}`} onClick={(e) => { e.stopPropagation(); setZoom({ url: c.u, alt: c.t }); }} style={{ flex: "1 1 50%", minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4 }}>
                  <div data-testid={n === 0 ? "compare-original" : "compare-generated"} style={{ fontSize: 11, color: "#fff", opacity: 0.8 }}>{c.t}</div>
                  <ViewImg key={c.u} url={c.u} photos={photos} thumb={thumb} alt={c.t} style={{ maxWidth: "100%", maxHeight: "calc(100% - 20px)", ...img }} />
                </div>
              ))}
            </div>
          // key = the address: a new photo never keeps the old one on screen while it loads.
          : <ViewImg key={g.url} url={g.url} photos={photos} thumb={thumb} alt={g.label} style={{ maxWidth: "100%", maxHeight: "100%", ...img }} />)}
      </div>
      <div onClick={(e) => e.stopPropagation()} style={{ padding: "8px 12px calc(12px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 8, touchAction: "manipulation" }}>
        {message && <div data-testid="viewer-message" style={{ fontSize: 12, color: AMBER, textAlign: "center", maxHeight: 48, overflowY: "auto" }}>{message}</div>}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button data-testid="viewer-prev" disabled={i === 0} onClick={() => go(i - 1)} style={{ ...bGray, minHeight: 40, padding: "0 14px" }} aria-label="Previous photo">‹</button>
          <div data-testid="viewer-label" style={{ flex: 1, textAlign: "center", fontSize: 13 }}>
            {g ? g.label : ""} · {i + 1}/{items.length}{g && g.id === showing ? " · showing" : ""}
            {g && g.pageUrl && <div style={{ fontSize: 11, color: GRAY, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{g.pageUrl}</div>}
          </div>
          <button data-testid="viewer-next" disabled={i >= items.length - 1} onClick={() => go(i + 1)} style={{ ...bGray, minHeight: 40, padding: "0 14px" }} aria-label="Next photo">›</button>
        </div>
        {showUse && <button data-testid="viewer-use" disabled={busy} onClick={() => onUse(r, g, use.kind)} style={{ ...(onApprove ? bGray : bGreen), minHeight: onApprove ? 40 : 48, fontSize: onApprove ? 13 : 15 }}>{use.label}</button>}
        {onApprove && r.noPrice && <div style={{ fontSize: 12, color: AMBER, textAlign: "center" }}>No price, set price first</div>}
        {(onApprove || onNext) && <div style={{ display: "flex", gap: 8 }}>
          {onPrev && <button data-testid="viewer-back-product" onClick={onPrev} style={{ ...bGray, minHeight: 52, padding: "0 14px" }} aria-label="Previous product">‹</button>}
          {canRegen && <button data-testid="viewer-regenerate" disabled={busy || !!r.generating} onClick={() => onRegenerate(r)} style={{ ...bBlue, flex: 1, minHeight: 52, fontSize: 15 }}>{r.generating ? "Queued…" : a.generate ? "Generate" : "Regenerate"}</button>}
          {kind ? <button data-testid="viewer-approve" disabled={busy || !!r.generating} onClick={() => onApprove(r, g, kind)} style={{ ...bGreen, flex: 1, minHeight: 52, fontSize: 15 }}>Approve</button>
            : isApprovedRow(r) ? <div data-testid="viewer-approved" style={{ flex: 1, alignSelf: "center", textAlign: "center", color: GREEN, fontWeight: 800 }}>Approved ✓</div> : null}
          <button data-testid="viewer-next-product" disabled={!onNext} onClick={() => onNext && onNext()} style={{ ...bGray, minHeight: 52, padding: "0 16px", fontSize: 15, fontWeight: 700 }}>Next ›</button>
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
    <div data-testid="find" onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 60, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ ...GLASS, background: "#151924", width: "100%", maxWidth: 560, maxHeight: "88vh", overflowY: "auto", padding: 14, borderRadius: "16px 16px 0 0", paddingBottom: "max(14px, env(safe-area-inset-bottom))" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <div style={{ flex: 1, fontSize: 14, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Find online · {r.name}</div>
          <button data-testid="find-close" onClick={onClose} style={{ ...bGray, minHeight: 36, padding: "0 12px" }} aria-label="Close">✕</button>
        </div>
        {loading && <div data-testid="find-loading" style={{ color: GRAY, fontSize: 13, padding: "24px 0", textAlign: "center" }}>Searching the web for this exact product… (about 20 seconds)</div>}
        {error && <div data-testid="find-error" style={{ color: RED, fontSize: 13 }}>{error}</div>}
        {result && <div style={{ fontSize: 11, color: GRAY, marginBottom: 8 }}>Searched: {result.query}. Tap the photo to use — nothing is used until you tap one.</div>}
        {result && !result.candidates.length && <div data-testid="find-none" style={{ color: AMBER, fontSize: 13 }}>No photos of this product were found online. Try Replace photo instead.</div>}
        {result && result.candidates.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {result.candidates.map((c, k) => (
              <button key={c.imageUrl} data-testid={`cand-${k}`} disabled={!!picking} onClick={() => onPick(r, c)} style={{ background: "#0b0d12", border: `2px solid ${picking === c.imageUrl ? BLUE_L : "rgba(255,255,255,.08)"}`, borderRadius: 10, padding: 0, overflow: "hidden", color: "#fff", textAlign: "left", cursor: "pointer" }}>
                <div style={{ aspectRatio: "1 / 1", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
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
      </div>
    </div>
  );
}

const dayLabel = (ms) => (ms ? new Date(ms).toLocaleDateString("en-ZA", { day: "numeric", month: "short", timeZone: "Africa/Johannesburg" }) : "");
/*@lifted core7: LONG_PRESS_MS, MOVE_PX, SWALLOW_MS, useLongPress, webLabel and 2 more (BlackFridayScreen.engine.jsx)*/
const STRIP = { display: "flex", flexWrap: "nowrap", gap: 4, height: STRIP_H, alignItems: "center", overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none", WebkitOverflowScrolling: "touch" };
/*@lifted core8: hasToolStrip, useTotal (BlackFridayScreen.engine.jsx)*/

function Row({ r, busy: allBusy, gen: working, on, selectMode, selected }) {/*@lifted useBfRowEngine (BlackFridayScreen.engine.jsx)*/
  const {
    busy, gen, a, web, sm, wasLong, press, total, panelEl, setPanelEl, done, still, tools, stripsH, btn,
  } = useBfRowEngine({ r, busy: allBusy, gen: working, on, selectMode, selected });/*@back*/
  return (
    <div data-testid={`row-${r.pid}`} data-row-pid={r.pid} data-settled={done ? "1" : undefined} {...(still ? {} : press)} onClick={() => { if (selectMode && !still && !wasLong()) on.toggle(r); }}
      style={{ display: "flex", gap: 10, padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,.06)", ...NO_CALLOUT, ...(selectMode && !still ? { cursor: "pointer", background: selected ? "rgba(74,127,255,.18)" : "transparent" } : {}) }}>
      {selectMode && <div data-testid={`sel-${r.pid}`} aria-checked={!!selected} role="checkbox" style={{ flex: "0 0 22px", alignSelf: "center", width: 22, height: 22, borderRadius: 6, border: `2px solid ${selected ? BLUE_L : GRAY}`, background: selected ? BLUE_L : "transparent", color: "#000", textAlign: "center", lineHeight: "18px", fontWeight: 800, visibility: still ? "hidden" : "visible" }}>{selected ? "✓" : ""}</div>}
      <button type="button" data-testid={`thumb-${r.pid}`} aria-label={`Photos of ${r.name}`} disabled={!!still} onClick={(e) => { if (selectMode || still) return; e.stopPropagation(); on.gallery(r); }}
        style={{ position: "relative", width: 72, height: 96, flex: "0 0 72px", borderRadius: 8, overflow: "hidden", background: "#0b0d12", border: "none", padding: 0, cursor: selectMode ? "inherit" : "pointer", pointerEvents: selectMode || still ? "none" : "auto", opacity: still ? 0.4 : 1, ...NO_CALLOUT }}>
        {r.shown && <img src={on.thumb ? on.thumb(r.shown) : r.shown} alt={r.name} loading="lazy" decoding="async" width={72} height={96} draggable={false} onContextMenu={(e) => e.preventDefault()}
          // No thumbnail (yet): the photo itself.
          onError={(e) => { if (e.currentTarget.src !== r.shown) e.currentTarget.src = r.shown; }}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", pointerEvents: "none", ...NO_CALLOUT }} />}
        {r.use === "generated" && <span data-testid={`badge-${r.pid}`} style={{ position: "absolute", top: 3, right: 3, background: SOURCE_BADGE[r.shownFrom] ? AMBER : BLUE_L, color: "#000", borderRadius: 5, padding: "0 4px", fontSize: 9, fontWeight: 700 }}>{SOURCE_BADGE[r.shownFrom] || "AI"}</span>}
        {/* The house style the shown AI photo was made in (Junid, 30 Nov 2026). */}
        {r.houseStyle && r.use === "generated" && <span data-testid={`house-${r.pid}`} style={{ position: "absolute", bottom: 3, right: 3, background: r.houseStyle === "concrete" ? "#E5E5E5" : BLUE_L, color: "#000", borderRadius: 5, padding: "0 4px", fontSize: 9, fontWeight: 700 }}>{LOOK_LABEL[r.houseStyle] || r.houseStyle}</span>}
        {r.blurred && r.use === "generated" && <span data-testid={`blurred-${r.pid}`} style={{ position: "absolute", left: 0, right: 0, bottom: 18, background: AMBER, color: "#000", padding: "1px 0", fontSize: 9, fontWeight: 700, textAlign: "center" }}>Blurred bottom</span>}
        {(r.gallery || []).length > 1 && <span style={{ position: "absolute", bottom: 3, left: 3, background: "rgba(0,0,0,.65)", color: "#fff", borderRadius: 5, padding: "0 4px", fontSize: 9 }}>{r.gallery.length} photos</span>}
        {gen && !still && <div data-testid={`gen-${r.pid}`} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.7)", display: "flex", alignItems: "center", justifyContent: "center", padding: 4, fontSize: 10, textAlign: "center" }}>{gen}</div>}
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ opacity: still ? 0.4 : 1 }}>
        <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</div>
        {/* TOTAL STOCK (Junid, 6 Dec 2026): one number — every unit at Central, every hub and every shop. */}
        <div style={{ fontSize: 12, color: "#dfe7ff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{price(r.price)} · <span data-testid={`total-${r.pid}`}>{on.totals ? totalText(total) : totalText(r.qty)}</span>{r.na && !r.uploadedAt ? " · New" : ""}</div>
        {r.uploadedAt && <div data-testid={`uploaded-${r.pid}`} style={{ fontSize: 11, color: GRAY }}>Uploaded {dayLabel(r.uploadedAt)}</div>}
        {/* What came in at Central (Junid, 5 Dec 2026): when and the sizes this time (the row's one total is above). */}
        {receiveText(r.receive) && <div data-testid={`received-${r.pid}`} style={{ fontSize: 11, fontWeight: 700, color: r.receive.restock ? AMBER : "#dfe7ff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{receiveText(r.receive, { central: false })}</div>}
        <div style={{ fontSize: 11, color: GRAY, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.sizes}</div>
        {r.changedSinceApproval && <div style={{ fontSize: 11, color: AMBER }}>Photo changed — approve again</div>}
        {r.failed && r.tab !== "approved" && <button data-testid={`failed-${r.pid}`} disabled={!!still || !!gen || !!r.generating} onClick={(e) => { e.stopPropagation(); if (!gen && !r.generating) on.retry(r); }} title={r.failed.reason} style={{ display: "block", maxWidth: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", background: "none", border: "none", padding: 0, color: RED, fontSize: 11, textAlign: "left", cursor: "pointer", textDecoration: "underline", visibility: gen || r.generating ? "hidden" : "visible" }}>{r.failed.aiRejected ? "AI photo rejected — app photo used · tap to retry" : `Failed: ${plainFailure(r.failed.reason)} · tap to retry`}</button>}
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
            <div data-testid={`strip-${r.pid}`} style={STRIP}>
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
            {tools && <div data-testid={`tools-${r.pid}`} style={{ ...STRIP, marginTop: 4 }}>
              {(a.generate || a.regenerate) && <button data-testid={`generate-${r.pid}`} disabled={!!gen || r.generating} onClick={() => on.generate(r)} style={a.generate ? btn({ ...bBlue, padding: "4px 8px", fontSize: 11, minHeight: 28 }) : sm}>{a.regenerate ? "Regenerate" : "Generate"}{r.srcId ? " from your photo" : ""}</button>}
              {/* FIND BOX (Junid, 5 Dec 2026): the brand's box found online, 3 shown, the one he taps replaces the plain/brown box.
                  EVERY PRODUCT THAT IS NOT CLOTHING (Junid, 7 Dec 2026): watches, glasses, perfume, bags, caps, jewellery …
                  get Find box and Upload box too (their own kind of box). Generate with this box: shoes, as before. */}
              {on.boxApi && hasBoxTools(r) && <FindBox r={r} kind={boxKindOf(r)} api={on.boxApi} offer={isShoeRow(r) ? on.boxOffers && on.boxOffers[r.pid] : null} disabled={!!gen || r.generating} onGenerate={isShoeRow(r) && (a.generate || a.regenerate) ? (row, boxKey) => on.generate(row, null, boxKey) : null} style={sm} panelTarget={panelEl} onOpenChange={on.boxOpen} />}
              {on.boxApi && hasBoxTools(r) && <UploadBox pid={r.pid} kind={boxKindOf(r)} api={on.boxApi} disabled={!!gen || r.generating} style={sm} panelTarget={panelEl} onOpenChange={on.boxOpen} />}
              {a.replace && <button data-testid={`replace-${r.pid}`} disabled={!!gen} onClick={() => on.replace(r)} style={sm}>Replace photo</button>}
              {a.findOnline && <button data-testid={`find-${r.pid}`} disabled={!!gen} onClick={() => on.findOnline(r)} style={sm}>Find online</button>}
            </div>}
            {/* The Find box panel opens here, under the strips, on his tap. */}
            <div ref={setPanelEl} />
          </div>
        )}
      </div>
    </div>
  );
}

/** One row, measured while it is on screen (its height is kept so the list never jumps). */
function Measured({ pid, ro, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !ro) return undefined;
    ro.observe(el);
    return () => ro.unobserve(el);
  }, [ro]);
  return <div ref={ref} data-measure-pid={pid}>{children}</div>;
}

/** Which rows to draw: those within OVERSCAN of the screen, by their offsets. Pure. → [start, end) */
export function visibleRange(offsets, n, from, to) {
  let lo = 0, hi = n;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (offsets[mid + 1] <= from) lo = mid + 1; else hi = mid; }
  let e = lo;
  while (e < n && offsets[e] < to) e++;
  return [lo, Math.max(e, Math.min(n, lo + 1))];
}

// ── FAST OPEN (Junid, 21 Nov 2026) ────────────────────────────────────────────
// The card opens on the server's precomputed list (bfCampaignList view "head"): the counts and the first
// page of every tab. The rest of a tab comes in pages as he scrolls (view "pages"). d.counts = the server's
// counts, d.pages = pages loaded per tab, d.indexAt = the list's version, d.full = every row is here.
// POSTED (Junid, 30 Nov 2026): an approved product the posting brain already posted is listed under Posted, not
// Approved (nothing is deleted: it keeps its "Posted n×" line, and Repost moves it back to Approved until it posts).
// A "being sent" marker older than this is a delivery the poster could not confirm, not a send in progress.
export const SENDING_STALE_MS = 30 * 60 * 1000;
/*@lifted core9: GEN_STUCK_MS, GEN_BACK_MS, GEN_STUCK, GEN_STUCK_NOTE, TABS3 and 3 more (BlackFridayScreen.engine.jsx)*/
/** The card's model from the server's head. Pure. */
/** The New Arrivals block's title: the upload window and the restock window (settings/restockWindowDays). Pure. */
export function naTitle(restockDays) {
  return restockDays ? `New Arrivals · received at Central in the past ${restockDays} days or uploaded in the past 20, newest first` : "New Arrivals · past 20 days, newest first";
}
/*@lifted core10: fromHead, addPages, outAt, countKeys, moveCounts and 3 more (BlackFridayScreen.engine.jsx)*/

// Every product in all blocks, drawn only while it is near the screen (a virtualised list on the page's own scroll).
function Block({ title, rows, testid, children, heights, total = null, ...rest }) {
  const box = useRef(null);
  const [ver, setVer] = useState(0);
  const [range, setRange] = useState(null); // null until the page can be measured
  const hOf = (pid) => (heights && heights.get(pid)) || EST_ROW;
  const offsets = useMemo(() => { const o = [0]; for (const r of rows) o.push(o[o.length - 1] + hOf(r.pid)); return o; }, [rows, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const update = useCallback(() => {
    const el = box.current;
    if (!el || typeof el.getBoundingClientRect !== "function" || typeof window === "undefined") return;
    const top = el.getBoundingClientRect().top + (el.firstChild && el.firstChild.offsetHeight ? el.firstChild.offsetHeight : 0);
    const vh = window.innerHeight || 800;
    const next = visibleRange(offsets, rows.length, -top - OVERSCAN, -top + vh + OVERSCAN);
    setRange((p) => (p && p[0] === next[0] && p[1] === next[1] ? p : next));
  }, [offsets, rows.length]);
  useEffect(() => {
    update();
    if (typeof window === "undefined") return undefined;
    let raf = 0;
    const on = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); };
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); if (raf) cancelAnimationFrame(raf); };
  }, [update]);
  const ro = useMemo(() => (typeof ResizeObserver === "undefined" || !heights ? null : new ResizeObserver((entries) => {
    let changed = false;
    for (const en of entries) {
      const el = en.target;
      const pid = el.getAttribute("data-measure-pid");
      const rect = el.getBoundingClientRect();
      const h = Math.round(rect.height);
      const old = heights.get(pid) || EST_ROW;
      if (h > 0 && Math.abs(h - old) > 1) {
        heights.set(pid, h);
        changed = true;
        // A row above the screen grew or shrank: the screen stays on the same row.
        if (rect.bottom <= 0) window.scrollBy(0, h - old);
      }
    }
    if (changed) setVer((v) => v + 1);
  })), [heights]);
  useEffect(() => () => { if (ro) ro.disconnect(); }, [ro]);
  if (!rows.length) return null;
  const [s, e] = range ? [Math.min(range[0], rows.length), Math.min(range[1], rows.length)] : [0, Math.min(rows.length, FIRST_ROWS)];
  return (
    // overflowAnchor none: the list keeps its own place (desktop browsers' scroll anchoring would correct twice).
    <div ref={box} data-testid={testid} style={{ ...GLASS, padding: "8px 12px", marginBottom: 10, overflowAnchor: "none" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}>
        <div style={{ fontSize: 13, fontWeight: 800, flex: 1 }}>{title} ({total !== null && total !== undefined && total > rows.length ? total : rows.length})</div>
        {children}
      </div>
      <div style={{ height: offsets[s] }} />
      {rows.slice(s, e).map((r) => (
        <Measured key={r.pid} pid={r.pid} ro={ro}>
          <Row r={r} {...rest} gen={rest.gens[r.pid]} selected={rest.selected && rest.selected.has(r.pid)} />
        </Measured>
      ))}
      <div style={{ height: Math.max(0, offsets[rows.length] - offsets[e]) }} />
    </div>
  );
}
/*@lifted core11: POST_NOW_ARM_MS, RUN_POLL_MS, RUN_MODE (BlackFridayScreen.engine.jsx)*/
export function PostNowButton({ api, busy, run, lastAt, runState = null }) {/*@lifted useBfPostNowEngine (BlackFridayScreen.engine.jsx)*/
  const {
    armed, note, mode, tap, when, label, status, look,
  } = useBfPostNowEngine({ api, busy, run, lastAt, runState });/*@back*/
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
export function SchedulingPanel({ brain, api, busy, run, onClose }) {/*@lifted useBfSchedulingEngine (BlackFridayScreen.engine.jsx)*/
  const {
    editing, setEditing, maxDraft, setMaxDraft, today, albumMax, on,
  } = useBfSchedulingEngine({ brain, api, busy, run, onClose });/*@back*/
  return (
    <div data-testid="scheduling" style={{ ...GLASS, padding: 12, marginBottom: 12, fontSize: 13 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <button data-testid="scheduling-close" onClick={onClose} style={{ ...bGray, padding: "4px 10px", fontSize: 12 }} aria-label="Back to Approved">← Approved</button>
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

export default function BlackFridayScreen({ api, onExit }) {/*@lifted useBlackFridayEngine (BlackFridayScreen.engine.jsx)*/
  const {
    mainRef, under, showUnder, setShowUnder, error, busy, pending, note, setNote, useQueue, queue, gens, sched, setSched, lookSheet, showRejected,
    setShowRejected, selectMode, setSelectMode, selected, toast, quick, setQuick, viewer, setViewer, find, setFind, fileRef, progress, selSaved,
    selLabel, onlySel, setOnlySel, updateReady, viewerAt, tab, goTab, load, ensureAll, moreRef, run, findRow, settle, undoWith, undoOne, sigOfRow,
    savePlace, refreshForUpdate, on, uploadPicked, pickOnline, useFromViewer, approveInViewer, regenerateInViewer, openReview, picked, clearSel,
    bulkApprove, bulkRepost, bulkRemove, bulkReject, bulkGenerate, refreshAll, pull, d, t, mainRows, underRows, bar, viewerList, viewerIx, viewerRow,
    stepViewer, showHeld, big, mid, naRows, apprNoPrice, apprNa, apprNormal, postRows, cn, bigToReview, nReview, nApproved, nPosted, nNew, shared, tot,
    tabDone,
  } = useBlackFridayEngine({ api, onExit });/*@back*/
  return (
    // Bottom padding: the selection bar and the Undo toast never cover the last row.
    // overflowAnchor none on the whole card: the browser must never anchor on the "Loading more…" line (each
    // page that came in pushed the screen down by its own height, and loaded the next one).
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT, padding: `14px 14px ${BOTTOM_ROOM}px`, paddingBottom: `calc(${BOTTOM_ROOM}px + env(safe-area-inset-bottom))`, overflowAnchor: "none" }}>
      <div style={{ maxWidth: 680, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
          <button onClick={onExit} style={{ ...bGray, minHeight: 40, padding: "0 12px" }} aria-label="Back">←</button>
          <div style={{ fontSize: 20, fontWeight: 800, flex: 1 }}>Black Friday 🔥</div>
          <a data-testid="house-styles-link" href="#house-styles" style={{ ...bGray, minHeight: 40, padding: "0 12px", display: "inline-flex", alignItems: "center", fontSize: 12, fontWeight: 700, color: "#fff", textDecoration: "none" }}>House Styles</a>
          <button data-testid="refresh" disabled={busy} onClick={refreshAll} style={{ ...bGray, minHeight: 40, padding: "0 12px" }} aria-label="Refresh">↻</button>
        </div>
        {/* Pulling: a small floating sign at the top (it takes no taps). */}
        {pull > 0 && <div data-testid="pull" style={{ position: "fixed", left: 0, right: 0, top: "calc(env(safe-area-inset-top) + 8px)", zIndex: 45, display: "flex", justifyContent: "center", pointerEvents: "none" }}><div style={{ background: "#232a3b", border: "1px solid rgba(255,255,255,.12)", borderRadius: 999, padding: "6px 14px", fontSize: 12, fontWeight: 700, color: pull >= 1 ? GREEN : GRAY, opacity: Math.min(1, 0.3 + pull) }}>{pull >= 1 ? "Release to refresh" : "↓ Pull to refresh"}</div></div>}
        {!d && !error && <div style={{ color: GRAY }}>Loading…</div>}
        {d && (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <div data-testid="totals" style={{ fontSize: 13, color: "#dfe7ff", flex: 1 }}>To review {t.review} · Approved {t.approved}{t.posted != null ? ` · Posted ${t.posted}` : ""} · AI spend {rand(t.spentZar)}{d.cached && <span data-testid="updating" style={{ color: GRAY, fontSize: 11 }}> · updating…</span>}</div>
              <button data-testid="select-toggle" aria-pressed={selectMode} onClick={() => { setSelectMode(!selectMode); clearSel(); }} style={{ ...(selectMode ? bBlue : bGray), padding: "6px 12px", fontSize: 12 }}>{selectMode ? "Done" : "Select"}</button>
            </div>
            <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
              <button data-testid="tab-new" aria-pressed={tab === "newArrivals"} onClick={() => goTab("newArrivals")} style={{ ...(tab === "newArrivals" ? bBlue : bGray), flex: 1, padding: "8px 4px", fontSize: 13 }}>New Arrivals ({nNew})</button>
              <button data-testid="tab-review" aria-pressed={tab === "review"} onClick={() => goTab("review")} style={{ ...(tab === "review" ? bBlue : bGray), flex: 1, padding: "8px 4px", fontSize: 13 }}>To review ({nReview})</button>
              <button data-testid="tab-approved" aria-pressed={tab === "approved"} onClick={() => goTab("approved")} style={{ ...(tab === "approved" ? bBlue : bGray), flex: 1, padding: "8px 4px", fontSize: 13 }}>Approved ({nApproved})</button>
              <button data-testid="tab-posted" aria-pressed={tab === "posted"} onClick={() => goTab("posted")} style={{ ...(tab === "posted" ? bBlue : bGray), flex: 1, padding: "8px 4px", fontSize: 13 }}>Posted ({nPosted})</button>
            </div>
            {selLabel && selected.size > 0 && (tab === "review" || tab === "newArrivals") && (
              <div data-testid="recovered" style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10, padding: "8px 10px", borderRadius: 10, background: "rgba(74,127,255,.14)", border: `1px solid ${BLUE_L}` }}>
                <div style={{ flex: 1, fontSize: 13, fontWeight: 700 }}>{selLabel} ({selected.size}) <span style={{ display: "block", fontSize: 11, fontWeight: 400, color: GRAY }}>All ticked. Untick any mistakes, then Approve all.</span></div>
                <button data-testid="recovered-toggle" onClick={() => setOnlySel(!onlySel)} style={{ ...bGray, padding: "6px 10px", fontSize: 12 }}>{onlySel ? "Show all" : "Show only these"}</button>
              </div>
            )}
            {tab === "approved" && !sched && (
              // APPROVED CLEANUP (Junid, 30 Nov 2026): no daily plan, category rotation or time slots here — one
              // Scheduling button opens its own simple tab. Everything approved is posted the same day.
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <div style={{ flex: 1, fontSize: 12, color: "#dfe7ff" }}>Approved photos post only when you tap Done approving{d.brain && d.brain.paused ? <b style={{ color: AMBER }}> · posting is OFF</b> : null}.</div>
                <button data-testid="scheduling-open" onClick={() => setSched(true)} style={{ ...bGray, padding: "6px 12px", fontSize: 12 }}>Scheduling</button>
              </div>
            )}
            {tab === "approved" && !sched && <PostNowButton api={api} busy={busy} run={run} lastAt={d.brain && d.brain.postNowAt} runState={(d.brain && d.brain.run) || null} />}
            {sched && <SchedulingPanel brain={d.brain} api={api} busy={busy} run={run} onClose={() => setSched(false)} />}
            {/* An empty tab is only ever called empty on the SERVER's word (S89): the phone's older copy, or a load that failed, says so. */}
            {mainRows.length === 0 && (d.cached || error) && <div data-testid="not-loaded" style={{ color: GRAY, fontSize: 13, margin: "10px 0" }}>{error ? "Could not load the latest list. Trying again…" : "Loading the latest list…"}</div>}
            {tab === "newArrivals" && naRows.length === 0 && !d.cached && !error && <div data-testid="na-empty" style={{ color: GRAY, fontSize: 13, margin: "10px 0" }}>No New Arrivals waiting — everything uploaded in the past 20 days{d?.restockWindowDays ? ` or received at Central in the past ${d.restockWindowDays} days` : ""} has been approved or rejected.</div>}
            <Block testid="block-na" title={naTitle(d?.restockWindowDays)} rows={naRows} total={tot("newArrivals")} {...shared} />
            <Block testid="block-noprice" title="No price — not posting until a price is set (then Back to review and approve again)" rows={apprNoPrice} total={tot("apprNoPrice")} {...shared} />
            <Block testid="block-appr-na" title="New Arrivals" rows={apprNa} total={tot("apprNa")} {...shared} />
            <Block testid="block-appr-normal" title="Normal" rows={apprNormal} total={tot("apprNormal")} {...shared} />
            {tab === "posted" && <div data-testid="posted-split" style={{ fontSize: 12, color: "#dfe7ff", margin: "0 0 8px" }}>Already posted to the groups — never posted again unless you tick it and tap Repost (it moves back to Approved until it goes out).</div>}
            {tab === "posted" && mainRows.length === 0 && tabDone && !d.cached && !error && <div data-testid="posted-empty" style={{ color: GRAY, fontSize: 13, margin: "10px 0" }}>Nothing posted yet.</div>}
            <Block testid="block-posted" title="Posted, newest first" rows={postRows} total={tot("posted")} {...shared} />
            <Block testid="block-big" title="30+ on hand" rows={big} total={tot("big")} {...shared}>
              {tab === "review" && bigToReview > 0 && <button data-testid="approve-big" disabled={busy} onClick={async () => { if (!(await ensureAll("review"))) { setNote("Not every 30+ product could be loaded — nothing approved. Tap again."); return; } const dd = mainRef.current || d; run(() => api.approveBig(Object.fromEntries(dd.review.filter((x) => x.big).map((x) => [x.pid, sigOfRow(x)]))), { reload: true, undo: (x) => { if (!x || !x.pids || !x.pids.length) return null; settle(x.pids.map((pid) => ({ pid, row: findRow(pid) || { pid, name: pid, tab: "review", big: true }, label: "Approved ✓", undo: undoOne(x.undo, pid) }))); return { text: `Approved ${x.pids.length} with 30+`, reverse: undoWith(x.undo || {}) }; } }); }} style={{ ...bGreen, padding: "6px 10px", fontSize: 12 }}>Approve all 30+ ({bigToReview})</button>}
            </Block>
            <Block testid="block-mid" title="13–29 on hand" rows={mid} total={tot("mid")} {...shared} />
            {!tabDone && <div ref={moreRef} data-testid="more" style={{ color: GRAY, fontSize: 12, textAlign: "center", padding: "14px 0", overflowAnchor: "none" }}>Loading more… ({rowsOf(d, tab).length} of {cn ? cn[tab] : "…"})</div>}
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
        <div data-testid="quick" onClick={() => setQuick(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 50 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...GLASS, background: "#151924", width: "100%", maxWidth: 520, padding: 16, borderRadius: "16px 16px 0 0", paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{quick.name}</div>
            <div style={{ display: "flex", gap: 10 }}>
              {quick.tab !== "approved" && <button data-testid="quick-generate" disabled={!!gens[quick.pid] || quick.generating} onClick={() => { const r = quick; setQuick(null); on.generate(r); }} style={{ ...bBlue, flex: 1, minHeight: 56, fontSize: 16 }}>{quick.generations ? "Regenerate" : "Generate"}</button>}
              {(quick.tab === "review" || quick.tab === "newArrivals") && !quick.noPrice && <button data-testid="quick-approve" disabled={busy || quick.generating} onClick={() => { const r = quick; setQuick(null); on.approve(r); }} style={{ ...bGreen, flex: 1, minHeight: 56, fontSize: 16 }}>Approve</button>}
            </div>
          </div>
        </div>
      )}
      {lookSheet}
      <input ref={fileRef} data-testid="replace-input" type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => uploadPicked(e.target.files && e.target.files[0])} />
      {viewer && <PhotoViewer key={viewer.pid} r={viewerRow} busy={busy || pending.has(viewer.pid)} onUse={useFromViewer} onClose={() => setViewer(null)} onPlace={(id) => { viewerAt.current = id; savePlace(); }}
        review={!!viewer.review} startId={viewer.startId || null} position={viewerIx >= 0 ? `${viewer.review ? "new photo " : ""}${viewerIx + 1} of ${viewerList.length}` : ""} message={note}
        onNext={viewerIx >= 0 && viewerIx < viewerList.length - 1 ? () => stepViewer(1) : null} onPrev={viewerIx > 0 ? () => stepViewer(-1) : null}
        onApprove={approveInViewer} onRegenerate={useQueue ? regenerateInViewer : null} photos={api.photos || null} thumb={api.thumb || null} />}
      {find && <FindOnline r={find.r} state={find} onPick={pickOnline} onClose={() => setFind(null)} />}
      {/* EVERYTHING THAT COMES AND GOES floats in one stack at the bottom, over the list (fixed), above the selection
          bar — never over the header or the tabs, never pushing a row (Junid, 6 Dec 2026). */}
      {(bar || updateReady || error || note || toast || queue.review.length > 0 || queue.queued.length > 0) && (
        <div data-testid="float-stack" style={{ position: "fixed", left: 12, right: 12, bottom: `calc(${selectMode && selected.size ? BAR_H : 0}px + env(safe-area-inset-bottom) + 16px)`, margin: "0 auto", maxWidth: 520, zIndex: 40, display: "flex", flexDirection: "column", alignItems: "stretch", gap: 6, pointerEvents: "none" }}>
          {queue.review.length > 0 && <button data-testid="review-new" onClick={openReview} style={{ pointerEvents: "auto", alignSelf: "center", background: GREEN, color: "#000", border: "none", borderRadius: 999, padding: "8px 16px", fontSize: 13, fontWeight: 800, boxShadow: "0 6px 20px rgba(0,0,0,.45)", cursor: "pointer" }}>Review new photos ({queue.review.length})</button>}
          {queue.queued.length > 0 && <div data-testid="queue-count" style={{ alignSelf: "center", background: "#232a3b", color: GRAY, borderRadius: 999, padding: "4px 12px", fontSize: 11 }}>{queue.queued.length} being made — you can close the app</div>}
          {bar && <button data-testid="new-bar" onClick={showHeld} style={{ pointerEvents: "auto", alignSelf: "center", background: BLUE_L, color: "#000", border: "none", borderRadius: 999, padding: "6px 14px", fontSize: 12, fontWeight: 800, boxShadow: "0 6px 20px rgba(0,0,0,.45)", cursor: "pointer" }}>↑ {bar}</button>}
          {updateReady && <button data-testid="update-ready" onClick={refreshForUpdate} style={{ ...bGray, pointerEvents: "auto", background: "#232a3b", padding: "6px 12px", fontSize: 12, color: BLUE_L, fontWeight: 700, boxShadow: "0 6px 20px rgba(0,0,0,.45)" }}>Update ready, tap to refresh — you come back to this exact spot</button>}
          {error && <div data-testid="error" style={{ pointerEvents: "auto", background: "#2a1616", border: `1px solid ${RED}`, borderRadius: 10, padding: "6px 10px", color: RED, fontSize: 13 }}>{error} <button onClick={() => load({ force: true })} style={{ ...bGray, padding: "4px 8px", fontSize: 12 }}>Retry</button></div>}
          {note && (
            <div data-testid={selectMode && selected.size ? "bulk-note" : "note-box"} style={{ pointerEvents: "auto", background: "#2a2216", border: `1px solid ${AMBER}`, borderRadius: 10, padding: "8px 10px", fontSize: 12, display: "flex", gap: 8, alignItems: "flex-start", boxShadow: "0 6px 24px rgba(0,0,0,.4)" }}>
              <div data-testid="note" style={{ flex: 1, color: AMBER, maxHeight: 96, overflowY: "auto" }}>{note}</div>
              <button data-testid="note-close" aria-label="Close" onClick={() => setNote(null)} style={{ background: "none", border: "none", color: GRAY, fontSize: 14, padding: "0 4px", cursor: "pointer" }}>✕</button>
            </div>
          )}
          {toast && (
            <div data-testid="toast" style={{ pointerEvents: "auto", background: "#232a3b", border: "1px solid rgba(255,255,255,.12)", borderRadius: 12, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10, boxShadow: "0 6px 24px rgba(0,0,0,.4)" }}>
              <div style={{ flex: 1, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{toast.text}</div>
              <button data-testid="toast-undo" onClick={toast.undo} style={{ ...bGray, padding: "6px 12px", fontSize: 13, color: BLUE_L, fontWeight: 700 }}>Undo</button>
            </div>
          )}
        </div>
      )}
      {selectMode && selected.size > 0 && (
        <div data-testid="select-bar" style={{ position: "fixed", left: 0, right: 0, bottom: 0, height: `calc(${BAR_H}px + env(safe-area-inset-bottom))`, boxSizing: "border-box", background: "#11151f", borderTop: "1px solid rgba(255,255,255,.1)", display: "flex", alignItems: "center", gap: 6, padding: "0 12px", paddingBottom: "env(safe-area-inset-bottom)", zIndex: 30 }}>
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
