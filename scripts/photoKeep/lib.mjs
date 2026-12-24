// ─── THE ORIGINAL APP PHOTO IS KEPT (S36-PHOTOKEEP, Junid 6 Dec 2026) ───────
// "The ORIGINAL photo in the app is never deleted or overwritten by anything.
// It stays the product's app photo. The generated photo is stored separately
// and goes only to the website (as its only photo) and to the poster."
//
// The rule itself lives in src/utils/aiPhoto.js (every writer of photoUrl asks
// it). This file is the RESTORE: products whose photoUrl was moved to a
// generated photo get their original back; the generated photo is kept in
// products/{pid}/studioPhotoUrl (website + poster). Nothing is deleted.
// Pure: no Firebase.
import { isAiPhotoUrl, isAiPhotoPath } from "../../src/utils/aiPhoto.js";
import { storagePathOfUrl, storageObjectUrl, photoHistoryEntries, primaryPhotoPatch } from "../../src/utils/primaryPhoto.js";

export { isAiPhotoUrl, isAiPhotoPath };
export const RESTORE_BY = "script:s36-photokeep";
export const RESTORE_SOURCE = "photokeep_restore";

/** Is this a usable non-AI photo URL of an image? Pure. */
const usable = (u) => typeof u === "string" && /^https?:/.test(u) && !isAiPhotoUrl(u);

/**
 * The product's original photo, or null. In order: the newest non-AI photo in
 * photoHistory (what the app showed just before a generated photo took its
 * place: the staff photo, or Junid's own Replace-photo / Find-online photo),
 * photoUrlOriginal (the pointer every writer keeps to the staff photo), then
 * the staff photo objects still in Storage (products/{pid}/photo.jpg,
 * source_photo.jpg). `objects`: Set of object paths. Pure.
 */
export function originalOf(pid, product, objects = new Set()) {
  const h = photoHistoryEntries(product).find((e) => usable(e.url) && isAiPhotoUrl(e.replacedWith));
  if (h) return { url: h.url, from: `photoHistory/${h.key}` };
  if (usable(product?.photoUrlOriginal)) return { url: product.photoUrlOriginal, from: "photoUrlOriginal" };
  for (const name of ["photo.jpg", "source_photo.jpg"]) {
    const path = `products/${pid}/${name}`;
    if (objects.has(path)) return { url: storageObjectUrl(path), from: path };
  }
  return null;
}

/**
 * One product's restore plan. → { action, ... }
 *   "no-photo"      no photoUrl
 *   "not-ai"        the app photo is not a generated photo: nothing to do
 *   "no-original"   generated, and no original can be found (listed, not changed)
 *   "restore"       { patch, original, generated }
 * Pure.
 */
export function planRestore({ pid, product, objects, at }) {
  const cur = product?.photoUrl || null;
  if (!cur) return { action: "no-photo" };
  if (!isAiPhotoUrl(cur)) return { action: "not-ai" };
  const original = originalOf(pid, product, objects);
  if (!original) return { action: "no-original", generated: cur };
  const keepStudio = product.studioPhotoUrl && isAiPhotoUrl(product.studioPhotoUrl);
  const extra = { studioPhotoUrl: keepStudio ? product.studioPhotoUrl : cur };
  if (!keepStudio) extra.studioPhotoSource = { from: RESTORE_SOURCE, at };
  if (!product.photoUrlOriginal || isAiPhotoUrl(product.photoUrlOriginal)) extra.photoUrlOriginal = original.url;
  const patch = primaryPhotoPatch(pid, product, original.url, { at, by: RESTORE_BY, source: RESTORE_SOURCE, extra });
  if (!patch) return { action: "not-ai" };
  return { action: "restore", patch, original, generated: cur };
}

/** The rollback record for one restored product (what the fields were). Pure. */
export function restoreRollbackEntry(pid, product, plan) {
  return {
    pid, at: plan.patch.photoSource.at,
    setPhotoUrl: plan.original.url,
    prev: {
      photoUrl: product.photoUrl ?? null, photoSource: product.photoSource ?? null,
      photoUrlOriginal: product.photoUrlOriginal ?? null, studioPhotoUrl: product.studioPhotoUrl ?? null,
      studioPhotoSource: product.studioPhotoSource ?? null,
    },
  };
}

/** Undo one restore while the app photo is still the one we set. Pure. */
export function undoRestorePatch(entry, product) {
  if ((product?.photoUrl ?? null) !== entry.setPhotoUrl) return { skip: "photo changed since" };
  return { patch: {
    photoUrl: entry.prev.photoUrl, photoSource: entry.prev.photoSource,
    photoUrlOriginal: entry.prev.photoUrlOriginal, studioPhotoUrl: entry.prev.studioPhotoUrl,
    studioPhotoSource: entry.prev.studioPhotoSource ?? null,
    [`photoHistory/${entry.at}/undoneAt`]: Date.now(),
  } };
}

export { storagePathOfUrl };

/**
 * A Black Friday approval made with "current" while the app photo WAS the generated photo: it keeps posting
 * that same generated photo. The generated photo becomes one of the product's card photos (gens) and the
 * approval points at it, so nothing about what posts changes when the original comes back. null when the
 * approval is not of that kind. Pure.
 *   photos: bf_campaign_2026/photos/{pid} (or null) · pick: bf_campaign_2026/picks/{pid}
 */
export function bfKeepApprovedPatch({ pick, photos, generated, at }) {
  if (!pick || pick.state !== "approved" || pick.src === "na" || pick.sig !== "current" || pick.shown !== generated) return null;
  if (photos && photos.use === "generated") return null; // the card shows another photo already: not "current"
  const genId = `g${at}`;
  const p = photos || {};
  if (p.gens && p.gens[genId]) return null;
  const gen = { url: generated, at, kind: pick.kind || "clothing", pipeline: "app", fromApp: true,
    note: "the generated photo that was the app photo, kept for this approval (S36-PHOTOKEEP)" };
  const nextPhotos = { ...p, gens: { ...(p.gens || {}), [genId]: gen }, genId, use: "generated", rev: (p.rev || 0) + 1 };
  return { genId, photos: nextPhotos, pickSig: genId };
}
