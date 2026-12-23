// ─── PHOTO REPLACEMENT — the screen (Junid, 29 Nov 2026) ─────────────────────
// One staff member with a good iPhone works through every newly added product:
// big photo, name, sizes, who added it and when, then ONE tap — the iPhone's
// rear camera opens, the photo is taken, and it replaces the product's photo
// everywhere (store app, tills, the website) with a full-resolution master
// kept for Junid's Gemini studio step. No typing anywhere.
//
// The list is derived from the catalogue this device already holds
// (photoReplacementQueue) — no listener of its own. A finished product leaves
// at once (optimistically), and the mirror's change feed confirms it.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PrimaryPhoto } from "../shared/PrimaryPhoto";
import { FONT, BG, GRAY, GREEN, RED, AMBER, BLUE, BLUE_L, bGray, bGreen } from "../stock/ui";
import {
  photoReplacementQueue, photoReplacementReason, photoReplacementDone, isPhotoReplaced, photoAddedBy, canKeepCurrentPhoto, productCreatedAtMs,
} from "../../utils/photoReplacement";
import { serverNowMs } from "../../utils/serverTime";
/*@engine*/
import {
  sessionDoneByUid, UP_NEXT_PAGE, usePhotoReplacementEngine,
} from "./PhotoReplacementScreen.engine.jsx";
export {
  saDayStartMs, UP_NEXT_PAGE, upNextRows,
} from "./PhotoReplacementScreen.engine.jsx";
/*@engine end*/
/*@lifted core1: SAST_MS, DAY_MS, saDayStartMs (PhotoReplacementScreen.engine.jsx)*/

