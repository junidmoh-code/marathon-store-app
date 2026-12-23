// ─── TV BACKGROUND — section of the TV Ad card ───────────────────────────────
// Upload photos for the queue board's wall, then either pick ONE as the
// default or let them rotate on a timer. Writes /settings/tvBackgrounds
// (shape in src/utils/tvBackgrounds.js); the board picks the change up live.
//
// As many photos as you like. Each can be limited to chosen weekdays with the
// day chips under it (all on = every day); the filter row shows what a given
// day's rotation will be. On a day with no photos tagged for it, the board
// shows the every-day photos.
//
// Photos are resized in the browser before upload (1920 px long edge, JPEG) so
// a 12 MB phone photo lands on the TVs as a few hundred KB, with a 320 px
// thumbnail beside it — this grid only ever loads the thumbnails. They live
// under products/tv-backgrounds/ in Storage — the prefix staff accounts can
// already write and the TVs can already read, so no rules change is needed.
// The writes themselves are in src/utils/tvBackgroundOps.js.
//
// Marathon / Concrete switch (30 Nov 2026): each TV division has its own photo
// list (/settings/tvBackgrounds for Marathon — the original list, untouched —
// and /settings/tvBackgroundsConcrete for Concrete), and each board reads only
// its own. Everything below works on the division the switch shows.
import { useEffect, useMemo, useRef, useState } from "react";
import { push, ref, remove, runTransaction, update } from "firebase/database";
import { ref as storageRef, uploadBytes, getDownloadURL, deleteObject, getBlob } from "firebase/storage";
import { database, storage, auth } from "../firebase";
import { serverNowMs } from "../utils/serverTime";
import {
  useTvBackgrounds, pickTvBackground, photosForDay, photoShowsOn, toggleDay, johannesburgDay,
  tvBackgroundsPath, tvBackgroundsStorageDir, tvBackgroundMaxEdge, MIN_ROTATE_SECONDS, WEEK_DAYS,
} from "../utils/tvBackgrounds";
import {
  uploadTvBackground, removeTvBackground, setTvBackgroundDays, swapTvBackgroundOrder,
  backfillThumbs, encodeJpeg,
} from "../utils/tvBackgroundOps";
/*@engine*/
import {
  card, muted, useTvBackgroundsChoiceEngine, useDivisionBackgroundsEngine,
} from "./TvBackgroundsSection.engine.jsx";
export {
  makeTvBackgroundsIo,
} from "./TvBackgroundsSection.engine.jsx";
/*@engine end*/
/*@lifted core1: who, makeTvBackgroundsIo (TvBackgroundsSection.engine.jsx)*/

const DIVISION_LABEL = { marathon: "Marathon", concrete: "Concrete" };
const BUILT_IN = { marathon: "the built-in sneaker room", concrete: "the Concrete background" };
/*@lifted core2: card, muted (TvBackgroundsSection.engine.jsx)*/
const numInput = { width: 70, boxSizing: "border-box", padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(0,0,0,0.3)", color: "#fff" };
const chip = (on) => ({
  flex: 1, minWidth: 0, padding: "4px 0", borderRadius: 5, fontSize: 10.5, fontWeight: 700, cursor: "pointer",
  border: "none", background: on ? "rgba(74,127,255,0.85)" : "rgba(255,255,255,0.07)", color: on ? "#fff" : "rgba(255,255,255,0.4)",
});
const smallBtn = { padding: "6px 8px", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: "pointer", border: "none", background: "rgba(255,255,255,0.1)", color: "#fff" };

export default function TvBackgroundsSection() {/*@lifted useTvBackgroundsChoiceEngine (TvBackgroundsSection.engine.jsx)*/
  const {
    division, setDivision, busy, setBusy,
  } = useTvBackgroundsChoiceEngine();/*@back*/
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div role="group" aria-label="Which TV" style={{ display: "flex", gap: 8 }}>
        {["marathon", "concrete"].map((d) => (
          <button key={d} type="button" onClick={() => setDivision(d)} aria-pressed={division === d}
            disabled={busy && division !== d} title={busy && division !== d ? "Wait for the upload to finish" : undefined}
            style={{
              opacity: busy && division !== d ? 0.4 : 1,
              flex: 1, padding: "10px 12px", borderRadius: 10, cursor: "pointer", fontWeight: 800, fontSize: 14,
              letterSpacing: d === "concrete" ? 2 : 0.3,
              border: division === d ? "1px solid rgba(255,255,255,0.7)" : "1px solid rgba(255,255,255,0.15)",
              background: division === d ? (d === "concrete" ? "#0B0B0C" : "#4A7FFF") : "rgba(0,0,0,0.3)", color: "#fff",
            }}>{d === "concrete" ? "CONCRETE" : "Marathon"}</button>
        ))}
      </div>
      {/* key: a switch remounts the list, so nothing (a pending "Sure?", a day
          filter, a half-typed timer) carries over from the other division. */}
      <DivisionBackgrounds key={division} division={division} onBusy={setBusy} />
    </div>
  );
}

