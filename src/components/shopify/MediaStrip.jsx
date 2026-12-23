// ─── SHOPIFY PUBLISHING — PHOTOS AND VIDEOS ─────────────────────────────────
// The product's whole publishing media set on the product page: one ordered
// list of photos AND videos, first = the primary photo customers see on the
// grid. It replaces the photo-only PhotoStrip and keeps its interaction
// pattern (the repo's own): tap a thumbnail to select it (white border, the
// rest dimmed — GalleryLightbox's strip from App.jsx), then act on it with
// chips. Reordering is the ‹ › pair on the selected item: big tap targets
// that work one-handed on a phone, where a drag would fight the page scroll.
//
// WHAT CANNOT HAPPEN, NOT WHAT IS WARNED ABOUT. Position 0 is always a photo:
// every move, removal and Make primary is computed first and its chip is
// DISABLED when the result would put a video first (or leave no photo), and
// the store refuses such a list anyway (mediaListProblem). A video has no
// Make primary chip at all.
//
// BANDWIDTH. Thumbnails are photos and video POSTERS (small JPEGs made on the
// phone at upload). The strip never mounts a <video>. Selecting a video shows
// a player with preload="none" and its poster: the original streams only when
// someone taps play. Nothing autoplays.
//
// Adding: Gallery (several photos and videos at once), Take photo, Record
// video. Each file runs its own queue row — hashing, checking, uploading
// (with %), or the plain reason it was refused — and only joins the list once
// its bytes are in Storage (mediaUpload.js), so a failure leaves no ghost.
//
// Editing is allowed while the listing is ON: the reconciler carries the
// change to Shopify on its next run, with no extra tap (Junid, 6 Oct 2026).
// A change of PRIMARY also becomes the app photo (Junid, 26 Sep 2026).
import React, { useEffect, useRef, useState } from "react";
import { FONT, GRAY, GREEN, RED, AMBER, BLUE_L, tabOff, bGray, bRed } from "../stock/ui";
import { shopifyVideoProblem, MAX_PUBLISH_MEDIA, resolveMediaList, storagePathOf } from "./publishShared";
import { isOn } from "./shopifyPublishCore";
import { prepareMediaItem, pickedKind, pickedFileProblem, newMediaId } from "./mediaUpload";
import { commitPublishMedia } from "./publishMediaCommit";
import { browserPrimaryPhotoDeps } from "./appPhoto";
import AiStudioCard from "./AiStudioCard";
import { moveItem, makePrimary, removeItem, replaceItem } from "./mediaEdits";
import { usePermissions } from "../PermissionsContext";
import { auth } from "../../firebase";
/*@engine*/
import {
  fmtDuration, fmtBytes, PHASE_TEXT, shopifyLine, useMediaStripEngine,
} from "./MediaStrip.engine.jsx";
export {
  shopifyLine,
} from "./MediaStrip.engine.jsx";
/*@engine end*/
/*@lifted core1: SHOPIFY_STATE, shopifyLine, fmtDuration, fmtBytes (MediaStrip.engine.jsx)*/

function Thumb({ item, index, selected, dim, line, onSelect, fallbackPoster = null }) {
  const video = item.type === "video";
  // A video's thumbnail is its poster drawn at upload, else Shopify's own
  // preview frame once it has processed the video — never the video itself.
  const poster = item.posterUrl || fallbackPoster;
  return (
    <div style={{ position: "relative" }}>
      <button type="button" onClick={onSelect} aria-label={`${video ? "Video" : "Photo"} ${index + 1}${index === 0 ? ", primary" : ""}`}
        style={{ width: 84, height: 84, padding: 0, borderRadius: 9, overflow: "hidden", cursor: "pointer",
                 background: "rgba(255,255,255,.08)", border: selected ? "2px solid #fff" : "2px solid transparent",
                 opacity: dim ? 0.55 : 1, display: "block" }}>
        {video && !poster ? (
          <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
                        color: "#fff", fontSize: 26 }}>▶</div>
        ) : (
          <img src={video ? poster : item.url} alt="" loading="lazy"
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        )}
      </button>
      {index === 0 && (
        <div style={{ position: "absolute", left: 3, bottom: 3, fontSize: 8, fontWeight: 800, color: GREEN,
                      background: "rgba(0,0,0,.62)", borderRadius: 5, padding: "1px 4px", pointerEvents: "none" }}>
          PRIMARY
        </div>
      )}
      {video && (
        <div style={{ position: "absolute", left: 3, top: 3, fontSize: 8, fontWeight: 800, color: "#fff",
                      background: "rgba(0,0,0,.62)", borderRadius: 5, padding: "1px 4px", pointerEvents: "none" }}>
          ▶ VIDEO{item.durationMs ? ` ${fmtDuration(item.durationMs)}` : ""}
        </div>
      )}
      {line?.tooBig && (
        <div style={{ position: "absolute", right: 3, bottom: 3, fontSize: 8, fontWeight: 800, color: AMBER,
                      background: "rgba(0,0,0,.7)", borderRadius: 5, padding: "1px 4px", pointerEvents: "none" }}>
          NOT ON SHOPIFY
        </div>
      )}
    </div>
  );
}
/*@lifted core2: PHASE_TEXT (MediaStrip.engine.jsx)*/