function when(ms) {
  if (!ms) return null;
  try { return new Date(ms).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
  catch { return null; }
}

function sizesText(p) {
  const s = Array.isArray(p?.sizes) ? p.sizes.filter((x) => x !== null && x !== undefined && x !== "") : [];
  if (!s.length) return null;
  const shown = s.slice(0, 14).map(String).join(" · ");
  return s.length > 14 ? `${shown} … (+${s.length - 14})` : shown;
}
/*@lifted core2: useName, sessionDoneByUid, sessionDoneFor (PhotoReplacementScreen.engine.jsx)*/
export const _resetSessionDoneForTests = () => sessionDoneByUid.clear();
/*@lifted core3: UP_NEXT_PAGE, upNextRows (PhotoReplacementScreen.engine.jsx)*/

const big = { width: "100%", minHeight: 64, borderRadius: 16, fontSize: "1.1rem", fontWeight: 800, cursor: "pointer", fontFamily: FONT };

/**
 * props:
 *   products  the catalogue the app holds
 *   uid       the signed-in person
 *   actions   { replace(product, file, { uid }), keep(product, { uid }), nameOf(uid) }
 *   onExit
 */
export default function PhotoReplacementScreen({ products, uid, actions, onExit }) {/*@lifted usePhotoReplacementEngine (PhotoReplacementScreen.engine.jsx)*/
  const {
    targetRef, setPickedId, busy, error, setError, flash, cameraRef, libraryRef, setShown, sentinelRef, queue, current, reason, canKeep, creatorName,
    photoByName, upNext, upNextTotal, moreToMount, onFile, onKeep, skip, mineToday, totalDone,
  } = usePhotoReplacementEngine({ products, uid, actions, onExit });/*@back*/

  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT, padding: "12px 14px 48px" }}>
      <div style={{ maxWidth: 620, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button type="button" style={{ ...bGray, padding: "8px 12px" }} onClick={onExit}>Back</button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: "1.1rem" }}>📷 Photo Replacement</div>
            <div data-testid="pr-counts" style={{ color: GRAY, fontSize: "0.8rem" }}>
              {queue.length} to go · {totalDone} done · you today {mineToday}
            </div>
          </div>
        </div>

        {flash && (
          <div role="status" style={{ marginTop: 12, padding: "10px 12px", borderRadius: 12, background: "rgba(74,222,128,.12)", border: "1px solid rgba(74,222,128,.4)", color: GREEN, fontWeight: 700 }}>{flash}</div>
        )}

        {!current && (
          <div data-testid="pr-empty" style={{ marginTop: 40, textAlign: "center" }}>
            <div style={{ fontSize: "2.4rem" }}>✓</div>
            <div style={{ fontWeight: 800, fontSize: "1.15rem", marginTop: 6 }}>All caught up</div>
            <div style={{ color: GRAY, marginTop: 6 }}>New products appear here by themselves.</div>
          </div>
        )}

        {current && (
          <div data-testid="pr-current" style={{ marginTop: 14 }}>
            <div style={{ position: "relative", width: "100%", aspectRatio: "1 / 1", maxHeight: "62vh", borderRadius: 18, overflow: "hidden",
                          background: "#0b0f1a", border: "1px solid rgba(255,255,255,.08)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <PrimaryPhoto key={current.id} product={current} size="full" alt={current.name || ""}
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
                fallback={<div style={{ color: GRAY, fontSize: "1rem", fontWeight: 700 }}>No photo yet</div>} />
              <span style={{ position: "absolute", top: 10, left: 10, padding: "4px 9px", borderRadius: 999, fontSize: "0.7rem", fontWeight: 800, letterSpacing: ".06em",
                             background: reason === "no-photo" ? "rgba(251,191,36,.18)" : "rgba(74,127,255,.2)",
                             color: reason === "no-photo" ? AMBER : BLUE_L }}>
                {reason === "no-photo" ? "NO PHOTO" : "NEW PRODUCT"}
              </span>
              {busy && (
                <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.65)", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 20 }}>
                  <div style={{ fontWeight: 800 }}>{busy === "replace" ? "Saving the full-resolution photo…" : "Saving…"}</div>
                </div>
              )}
            </div>

            <div style={{ marginTop: 12 }}>
              <div data-testid="pr-name" style={{ fontWeight: 800, fontSize: "1.25rem", lineHeight: 1.25 }}>{current.name || current.id}</div>
              {sizesText(current) && <div style={{ color: "#dfe7ff", fontSize: "0.88rem", marginTop: 4 }}>Sizes: {sizesText(current)}</div>}
              <div data-testid="pr-added" style={{ color: GRAY, fontSize: "0.82rem", marginTop: 4 }}>
                Added by {creatorName || (current.createdBy?.uid ? "a staff member" : "unknown")}
                {when(productCreatedAtMs(current)) ? ` · ${when(productCreatedAtMs(current))}` : ""}
                {photoByName ? ` · photo by ${photoByName}` : ""}
              </div>
            </div>

            {error && <div role="alert" style={{ marginTop: 10, color: RED, fontSize: "0.88rem" }}>{error}</div>}

            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
              {canKeep && (
                <button type="button" data-testid="pr-keep" disabled={!!busy} onClick={onKeep}
                  style={{ ...bGreen, ...big }}>✓ Use this one</button>
              )}
              <button type="button" data-testid="pr-camera" disabled={!!busy} onClick={() => { targetRef.current = current.id; if (cameraRef.current) cameraRef.current.click(); }}
                style={{ ...big, background: BLUE, border: "none", color: "#fff" }}>
                📷 {canKeep ? "Replace" : current && reason === "no-photo" ? "Take photo" : "Take new photo"}
              </button>
              <div style={{ display: "flex", gap: 10 }}>
                <button type="button" data-testid="pr-library" disabled={!!busy} onClick={() => { targetRef.current = current.id; if (libraryRef.current) libraryRef.current.click(); }}
                  style={{ ...bGray, flex: 1, minHeight: 48 }}>Choose from library</button>
                <button type="button" data-testid="pr-skip" disabled={!!busy || queue.length < 2} onClick={skip}
                  style={{ ...bGray, flex: 1, minHeight: 48 }}>Skip for now</button>
              </div>
            </div>
            {/* capture="environment": the iPhone opens its REAR camera directly. */}
            <input ref={cameraRef} data-testid="pr-camera-input" type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={onFile} />
            <input ref={libraryRef} data-testid="pr-library-input" type="file" accept="image/*" style={{ display: "none" }} onChange={onFile} />
          </div>
        )}

        {upNext.length > 0 && (
          <div style={{ marginTop: 22 }}>
            <div data-testid="pr-upnext-head" style={{ color: GRAY, fontSize: "0.75rem", fontWeight: 800, letterSpacing: ".06em", marginBottom: 8 }}>UP NEXT · {upNextTotal} · TAP ANY ONE</div>
            {upNext.map((p) => (
              <button key={p.id} type="button" data-testid="pr-upnext-row" disabled={!!busy}
                onClick={() => { setPickedId(p.id); setError(null); if (typeof window !== "undefined" && window.scrollTo) window.scrollTo({ top: 0, behavior: "smooth" }); }}
                style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", background: "rgba(255,255,255,.03)",
                         border: "1px solid rgba(255,255,255,.08)", borderRadius: 12, padding: 8, marginBottom: 6, color: "#fff", fontFamily: FONT, cursor: "pointer" }}>
                <PrimaryPhoto product={p} alt="" style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 8, flexShrink: 0 }}
                  fallback={<div style={{ width: 44, height: 44, borderRadius: 8, background: "rgba(120,150,255,.08)", flexShrink: 0 }} />} />
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "0.9rem" }}>{p.name || p.id}</span>
              </button>
            ))}
            {/* The next page mounts when this comes near the screen. The button is the same thing by hand. */}
            {moreToMount && (
              <button ref={sentinelRef} type="button" data-testid="pr-upnext-more" onClick={() => setShown((n) => n + UP_NEXT_PAGE)}
                style={{ ...bGray, width: "100%", minHeight: 44, marginTop: 4 }}>Show more ({upNextTotal - upNext.length} left)</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
