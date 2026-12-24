"use strict";
// ─── productThumbReady + productSaveIssues (S25-FASTSAVE, 5 Dec 2026) ────────
// See ./core.cjs for what each one decides. Deploy BY NAME, never a bare
// functions deploy:
//   firebase deploy --only functions:productThumbReady,functions:productSaveIssues
const { onValueWritten } = require("firebase-functions/v2/database");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const core = require("./core.cjs");
const { isSuperAdminToken } = require("../lib/super-admins.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

// The 300px WebP thumbnail, made in the cloud when the product has none.
async function ensureThumb({ bucket, sharp, newToken = () => require("node:crypto").randomUUID() }, pid, photoUrl) {
  const plan = core.thumbPlan(pid, photoUrl);
  if (!plan.make) return { made: false, why: plan.why };
  const target = bucket.file(plan.target);
  const [exists] = await target.exists();
  if (exists) return { made: false, why: "already has a thumbnail" };
  const [buf] = await bucket.file(plan.source).download();
  // failOn none: a slightly truncated phone JPEG still gives a thumbnail (as meta-ready.cjs).
  const webp = await sharp(buf, { failOn: "none" }).rotate().resize({ width: core.THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: core.THUMB_QUALITY }).toBuffer();
  try {
    // ONLY IF STILL ABSENT (generation 0), atomically: the phone may write its
    // own meanwhile, and its write always wins (Sonnet review, #1109).
    await target.save(webp, {
      resumable: false,
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: {
        contentType: "image/webp", cacheControl: core.THUMB_CACHE_CONTROL,
        // A download token, as the phone's uploadBytes gives its thumbnail, so
        // a client getDownloadURL on this path works the same.
        metadata: { kind: "thumb", by: "productThumbReady", firebaseStorageDownloadTokens: newToken() },
      },
    });
  } catch (e) {
    if (Number(e && (e.code || e.status)) === 412) return { made: false, why: "the phone wrote one meanwhile" };
    throw e;
  }
  return { made: true, bytes: webp.length };
}

const productThumbReady = onValueWritten(
  // maxInstances: a bulk photoUrl rewrite (a studio promotion run) must not fan out.
  { ref: "/products/{pid}/photoUrl", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "512MiB", timeoutSeconds: 60, concurrency: 4, maxInstances: 10, retry: false },
  async (event) => {
    const url = event.data.after.val();
    if (url == null) return;
    try {
      const out = await ensureThumb({ bucket: admin.storage().bucket(core.BUCKET), sharp: require("sharp") }, event.params.pid, url);
      if (out.made) console.log(`productThumbReady ${event.params.pid}: made (${out.bytes} bytes)`);
    } catch (e) {
      console.error(`productThumbReady ${event.params.pid}: ${String(e && e.message || e)}`);
    }
  },
);

// Who may see the list: exactly who may open the Add Product screen.
async function assertProductAdmin(request, db) {
  const auth = request.auth;
  const provider = auth && auth.token && auth.token.firebase && auth.token.firebase.sign_in_provider;
  if (!auth || !auth.uid || provider === "anonymous") throw new HttpsError("unauthenticated", "Sign in first.");
  if (isSuperAdminToken(auth.token)) return;
  const perms = (await db.ref(`users/${auth.uid}/permissions`).once("value")).val();
  if (!Array.isArray(perms) || !perms.includes("product_admin")) throw new HttpsError("permission-denied", "You don't have permission to add products.");
}

async function handleSaveIssues(request, { db, now }) {
  await assertProductAdmin(request, db);
  const t = now();
  // Keyed range, never the whole node: product ids are "p" + creation ms.
  const snap = await db.ref("products").orderByKey().startAt(`p${t - core.LOOKBACK_MS}`).endAt(`p${t}`).once("value");
  return { issues: core.findSaveIssues(snap.val() || {}, t), at: t };
}

const productSaveIssues = onCall(
  { region: "europe-west1", memory: "256MiB", timeoutSeconds: 30, maxInstances: 5 },
  (request) => handleSaveIssues(request, { db: admin.database(), now: () => Date.now() }),
);

module.exports = { productThumbReady, productSaveIssues, _ensureThumb: ensureThumb, _handleSaveIssues: handleSaveIssues };
