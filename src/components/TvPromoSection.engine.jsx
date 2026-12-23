// ─── ENGINE of TvPromoSection.jsx ───
// Moved out of TvPromoSection.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useTvPromoEngine: the TV promo banner: switch, style and photo
import { useState } from "react";
import { ref, update } from "firebase/database";
import { ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import { database, storage, auth } from "../firebase";
import { useTvPromo, tvPromoMode, TV_PROMO_PATH, TV_PROMO_STORAGE_DIR } from "../utils/tvPromo";
import { serverNowMs } from "../utils/serverTime";

/*@lift core1*/

const MAX_W = 1920;

async function toBannerWebp(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, MAX_W / bmp.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * s);
  canvas.height = Math.round(bmp.height * s);
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read that photo."))), "image/webp", 0.9));
}

const who = () => auth.currentUser?.email || auth.currentUser?.uid || "unknown";
const card = { background: "rgba(255,255,255,0.05)", borderRadius: 12, padding: 16 };
const muted = { fontSize: 12.5, color: "rgba(255,255,255,0.5)" };/*@end core1*/

export {
  MAX_W, toBannerWebp, who, card, muted,
};

export function useTvPromoEngine() {/*@lift useTvPromoEngine*/
  const cfg = useTvPromo();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  if (!cfg) return <div style={card}><div style={muted}>Loading promo banner…</div></div>;

  const save = (patch) => update(ref(database, TV_PROMO_PATH), { ...patch, updatedAt: Date.now(), updatedBy: who() })
    .catch((err) => setError(err?.message || "Save failed."));
  const showing = tvPromoMode(cfg, serverNowMs());

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setUploading(true);
    try {
      const path = `${TV_PROMO_STORAGE_DIR}/banner-${Date.now()}.webp`;
      const sRef = storageRef(storage, path);
      await uploadBytes(sRef, await toBannerWebp(file), { contentType: "image/webp", cacheControl: "public, max-age=31536000, immutable" });
      const photoUrl = await getDownloadURL(sRef);
      const oldPath = cfg.path;
      await save({ photoUrl, path, name: file.name.slice(0, 80), style: "photo", enabled: true });
      if (oldPath && oldPath !== path) { try { await deleteObject(storageRef(storage, oldPath)); } catch { /* best effort: the record already points at the new file */ } }
    } catch (err) {
      setError(err?.message || "Upload failed.");
    } finally {
      setUploading(false);
    }
  };/*@end useTvPromoEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    cfg, uploading, setUploading, error, setError, save, showing, onFile,
  };
}
