// ── HOUSE STYLES — reference photos per house and category group (Junid, 30 Nov 2026) ─────────────
// Two houses, Marathon and Concrete, each with its own reference photos per category group. Clothing is in use now;
// Bags, Caps, Accessories and Footwear are empty slots kept for later. Each slot has photos and a short scene note.
//
//   Storage:  houseStyles/<house>/<group>/<ts>-<rand>.jpg     (written by this callable through the Admin SDK)
//   RTDB:     /config/house_styles/<house>/<group> = { note, noteAt, refs: { <id>: { url, path, addedAt, by, w, h } } }
//
// Only the owners (lib/super-admins.cjs). Everything goes through this callable, so no Storage or database rule
// is needed. Nothing here calls Gemini. The Marathon generator does not read these photos: its house style is
// unchanged. Concrete's Clothing photos are what the two fixed plates are made from (concretePlates, refPath).
//   firebase deploy --only functions:houseStyles
"use strict";
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const crypto = require("crypto");
const { isSuperAdminToken } = require("../lib/super-admins.cjs");

const HOUSES = Object.freeze(["marathon", "concrete"]);
const GROUPS = Object.freeze(["clothing", "bags", "caps", "accessories", "footwear"]);
const CONFIG_PATH = "config/house_styles";
const STORAGE_ROOT = "houseStyles";
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const MAX_REFS_PER_SLOT = 40;
const MAX_NOTE = 600;
const ID_RE = /^[0-9]{13}-[a-f0-9]{6}$/;
// A path this callable wrote: concretePlates accepts it as a plate's reference photo.
const REF_PATH_RE = /^houseStyles\/(marathon|concrete)\/(clothing|bags|caps|accessories|footwear)\/[0-9]{13}-[a-f0-9]{6}\.jpg$/;

function assertOwner(request) {
  const t = request.auth && request.auth.token;
  if (!t || (t.firebase && t.firebase.sign_in_provider === "anonymous")) throw new HttpsError("unauthenticated", "Sign in first.");
  if (!isSuperAdminToken(t)) throw new HttpsError("permission-denied", "Only Junid can change the house styles.");
}

function slotOf(data) {
  const house = String((data && data.house) || "");
  const group = String((data && data.group) || "");
  if (!HOUSES.includes(house)) throw new HttpsError("invalid-argument", "house is marathon or concrete.");
  if (!GROUPS.includes(group)) throw new HttpsError("invalid-argument", `group is one of ${GROUPS.join(", ")}.`);
  return { house, group };
}

/** The page's view of /config/house_styles: every house × group, newest photo first. Pure. */
function viewOf(all) {
  const out = {};
  for (const h of HOUSES) {
    out[h] = {};
    for (const g of GROUPS) {
      const s = (all && all[h] && all[h][g]) || {};
      const refs = Object.entries(s.refs || {})
        .filter(([id, r]) => ID_RE.test(id) && r && r.url)
        .map(([id, r]) => ({ id, url: r.url, path: r.path || null, addedAt: Number(r.addedAt) || 0, w: r.w || null, h: r.h || null }))
        .sort((a, b) => b.addedAt - a.addedAt);
      out[h][g] = { note: typeof s.note === "string" ? s.note : "", noteAt: s.noteAt || null, refs };
    }
  }
  return out;
}

const downloadUrl = (bucketName, objectPath, token) =>
  `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(objectPath)}?alt=media&token=${token}`;

/** deps: { bucket, now(), sharp? } · data: { action: "get" | "add" | "delete" | "note", house?, group?, image?, id?, note? } */
async function houseStyles(db, data, uid, deps) {
  const action = String((data && data.action) || "get");
  const now = deps.now || (() => Date.now());
  if (action === "get") {
    // One small config node (a few dozen records at most) — never a product node.
    const all = (await db.ref(CONFIG_PATH).once("value")).val() || {};
    return { ok: true, houses: HOUSES, groups: GROUPS, styles: viewOf(all) };
  }
  const { house, group } = slotOf(data);
  const slotRef = db.ref(`${CONFIG_PATH}/${house}/${group}`);

  if (action === "note") {
    const note = String((data && data.note) || "").replace(/\s+/g, " ").trim().slice(0, MAX_NOTE);
    await slotRef.update({ note, noteAt: now(), noteBy: uid || null });
    return { ok: true, house, group, note };
  }

  if (action === "add") {
    const b64 = String((data && data.image) || "").replace(/^data:[^,]*,/, "");
    let buf = Buffer.from(b64, "base64");
    if (!buf.length || buf.length > MAX_UPLOAD_BYTES) throw new HttpsError("invalid-argument", "The photo must be a JPEG or PNG under 12 MB.");
    const count = (await slotRef.child("refs").once("value")).numChildren();
    if (count >= MAX_REFS_PER_SLOT) throw new HttpsError("failed-precondition", `This slot already has ${MAX_REFS_PER_SLOT} photos — delete one first.`);
    const sharp = deps.sharp || require("sharp");
    const meta = await sharp(buf).metadata().catch(() => ({}));
    if (!meta.width || !meta.height) throw new HttpsError("invalid-argument", "That file is not a photo.");
    buf = await sharp(buf).rotate().jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer();
    const m2 = await sharp(buf).metadata();
    const at = now();
    const id = `${at}-${crypto.randomBytes(3).toString("hex")}`;
    const path = `${STORAGE_ROOT}/${house}/${group}/${id}.jpg`;
    const token = crypto.randomUUID();
    await deps.bucket.file(path).save(buf, {
      resumable: false,
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: token } },
    });
    const rec = { url: downloadUrl(deps.bucket.name, path, token), path, addedAt: at, by: uid || null, w: m2.width || null, h: m2.height || null };
    try { await slotRef.child(`refs/${id}`).set(rec); }
    catch (err) { await deps.bucket.file(path).delete().catch(() => {}); throw err; } // never an untracked file
    return { ok: true, house, group, ref: { id, ...rec } };
  }

  if (action === "delete") {
    const id = String((data && data.id) || "");
    if (!ID_RE.test(id)) throw new HttpsError("invalid-argument", "Which photo?");
    const rec = (await slotRef.child(`refs/${id}`).once("value")).val();
    if (!rec) return { ok: true, house, group, id, gone: true };
    // The file first (already gone counts as done), then the record — a failed delete keeps the record, so a retry
    // tries again. A plate already made from it keeps its own copy (concretePlates stores source-<ts>.jpg).
    if (rec.path && REF_PATH_RE.test(rec.path)) {
      await deps.bucket.file(rec.path).delete().catch((err) => { if (Number(err && err.code) !== 404) throw new HttpsError("unavailable", "The photo could not be deleted — tap Delete again."); });
    }
    await slotRef.child(`refs/${id}`).remove();
    return { ok: true, house, group, id };
  }
  throw new HttpsError("invalid-argument", "action is get, add, delete or note.");
}

const houseStylesFn = onCall(
  { region: "europe-west1", memory: "1GiB", timeoutSeconds: 120, maxInstances: 2 },
  async (request) => {
    assertOwner(request);
    const BUCKET = require("../newArrivals/studio.js").engine.BUCKET;
    return houseStyles(admin.database(), request.data || {}, request.auth.uid, { bucket: admin.storage().bucket(BUCKET) });
  },
);

module.exports = { houseStyles: houseStylesFn, HOUSES, GROUPS, REF_PATH_RE, _internals: { houseStyles, viewOf, assertOwner, slotOf } };
