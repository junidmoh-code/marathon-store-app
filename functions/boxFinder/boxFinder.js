// ─── FIND BOX — the boxFind callable (Junid, 5 Dec 2026; S38-BOXFIX 6 Dec 2026) ────────────────────────────────
// Junid, or staff holding the Shopify Publishing grant (New Arrivals / AI Studio) or Product Admin (Add Product). Never calls a model or
// a paid service: it reads and writes box_finder/ and box_library/; the Mac mini box finder (tools/boxfinder) does
// the web search with our connected web scraper and draws generated boxes. See core.cjs and library.cjs.
// Upload box: the photo is checked (a real image), re-encoded here and stored under box_library/{brand}/.
// Deploy BY NAME: firebase deploy --only functions:boxFind
"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const crypto = require("node:crypto");
const core = require("./core.cjs");
const imageGuard = require("../lib/image-guard.cjs");
const { isSuperAdminToken } = require("../lib/super-admins.cjs");

const BUCKET = "marathon-club.firebasestorage.app";

async function assertAccess(request) {
  if (isSuperAdminToken(request.auth && request.auth.token)) return;
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError("permission-denied", "Sign in required.");
  let granted = false;
  // Shopify Publishing (New Arrivals, AI Studio) or Product Admin (Add Product — CodeRabbit, PR #1131).
  try {
    const [pub, prod] = await Promise.all(["shopify_publish", "product_admin"].map((f) => admin.database().ref(`users/${uid}/permFlags/${f}`).once("value").then((x) => x.val())));
    granted = pub === true || prod === true;
  }
  catch { throw new HttpsError("unavailable", "Could not check permissions. Try again."); }
  if (!granted) throw new HttpsError("permission-denied", "Find box needs the Shopify Publishing or Product Admin permission.");
}

/** Upload box: check, re-encode (≤1600 px JPEG + a 240 px thumbnail), store with a download token. */
async function storeUpload(buf, key) {
  const sharp = require("sharp");
  await imageGuard.assertRealImage(buf, { sharp });
  const lim = { limitInputPixels: imageGuard.PIXEL_LIMIT };
  const id = `u${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const full = await sharp(buf, lim).rotate().flatten({ background: "#ffffff" }).resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  const thumb = await sharp(buf, lim).rotate().flatten({ background: "#ffffff" }).resize(240, 240, { fit: "contain", background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer();
  const bucket = admin.storage().bucket(BUCKET);
  const save = async (b, dest) => {
    const token = crypto.randomUUID();
    await bucket.file(dest).save(b, { contentType: "image/jpeg", resumable: false, metadata: { cacheControl: "public, max-age=31536000", metadata: { firebaseStorageDownloadTokens: token } } });
    return `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
  };
  const path = `box_library/${key}/${id}.jpg`;
  const [url, turl] = await Promise.all([save(full, path), save(thumb, `box_library/${key}/${id}_t.jpg`)]);
  return { url, thumb: turl, path };
}

const boxFind = onCall(
  { region: "europe-west1", memory: "512MiB", timeoutSeconds: 60, maxInstances: 5, invoker: "public" },
  async (request) => {
    await assertAccess(request);
    try { return await core.boxFind(admin.database(), request.data || {}, request.auth.uid, { storeUpload }); }
    catch (e) {
      if (e && e.plain) throw new HttpsError(e.code || "failed-precondition", e.message);
      console.error(`boxFind: ${e && e.message}`);
      throw new HttpsError("internal", "Find box could not be read — tap again.");
    }
  },
);

module.exports = { boxFind };
