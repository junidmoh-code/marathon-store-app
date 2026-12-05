#!/usr/bin/env node
// Puts every product's WEBSITE photo list back as it was before website.mjs (newest rollback file first).
//   node scripts/photoMain/website-rollback.mjs --apply [--pids=a,b]
// Sets /config/photoMain/websiteOff=true first so the website step cannot redo it. A product is restored only
// while its list is still the one we wrote (a later human edit is never undone). Writes /shopify_publish/{pid}
// through the app's own mediaMutator; the reconciler then pushes the old order to Shopify.
import { readFileSync, readdirSync, writeFileSync, unlinkSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { adminRequire } from "../adminRequire.mjs";
import { mediaPushSig, resolveMediaList, storedMediaKey } from "../../src/components/shopify/publishShared.js";
import { mediaMutator } from "../../src/components/shopify/publishMutators.js";
const require = adminRequire(import.meta.url);
const admin = require("firebase-admin");
const APPLY = process.argv.includes("--apply");
const ONLY = (process.argv.find((a) => a.startsWith("--pids=")) || "").split("=")[1];
const only = ONLY ? new Set(ONLY.split(",")) : null;
const RB = join(homedir(), "brain/workers/S12-PHOTO/rollback");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const files = readdirSync(RB).filter((f) => /^website-(studio-only-)?2\d/.test(f)).sort((a, b) => a.replace(/^website-(studio-only-)?/, "").localeCompare(b.replace(/^website-(studio-only-)?/, ""))).reverse();
if (APPLY) { try { writeFileSync(join(RB, ".website-lock"), String(process.pid), { flag: "wx" }); } catch { console.log("a website run is active - wait for it to finish, then rerun"); process.exit(1); } process.on("exit", () => { try { unlinkSync(join(RB, ".website-lock")); } catch {} }); }
if (APPLY) await db.ref("config/photoMain/websiteOff").set(true);
const offset = (await db.ref(".info/serverTimeOffset").once("value")).val() || 0;
const done = new Set(); let ok = 0, skipped = 0;
for (const f of files) for (const e of JSON.parse(readFileSync(join(RB, f), "utf8"))) {
  if (only && !only.has(e.pid)) continue;   // newest file first; each step only applies while the list is still the one that file wrote
  if (!APPLY) { console.log("would restore", e.pid, f); continue; }
  let why = null;
  const res = await db.ref(`shopify_publish/${e.pid}`).transaction((cur) => {
    if (cur === null) return null;
    if (mediaPushSig(resolveMediaList(cur, null).items) !== e.setSig) { why = "list changed since"; return undefined; }
    const out = mediaMutator(cur, { media: e.priorMedia, basisKey: storedMediaKey(cur) }, { now: Date.now() + offset, uid: "script:s12-photo-website-rollback" });
    if (out.refusal) { why = out.refusal; return undefined; }
    return out.next;
  }, undefined, false);
  if (res.committed && !res.snapshot.exists()) { skipped++; console.log("skip", e.pid, "node gone"); continue; }
  if (res.committed) { ok++; console.log("restored", e.pid); } else { skipped++; console.log("skip", e.pid, why); }
}
console.log(APPLY ? `restored ${ok}, skipped ${skipped}; rule switched off (delete /config/photoMain/websiteOff to re-enable)` : "dry run");
process.exit(0);
