#!/usr/bin/env node
// ONE COMMAND puts every old primary photo back:
//   node scripts/photoMain/rollback.mjs --apply            (all rollback files, newest last)
//   node scripts/photoMain/rollback.mjs --apply --pids=a,b (some products)
// Only restores a product while its primary is still the one promote.mjs set.
import { readFileSync, readdirSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { adminRequire } from "../adminRequire.mjs";
import { rollbackPatch } from "./lib.mjs";
const require = adminRequire(import.meta.url);
const admin = require("firebase-admin"); const sharp = require("sharp");
const APPLY = process.argv.includes("--apply");
const ONLY = (process.argv.find((a) => a.startsWith("--pids=")) || "").split("=")[1]?.split(",");
const BUCKET = "marathon-club.firebasestorage.app";
const DIR = join(homedir(), "brain/workers/S12-PHOTO/rollback");
admin.initializeApp({ credential: admin.credential.applicationDefault(), storageBucket: BUCKET,
  databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(), bucket = admin.storage().bucket();
if (APPLY) { await db.ref("config/photoMain/off").set(true); console.log("rule switched OFF (/config/photoMain/off=true); remove it to re-enable"); }
const offset = (await db.ref(".info/serverTimeOffset").once("value")).val() || 0;
const entries = readdirSync(DIR).filter((f) => /^promote-.*\.json$/.test(f)).sort()
  .flatMap((f) => JSON.parse(readFileSync(join(DIR, f), "utf8"))).filter((e) => !ONLY || ONLY.includes(e.pid));
let ok = 0; const skipped = {};
for (const e of entries.reverse()) {
  const kids = await Promise.all(["photoUrl", "photo"].map((k) => db.ref(`products/${e.pid}/${k}`).once("value").then((s) => s.val())));
  const r = rollbackPatch(e, { photoUrl: kids[0], photo: kids[1] }, { at: Date.now() + offset });
  if (r.skip) { skipped[r.skip] = (skipped[r.skip] || 0) + 1; continue; }
  if (!APPLY) { ok++; continue; }
  try {
    const fr = await fetch(e.prevPhotoUrl); if (!fr.ok) throw new Error(`old photo HTTP ${fr.status}`); const buf = Buffer.from(await fr.arrayBuffer());
    await bucket.file(`products/${e.pid}/thumb_300.webp`).save(await sharp(buf).rotate().resize(300).webp({ quality: 80 }).toBuffer(),
      { contentType: "image/webp", metadata: { cacheControl: "public, max-age=0, must-revalidate", metadata: { thumbSource: "rollback" } } });
    await db.ref(`products/${e.pid}`).update(r.patch); ok++;
  } catch (err) { console.error(`✗ ${e.pid}: ${err.message}`); }
}
console.log(APPLY ? "restored" : "would restore", ok, "skipped", JSON.stringify(skipped));
process.exit(0);
