#!/usr/bin/env node
// ─── The clean Concrete plate becomes the FIRST Concrete TV photo ─────────────
// One-off, additive, idempotent. Uploads public/tv/concrete/plate-3840.jpg (and
// its 320 px thumb) to Storage under products/tv-backgrounds/concrete/ and adds
// ONE photo record to /settings/tvBackgroundsConcrete — the Concrete
// division's own list, so Marathon's /settings/tvBackgrounds is never read or
// written. Re-running finds its own record (marker `seed: "concrete-plate"`)
// and does nothing. Nothing is ever deleted or moved.
//
//   node scripts/tv/concrete-plate-first-photo.mjs           # dry run: says what it would write
//   node scripts/tv/concrete-plate-first-photo.mjs --apply   # writes
//
// Credentials: Application Default Credentials (gcloud auth application-default login).
// Reads only /settings/tvBackgroundsConcrete/photos (a few hundred bytes).
// Timestamps are the SERVER's ({".sv": "timestamp"}), never this machine's clock.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

export const CONCRETE_NODE = "settings/tvBackgroundsConcrete";
export const CONCRETE_DIR = "products/tv-backgrounds/concrete";
export const SEED_MARK = "concrete-plate";
const SERVER_NOW = { ".sv": "timestamp" };

/**
 * The one update to make under CONCRETE_NODE, or null when the plate is
 * already in the list. `current` is { photos, defaultId } as read.
 */
export function planFirstPhoto(current, { id, url, path, thumbUrl, thumbPath }) {
  const photos = current?.photos && typeof current.photos === "object" ? current.photos : {};
  if (Object.values(photos).some((p) => p && p.seed === SEED_MARK)) return null;
  const update = {
    [`photos/${id}`]: {
      url, path, thumbUrl, thumbPath,
      name: "Concrete (Junid's mockup, cleaned)",
      uploadedAt: SERVER_NOW, addedAt: SERVER_NOW, addedBy: "concrete-plate-first-photo",
      order: 0,            // first in the rotation; Workshop uploads order by upload time
      enabled: true,
      seed: SEED_MARK,
    },
    updatedAt: SERVER_NOW,
    updatedBy: "concrete-plate-first-photo",
  };
  // defaultId is NOT in this update: it is claimed by a transaction after the
  // write (claimDefault), so a default Junid sets in between is never overwritten.
  return update;
}

/** The id of the plate record an earlier run wrote, or null. */
export function seededPhotoId(photos) {
  const hit = Object.entries(photos && typeof photos === "object" ? photos : {}).find(([, p]) => p && p.seed === SEED_MARK);
  return hit ? hit[0] : null;
}

/** Transaction body for `${CONCRETE_NODE}/defaultId`: take it only if empty. */
export function claimDefault(id) {
  return (cur) => (cur ? undefined : id); // undefined aborts: leave his choice
}

async function main() {
  const apply = process.argv.includes("--apply");
  const fnRequire = createRequire(new URL("../../functions/package.json", import.meta.url));
  const admin = fnRequire("firebase-admin");
  if (!admin.apps.length) {
    admin.initializeApp({
      databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app",
      storageBucket: "marathon-club.firebasestorage.app",
    });
  }
  try { await run(admin, apply); } finally { await admin.app().delete(); } // never leave the socket open (a dry run used to hang)
}

async function run(admin, apply) {
  const db = admin.database();
  const bucket = admin.storage().bucket();
  const [photosSnap, defaultSnap] = await Promise.all([
    db.ref(`${CONCRETE_NODE}/photos`).get(),
    db.ref(`${CONCRETE_NODE}/defaultId`).get(),
  ]);
  const current = { photos: photosSnap.val() || {}, defaultId: defaultSnap.val() || "" };
  const id = db.ref(`${CONCRETE_NODE}/photos`).push().key;
  const path = `${CONCRETE_DIR}/${id}.jpg`;
  const thumbPath = `${CONCRETE_DIR}/${id}_thumb.jpg`;
  const urlFor = (p, token) => `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(p)}?alt=media&token=${token}`;
  const fullToken = randomUUID();
  const thumbToken = randomUUID();
  const plan = planFirstPhoto(current, { id, url: urlFor(path, fullToken), path, thumbUrl: urlFor(thumbPath, thumbToken), thumbPath });
  if (!plan) {
    // Already written. An earlier run may have stopped between the write and
    // the default claim: finish that (it still never replaces a chosen default).
    const seeded = seededPhotoId(current.photos);
    if (!current.defaultId && seeded && apply) {
      const claimed = await db.ref(`${CONCRETE_NODE}/defaultId`).transaction(claimDefault(seeded));
      console.log(claimed.committed ? "The plate was already there; it is now the Concrete default." : "The plate was already there; kept the default already chosen.");
    } else {
      console.log(`The Concrete plate is already in the Concrete list${!current.defaultId && seeded ? " (re-run with --apply to make it the default)" : ""} — nothing to do.`);
    }
    return;
  }
  console.log(`Concrete list has ${Object.keys(current.photos).length} photo(s); default "${current.defaultId}".`);
  console.log(`Would upload ${path} and ${thumbPath}, then update ${CONCRETE_NODE}:`);
  console.log(JSON.stringify(plan, null, 2));
  console.log(`…then set defaultId to ${id} only if it is still empty (transaction).`);
  if (!apply) { console.log("Dry run. Re-run with --apply to write."); return; }
  const root = fileURLToPath(new URL("../../public/tv/concrete/", import.meta.url));
  for (const [p, file, token] of [[path, "plate-3840.jpg", fullToken], [thumbPath, "plate-thumb.jpg", thumbToken]]) {
    await bucket.file(p).save(readFileSync(root + file), {
      contentType: "image/jpeg", resumable: false,
      metadata: { cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: token } },
    });
  }
  await db.ref(CONCRETE_NODE).update(plan);
  const claimed = await db.ref(`${CONCRETE_NODE}/defaultId`).transaction(claimDefault(id));
  console.log(claimed.committed ? "It is the Concrete default." : "Kept the default already chosen.");
  console.log("Done: the clean plate is the first Concrete TV photo.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
