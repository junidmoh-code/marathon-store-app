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
import { T, R, sg } from "../theme/tokens";

function who() {
  return auth.currentUser?.email || auth.currentUser?.uid || "unknown";
}

// Firebase behind the ops' io contract (see tvBackgroundOps.js), for ONE
// division: every RTDB write lands under that division's node only.
export function makeTvBackgroundsIo(division) {
  const base = tvBackgroundsPath(division);
  return {
  newId: () => push(ref(database, `${base}/photos`)).key,
  putFile: async (path, blob) => {
    const sRef = storageRef(storage, path);
    await uploadBytes(sRef, blob, { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" });
    return getDownloadURL(sRef);
  },
  deleteFile: (path) => deleteObject(storageRef(storage, path)),
  getFile: (path) => getBlob(storageRef(storage, path)),
  update: (rel, patch) => update(ref(database, rel ? `${base}/${rel}` : base), patch),
  remove: (rel) => remove(ref(database, `${base}/${rel}`)),
  claimThumb: async (id, t) => {
    // Only the photo's own node — never the whole backgrounds node.
    const res = await runTransaction(ref(database, `${base}/photos/${id}`), (cur) => {
      if (!cur || !cur.url || cur.thumbUrl) return undefined; // abort: removed, or someone else won
      return { ...cur, ...t };
    });
    return !!res.committed;
  },
  nowMs: () => serverNowMs(),
  who,
  encode: encodeJpeg,
  };
}

const DIVISION_LABEL = { marathon: "Marathon", concrete: "Concrete" };
const BUILT_IN = { marathon: "the built-in sneaker room", concrete: "the Concrete background" };

const card = { ...sg.card, padding: 15 };
const muted = { fontSize: 13, color: T.label3 };
const numInput = { ...sg.field, width: 76, minHeight: 46, boxSizing: "border-box", padding: "8px 12px", fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums", textAlign: "right" };
const chip = (on) => ({
  flex: 1, minWidth: 0, minHeight: 36, padding: "4px 0", borderRadius: R.xs, fontSize: 11, fontWeight: 700, cursor: "pointer",
  border: "none", background: on ? T.accent : T.fill2, color: on ? T.accentInk : T.label3,
});
const smallBtn = { minHeight: 44, padding: "6px 8px", borderRadius: R.xs, fontSize: 12, fontWeight: 700, cursor: "pointer", border: "none", background: T.fill, color: T.label };

export default function TvBackgroundsSection() {
  const [division, setDivision] = useState("marathon");
  // An upload in progress pins the switch: switching would remount the list
  // and hide the progress while the upload carried on.
  const [busy, setBusy] = useState(false);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div role="group" aria-label="Which TV" style={{ display: "flex", gap: 8 }}>
        {["marathon", "concrete"].map((d) => (
          <button key={d} type="button" onClick={() => setDivision(d)} aria-pressed={division === d}
            disabled={busy && division !== d} title={busy && division !== d ? "Wait for the upload to finish" : undefined}
            style={{
              opacity: busy && division !== d ? 0.4 : 1,
              flex: 1, minHeight: 48, padding: "10px 12px", borderRadius: R.sm, cursor: "pointer", fontWeight: 800, fontSize: 14,
              letterSpacing: d === "concrete" ? 2 : 0.3,
              border: division === d ? (d === "concrete" ? "1px solid rgba(255,255,255,0.7)" : `1px solid ${T.accentLine}`) : `1px solid ${T.separator}`,
              background: division === d ? (d === "concrete" ? "#0B0B0C" : T.accentSoft) : T.card, color: division === d && d !== "concrete" ? T.accentText : T.label,
            }}>{d === "concrete" ? "CONCRETE" : "Marathon"}</button>
        ))}
      </div>
      {/* key: a switch remounts the list, so nothing (a pending "Sure?", a day
          filter, a half-typed timer) carries over from the other division. */}
      <DivisionBackgrounds key={division} division={division} onBusy={setBusy} />
    </div>
  );
}

function DivisionBackgrounds({ division, onBusy }) {
  const io = useMemo(() => makeTvBackgroundsIo(division), [division]);
  const dir = tvBackgroundsStorageDir(division);
  const cfg = useTvBackgrounds(division);
  const [uploading, setUploading] = useState("");
  useEffect(() => { onBusy?.(!!uploading); }, [uploading, onBusy]);
  const [confirmId, setConfirmId] = useState("");
  const [error, setError] = useState("");
  const [minInput, setMinInput] = useState("");
  const [secInput, setSecInput] = useState("");
  const [dayFilter, setDayFilter] = useState(null); // null = All, else 0–6
  // "ON TV NOW" uses the same server clock and tick as the TV itself.
  const [nowMs, setNowMs] = useState(() => serverNowMs());
  const rotating = cfg?.mode === "rotate" && (cfg?.photos.length || 0) > 1;
  useEffect(() => {
    const t = setInterval(() => setNowMs(serverNowMs()), rotating ? 5000 : 60_000);
    return () => clearInterval(t);
  }, [rotating]);

  useEffect(() => {
    if (!cfg) return;
    setMinInput(String(Math.floor(cfg.rotateSeconds / 60)));
    setSecInput(String(cfg.rotateSeconds % 60));
  }, [cfg?.rotateSeconds]); // eslint-disable-line react-hooks/exhaustive-deps

  // Photos from before thumbnails: make each one's thumb once, so this grid
  // stops loading full-size photos. One attempt per photo per visit.
  const triedThumbs = useRef(new Set());
  useEffect(() => {
    if (!cfg) return;
    const todo = cfg.photos.filter((p) => !p.thumbUrl && p.path && !triedThumbs.current.has(p.id));
    if (!todo.length) return;
    todo.forEach((p) => triedThumbs.current.add(p.id));
    backfillThumbs(io, todo, { dir }).catch(() => {});
  }, [cfg]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(
    () => (!cfg ? [] : dayFilter === null ? cfg.photos : photosForDay(cfg, dayFilter)),
    [cfg, dayFilter],
  );

  if (!cfg) return <div style={card}><div style={muted}>Loading backgrounds…</div></div>;

  const fail = (fallback) => (err) => setError(err?.message || fallback);
  const save = (patch) => io.update("", { ...patch, updatedAt: serverNowMs(), updatedBy: who() })
    .catch(fail("Save failed."));
  const onScreen = pickTvBackground(cfg, nowMs);
  const today = johannesburgDay(nowMs);
  const defaultPhoto = cfg.photos.find((x) => x.id === cfg.defaultId) || cfg.photos[0];

  const onFiles = async (e) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith("image/"));
    e.target.value = "";
    if (!files.length) return;
    setError("");
    let firstId = "";
    // New photos go to the end of the rotation, in the order they were picked.
    const base = Math.max(serverNowMs(), ...cfg.photos.map((p) => p.order + 1));
    try {
      for (let i = 0; i < files.length; i++) {
        setUploading(`Uploading ${i + 1} of ${files.length}…`);
        const id = await uploadTvBackground(io, files[i], { orderBase: base + i, dir, maxEdge: tvBackgroundMaxEdge(division) });
        if (!firstId) firstId = id;
      }
      // The very first photo becomes the default, so an upload shows at once.
      if (firstId && !cfg.defaultId) await save({ defaultId: firstId });
    } catch (err) {
      setError(err?.message || "Upload failed.");
    } finally {
      setUploading("");
    }
  };

  const removePhoto = async (p) => {
    if (confirmId !== p.id) { setConfirmId(p.id); return; }
    setConfirmId("");
    setError("");
    try {
      await removeTvBackground(io, p, { wasDefault: cfg.defaultId === p.id });
    } catch (err) {
      setError(err?.message || "Remove failed.");
    }
  };

  const tapDay = (p, day) => {
    const next = toggleDay(p.days, day);
    if (next === undefined) { setError("A photo needs at least one day — use ✕ to remove it instead."); return; }
    setError("");
    setTvBackgroundDays(io, p.id, next).catch(fail("Save failed."));
  };

  const move = (p, dir) => {
    const i = cfg.photos.findIndex((x) => x.id === p.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= cfg.photos.length) return;
    swapTvBackgroundOrder(io, cfg.photos[i], cfg.photos[j]).catch(fail("Save failed."));
  };

  const commitRotate = () => {
    const min = Math.max(0, Math.round(Number(minInput) || 0));
    const sec = Math.max(0, Math.min(59, Math.round(Number(secInput) || 0)));
    const total = Math.max(MIN_ROTATE_SECONDS, min * 60 + sec);
    setMinInput(String(Math.floor(total / 60)));
    setSecInput(String(total % 60));
    if (total !== cfg.rotateSeconds) save({ rotateSeconds: total });
  };

  const modeBtn = (mode, label) => (
    <button type="button" onClick={() => save({ mode })} aria-pressed={cfg.mode === mode}
      style={{
        ...sg.quiet, flex: 1, minHeight: 46, padding: "9px 12px", borderRadius: R.sm, cursor: "pointer", fontSize: 14,
        border: cfg.mode === mode ? `1px solid ${T.accentLine}` : `1px solid ${T.separator}`,
        background: cfg.mode === mode ? T.accentSoft : T.fill2, color: cfg.mode === mode ? T.accentText : T.label2,
      }}>{label}</button>
  );

  const filterBtn = (value, label) => (
    <button key={label} type="button" onClick={() => setDayFilter(value)} aria-pressed={dayFilter === value}
      style={{
        minHeight: 40, minWidth: 42, padding: "5px 11px", borderRadius: R.pill, fontSize: 12, fontWeight: 700, cursor: "pointer",
        border: value === today && value !== null ? "1px solid rgba(48,209,88,0.6)" : `1px solid ${T.separator}`,
        background: dayFilter === value ? T.accent : T.fill2, color: dayFilter === value ? T.accentInk : T.label,
      }}>{label}</button>
  );

  const dayLabel = dayFilter === null ? "" : WEEK_DAYS.find((d) => d.day === dayFilter)?.label;
  const dayTagged = dayFilter === null ? 0 : cfg.photos.filter((p) => p.days.length && p.days.includes(dayFilter)).length;

  return (
    <div style={{ ...card, display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <div style={{ fontWeight: 700, fontSize: 16 }}>{DIVISION_LABEL[division]} TV background</div>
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
                outline: isDefault ? `2px solid ${T.accent}` : `1px solid ${T.separator}` }}>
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
                    style={{ flex: 1, minWidth: 0, minHeight: 44, padding: "6px 4px", borderRadius: R.xs, fontSize: 12, fontWeight: 700, cursor: isDefault ? "default" : "pointer",
                      border: "none", background: isDefault ? T.accentSoft : T.fill, color: isDefault ? T.accentText : T.label }}>
                    {isDefault ? "★ Default" : "Default"}
                  </button>
                  <button type="button" onClick={() => removePhoto(p)} aria-label="Remove photo"
                    style={{ ...smallBtn,
                      background: confirmId === p.id ? T.red : T.redSoft, color: confirmId === p.id ? "#fff" : T.redText }}>
                    {confirmId === p.id ? "Sure?" : "✕"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <label style={{
        ...sg.tinted, alignSelf: "flex-start", display: "inline-flex", alignItems: "center", boxSizing: "border-box", minHeight: 46, padding: "9px 16px", borderRadius: R.sm, cursor: "pointer", fontSize: 14,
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
              <div style={{ ...muted, color: T.label2, marginBottom: 6 }}>Change photo every</div>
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
      <div style={{ fontSize: 12, color: T.label3, lineHeight: 1.5 }}>
        Landscape photos work best — the TV fills its 16:9 screen with each one. Add as many as you like.
        Tap the days under a photo to show it only on those days; on a day with none picked, the every-day photos show.
      </div>
      {error && <div style={{ color: T.redText, fontSize: 13 }}>{error}</div>}
    </div>
  );
}
