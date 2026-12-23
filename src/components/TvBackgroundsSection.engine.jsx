// ─── ENGINE of TvBackgroundsSection.jsx ───
// Moved out of TvBackgroundsSection.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useTvBackgroundsChoiceEngine: which TV's backgrounds are shown, and whether an upload pins it
// useDivisionBackgroundsEngine: one TV's background photos: upload, days, order, default, rotate
import { useEffect, useMemo, useRef, useState } from "react";
import { push, ref, remove, runTransaction, update } from "firebase/database";
import { ref as storageRef, uploadBytes, getDownloadURL, deleteObject, getBlob } from "firebase/storage";
import { database, storage, auth } from "../firebase";
import { serverNowMs } from "../utils/serverTime";
import { useTvBackgrounds, pickTvBackground, photosForDay, toggleDay, johannesburgDay, tvBackgroundsPath, tvBackgroundsStorageDir, tvBackgroundMaxEdge, MIN_ROTATE_SECONDS, WEEK_DAYS } from "../utils/tvBackgrounds";
import { uploadTvBackground, removeTvBackground, setTvBackgroundDays, swapTvBackgroundOrder, backfillThumbs, encodeJpeg } from "../utils/tvBackgroundOps";

/*@lift core1*/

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
}/*@end core1*/
/*@lift core2*/

const card = { background: "rgba(255,255,255,0.05)", borderRadius: 12, padding: 16 };
const muted = { fontSize: 12.5, color: "rgba(255,255,255,0.5)" };/*@end core2*/

export {
  who, card, muted,
};

export function useTvBackgroundsChoiceEngine() {/*@lift useTvBackgroundsChoiceEngine*/
  const [division, setDivision] = useState("marathon");
  // An upload in progress pins the switch: switching would remount the list
  // and hide the progress while the upload carried on.
  const [busy, setBusy] = useState(false);/*@end useTvBackgroundsChoiceEngine*/
  return {
    division, setDivision, busy, setBusy,
  };
}

export function useDivisionBackgroundsEngine({ division, onBusy }) {/*@lift useDivisionBackgroundsEngine*/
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
        flex: 1, padding: "9px 12px", borderRadius: 8, cursor: "pointer", fontWeight: 700, fontSize: 13.5,
        border: "1px solid rgba(255,255,255,0.15)",
        background: cfg.mode === mode ? "#4A7FFF" : "rgba(0,0,0,0.3)", color: "#fff",
      }}>{label}</button>
  );

  const filterBtn = (value, label) => (
    <button key={label} type="button" onClick={() => setDayFilter(value)} aria-pressed={dayFilter === value}
      style={{
        padding: "5px 9px", borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: "pointer",
        border: value === today && value !== null ? "1px solid rgba(34,197,94,0.6)" : "1px solid rgba(255,255,255,0.15)",
        background: dayFilter === value ? "#4A7FFF" : "rgba(0,0,0,0.3)", color: "#fff",
      }}>{label}</button>
  );

  const dayLabel = dayFilter === null ? "" : WEEK_DAYS.find((d) => d.day === dayFilter)?.label;
  const dayTagged = dayFilter === null ? 0 : cfg.photos.filter((p) => p.days.length && p.days.includes(dayFilter)).length;/*@end useDivisionBackgroundsEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    io, dir, cfg, uploading, setUploading, confirmId, setConfirmId, error, setError, minInput, setMinInput, secInput, setSecInput, dayFilter,
    setDayFilter, nowMs, setNowMs, rotating, triedThumbs, shown, fail, save, onScreen, today, defaultPhoto, onFiles, removePhoto, tapDay, move,
    commitRotate, modeBtn, filterBtn, dayLabel, dayTagged,
  };
}
