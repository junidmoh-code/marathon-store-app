// ─── PHOTO REPLACEMENT — the queue and the "replaced" state (29 Nov 2026) ────
// Junid: one staff member with a good iPhone works through every newly added
// product, re-photographs it, and the new photo replaces it everywhere.
//
// THE QUEUE is derived from the catalogue every device already holds (the
// offline mirror's /products) — no listener, no index, no extra read:
//   IN   a product created at/after PHOTO_REPLACEMENT_GO_LIVE_MS
//        OR any product with no photo at all,
//   OUT  once /products/{pid}/photoReplaced exists (who + when), and never
//        a deactivated product (it is not sold, nobody needs its photo).
// The existing catalogue (made before go-live, with a photo) never enters.
//
// /products/{pid}/photoReplaced = { at, by, how }
//   at   serverNowMs()
//   by   the uid of the person who did it
//   how  "replaced" — a new photo (and master) was taken
//        "kept"     — "Use this one": the current photo is theirs and has a
//                     full-resolution master already, so it stays
// Written in the SAME update as the photo change (setPrimaryPhoto's extra), so
// a product can never be marked replaced without its new photo, nor the other
// way round.
//
// Pure: no Firebase.
import { primaryPhotoUrl, photoHistoryEntries } from "./primaryPhoto.js";
import { masterBacksCurrentPhoto } from "./photoMaster.js";
import { isDeactivated } from "./deactivation.js";

// Go-live: Sun 29 Nov 2026 09:20 SAST. Products created from here on join.
export const PHOTO_REPLACEMENT_GO_LIVE_MS = Date.UTC(2026, 10, 29, 7, 20, 0);
export const PHOTO_REPLACED_KEY = "photoReplaced";
export const PHOTO_REPLACEMENT_SOURCE = "photo_replacement";

/** When the product was created (epoch ms), or null when nothing says. */
export function productCreatedAtMs(p) {
  const by = p?.createdBy?.at;
  if (Number.isFinite(by) && by > 0) return by;
  const m = /^p(\d{13})$/.exec(String(p?.id ?? ""));
  if (m) return Number(m[1]);
  const na = p?.newArrivalAt;
  return Number.isFinite(na) && na > 0 ? na : null;
}

export function isPhotoReplaced(p) {
  const r = p?.[PHOTO_REPLACED_KEY];
  return !!(r && typeof r === "object" && Number.isFinite(r.at) && r.at > 0);
}

/** Why this product is in the queue: "new" | "no-photo" | null (not in it). */
export function photoReplacementReason(p, goLiveMs = PHOTO_REPLACEMENT_GO_LIVE_MS) {
  if (!p || !p.id || isDeactivated(p) || isPhotoReplaced(p)) return null;
  const created = productCreatedAtMs(p);
  if (created != null && created >= goLiveMs) return "new";
  if (!primaryPhotoUrl(p)) return "no-photo";
  return null;
}

/**
 * The work list, in order: new products first, oldest first (nothing waits
 * for ever behind a stream of fresh ones), then products with no photo,
 * newest first.
 */
export function photoReplacementQueue(products, { goLiveMs = PHOTO_REPLACEMENT_GO_LIVE_MS } = {}) {
  const fresh = [], noPhoto = [];
  for (const p of products || []) {
    const why = photoReplacementReason(p, goLiveMs);
    if (why === "new") fresh.push(p);
    else if (why === "no-photo") noPhoto.push(p);
  }
  const at = (p) => productCreatedAtMs(p) ?? 0;
  fresh.sort((a, b) => at(a) - at(b) || String(a.id).localeCompare(String(b.id)));
  noPhoto.sort((a, b) => at(b) - at(a) || String(a.id).localeCompare(String(b.id)));
  return [...fresh, ...noPhoto];
}

/** Done counts from the same catalogue: { total, mineToday }. */
export function photoReplacementDone(products, { uid = null, dayStartMs = 0 } = {}) {
  let total = 0, mineToday = 0;
  for (const p of products || []) {
    if (!isPhotoReplaced(p)) continue;
    total++;
    const r = p[PHOTO_REPLACED_KEY];
    if (uid && r.by === uid && r.at >= dayStartMs) mineToday++;
  }
  return { total, mineToday };
}

/**
 * Who put the CURRENT photo on this product (a uid), or null when unknown:
 *   1. the master that backs this exact photo says who took it;
 *   2. else the history entry that swapped this photo in says who did;
 *   3. else, when the photo was never changed since creation, the creator.
 */
export function photoAddedBy(p) {
  const url = primaryPhotoUrl(p);
  if (!url) return null;
  if (masterBacksCurrentPhoto(p, url) && p.photoMaster.by) return p.photoMaster.by;
  const swap = photoHistoryEntries(p).find((e) => e.replacedWith === url);
  if (swap) return typeof swap.by === "string" && swap.by && !swap.by.startsWith("script:") ? swap.by : null;
  if (!p.photoSource && p.createdBy?.uid) return p.createdBy.uid;
  return null;
}

/**
 * "Use this one" is offered ONLY when the person working the queue put the
 * current photo on AND a full-resolution master exists for that very photo.
 */
export function canKeepCurrentPhoto(p, uid) {
  if (!uid) return false;
  const url = primaryPhotoUrl(p);
  return !!url && masterBacksCurrentPhoto(p, url) && photoAddedBy(p) === uid;
}

/** The photoReplaced value. null without a stamp, a person or a valid how. */
export function photoReplacedValue({ at, by, how }) {
  if (!(Number.isFinite(at) && at > 0) || !by || (how !== "replaced" && how !== "kept")) return null;
  return { at, by: String(by), how };
}
