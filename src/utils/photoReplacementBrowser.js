// ─── photoReplacementActions.js's browser legs ───────────────────────────────
// The display copy is the app's existing encode (800px / 200 KB, the same
// pipeline as the Add Product form); the master is photoMasterBrowser's one
// upload; the photo write is setPrimaryPhotoInApp (archive → thumb → one
// update → Shopify follow). Nothing here is a new path.
import { ref, update, get } from "firebase/database";
import { ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import { database, storage } from "../firebase";
import { serverNowMs } from "./serverTime";
import { loadImageFile, encodeCompressed, APP_PHOTO_MAX_DIM, APP_PHOTO_MAX_BYTES } from "./productPhotoEncode";
import { productPhotoObjectPath } from "./productPhotoPaths";
import { writeProductThumb } from "./productThumb";
import { setPrimaryPhotoInApp, browserSetPrimaryDeps } from "./primaryPhotoBrowser";
import { uploadPhotoMaster } from "./photoMasterBrowser";
import { replaceProductPhoto, keepProductPhoto } from "./photoReplacementActions";
import { PHOTO_HISTORY_KEY } from "./primaryPhoto";

const uploadThumbObject = (path, blob, metadata) => uploadBytes(storageRef(storage, path), blob, metadata);
const removeThumbObject = (path) => deleteObject(storageRef(storage, path));

// The photo children "Use this one" re-checks — seven small child reads, never the record.
const FRESH_KEYS = ["photoUrl", "photo", "photoMaster", PHOTO_HISTORY_KEY, "photoSource", "createdBy", "photoReplaced"];

export const browserPhotoReplacementDeps = {
  encodeDisplay: async (file) => {
    const img = await loadImageFile(file);
    return encodeCompressed(img, img.width, img.height, APP_PHOTO_MAX_DIM, APP_PHOTO_MAX_BYTES).blob;
  },
  uploadMaster: (pid, file, opts) => uploadPhotoMaster(pid, file, opts),
  now: serverNowMs,
  setPrimary: (pid, args, legs) => setPrimaryPhotoInApp(pid, args, legs),
  photoPath: productPhotoObjectPath,
  // Bounded cache, as every photo.jpg write: the path is overwritten in place.
  // The version tag makes the re-shoot a NEW photoUrl (mirror marker, Shopify
  // follow, Meta-ready trigger all see it change).
  uploadDisplay: async (path, blob) => {
    const r = storageRef(storage, path);
    await uploadBytes(r, blob, { contentType: "image/jpeg", cacheControl: "public, max-age=604800" });
    return `${await getDownloadURL(r)}&v=${Date.now()}`;
  },
  rebuildThumbFromUrl: (pid, url) => browserSetPrimaryDeps.rebuildThumb(pid, url),
  writeThumb: (pid, blob) => writeProductThumb(pid, blob, { upload: uploadThumbObject, remove: removeThumbObject }),
  readFresh: async (pid) => {
    const vals = await Promise.all(FRESH_KEYS.map((k) => get(ref(database, `products/${pid}/${k}`)).then((s) => s.val())));
    return Object.fromEntries(FRESH_KEYS.map((k, i) => [k, vals[i] ?? null]));
  },
  writeProduct: (pid, patch) => update(ref(database, `products/${pid}`), patch),
};

export const replaceProductPhotoInApp = (product, file, who) => replaceProductPhoto(product, file, who, browserPhotoReplacementDeps);
export const keepProductPhotoInApp = (product, who) => keepProductPhoto(product, who, browserPhotoReplacementDeps);

// Names for "added by": ONE child read per person (users/{uid}/displayName,
// then username), cached for the session. Never the /users node.
const nameCache = new Map();
export function staffName(uid) {
  if (!uid) return Promise.resolve(null);
  if (!nameCache.has(uid)) {
    nameCache.set(uid, (async () => {
      try {
        const d = (await get(ref(database, `users/${uid}/displayName`))).val();
        if (typeof d === "string" && d.trim()) return d.trim();
        const u = (await get(ref(database, `users/${uid}/username`))).val();
        return typeof u === "string" && u.trim() ? u.trim() : null;
      } catch { return null; }
    })());
  }
  return nameCache.get(uid);
}
