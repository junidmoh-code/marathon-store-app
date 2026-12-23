// ─── ENGINE of StyleLibraryCard.jsx ───
// Moved out of StyleLibraryCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useStyleTileEngine: one style reference's note and tags while edited
// useStyleLibraryEngine: the style reference library: pages, uploads, edits
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadRefPage, mergeRefPage, addStyleRef, editStyleRef, deleteStyleRef, resolveRefExt } from "./socialStore";

/*@lift core1*/

// Poster/thumbnail geometry. 640px on the long edge is plenty for a grid tile
// and for the "recently liked" strip on the Generate tab, and small enough that
// a page of 24 is a couple of hundred kilobytes.
const THUMB_MAX = 640;
const THUMB_QUALITY = 0.82;

/** Draw a source (image or video element) onto a canvas, downscaled, as JPEG. */
function canvasToJpeg(source, w, h) {
  const scale = Math.min(1, THUMB_MAX / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", THUMB_QUALITY));
}

/**
 * A still from a video file, WITHOUT uploading the video first.
 *
 * Seeking to 0 gives a black frame on a great many phone recordings (the first
 * frame is the sensor still waking up), so we seek a little way in — but not
 * past the end of a very short clip, which would leave `seeked` never firing
 * and the promise hanging. Everything is behind a timeout and the object URL is
 * always revoked, so a file the browser cannot decode fails in a few seconds
 * with a message instead of wedging the uploader.
 */
function videoPoster(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    const done = (blob) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(blob);
    };
    const timer = setTimeout(() => done(null), 15000);
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.onerror = () => done(null);
    video.onloadedmetadata = () => {
      const d = Number(video.duration);
      video.currentTime = Number.isFinite(d) && d > 0 ? Math.min(1, d / 4) : 0;
    };
    video.onseeked = async () => {
      try { done(await canvasToJpeg(video, video.videoWidth, video.videoHeight)); }
      catch { done(null); }
    };
    video.src = url;
  });
}

/** A downscaled JPEG copy of an image file, for the grid. */
function imagePoster(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    let settled = false;
    const done = (blob) => { if (settled) return; settled = true; clearTimeout(timer); URL.revokeObjectURL(url); resolve(blob); };
    const timer = setTimeout(() => done(null), 15000);
    img.onerror = () => done(null);
    img.onload = async () => {
      try { done(await canvasToJpeg(img, img.naturalWidth, img.naturalHeight)); }
      catch { done(null); }
    };
    img.src = url;
  });
}

const VIDEO_EXTS = new Set(["mp4", "mov", "webm", "3gp"]);/*@end core1*/

export {
  THUMB_MAX, THUMB_QUALITY, canvasToJpeg, videoPoster, imagePoster, VIDEO_EXTS,
};

export function useStyleTileEngine({ entry, onOpen, onEdit, onDelete, busy }) {/*@lift useStyleTileEngine*/
  const [playing, setPlaying] = useState(false);
  const isVideo = entry.type === "video";
  const [draftNote, setDraftNote] = useState(null);
  const [draftTags, setDraftTags] = useState(null);
  const dirty = draftNote !== null || draftTags !== null;/*@end useStyleTileEngine*/
  return {
    playing, setPlaying, isVideo, draftNote, setDraftNote, draftTags, setDraftTags, dirty,
  };
}

export function useStyleLibraryEngine({ onNotice, notice }) {/*@lift useStyleLibraryEngine*/
  const [refs, setRefs] = useState(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [note, setNote] = useState("");
  const [tags, setTags] = useState("");
  const [tagFilter, setTagFilter] = useState(null);
  const fileRef = useRef(null);

  const loadFirst = useCallback(async () => {
    setError(null);
    try {
      const { refs: page, done: d } = await loadRefPage({});
      setRefs(page);
      setDone(d);
    } catch (err) {
      setRefs([]);
      setError(String(err?.message || err));
    }
  }, []);

  useEffect(() => { loadFirst(); }, [loadFirst]);

  const loadMore = async () => {
    if (!refs || !refs.length) return;
    const oldest = refs[refs.length - 1].addedAt;
    setBusy(true);
    try {
      // `held` lets the store tell a boundary re-fetch (see loadRefPage — the
      // cursor is inclusive on purpose) apart from a genuine end of list.
      const { refs: page, done: d } = await loadRefPage({ before: oldest, held: refs });
      setRefs((cur) => mergeRefPage(cur, page));
      setDone(d);
    } catch (err) {
      setError(String(err?.message || err));
    } finally { setBusy(false); }
  };

  const handleFiles = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    setBusy(true);
    let ok = 0;
    const failures = [];
    for (const [i, file] of files.entries()) {
      setProgress(`Adding ${i + 1} of ${files.length}…`);
      const ext = resolveRefExt(file);
      const isVideo = ext ? VIDEO_EXTS.has(ext) : false;
      // The poster is captured BEFORE the upload: if the browser cannot read a
      // frame from a video we refuse the whole entry rather than index a video
      // the grid would have to decode to show.
      const thumbBlob = isVideo ? await videoPoster(file) : await imagePoster(file);
      const res = await addStyleRef(file, { note, tags, thumbBlob });
      if (res.ok) ok++;
      else failures.push(`${file.name}: ${res.message}`);
    }
    setProgress(null);
    setBusy(false);
    setNote(""); setTags("");
    await loadFirst();
    if (failures.length) onNotice({ kind: "err", text: `Added ${ok}. ${failures.length} failed — ${failures[0]}` });
    else onNotice({ kind: "ok", text: `Added ${ok} reference${ok === 1 ? "" : "s"}.` });
  };

  const onEdit = async (id, fields) => {
    const res = await editStyleRef(id, fields);
    if (res.ok === false) onNotice({ kind: "err", text: res.message });
    else await loadFirst();
  };

  const onDelete = async (entry) => {
    const res = await deleteStyleRef(entry);
    if (res.ok === false) onNotice({ kind: "err", text: res.message });
    else { onNotice({ kind: "ok", text: "Deleted." }); await loadFirst(); }
  };

  // Tag chips are built from what has actually been typed — no fixed
  // vocabulary, because the brief asked for light FREE-TEXT tags.
  const allTags = useMemo(() => {
    const seen = new Map();
    for (const r of refs || []) for (const t of r.tags || []) seen.set(t, (seen.get(t) || 0) + 1);
    return [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  }, [refs]);

  const shown = useMemo(
    () => (refs || []).filter((r) => !tagFilter || (r.tags || []).includes(tagFilter)),
    [refs, tagFilter]
  );/*@end useStyleLibraryEngine*/
  return {
    refs, setRefs, done, setDone, error, setError, busy, setBusy, progress, setProgress, note, setNote, tags, setTags, tagFilter, setTagFilter, fileRef,
    loadFirst, loadMore, handleFiles, onEdit, onDelete, allTags, shown,
  };
}
