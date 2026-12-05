#!/usr/bin/env node
// Junid 5 Dec 14:54: the WEBSITE listing shows the studio photo only. Takes the old photo(s) off the website LIST of the
// products this job touched today (nothing in Storage is deleted; the app, POS, Jamie and catalogue keep their photos).
//   node scripts/photoMain/website-studio-only.mjs [--pids=a,b]          dry run (lists what would change)
//   node scripts/photoMain/website-studio-only.mjs --apply [--pids=a,b]  rollback file first, then write
// Default set = every product in rollback/website-2*.json. Rollback: website-rollback.mjs --apply (reads the file this writes).
import { readFileSync, readdirSync, writeFileSync, unlinkSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { adminRequire } from "../adminRequire.mjs";
import { mediaPushSig, resolveMediaList, storedMediaKey, lazyPhotoItem } from "../../src/components/shopify/publishShared.js";
import { mediaMutator } from "../../src/components/shopify/publishMutators.js";
const require = adminRequire(import.meta.url);
const admin = require("firebase-admin");
const APPLY = process.argv.includes("--apply");
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").split("=")[1];
const RB = join(homedir(), "brain/workers/S12-PHOTO/rollback");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const studio = {};   // pid -> studio url (from the app's own photoUrl)
let pids = arg("pids") ? arg("pids").split(",") : [...new Set(readdirSync(RB).filter((f) => /^website-2/.test(f)).flatMap((f) => JSON.parse(readFileSync(join(RB, f), "utf8")).map((e) => e.pid)))];
const rows = [];
for (const pid of pids) {
  const photoUrl = (await db.ref(`products/${pid}/photoUrl`).once("value")).val();
  const [media, photos, state, liveState, desiredState, relistKeep] = await Promise.all(["media", "photos", "state", "liveState", "desiredState", "relistKeep"].map((k) => db.ref(`shopify_publish/${pid}/${k}`).once("value").then((s) => s.val())));
  if (media == null && photos == null) {
    // LIVE product with no list of its own (old fashion): --create gives it a list holding ONLY the studio photo. The
    // reconciler adds it, waits until it is READY on Shopify, and only then removes what it proves it attached before.
    if (!process.argv.includes("--create") || !(state === "live" && liveState === "on" && desiredState === "on") || !photoUrl) { console.log("skip", pid, "no own list"); continue; }
    const orig = (await db.ref(`products/${pid}/photoUrlOriginal`).once("value")).val();
    if (!orig) { console.log("skip", pid, "no recorded original photo to roll back to"); continue; }
    const st0 = lazyPhotoItem(photoUrl, "app");
    rows.push({ pid, studioUrl: photoUrl, live: true, priorMedia: [lazyPhotoItem(orig, "record")], hadMedia: false, priorPhotos: null, setSig: mediaPushSig([st0]), priorSig: null, st: st0, create: true });
    continue;
  }
  const items = resolveMediaList({ media, photos }, null).items;
  const st = items.find((m) => m.type === "photo" && m.url === photoUrl);
  if (!st) { console.log("skip", pid, "studio photo not in the list - keeping current photos"); continue; }
  if (items.length === 1) { console.log("ok-already", pid); continue; }
  if (Number(relistKeep) > 0) { console.log("skip", pid, "relist pending"); continue; }
  rows.push({ pid, studioUrl: photoUrl, live: state === "live" && liveState === "on" && desiredState === "on", priorMedia: items, hadMedia: media != null, priorPhotos: photos ?? null,
    setSig: mediaPushSig([st]), priorSig: mediaPushSig(items), st });
}
console.log(APPLY ? "APPLY" : "DRY RUN", "products to change:", rows.length, "live:", rows.filter((r) => r.live).length);
if (!APPLY || !rows.length) process.exit(0);
const LOCK = join(RB, ".website-lock");
try { writeFileSync(LOCK, String(process.pid), { flag: "wx" }); } catch { console.log("another website run is active"); process.exit(0); }
process.on("exit", () => { try { unlinkSync(LOCK); } catch {} });
const file = join(RB, `website-studio-only-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(file, JSON.stringify(rows.map(({ st, ...r }) => r), null, 1));      // ROLLBACK FIRST: the full list before the change
console.log("rollback file:", file);
const offset = (await db.ref(".info/serverTimeOffset").once("value")).val() || 0;
let ok = 0;
for (const r of rows) {
  let why = null;
  const res = await db.ref(`shopify_publish/${r.pid}`).transaction((cur) => {
    if (cur === null) return null;
    if (cur.relistKeep) { why = "relist pending"; return undefined; }
    const items = r.create ? [] : resolveMediaList(cur, null).items;
    if (r.create && (cur.media != null || cur.photos != null)) { why = "a list appeared meanwhile"; return undefined; }
    const st = r.create ? r.st : items.find((m) => m.type === "photo" && m.url === r.studioUrl);
    if (!st) { why = "studio photo no longer in the list"; return undefined; }
    const out = mediaMutator(cur, { media: [st], basisKey: storedMediaKey(cur) }, { now: Date.now() + offset, uid: "script:s12-photo-studio-only" });
    if (out.refusal) { why = out.refusal; return undefined; }
    return out.next;
  }, undefined, false);
  if (res.committed && res.snapshot.exists()) { ok++; console.log("ok", r.pid); } else console.log("skip", r.pid, why || "node gone");
}
console.log(`studio-only written ${ok}/${rows.length}`);
process.exit(0);
