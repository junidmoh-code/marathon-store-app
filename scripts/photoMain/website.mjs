#!/usr/bin/env node
// Website lead photo = the studio photo, old photo second. Census (default) is read-only.
//   node scripts/photoMain/website.mjs [--pids=a,b] [--limit=N]            census, nothing written
//   node scripts/photoMain/website.mjs --apply [--pids=a,b] [--limit=N]    write the lists (rollback file first)
// Same products as the app rule: the app main IS a generated studio photo, never the keepOriginal list.
// Writes ONLY /shopify_publish/{pid} (media, photos, updatedAt/By - exactly what the app's own mediaMutator writes),
// through a transaction on that one product's node. The reconciler's live media phase does the Shopify side.
import { readFileSync, writeFileSync, mkdirSync, unlinkSync } from "fs";
import { homedir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "../adminRequire.mjs";
import { isGeneratedStudioPath, pidOfPath, primaryIsGenerated, planWebsite, mediaPushSig, photoUrlsOf } from "./lib.mjs";
import { mediaMutator } from "../../src/components/shopify/publishMutators.js";
import { storedMediaKey } from "../../src/components/shopify/publishShared.js";
const require = adminRequire(import.meta.url);
const admin = require("firebase-admin");
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").split("=")[1];
const APPLY = process.argv.includes("--apply");
const LIMIT = Number(arg("limit")) || Infinity;
const ONLY = arg("pids") ? new Set(arg("pids").split(",")) : null;
const BY = "script:s12-photo-website";
const RB_DIR = join(homedir(), "brain/workers/S12-PHOTO/rollback");
admin.initializeApp({ credential: admin.credential.applicationDefault(), storageBucket: "marathon-club.firebasestorage.app",
  databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(), bucket = admin.storage().bucket();
const dec = JSON.parse(readFileSync(join(here, "decisions.json"), "utf8"));
const keep = new Set(Object.keys(dec.keepOriginal));
const kid = (path) => db.ref(path).once("value").then((s) => s.val());

// 1. products with a generated studio photo
const pids = new Set(); let tok;
do {
  const [files, nq] = await bucket.getFiles({ prefix: "products/", autoPaginate: false, maxResults: 5000, pageToken: tok });
  for (const f of files) if (isGeneratedStudioPath(f.name)) pids.add(pidOfPath(f.name));
  tok = nq && nq.pageToken;
} while (tok);

const tally = {}, rows = [];
const list = [...pids].filter((pid) => !keep.has(pid) && (!ONLY || ONLY.has(pid)));
async function one(pid) {
  const [name, photoUrl, photo] = await Promise.all(["name", "photoUrl", "photo"].map((k) => kid(`products/${pid}/${k}`)));
  const product = { name, photoUrl, photo };
  if (!name || !primaryIsGenerated(product)) { tally.appMainNotStudio = (tally.appMainNotStudio || 0) + 1; return; }
  const ks = ["state", "liveState", "desiredState", "media", "photos", "mediaSyncedSig", "updatedAt", "relistKeep"];
  const vs = await Promise.all(ks.map((k) => kid(`shopify_publish/${pid}/${k}`)));
  const node = Object.fromEntries(ks.map((k, i) => [k, vs[i]]));
  const exists = vs.some((v) => v != null);
  const live = node.state === "live" && node.liveState === "on" && node.desiredState === "on";
  const [orig, gal] = await Promise.all([kid(`products/${pid}/photoUrlOriginal`), kid(`products/${pid}/gallery`)]);
  const oldUrls = [orig, ...(Array.isArray(gal) ? gal : gal ? Object.values(gal) : [])].filter((u, i, a) => typeof u === "string" && a.indexOf(u) === i);
  const plan = planWebsite(exists ? node : null, photoUrl, { oldUrls, live: false });
  const cat = plan.action + (["reorder", "insert", "create", "no-list"].includes(plan.action) ? (live ? ":live" : ":notLive") : "");
  tally[cat] = (tally[cat] || 0) + 1;
  if (plan.action === "already-first" && plan.multi) { const k = live ? "multiPhoto:live" : "multiPhoto:notLive"; tally[k] = (tally[k] || 0) + 1; }
  rows.push({ pid, photoUrl, node, plan, live, cat, oldUrls });
}
let idx = 0;
await Promise.all(Array.from({ length: 10 }, async () => { while (idx < list.length && rows.length < LIMIT) await one(list[idx++]); }));
console.log(APPLY ? "APPLY" : "CENSUS", JSON.stringify(tally));
mkdirSync(RB_DIR, { recursive: true });
const multi = rows.filter((r) => r.plan.action === "already-first" && r.plan.multi && r.live).map((r) => r.pid);
if (multi.length) writeFileSync(join(RB_DIR, "website-multiphoto-live.json"), JSON.stringify(multi));
if (!APPLY) { writeFileSync(join(RB_DIR, "website-census.json"), JSON.stringify(rows.map(({ pid, cat, live }) => ({ pid, cat, live })))); process.exit(0); }

// ── APPLY ────────────────────────────────────────────────────────────────
const LOCK = join(RB_DIR, ".website-lock");
try { writeFileSync(LOCK, String(process.pid), { flag: "wx" }); } catch { console.log("another website run is active - exiting"); process.exit(0); }
process.on("exit", () => { try { unlinkSync(LOCK); } catch {} });
if ((await kid("config/photoMain/websiteOff")) === true) { console.log("website step is OFF (/config/photoMain/websiteOff) - nothing done"); process.exit(0); }
const offset = (await kid(".info/serverTimeOffset")) || 0;
const todo = rows.filter((r) => ["reorder", "insert"].includes(r.plan.action) && !(Number(r.node.relistKeep) > 0));
// ROLLBACK FIRST: each product's current website photo order, before the first write.
const file = join(RB_DIR, `website-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(file, JSON.stringify(todo.map((r) => ({ pid: r.pid, studioUrl: r.photoUrl, live: r.live,
  priorMedia: r.plan.before, hadMedia: r.node.media != null, priorPhotos: r.node.photos ?? null,
  priorSig: mediaPushSig(r.plan.before), setSig: mediaPushSig(r.plan.items) })), null, 1));
console.log("rollback file:", file);
let ok = 0;
for (const r of todo) {
  if ((await kid("config/photoMain/websiteOff")) === true) { console.log("switched off meanwhile - stopping"); break; }
  let why = null;
  const res = await db.ref(`shopify_publish/${r.pid}`).transaction((cur) => {
    if (cur === null) return null;                              // first call is the local guess: let the server hand over the real node
    if (cur.relistKeep) { why = "relist pending"; return undefined; }
    const again = planWebsite(cur, r.photoUrl, { oldUrls: r.oldUrls, live: r.live });   // plan again on the node as it is NOW
    if (!["reorder", "insert"].includes(again.action)) { why = again.action; return undefined; }
    const out = mediaMutator(cur, { media: again.items, basisKey: storedMediaKey(cur) }, { now: Date.now() + offset, uid: BY });
    if (out.refusal) { why = out.refusal; return undefined; }
    return out.next;
  }, undefined, false);
  if (res.committed && !res.snapshot.exists()) { console.log(`skip ${r.pid}: node gone`); continue; }
  if (res.committed) { ok++; console.log(`ok ${r.pid} ${r.cat}`); } else console.log(`skip ${r.pid}: ${why}`);
}
console.log(`website lists written ${ok}/${todo.length}`);
process.exit(0);