export default function MediaStrip({ product, node, onChanged }) {/*@lifted useMediaStripEngine (MediaStrip.engine.jsx)*/
  const {
    canGenerate, items, sel, setSel, confirmRemove, setConfirmRemove, busy, setBusy, err, setErr, note, queue, setQueue, nodeRef, galleryRef,
    photoCamRef, videoCamRef, live, selected, commit, write, onPicked, uploading, chip, i, back, fwd, prim, rem, line, photoCount,
  } = useMediaStripEngine({ product, node, onChanged });/*@back*/

  return (
    <div style={{ fontFamily: FONT }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
        {items.map((m, k) => (
          <Thumb key={m.id} item={m} index={k} selected={sel === k} dim={sel !== null && sel !== k}
            line={m.type === "video" ? shopifyLine(m, node) : null}
            fallbackPoster={node?.mediaShopify?.[m.id]?.previewUrl || null}
            onSelect={() => setSel(sel === k ? null : k)} />
        ))}
      </div>

      {/* ADD — gallery (several at once), take a photo, record a video. Plain
          image and video types, not a narrow list: a narrow accept list is
          what greys an iPhone's HEIC camera roll out of the picker. The real
          gates run on whatever comes back (pickedFileProblem). */}
      <input ref={galleryRef} type="file" accept="image/*,video/*" multiple onChange={onPicked} style={{ display: "none" }} />
      <input ref={photoCamRef} type="file" accept="image/*" capture="environment" onChange={onPicked} style={{ display: "none" }} />
      <input ref={videoCamRef} type="file" accept="video/*" capture="environment" onChange={onPicked} style={{ display: "none" }} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 9 }}>
        <button type="button" disabled={busy} onClick={() => galleryRef.current?.click()} style={{ ...bGray, padding: "8px 12px", fontSize: "0.74rem" }}>
          ＋ From gallery
        </button>
        <button type="button" disabled={busy} onClick={() => photoCamRef.current?.click()} style={{ ...bGray, padding: "8px 12px", fontSize: "0.74rem" }}>
          📷 Take photo
        </button>
        <button type="button" disabled={busy} onClick={() => videoCamRef.current?.click()} style={{ ...bGray, padding: "8px 12px", fontSize: "0.74rem" }}>
          🎥 Record video
        </button>
      </div>

      {queue.length > 0 && (
        <div style={{ marginTop: 8, display: "grid", gap: 4 }}>
          {queue.map((r) => {
            const pct = r.total ? Math.floor((100 * (r.done || 0)) / r.total) : null;
            return (
              <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11,
                                        color: r.phase === "failed" ? RED : r.phase === "done" ? GREEN : GRAY }}>
                <span style={{ fontWeight: 700, color: "#dfe7ff" }}>{r.label}</span>
                <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                  {r.phase === "failed" ? r.error : PHASE_TEXT[r.phase] || r.phase}
                  {["uploading", "hashing", "paused"].includes(r.phase) && pct != null ? ` ${pct}%` : ""}
                </span>
                {r.cancel && r.phase !== "done" && (
                  <button type="button" onClick={() => r.cancel()} style={{ ...tabOff, padding: "3px 8px", fontSize: "0.62rem" }}>Cancel</button>
                )}
                {r.phase === "failed" && (
                  <button type="button" onClick={() => setQueue((q) => q.filter((x) => x.key !== r.key))}
                    style={{ ...tabOff, padding: "3px 8px", fontSize: "0.62rem" }}>OK</button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div style={{ fontSize: 10, color: GRAY, marginTop: 6, lineHeight: 1.5 }}>
        {items.length} item{items.length === 1 ? "" : "s"} · {photoCount} photo{photoCount === 1 ? "" : "s"} · {items.length - photoCount} video{items.length - photoCount === 1 ? "" : "s"}.{" "}
        {live
          ? "Live on the shop — changes reach Shopify by themselves at the next sync, within a few minutes."
          : "Goes to Shopify, in this order, when the product is published."}
        {uploading ? " Keep this page open until uploads finish." : ""}
      </div>

      {selected && (
        <div style={{ marginTop: 9, border: "1px solid rgba(255,255,255,.08)", borderRadius: 10, padding: "10px 11px" }}>
          {selected.type === "video" && (
            // Plays ONLY on a tap: preload="none" with the poster, so nothing
            // of the original is fetched until then. playsInline for iPhone.
            <video key={selected.id} src={selected.url} poster={selected.posterUrl || node?.mediaShopify?.[selected.id]?.previewUrl || undefined}
              preload="none" controls playsInline
              style={{ width: "100%", maxHeight: 360, borderRadius: 8, background: "#000", display: "block", marginBottom: 8 }} />
          )}
          <div style={{ fontSize: 11, color: GRAY, lineHeight: 1.5 }}>
            {selected.type === "video" ? "Video" : "Photo"} {i + 1} of {items.length}
            {i === 0 ? " — the primary photo (the grid tile and the app photo)" : ""}
            {selected.type === "video" && selected.bytes ? ` · ${fmtBytes(selected.bytes)}` : ""}
            {selected.type === "video" && selected.width ? ` · ${selected.width}×${selected.height}` : ""}
            {selected.type === "video" && selected.durationMs ? ` · ${fmtDuration(selected.durationMs)}` : ""}
            {line && <div style={{ color: line.color, fontWeight: 700 }}>Shopify: {line.text}</div>}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 8 }}>
            {chip("‹ Move", () => write(back, () => setSel(i - 1)), !!back)}
            {chip("Move ›", () => write(fwd, () => setSel(i + 1)), !!fwd)}
            {selected.type === "photo" && chip("Make primary", () => write(prim, () => setSel(0)), !!prim)}
            {!confirmRemove
              ? chip("Remove…", () => setConfirmRemove(true), !!rem)
              : (
                <>
                  <span style={{ fontSize: 11, color: "#dfe7ff", alignSelf: "center" }}>
                    Remove this {selected.type} from the shop{i === 0 ? " (the next photo becomes primary)" : ""}?
                  </span>
                  <button type="button" disabled={busy} onClick={() => write(rem, () => setSel(null))}
                    style={{ ...bRed, padding: "6px 11px", fontSize: "0.7rem" }}>Remove</button>
                  {chip("Keep", () => setConfirmRemove(false))}
                </>
              )}
          </div>
          {!rem && items.length > 0 && (
            <div style={{ fontSize: 10, color: GRAY, marginTop: 5 }}>
              {photoCount <= 1 && selected.type === "photo"
                ? "This is the only photo — add another before removing it. A product always has a photo first."
                : ""}
            </div>
          )}
          {selected.type === "photo" && canGenerate && (
            <div style={{ marginTop: 6 }}>
              <AiStudioCard
                product={product} node={node} sourceUrl={selected.url} photoCount={items.length}
                isPrimary={i === 0} busy={busy || uploading}
                onReplace={(url, sourceUrl, meta = {}) => write(replaceItem(items, sourceUrl, {
                  id: newMediaId(), type: "photo", url, path: storagePathOf(url) || undefined, sha256: meta.sha256,
                  source: "ai", derivedFrom: sourceUrl, addedBy: auth.currentUser?.uid || undefined,
                }))}
                onAdd={async (url, meta = {}) => {
                  setBusy(true); setErr(null);
                  try {
                    const res = await commit("append", nodeRef.current, [{
                      id: newMediaId(), type: "photo", url, path: storagePathOf(url) || undefined,
                      sha256: meta.sha256, source: "ai", derivedFrom: selected.url,
                      ...(auth.currentUser?.uid ? { addedBy: auth.currentUser.uid } : {}),
                    }]);
                    if (!res?.ok) { setErr(res?.message || "Not saved."); return false; }
                    setSel(resolveMediaList(res.node, product).items.length - 1);
                    return true;
                  } finally { setBusy(false); }
                }} />
            </div>
          )}
        </div>
      )}
      {note && <div style={{ fontSize: 11, color: GREEN, fontWeight: 700, marginTop: 6 }}>{note}</div>}
      {err && <div style={{ fontSize: 11, color: RED, fontWeight: 700, marginTop: 6 }}>{err}</div>}
    </div>
  );
}
