#!/usr/bin/env node
// ─── BACKFILL: every past APPROVED generated photo becomes the app's main photo (S33-PHOTOMAIN, 8 Dec 2026) ──
// The live rule is functions/primaryPhoto/approvedMain.js (bfApprovedPhotoMain). This applies the same
// patch (approvedMainPatch, one shared core) to every product approved before it went live.
//
// WHAT COUNTS AS AN APPROVAL (the newest one per product wins):
//   bf_campaign_2026/picks/{pid}       state "approved", shown = a generated photo (BF card, New Arrivals mirrored in)
//   new_arrivals/items/{pid}           status approved|chaining|done → generations/{currentGen}/url at approvedAt
//   products/{pid}/studioPhotoSource   from "shopify_publish" (Shopify Publisher / AI Studio approvals)
// Candidates come from ONE Storage listing (products with a generated object of their own); every read after
// that is keyed per product. No whole-node reads. App photo only: nothing is posted, published or queued.
//
// SAFETY: the before-state of every product is written to /photo_main_backfill/{runId}/before/{pid} BEFORE
// its patch (and to ~/brain/workers/S33-PHOTOMAIN/), so revert.mjs can put it back.
//   node scripts/photoMainApproved/backfill.mjs                  census only (writes nothing)
//   node scripts/photoMainApproved/backfill.mjs --apply [--limit=N] [--pids=a,b]
import { writeFileSync, mkdirSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { createRequire } from "module";
import { adminRequire } from "../adminRequire.mjs";
const core = createRequire(import.meta.url)("../../functions/primaryPhoto/approvedMain.cjs");
const require = adminRequire(new URL("../here.mjs", import.meta.url).href); // resolves ../functions from scripts/
const admin = require("firebase-admin");
const sharp = require("sharp");

const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").split("=").slice(1).join("=");
const APPLY = process.argv.includes("--apply");
const LIMIT = Number(arg("limit")) || Infinity;
const ONLY = arg("pids") ? new Set(arg("pids").split(",")) : null;
const BUCKET = "marathon-club.firebasestorage.app";
const OUT = join(homedir(), "brain/workers/S33-PHOTOMAIN");
mkdirSync(OUT, { recursive: true });
admin.initializeApp({ credential: admin.credential.applicationDefault(), storageBucket: BUCKET,
  databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(), bucket = admin.storage().bucket();
const kid = (p) => db.ref(p).once("value").then((s) => s.val());
const offset = (await kid(".info/serverTimeOffset")) || 0;
const serverNow = () => Date.now() + offset;
const runId = `r${serverNow()}`;
const BEFORE_FIELDS = ["photoUrl", "photoSource", "gallery", "photoUrlOriginal", "studioPhotoUrl", "studioPhotoSource"];
const NA_DONE = ["approved", "chaining", "done"];
// Concrete plates/cut-outs are Concrete's house style, not a Marathon approval.
const eligible = (pid, u) => core.isOwnGenerated(pid, u) && !/\/(concrete\/|cutout-)/.test(core.pathOf(u) || "");

/** Every approval of a generated photo for one product, newest first. Keyed reads only. */
async function approvalsOf(pid, product) {
  const out = [];
  const pick = await kid(`bf_campaign_2026/picks/${pid}`);
  // Taken back on the card (rejected / back to review): no older approval counts either.
  if (pick && pick.state && pick.state !== "approved") return [];
  if (pick && pick.state === "approved" && eligible(pid, pick.shown)) out.push({ url: pick.shown, at: Number(pick.at) || 0, src: "bf" });
  const [st, approvedAt, cg] = await Promise.all(["status", "approvedAt", "currentGen"].map((k) => kid(`new_arrivals/items/${pid}/${k}`)));
  if (NA_DONE.includes(st) && cg && /^[A-Za-z0-9_-]{1,80}$/.test(cg)) {
    const u = await kid(`new_arrivals/items/${pid}/generations/${cg}/url`);
    if (eligible(pid, u)) out.push({ url: u, at: Number(approvedAt) || 0, src: "na" });
  }
  const ss = product.studioPhotoSource;
  if (ss && ss.from === "shopify_publish" && eligible(pid, product.studioPhotoUrl)) out.push({ url: product.studioPhotoUrl, at: Number(ss.at) || 0, src: "publisher" });
  return out.sort((a, b) => b.at - a.at);
}

async function rebuildThumb(pid, url) {
  const [buf] = await bucket.file(core.pathOf(url)).download(); // throws when the approved photo is gone
  const webp = await sharp(buf, { failOn: "none" }).rotate().resize({ width: 300, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  await bucket.file(`products/${pid}/thumb_300.webp`).save(webp, { resumable: false,
    metadata: { contentType: "image/webp", cacheControl: "public, max-age=0, must-revalidate", metadata: { kind: "thumb", by: "s33-photo-main-backfill" } } });
}

// ONE Storage listing: the products that have a generated photo of their own.
const pids = new Set(); let tok;
do {
  const [files, nq] = await bucket.getFiles({ prefix: "products/", autoPaginate: false, maxResults: 5000, pageToken: tok });
  for (const f of files) { const pid = /^products\/([A-Za-z0-9_-]+)\//.exec(f.name)?.[1]; if (pid && !pid.startsWith("_") && core.AI_PATH_RE.test(f.name)) pids.add(pid); }
  tok = nq && nq.pageToken;
} while (tok);
const list = [...pids].filter((p) => !ONLY || ONLY.has(p)).sort();
console.log(`${list.length} products with a generated photo of their own`);

const tally = {}, todo = [], failed = [];
const bump = (k) => { tally[k] = (tally[k] || 0) + 1; };
let i = 0;
await Promise.all(Array.from({ length: 10 }, async () => {
  while (i < list.length) {
    const pid = list[i++];
    try {
      const fields = [...core.FIELDS, "studioPhotoSource", "photoSource", "photoUpdatedAt"];
      const v = await Promise.all(fields.map((k) => kid(`products/${pid}/${k}`)));
      const product = Object.fromEntries(fields.map((k, j) => [k, v[j]]));
      if (!product.name && !product.photoUrl) { bump("no-product"); continue; }
      if (product.mergedInto || product.deleted) { bump("merged-or-deleted"); continue; }
      const apps = await approvalsOf(pid, product);
      if (!apps.length) { bump("never-approved"); continue; }
      const a = apps[0];
      bump(`approved-via:${a.src}`);
      // Staff re-shot the product AFTER the approval (or the approval has no time to compare): their photo stays main.
      if (Number(product.photoUpdatedAt) > a.at && product.photoUrl !== a.url) { bump("re-shot-since"); continue; }
      if (core.isAiPhotoUrl(product.photoUrl) && !product.photoUrlOriginal) product.photoHistory = await kid(`products/${pid}/photoHistory`);
      const patch = core.approvedMainPatch(pid, product, a.url, { at: serverNow(), by: "script:s33-photo-main-backfill" });
      if (!patch) { bump("already-main"); continue; }
      bump("to-set");
      todo.push({ pid, name: product.name || null, url: a.url, src: a.src, approvedAt: a.at, product, patch });
    } catch (e) { bump("error"); failed.push({ pid, error: e.message }); }
  }
}));
console.log(APPLY ? "APPLY" : "CENSUS", JSON.stringify(tally));
writeFileSync(join(OUT, `census-${runId}.json`), JSON.stringify({ tally, todo: todo.map(({ pid, name, url, src, approvedAt }) => ({ pid, name, url, src, approvedAt })), failed }, null, 1));
if (!APPLY) process.exit(0);

let done = 0;
const batch = todo.slice(0, LIMIT);
await db.ref(`photo_main_backfill/${runId}/meta`).set({ startedAt: serverNow(), count: batch.length, by: "script:s33-photo-main-backfill" });
for (let b = 0; b < batch.length; b += 25) {
  const chunk = batch.slice(b, b + 25);
  // BEFORE-STATE FIRST, the whole batch in one write, then the product patches.
  const before = {};
  for (const t of chunk) before[`before/${t.pid}`] = { ...Object.fromEntries(BEFORE_FIELDS.map((k) => [k, t.product[k] ?? null])), set: t.url, historyKey: t.patch.photoSource ? t.patch.photoSource.at : null, src: t.src, name: t.name };
  await db.ref(`photo_main_backfill/${runId}`).update(before);
  for (const t of chunk) {
    try {
      if ("photoUrl" in t.patch) await rebuildThumb(t.pid, t.url);
      await db.ref(`products/${t.pid}`).update(t.patch);
      done++;
    } catch (e) { failed.push({ pid: t.pid, error: e.message }); console.error(`x ${t.pid}: ${e.message}`); }
  }
  console.log(`batch ${b / 25 + 1}: ${done} set`);
}
await db.ref(`photo_main_backfill/${runId}/meta`).update({ doneAt: serverNow(), done, failed: failed.length });
writeFileSync(join(OUT, `applied-${runId}.json`), JSON.stringify({ done, failed, pids: batch.map((t) => ({ pid: t.pid, name: t.name })) }, null, 1));
console.log(`runId ${runId}: ${done} products set, ${failed.length} failed. Revert: node scripts/photoMainApproved/revert.mjs --run=${runId} --apply`);
process.exit(0);
