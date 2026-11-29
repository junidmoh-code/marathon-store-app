// ─── PHOTO REPLACEMENT — the two actions, Firebase injected ──────────────────
// replace: master first (the reason this card exists — no master, nothing
//          changes), then THE one photo write (setPrimaryPhoto) carrying the
//          new photo, its master record and photoReplaced in ONE update.
// keep:    "Use this one" — re-checked against a fresh read, then photoReplaced.
//
// deps (all injected; photoReplacementBrowser.js binds them):
//   encodeDisplay(file)  → Blob   the app's 800px/200KB display copy
//   uploadMaster(pid, file, { by }) → { record(forUrl) }   throws on failure
//   now()                → serverNowMs
//   setPrimary(pid, args, legs) → setPrimaryPhoto result
//   photoPath(pid)       → products/{pid}/photo.jpg
//   uploadDisplay(path, blob) → the new photoUrl (versioned)
//   writeThumb(pid, blob) → { ok }
//   readFresh(pid)       → the product's photo children as stored now
//   writeProduct(pid, patch) → update() of child keys
import { canKeepCurrentPhoto, isPhotoReplaced, photoReplacedValue, PHOTO_REPLACEMENT_SOURCE, PHOTO_REPLACED_KEY } from "./photoReplacement.js";
import { masterHistoryExtra } from "./photoMaster.js";
import { primaryPhotoUrl } from "./primaryPhoto.js";

const msg = (e) => String(e?.message || e || "unknown error");

// Done on another phone, or the photo moved since the screen drew it → a
// refusal; null when it is safe to go on. No readFresh leg → null.
async function staleness(product, deps) {
  if (typeof deps.readFresh !== "function") return null;
  let fresh;
  try { fresh = { ...product, ...(await deps.readFresh(product.id)) }; }
  catch (e) { return { ok: false, message: `Could not check the product (${msg(e)}). Try again.` }; }
  if (isPhotoReplaced(fresh)) return { ok: false, already: true, message: "Someone already did this product on another phone." };
  if (primaryPhotoUrl(fresh) !== primaryPhotoUrl(product)) return { ok: false, message: "This product's photo just changed — look at it again before replacing." };
  return null;
}

export async function replaceProductPhoto(product, file, { uid }, deps) {
  const pid = product?.id;
  if (!pid || !file) return { ok: false, message: "No product or no photo." };
  if (!uid) return { ok: false, message: "Sign in again — nobody is signed in on this phone." };

  // Two devices on one product (Sonnet review #1034): re-read before anything
  // uploads. Already done elsewhere, or the photo moved since this screen
  // drew it → refuse; the person looks again instead of overwriting.
  const stale = await staleness(product, deps);
  if (stale) return stale;

  let display;
  try { display = await deps.encodeDisplay(file); }
  catch (e) { return { ok: false, message: `That photo could not be read (${msg(e)}). Take it again.` }; }

  let master;
  try { master = await deps.uploadMaster(pid, file, { by: uid }); }
  catch (e) { return { ok: false, message: `The full-resolution photo could not be saved (${msg(e)}). Nothing was changed — try again.` }; }

  // Again, after the (slow) master upload: the window in which a second
  // phone can finish the same product shrinks to the photo write itself.
  const staleAfter = await staleness(product, deps);
  if (staleAfter) return staleAfter;

  const at = Math.round(Number(await deps.now()));
  const replaced = photoReplacedValue({ at, by: uid, how: "replaced" });
  if (!replaced) return { ok: false, message: "The server clock could not be read — nothing was changed." };
  const path = deps.photoPath(pid);

  const res = await deps.setPrimary(pid, {
    product,
    overwrites: path,
    source: PHOTO_REPLACEMENT_SOURCE,
    by: uid,
    historyExtra: masterHistoryExtra,   // from the re-read record (setPrimaryPhoto)
    produce: () => deps.uploadDisplay(path, display),
    // photoSourceUrl: the old ≤2400px copy is of the OLD photo — cleared, as
    // the edit re-shoot does, so nothing generates from a picture that is gone.
    extra: (next) => ({
      photoUpdatedAt: at,
      photoSourceUrl: null,
      photoMaster: master.record(next),
      [PHOTO_REPLACED_KEY]: replaced,
    }),
  }, { rebuildThumb: () => deps.writeThumb(pid, display) });   // forward only; recovery is setPrimaryPhoto's rebuildThumbFromUrl
  if (!res?.ok) return { ok: false, message: res?.message || "The photo could not be changed." };
  if (!res.changed) return { ok: false, message: "The photo did not change — take it again." };
  return { ok: true, patch: res.patch };
}

export async function keepProductPhoto(product, { uid }, deps) {
  const pid = product?.id;
  if (!pid || !uid) return { ok: false, message: "No product or nobody signed in." };
  let fresh;
  try { fresh = { ...product, ...(await deps.readFresh(pid)) }; }
  catch (e) { return { ok: false, message: `Could not check the photo (${msg(e)}).` }; }
  if (isPhotoReplaced(fresh)) return { ok: false, already: true, message: "Someone already did this product on another phone." };
  if (!canKeepCurrentPhoto(fresh, uid)) {
    return { ok: false, message: "This photo has changed or has no full-resolution original — take a new one." };
  }
  const at = Math.round(Number(await deps.now()));
  const kept = photoReplacedValue({ at, by: uid, how: "kept" });
  if (!kept) return { ok: false, message: "The server clock could not be read — nothing was changed." };
  try { await deps.writeProduct(pid, { [PHOTO_REPLACED_KEY]: kept }); }
  catch (e) { return { ok: false, message: `Could not save (${msg(e)}).` }; }
  return { ok: true };
}