function DivisionBackgrounds({ division, onBusy }) {/*@lifted useDivisionBackgroundsEngine (TvBackgroundsSection.engine.jsx)*/
  const engine_ = useDivisionBackgroundsEngine({ division, onBusy });
  if (engine_?.engineReady !== true) return engine_;   // the piece drew something itself and stopped, as it did here
  const {
    cfg, uploading, confirmId, error, minInput, setMinInput, secInput, setSecInput, dayFilter, shown, save, onScreen, today, defaultPhoto, onFiles,
    removePhoto, tapDay, move, commitRotate, modeBtn, filterBtn, dayLabel, dayTagged,
  } = engine_;/*@back*/

  return (
    <div style={{ ...card, display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <div style={{ fontWeight: 700 }}>{DIVISION_LABEL[division]} TV background</div>
        <div style={muted}>
          {cfg.photos.length === 0
            ? `No photos yet — the ${DIVISION_LABEL[division]} TV shows ${BUILT_IN[division]}.`
            : cfg.mode === "rotate" && cfg.photos.length > 1
              ? `${cfg.photos.length} photos. Today the TV rotates ${photosForDay(cfg, today).length} of them.`
              : `${cfg.photos.length} photo${cfg.photos.length === 1 ? "" : "s"}. One photo, always on.`}
        </div>
      </div>

      {cfg.photos.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          {filterBtn(null, "All")}
          {WEEK_DAYS.map((d) => filterBtn(d.day, d.label))}
        </div>
      )}
      {dayFilter !== null && cfg.photos.length > 0 && (
        <div style={muted}>
          {shown.length === 0
            ? `Nothing on ${dayLabel} — the TV shows ${BUILT_IN[division]}.`
            : dayTagged
              ? `${dayLabel}: ${dayTagged} photo${dayTagged === 1 ? "" : "s"} picked for ${dayLabel} — the every-day photos rest that day.`
              : `No photos picked for ${dayLabel} only, so the every-day photos show.`}
        </div>
      )}

      {shown.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
          {shown.map((p) => {
            const isDefault = p.id === defaultPhoto?.id;
            const live = onScreen?.id === p.id;
            const idx = cfg.photos.findIndex((x) => x.id === p.id);
            return (
              <div key={p.id} style={{ background: "rgba(0,0,0,0.3)", borderRadius: 8, overflow: "hidden",
                outline: isDefault ? "2px solid #F2B33D" : "1px solid rgba(255,255,255,0.1)" }}>
                <div style={{ position: "relative" }}>
                  {/* The 320 px thumb; a photo from before thumbs shows its full
                      image until the backfill above has made one. */}
                  <img src={p.thumbUrl || p.url} alt={p.name || "TV background"} loading="lazy"
                    style={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", display: "block" }} />
                  {live && <span style={{ position: "absolute", left: 6, top: 6, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.5,
                    background: "#22C55E", color: "#05210f", borderRadius: 4, padding: "2px 6px" }}>ON TV NOW</span>}
                </div>
                <div style={{ display: "flex", gap: 3, padding: "6px 6px 0" }} role="group" aria-label="Days this photo shows">
                  {WEEK_DAYS.map((d) => {
                    const on = photoShowsOn(p, d.day);
                    return (
                      <button key={d.day} type="button" onClick={() => tapDay(p, d.day)} aria-pressed={on}
                        title={on ? `Shows on ${d.label}` : `Hidden on ${d.label}`} style={chip(on)}>
                        {d.label.slice(0, 2)}
                      </button>
                    );
                  })}
                </div>
                <div style={{ display: "flex", gap: 6, padding: 6 }}>
                  {dayFilter === null && (
                    <>
                      <button type="button" onClick={() => move(p, -1)} disabled={idx <= 0} aria-label="Move earlier"
                        style={{ ...smallBtn, opacity: idx <= 0 ? 0.35 : 1 }}>◀</button>
                      <button type="button" onClick={() => move(p, 1)} disabled={idx >= cfg.photos.length - 1} aria-label="Move later"
                        style={{ ...smallBtn, opacity: idx >= cfg.photos.length - 1 ? 0.35 : 1 }}>▶</button>
                    </>
                  )}
                  <button type="button" onClick={() => save({ defaultId: p.id })} disabled={isDefault}
                    style={{ flex: 1, padding: "6px 4px", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: isDefault ? "default" : "pointer",
                      border: "none", background: isDefault ? "rgba(242,179,61,0.18)" : "rgba(255,255,255,0.1)", color: isDefault ? "#F2B33D" : "#fff" }}>
                    {isDefault ? "★ Default" : "Default"}
                  </button>
                  <button type="button" onClick={() => removePhoto(p)} aria-label="Remove photo"
                    style={{ ...smallBtn,
                      background: confirmId === p.id ? "#EF4444" : "rgba(239,68,68,0.12)", color: confirmId === p.id ? "#fff" : "#F87171" }}>
                    {confirmId === p.id ? "Sure?" : "✕"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <label style={{
        alignSelf: "flex-start", padding: "9px 16px", borderRadius: 8, cursor: "pointer",
        background: "#4A7FFF", color: "#fff", fontWeight: 700, fontSize: 13.5,
        opacity: uploading ? 0.6 : 1, pointerEvents: uploading ? "none" : "auto",
      }}>
        {uploading || `Add ${DIVISION_LABEL[division]} photos`}
        <input type="file" accept="image/*" multiple onChange={onFiles} disabled={!!uploading} style={{ display: "none" }} />
      </label>

      {cfg.photos.length > 0 && (
        <>
          <div style={{ display: "flex", gap: 8 }}>
            {modeBtn("default", "Default photo")}
            {modeBtn("rotate", "Rotate photos")}
          </div>
          {cfg.mode === "rotate" && cfg.photos.length < 2 && (
            <div style={muted}>Add a second photo and they will start rotating.</div>
          )}
          {cfg.mode === "rotate" && (
            <div>
              <div style={{ ...muted, color: "rgba(255,255,255,0.6)", marginBottom: 6 }}>Change photo every</div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input type="number" min="0" value={minInput} aria-label="Rotate minutes"
                  onChange={(e) => setMinInput(e.target.value)} onBlur={commitRotate} style={numInput} />
                <span style={muted}>min</span>
                <input type="number" min="0" max="59" value={secInput} aria-label="Rotate seconds"
                  onChange={(e) => setSecInput(e.target.value)} onBlur={commitRotate} style={numInput} />
                <span style={muted}>sec</span>
              </div>
            </div>
          )}
        </>
      )}
      <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.4)" }}>
        Landscape photos work best — the TV fills its 16:9 screen with each one. Add as many as you like.
        Tap the days under a photo to show it only on those days; on a day with none picked, the every-day photos show.
      </div>
      {error && <div style={{ color: "#F87171", fontSize: 12.5 }}>{error}</div>}
    </div>
  );
}
