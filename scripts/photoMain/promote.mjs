#!/usr/bin/env node
// RETIRED 6 Dec 2026 (S36-PHOTOKEEP, Junid: the original app photo is never overwritten). lib.planProduct always
// answers "retired", so this promotes nothing; the job com.marathon.photomain is unloaded. Kept for its rollback files.
// Generated photo becomes the product's main photo. Dry run unless --apply.
//   node scripts/photoMain/promote.mjs --manual [--pids=a,b] [--limit=N] [--apply]   the reviewed list (decisions.json)
//   node scripts/photoMain/promote.mjs --auto   [--limit=N] [--apply]                  THE RULE: any new generated photo
// Every promoted product is written to a rollback file FIRST (rollback.mjs puts them all back).
// Reads only per-product children and a Storage listing; never a whole node. Never touches /shopify_*.
import { createRequire } from "module";
import { readFileSync, writeFileSync, mkdirSync, unlinkSync } from "fs";
import { homedir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "../adminRequire.mjs";
import { isGeneratedStudioPath, pidOfPath, newestGenerated, planProduct, rollbackEntry, hueAgreement, PROMOTE_SOURCE } from "./lib.mjs";
const require = adminRequire(import.meta.url);
const admin = require("firebase-admin");
const sharp = require("sharp");
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").split("=")[1];
const has = (k) => process.argv.includes(`--${k}`);
const APPLY = has("apply"), AUTO = has("auto"), MANUAL = has("manual");
const LIMIT = Number(arg("limit")) || Infinity;
const ONLY = arg("pids") ? new Set(arg("pids").split(",")) : null;
if (!AUTO && !MANUAL) { console.error("say --manual or --auto"); process.exit(2); }
const BUCKET = "marathon-club.firebasestorage.app";
const RB_DIR = join(homedir(), "brain/workers/S12-PHOTO/rollback");
const HUE_MIN = Number(process.env.PHOTO_HUE_MIN || 0.25);
admin.initializeApp({ credential: admin.credential.applicationDefault(), storageBucket: BUCKET,
  databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(), bucket = admin.storage().bucket();
const dec = JSON.parse(readFileSync(join(here, "decisions.json"), "utf8"));
const skip = { ...Object.fromEntries(Object.entries(dec.keepOriginal).map(([p, v]) => [p, v.reason])),
               ...Object.fromEntries(Object.entries(dec.leftAsIs).map(([p, v]) => [p, v.reason])) };
const keepOnly = Object.fromEntries(Object.entries(dec.keepOriginal).map(([p, v]) => [p, v.reason]));

async function urlOf(name) {
  const [md] = await bucket.file(name).getMetadata();
  const tok = String(md.metadata?.firebaseStorageDownloadTokens || "").split(",")[0];
  return `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(name)}?alt=media${tok ? `&token=${tok}` : ""}`;
}
async function hue(buf) {
  const { data } = await sharp(buf).rotate().resize(64, 64, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const h = new Array(12).fill(0); let n = 0;
  for (let i = 0; i < data.length; i += 3) {
    const R = data[i] / 255, G = data[i + 1] / 255, B = data[i + 2] / 255, mx = Math.max(R, G, B), d = mx - Math.min(R, G, B);
    if (d < 0.18 || mx < 0.2) continue;
    const H = mx === R ? ((G - B) / d + 6) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
    h[Math.floor(H * 2) % 12]++; n++;
  }
  return { h: h.map((x) => (n ? x / n : 0)), n };
}
async function fetchBuf(u) { const r = await fetch(u); if (!r.ok) throw new Error(`HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); }
// The till thumbnail is rebuilt BEFORE photoUrl moves (offline-mirror rule, #769).
async function rebuildThumb(pid, buf, srcPath) {
  const webp = await sharp(buf).rotate().resize(300).webp({ quality: 80 }).toBuffer();
  await bucket.file(`products/${pid}/thumb_300.webp`).save(webp, { contentType: "image/webp",
    metadata: { cacheControl: "public, max-age=0, must-revalidate", metadata: { thumbSource: "generated_main", thumbSourceObject: srcPath } } });
}
const colorSkipped = [];

async function candidates() {
  if (MANUAL) return Object.entries(dec.promote).map(([pid, v]) => ({ pid, name: v.gen, created: null })).filter((c) => !ONLY || ONLY.has(c.pid));
  const by = {}; let tok;
  do {
    const [files, nq] = await bucket.getFiles({ prefix: "products/", autoPaginate: false, maxResults: 5000, pageToken: tok });
    for (const f of files) if (isGeneratedStudioPath(f.name)) (by[pidOfPath(f.name)] ||= []).push({ name: f.name, created: f.metadata.timeCreated });
    tok = nq && nq.pageToken;
  } while (tok);
  return Object.entries(by).filter(([pid]) => !skip[pid] && (!ONLY || ONLY.has(pid))).map(([pid, o]) => ({ pid, name: newestGenerated(o).name, created: newestGenerated(o).created }));
}

const offset = (await db.ref(".info/serverTimeOffset").once("value")).val() || 0;
// The rule is OFF while a rollback is in force (rollback.mjs sets this; remove /config/photoMain/off to re-enable).
if (AUTO && (await db.ref("config/photoMain/off").once("value")).val() === true) { console.log("rule is OFF (/config/photoMain/off) - nothing done"); process.exit(0); }
const LOCK = join(RB_DIR, ".lock");
mkdirSync(RB_DIR, { recursive: true });
if (APPLY) { try { writeFileSync(LOCK, String(process.pid), { flag: "wx" }); } catch { console.log("another promote run is active - exiting"); process.exit(0); } process.on("exit", () => { try { unlinkSync(LOCK); } catch {} }); }
const cands = await candidates();
const readProduct = async (pid) => {
  const kids = await Promise.all(["name", "styleCodeNormalised", "photoUrl", "photo", "photoUrlOriginal", "photoSource", "photoUpdatedAt", "photoHistory"].map((k) => db.ref(`products/${pid}/${k}`).once("value").then((s) => s.val())));
  return { name: kids[0], styleCodeNormalised: kids[1], photoUrl: kids[2], photo: kids[3], photoUrlOriginal: kids[4], photoSource: kids[5], photoUpdatedAt: kids[6], photoHistory: kids[7] };
};
const tally = {}, entries = [];
let done = 0;
for (const c of cands) {
  if (entries.length >= LIMIT) break;
  const pid = c.pid;
  try {
    const product = await readProduct(pid);
    let created = c.created;
    if (!created) created = (await bucket.file(c.name).getMetadata())[0].timeCreated;
    const at = Date.now() + offset;
    let genUrl = null;
    const plan = planProduct({ pid, product, genPath: c.name, created, keep: keepOnly, at, genUrl: () => genUrl });
    if (plan.action === "promote") { genUrl = await urlOf(c.name); plan.patch.photoUrl = genUrl; plan.url = genUrl; if (plan.patch[`photoHistory/${at}`]) plan.patch[`photoHistory/${at}`].replacedWith = genUrl; }
    tally[plan.action] = (tally[plan.action] || 0) + 1;
    if (plan.action !== "promote") continue;
    const genBuf = await fetchBuf(genUrl);
    if (AUTO && product.photoUrl) {            // colour guard - automatic judgement only; the reviewed list was judged by eye
      try {
        const [a, g] = [await hue(await fetchBuf(product.photoUrl)), await hue(genBuf)];
        const ag = hueAgreement(a.h, g.h);
        // Coarse by nature (hue does not separate my eye-judged pairs): it only holds a clear colour change on two coloured products.
        if (a.n >= 300 && g.n >= 300 && ag < HUE_MIN) { colorSkipped.push({ pid, agreement: +ag.toFixed(2) }); tally.heldColour = (tally.heldColour || 0) + 1; continue; }
      } catch { /* original unreadable: promote */ }
    }
    entries.push({ ...rollbackEntry({ pid, product, genUrl, at }), plan, genBuf, name: c.name });
  } catch (e) { tally.error = (tally.error || 0) + 1; console.error(`x ${pid}: ${e.message}`); }
}
console.log(APPLY ? "APPLY" : "DRY RUN", JSON.stringify(tally), `to promote: ${entries.length}`);
if (colorSkipped.length) console.log("held for colour mismatch (kept original):", JSON.stringify(colorSkipped));
if (APPLY && entries.length) {
  const file = join(RB_DIR, `promote-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  // ROLLBACK FIRST: written before the first product changes.
  writeFileSync(file, JSON.stringify(entries.map(({ plan, genBuf, name, ...e }) => e), null, 1));
  console.log("rollback file:", file);
  for (const e of entries) {
    try {
      const again = await readProduct(e.pid);                    // re-read right before writing: a staff change in between wins
      if ((again.photoUrl ?? null) !== (e.prevPhotoUrl ?? null)) { console.log(`skip ${e.pid}: photo changed meanwhile`); continue; }
      await rebuildThumb(e.pid, e.genBuf, e.name);
      try { await db.ref(`products/${e.pid}`).update(e.plan.patch); }   // child keys only: never set(); styleCodeNormalised untouched
      catch (err) { // put the old thumbnail back, then fail
        if (e.prevPhotoUrl) { try { await rebuildThumb(e.pid, await fetchBuf(e.prevPhotoUrl), "restore"); } catch {} }
        throw err;
      }
      done++;
    } catch (err) { console.error(`x write ${e.pid}: ${err.message}`); }
  }
  console.log(`promoted ${done}/${entries.length}; source=${PROMOTE_SOURCE}`);
}
process.exit(0);
