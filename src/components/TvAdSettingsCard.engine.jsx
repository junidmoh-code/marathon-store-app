// ─── ENGINE of TvAdSettingsCard.jsx ───
// Moved out of TvAdSettingsCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useTvAdEngine: the TV ad: switch, upload, remove, interval and duration
import { useEffect, useState } from "react";
import { ref, update } from "firebase/database";
import { ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import { database, storage, auth } from "../firebase";
import { useTvAdSettings } from "../utils/tvAdSettings";

/*@lift core1*/

async function uploadTvAd(file) {
  const isVideo = file.type.startsWith("video/");
  const mediaType = isVideo ? "video" : "image";
  const ext = isVideo ? "mp4" : "jpg";
  const sRef = storageRef(storage, `tv_ads/current.${ext}`);
  await uploadBytes(sRef, file, { contentType: file.type, cacheControl: "public, max-age=604800" });
  const mediaUrl = await getDownloadURL(sRef);
  return { mediaUrl, mediaType };
}

function fieldStamp() {
  return { updatedAt: Date.now(), updatedBy: auth.currentUser?.email || auth.currentUser?.uid || "unknown" };
}/*@end core1*/

export {
  uploadTvAd, fieldStamp,
};

export function useTvAdEngine({ onExit }) {/*@lift useTvAdEngine*/
  const settings = useTvAdSettings();
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");
  const [intervalMinInput, setIntervalMinInput] = useState("");
  const [intervalSecInput, setIntervalSecInput] = useState("");
  const [durationMinInput, setDurationMinInput] = useState("");
  const [durationSecInput, setDurationSecInput] = useState("");

  useEffect(() => {
    if (!settings) return;
    setIntervalMinInput(String(Math.floor(settings.intervalSeconds / 60)));
    setIntervalSecInput(String(settings.intervalSeconds % 60));
    setDurationMinInput(String(Math.floor(settings.durationSeconds / 60)));
    setDurationSecInput(String(settings.durationSeconds % 60));
  }, [settings?.intervalSeconds, settings?.durationSeconds]); // eslint-disable-line react-hooks/exhaustive-deps

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setConfirmRemove(false);
    setUploading(true);
    try {
      const { mediaUrl, mediaType } = await uploadTvAd(file);
      await update(ref(database, "settings/tvAd"), { mediaUrl, mediaType, ...fieldStamp() });
    } catch (err) {
      setError(err?.message || "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const removeAd = async () => {
    if (!settings?.mediaUrl) return;
    if (!confirmRemove) { setConfirmRemove(true); return; }
    setConfirmRemove(false);
    setError("");
    setRemoving(true);
    try {
      const ext = settings.mediaType === "video" ? "mp4" : "jpg";
      try { await deleteObject(storageRef(storage, `tv_ads/current.${ext}`)); }
      catch { /* already gone or never existed at this ext — fine, RTDB is the source of truth for what's live */ }
      await update(ref(database, "settings/tvAd"), { mediaUrl: "", mediaType: "image", enabled: false, ...fieldStamp() });
    } catch (err) {
      setError(err?.message || "Remove failed.");
    } finally {
      setRemoving(false);
    }
  };

  const toggleEnabled = async () => {
    if (!settings) return;
    await update(ref(database, "settings/tvAd"), { enabled: !settings.enabled, ...fieldStamp() });
  };

  const commitInterval = async () => {
    const min = Math.max(0, Math.round(Number(intervalMinInput) || 0));
    const sec = Math.max(0, Math.min(59, Math.round(Number(intervalSecInput) || 0)));
    const totalSeconds = Math.max(1, min * 60 + sec);
    setIntervalMinInput(String(Math.floor(totalSeconds / 60)));
    setIntervalSecInput(String(totalSeconds % 60));
    await update(ref(database, "settings/tvAd"), { intervalSeconds: totalSeconds, ...fieldStamp() });
  };

  const commitDuration = async () => {
    const min = Math.max(0, Math.round(Number(durationMinInput) || 0));
    const sec = Math.max(0, Math.min(59, Math.round(Number(durationSecInput) || 0)));
    const totalSeconds = Math.max(1, min * 60 + sec);
    setDurationMinInput(String(Math.floor(totalSeconds / 60)));
    setDurationSecInput(String(totalSeconds % 60));
    await update(ref(database, "settings/tvAd"), { durationSeconds: totalSeconds, ...fieldStamp() });
  };

  const loaded = !!settings;/*@end useTvAdEngine*/
  return {
    settings, uploading, setUploading, removing, setRemoving, confirmRemove, setConfirmRemove, error, setError, intervalMinInput, setIntervalMinInput,
    intervalSecInput, setIntervalSecInput, durationMinInput, setDurationMinInput, durationSecInput, setDurationSecInput, onFile, removeAd, toggleEnabled,
    commitInterval, commitDuration, loaded,
  };
}
