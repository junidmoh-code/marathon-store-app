// ─── photoMaster.js's browser legs ───────────────────────────────────────────
// Upload the full-resolution master of a product photo to
// products/{pid}/master/{at}.{ext}. Shared by the Add Product form, the
// product edit re-shoot and the Photo Replacement card — ONE upload path.
import { ref as storageRef, uploadBytes } from "firebase/storage";
import { storage } from "../firebase";
import { serverNowMs } from "./serverTime";
import { readPixelSize } from "../components/shopify/imageSize";
import { prepareMaster, photoMasterPath, photoMasterRecord, MASTER_CACHE_CONTROL } from "./photoMaster";

// HEIC → JPEG at FULL size: no `options` (that is where a resize hint would
// go), q0.95. The 2.9 MB decoder loads only when a HEIC actually arrives —
// iPhone camera captures through a file input arrive as JPEG already.
async function heicToJpeg(file, quality) {
  const heic = await import("heic-to");
  return heic.heicTo({ blob: file, type: "image/jpeg", quality });
}

export const browserMasterDeps = { heicToJpeg, pixelSize: readPixelSize };

/**
 * Upload `file` as the master of product `pid`. Throws on failure.
 * → { path, at, prepared, record(forUrl) }
 */
export async function uploadPhotoMaster(pid, file, { by = null } = {}, deps = {}) {
  const d = { ...browserMasterDeps, now: serverNowMs, upload: (path, blob, meta) => uploadBytes(storageRef(storage, path), blob, meta), ...deps };
  const prepared = await prepareMaster(file, d);
  const at = Math.round(Number(await d.now()));
  const nonce = typeof d.nonce === "function" ? d.nonce() : Math.random().toString(36).slice(2, 8);
  const path = photoMasterPath(pid, at, prepared.ext, nonce);
  if (!path) throw new Error("The photo's storage place could not be worked out.");
  await d.upload(path, prepared.blob, {
    contentType: prepared.contentType,
    cacheControl: MASTER_CACHE_CONTROL,
    customMetadata: { kind: "photo-master", ...(by ? { by: String(by) } : {}) },
  });
  return { path, at, prepared, record: (forUrl) => photoMasterRecord(prepared, { path, at, by, forUrl }) };
}

/**
 * The Add Product / edit re-shoot form: the master is wanted, but a shop on a
 * bad connection must still be able to save the product. One retry, then
 * null (the product then carries no photoMaster, so it stays in the Photo
 * Replacement queue and gets a master there).
 */
export async function uploadPhotoMasterBestEffort(pid, file, opts = {}, deps = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return await uploadPhotoMaster(pid, file, opts, deps); }
    catch (e) { console.warn(`photo master upload failed (attempt ${attempt + 1}):`, e); }
  }
  return null;
}
