#!/usr/bin/env node
// ─── REVERT a photo-main backfill run (S33-PHOTOMAIN) ──────────────────────────
// Reads /photo_main_backfill/{runId}/before/{pid} (keyed, one run) and puts each product's photo fields back —
// ONLY where photoUrl is still the photo the run set (a later approval or re-shoot is left alone).
// The history entry the run added is removed and the thumbnail is rebuilt from the restored photo.
//   node scripts/photoMainApproved/revert.mjs --run=r123            dry run
//   node scripts/photoMainApproved/revert.mjs --run=r123 --apply [--pids=a,b]
import { createRequire } from "module";
import { adminRequire } from "../adminRequire.mjs";
const core = createRequire(import.meta.url)("../../functions/primaryPhoto/approvedMain.cjs");
const require = adminRequire(new URL("../here.mjs", import.meta.url).href); // resolves ../functions from scripts/
const admin = require("firebase-admin");
const sharp = require("sharp");
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").split("=").slice(1).join("=");
const RUN = arg("run"), APPLY = process.argv.includes("--apply");
const ONLY = arg("pids") ? new Set(arg("pids").split(",")) : null;
if (!/^r\d+$/.test(RUN)) { console.error("--run=r<ms> is required"); process.exit(2); }
const BUCKET = "marathon-club.firebasestorage.app";
admin.initializeApp({ credential: admin.credential.applicationDefault(), storageBucket: BUCKET,
  databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(), bucket = admin.storage().bucket();
const before = (await db.ref(`photo_main_backfill/${RUN}/before`).once("value")).val() || {};
let ok = 0, skipped = 0;
for (const [pid, b] of Object.entries(before)) {
  if (ONLY && !ONLY.has(pid)) continue;
  const cur = (await db.ref(`products/${pid}/photoUrl`).once("value")).val();
  if (cur !== b.set && cur !== b.photoUrl) { skipped++; console.log(`skip ${pid}: main photo changed since the run`); continue; }
  const patch = {};
  for (const k of ["photoUrl", "photoSource", "gallery", "photoUrlOriginal", "studioPhotoUrl", "studioPhotoSource"]) patch[k] = b[k] ?? null;
  if (b.historyKey) patch[`photoHistory/${b.historyKey}`] = null;
  if (APPLY) {
    try {
      const p = core.pathOf(b.photoUrl);
      if (p && p.startsWith(`products/${pid}/`)) {
        const [buf] = await bucket.file(p).download();
        const webp = await sharp(buf, { failOn: "none" }).rotate().resize({ width: 300, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
        await bucket.file(`products/${pid}/thumb_300.webp`).save(webp, { resumable: false, metadata: { contentType: "image/webp", cacheControl: "public, max-age=0, must-revalidate" } });
      }
    } catch (e) { console.error(`thumb ${pid}: ${e.message}`); }
    await db.ref(`products/${pid}`).update(patch);
  }
  ok++;
}
console.log(`${APPLY ? "reverted" : "would revert"} ${ok}, skipped ${skipped}`);
process.exit(0);
