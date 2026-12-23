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
import { T, R, sg } from "../../theme/tokens";

const SAST_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const saDayStartMs = (now) => Math.floor((now + SAST_MS) / DAY_MS) * DAY_MS - SAST_MS;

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

function useName(uid, nameOf) {
  const [name, setName] = useState(null);
  useEffect(() => {
    let live = true;
    setName(null);
    if (uid && nameOf) Promise.resolve(nameOf(uid)).then((n) => { if (live) setName(n || null); }).catch(() => {});
    return () => { live = false; };
  }, [uid, nameOf]);
  return name;
}

// Finished this session, kept across leaving and reopening the card, so a
// product cannot reappear (and be done twice) before the mirror delivers its
// photoReplaced (Sonnet review #1034).
// Per person: on a shared phone the next account starts from the catalogue.
const sessionDoneByUid = new Map();
const sessionDoneFor = (uid) => {
  const k = uid || "";
  if (!sessionDoneByUid.has(k)) sessionDoneByUid.set(k, new Set());
  return sessionDoneByUid.get(k);
};
export const _resetSessionDoneForTests = () => sessionDoneByUid.clear();

// THE WHOLE LIST CAN BE PICKED FROM (Junid, 3 Dec 2026). The list used to stop
// at six rows, so only those six could be picked. Now every product waiting is
// in it. Rows mount a page at a time as the end of the list scrolls into view,
// and each row's thumbnail is the 300px till thumbnail fetched by the browser
// only when it is about to be seen (PrimaryPhoto: loading="lazy") — so a list
// of hundreds costs what is on screen. No read is added: the rows come from
// the catalogue this device already holds.
export const UP_NEXT_PAGE = 30;
/** The rows to mount: everything waiting except the one shown big, up to `shown`. PURE. */
export function upNextRows(queue, current, shown = Infinity) {
  const rest = (queue || []).filter((p) => p !== current);
  return { rows: rest.slice(0, Math.max(0, shown)), total: rest.length };
}

const big = { width: "100%", minHeight: 64, borderRadius: R.md, fontSize: "1.1rem", fontWeight: 800, cursor: "pointer", fontFamily: FONT };

/**
 * props:
 *   products  the catalogue the app holds
 *   uid       the signed-in person
 *   actions   { replace(product, file, { uid }), keep(product, { uid }), nameOf(uid) }
 *   onExit
 */
export default function PhotoReplacementScreen({ products, uid, actions, onExit }) {
  const [doneLocal, setDoneLocal] = useState(() => new Set(sessionDoneFor(uid)));
  // The product the camera / library was opened FOR. The camera can stay open
  // for a while; if the list shifts meanwhile, the photo still goes to this
  // product — never to whichever one happens to be first by then.
  const targetRef = useRef(null);
  const [skipped, setSkipped] = useState([]);
  const [pickedId, setPickedId] = useState(null);
  const [busy, setBusy] = useState(null);       // "replace" | "keep" | null
  const [error, setError] = useState(null);
  const [flash, setFlash] = useState(null);
  const cameraRef = useRef(null);
  const libraryRef = useRef(null);
  // Without IntersectionObserver (an old webview) nothing could ask for the next page, so every row mounts.
  const [shown, setShown] = useState(() => (typeof IntersectionObserver === "undefined" ? Infinity : UP_NEXT_PAGE));
  const sentinelRef = useRef(null);

  const queue = useMemo(() => {
    const q = photoReplacementQueue(products).filter((p) => !doneLocal.has(p.id));
    if (!skipped.length) return q;
    const skip = new Set(skipped);
    return [...q.filter((p) => !skip.has(p.id)), ...skipped.map((id) => q.find((p) => p.id === id)).filter(Boolean)];
  }, [products, doneLocal, skipped]);

  const dayStart = saDayStartMs(serverNowMs());
  const done = useMemo(() => photoReplacementDone(products, { uid, dayStartMs: dayStart }), [products, uid, dayStart]);
  const current = queue.find((p) => p.id === pickedId) || queue[0] || null;
  const reason = current ? photoReplacementReason(current) : null;
  const canKeep = current ? canKeepCurrentPhoto(current, uid) : false;
  const creatorName = useName(current?.createdBy?.uid || null, actions?.nameOf);
  const photoBy = current ? photoAddedBy(current) : null;
  const photoByName = useName(photoBy && photoBy !== current?.createdBy?.uid ? photoBy : null, actions?.nameOf);
  const { rows: upNext, total: upNextTotal } = upNextRows(queue, current, shown);
  const moreToMount = upNext.length < upNextTotal;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !moreToMount || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setShown((n) => n + UP_NEXT_PAGE); }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [moreToMount, upNext.length]);

  const finished = (p, text) => {
    sessionDoneFor(uid).add(p.id);
    setDoneLocal((s) => new Set(s).add(p.id));
    setSkipped((s) => s.filter((id) => id !== p.id));
    setPickedId(null);
    setFlash(text);
    setTimeout(() => setFlash(null), 1800);
  };

  const onFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";            // the same photo picked twice must still fire
    const targetId = targetRef.current;
    targetRef.current = null;
    if (!file || busy || !targetId) return;
    const p = queue.find((x) => x.id === targetId);
    if (!p) { setError("That product is no longer in the list (it was finished while the camera was open) — nothing was saved."); return; }
    setBusy("replace"); setError(null);
    try {
      const r = await actions.replace(p, file, { uid });
      if (r?.ok) finished(p, `✓ ${p.name || "Product"} — new photo saved`);
      else if (r?.already) { finished(p, `${p.name || "Product"} was already done on another phone`); }
      else setError(r?.message || "The photo could not be saved. Try again.");
    } catch (err) {
      setError(String(err?.message || err));
    } finally { setBusy(null); }
  };

  const onKeep = async () => {
    if (!current || busy) return;
    const p = current;
    setBusy("keep"); setError(null);
    try {
      const r = await actions.keep(p, { uid });
      if (r?.ok) finished(p, `✓ ${p.name || "Product"} — photo kept`);
      else if (r?.already) { finished(p, `${p.name || "Product"} was already done on another phone`); }
      else setError(r?.message || "Could not save. Try again.");
    } catch (err) {
      setError(String(err?.message || err));
    } finally { setBusy(null); }
  };

  const skip = () => {
    if (!current || busy) return;
    setSkipped((s) => [...s.filter((id) => id !== current.id), current.id]);
    setPickedId(null);
    setError(null);
  };

  // Finished here but not yet back through the mirror: counted once, until
  // the catalogue itself carries photoReplaced.
  const pending = [...doneLocal].filter((id) => {
    const p = (products || []).find((x) => x && x.id === id);
    return p && !isPhotoReplaced(p);
  }).length;
  const mineToday = done.mineToday + pending;
  const totalDone = done.total + pending;

  return (
    <div style={{ minHeight: "100vh", background: "transparent", color: "#fff", fontFamily: FONT, padding: "12px 14px 48px" }}>
      <div style={{ maxWidth: 620, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button type="button" style={{ ...bGray, borderRadius: R.sm, minHeight: 44, padding: "0 14px" }} onClick={onExit}>Back</button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: "1.25rem", letterSpacing: "-0.02em" }}>📷 Photo Replacement</div>
            <div data-testid="pr-counts" style={{ color: T.label2, fontSize: "0.82rem", fontVariantNumeric: "tabular-nums" }}>
              {queue.length} to go · {totalDone} done · you today {mineToday}
            </div>
          </div>
        </div>

        {flash && (
          <div role="status" style={{ ...sg.ok, marginTop: 12, padding: "10px 12px", borderRadius: R.sm }}>{flash}</div>
        )}

        {!current && (
          <div data-testid="pr-empty" style={{ ...sg.card, marginTop: 24, padding: "32px 20px", textAlign: "center" }}>
            <div style={{ fontSize: "2.4rem", color: T.greenText }}>✓</div>
            <div style={{ fontWeight: 800, fontSize: "1.15rem", marginTop: 6 }}>All caught up</div>
            <div style={{ color: T.label3, marginTop: 6 }}>New products appear here by themselves.</div>
          </div>
        )}

        {current && (
          <div data-testid="pr-current" style={{ marginTop: 14 }}>
            <div style={{ position: "relative", width: "100%", aspectRatio: "1 / 1", maxHeight: "62vh", borderRadius: R.lg, overflow: "hidden",
                          background: T.elev1, border: `1px solid ${T.cardRim}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <PrimaryPhoto key={current.id} product={current} size="full" alt={current.name || ""}
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
                fallback={<div style={{ color: T.label3, fontSize: "1rem", fontWeight: 700 }}>No photo yet</div>} />
              <span style={{ position: "absolute", top: 10, left: 10, padding: "4px 10px", borderRadius: R.pill, fontSize: "0.72rem", fontWeight: 800, letterSpacing: ".06em",
                             background: "rgba(0,0,0,.72)", border: reason === "no-photo" ? `1px solid ${T.amber}` : `1px solid ${T.cardRim}`,
                             color: reason === "no-photo" ? T.amberText : T.info }}>
                {reason === "no-photo" ? "NO PHOTO" : "NEW PRODUCT"}
              </span>
              {busy && (
                <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.65)", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 20 }}>
                  <div style={{ fontWeight: 800 }}>{busy === "replace" ? "Saving the full-resolution photo…" : "Saving…"}</div>
                </div>
              )}
            </div>

            <div style={{ marginTop: 12 }}>
              <div data-testid="pr-name" style={{ fontWeight: 800, fontSize: "1.4rem", letterSpacing: "-0.02em", lineHeight: 1.25 }}>{current.name || current.id}</div>
              {sizesText(current) && <div style={{ color: T.label, fontSize: "0.9rem", fontWeight: 700, marginTop: 6, fontVariantNumeric: "tabular-nums" }}>Sizes: {sizesText(current)}</div>}
              <div data-testid="pr-added" style={{ color: T.label3, fontSize: "0.82rem", marginTop: 4 }}>
                Added by {creatorName || (current.createdBy?.uid ? "a staff member" : "unknown")}
                {when(productCreatedAtMs(current)) ? ` · ${when(productCreatedAtMs(current))}` : ""}
                {photoByName ? ` · photo by ${photoByName}` : ""}
              </div>
            </div>

            {error && <div role="alert" style={{ ...sg.danger, borderRadius: R.sm, padding: "10px 12px", marginTop: 10, fontSize: "0.88rem" }}>{error}</div>}

            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
              {canKeep && (
                <button type="button" data-testid="pr-keep" disabled={!!busy} onClick={onKeep}
                  style={{ ...bGreen, ...big, borderRadius: R.md }}>✓ Use this one</button>
              )}
              <button type="button" data-testid="pr-camera" disabled={!!busy} onClick={() => { targetRef.current = current.id; if (cameraRef.current) cameraRef.current.click(); }}
                style={{ ...big, ...sg.primary }}>
                📷 {canKeep ? "Replace" : current && reason === "no-photo" ? "Take photo" : "Take new photo"}
              </button>
              <div style={{ display: "flex", gap: 10 }}>
                <button type="button" data-testid="pr-library" disabled={!!busy} onClick={() => { targetRef.current = current.id; if (libraryRef.current) libraryRef.current.click(); }}
                  style={{ ...bGray, borderRadius: R.sm, flex: 1, minHeight: 48 }}>Choose from library</button>
                <button type="button" data-testid="pr-skip" disabled={!!busy || queue.length < 2} onClick={skip}
                  style={{ ...bGray, borderRadius: R.sm, flex: 1, minHeight: 48 }}>Skip for now</button>
              </div>
            </div>
            {/* capture="environment": the iPhone opens its REAR camera directly. */}
            <input ref={cameraRef} data-testid="pr-camera-input" type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={onFile} />
            <input ref={libraryRef} data-testid="pr-library-input" type="file" accept="image/*" style={{ display: "none" }} onChange={onFile} />
          </div>
        )}

        {upNext.length > 0 && (
          <div style={{ marginTop: 22 }}>
            <div data-testid="pr-upnext-head" style={{ color: T.label2, fontSize: "0.75rem", fontWeight: 800, letterSpacing: ".08em", marginBottom: 8, fontVariantNumeric: "tabular-nums" }}>UP NEXT · {upNextTotal} · TAP ANY ONE</div>
            {upNext.map((p) => (
              <button key={p.id} type="button" data-testid="pr-upnext-row" disabled={!!busy}
                onClick={() => { setPickedId(p.id); setError(null); if (typeof window !== "undefined" && window.scrollTo) window.scrollTo({ top: 0, behavior: "smooth" }); }}
                style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", background: T.card,
                         border: `1px solid ${T.cardRim}`, borderRadius: 14, padding: 8, marginBottom: 6, color: "#fff", fontFamily: FONT, cursor: "pointer" }}>
                <PrimaryPhoto product={p} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 10, flexShrink: 0, background: T.elev1, border: `1px solid ${T.cardRim}`, boxSizing: "border-box" }}
                  fallback={<div style={{ width: 56, height: 56, borderRadius: 10, background: T.elev1, border: `1px solid ${T.cardRim}`, boxSizing: "border-box", flexShrink: 0 }} />} />
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "0.94rem", fontWeight: 700 }}>{p.name || p.id}</span>
              </button>
            ))}
            {/* The next page mounts when this comes near the screen. The button is the same thing by hand. */}
            {moreToMount && (
              <button ref={sentinelRef} type="button" data-testid="pr-upnext-more" onClick={() => setShown((n) => n + UP_NEXT_PAGE)}
                style={{ ...bGray, borderRadius: R.sm, width: "100%", minHeight: 48, marginTop: 4 }}>Show more ({upNextTotal - upNext.length} left)</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
