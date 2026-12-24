#!/usr/bin/env node
// Put each product's ORIGINAL app photo back where a generated photo replaced it (S36-PHOTOKEEP).
//   node scripts/photoKeep/restore.mjs [--pids=a,b] [--limit=N]          census only, nothing written
//   node scripts/photoKeep/restore.mjs --apply [--pids=a,b] [--limit=N]  write (rollback file FIRST)
//   node scripts/photoKeep/restore.mjs --undo=<restore-*.json> [--apply]     put the product fields back as they were
//   node scripts/photoKeep/restore.mjs --undo-bf=<restore-bf-*.json> [--apply] put the Black Friday card rows back
//   node scripts/photoKeep/restore.mjs --apply --card-from=<census-*.json>   the card follow-up alone (idempotent)
// Per product: photoUrl ← the original; studioPhotoUrl ← the generated photo (website + poster);
// photoHistory gets the usual pointer entry; the till thumbnail is rebuilt from the original BEFORE photoUrl
// moves. Reads per-product children and one Storage listing; never a whole node. Deletes nothing.
import { writeFileSync, readFileSync, mkdirSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { adminRequire } from "../adminRequire.mjs";
import { planRestore, restoreRollbackEntry, undoRestorePatch, bfKeepApprovedPatch } from "./lib.mjs";
const require = adminRequire(import.meta.url);
const admin = require("firebase-admin");
const sharp = require("sharp");
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").split("=").slice(1).join("=");
const APPLY = process.argv.includes("--apply");
const LIMIT = Number(arg("limit")) || Infinity;
const ONLY = arg("pids") ? new Set(arg("pids").split(",")) : null;
const UNDO = arg("undo");
// --card-from=<census-*.json>: the Black Friday card follow-up alone, for products already restored (idempotent).
const CARD_FROM = arg("card-from");
const BUCKET = "marathon-club.firebasestorage.app";
const OUT = join(homedir(), "brain/workers/S36-PHOTOKEEP/rollback");
mkdirSync(OUT, { recursive: true });
admin.initializeApp({ credential: admin.credential.applicationDefault(), storageBucket: BUCKET,
  databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(), bucket = admin.storage().bucket();
const kid = (p) => db.ref(p).once("value").then((s) => s.val());
const FIELDS = ["name", "photoUrl", "photo", "photoUrlOriginal", "photoHistory", "photoSource", "studioPhotoUrl", "studioPhotoSource"];
const readProduct = async (pid) => { const v = await Promise.all(FIELDS.map((k) => kid(`products/${pid}/${k}`))); return Object.fromEntries(FIELDS.map((k, i) => [k, v[i]])); };
async function fetchBuf(u) { const r = await fetch(u); if (!r.ok) throw new Error(`HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); }
async function rebuildThumb(pid, buf, source) {
  // The app's own till-thumbnail rule (primaryPhotoNode.encodeThumbNode): ≤ 300 wide, q80.
  const webp = await sharp(buf).rotate().resize({ width: 300, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  await bucket.file(`products/${pid}/thumb_300.webp`).save(webp, { contentType: "image/webp",
    metadata: { cacheControl: "public, max-age=0, must-revalidate", metadata: { thumbSource: source } } });
}
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const offset = (await kid(".info/serverTimeOffset")) || 0;

const UNDO_BF = arg("undo-bf");
if (UNDO_BF) {
  const recs = JSON.parse(readFileSync(UNDO_BF, "utf8")).filter((e) => !ONLY || ONLY.has(e.pid));
  let ok = 0, skipped = 0;
  for (const r of recs) {
    const upd = {};
    for (const [section, was] of Object.entries(r.items || {})) {
      if ((await kid(`bf_campaign_2026/items/${section}/${r.pid}/photo`)) === r.original) upd[`items/${section}/${r.pid}/photo`] = was;
    }
    if (r.pick && (await kid(`bf_campaign_2026/picks/${r.pid}/sig`)) === r.pick.genId) { upd[`photos/${r.pid}`] = r.pick.prevPhotos; upd[`picks/${r.pid}/sig`] = r.pick.prevSig; }
    if (!Object.keys(upd).length) { skipped++; continue; }
    if (APPLY) await db.ref("bf_campaign_2026").update(upd);
    ok++;
  }
  console.log(APPLY ? "card undone" : "would undo card", ok, "skipped (changed since)", skipped); process.exit(0);
}

if (UNDO) {
  const entries = JSON.parse(readFileSync(UNDO, "utf8")).filter((e) => !ONLY || ONLY.has(e.pid));
  let ok = 0; const skip = {};
  for (const e of entries) {
    const p = await readProduct(e.pid);
    const r = undoRestorePatch(e, p);
    if (r.skip) { skip[r.skip] = (skip[r.skip] || 0) + 1; continue; }
    if (APPLY) {
      try { if (e.prev.photoUrl) await rebuildThumb(e.pid, await fetchBuf(e.prev.photoUrl), "photokeep_undo"); } catch (err) { console.error(`thumb ${e.pid}: ${err.message}`); }
      await db.ref(`products/${e.pid}`).update(r.patch);
    }
    ok++;
  }
  console.log(APPLY ? "undone" : "would undo", ok, JSON.stringify(skip)); process.exit(0);
}

let done = 0; const failed = [];
// THE BLACK FRIDAY CARD FOLLOWS AT ONCE (not at the 05:00 build): its row photo (items/{section}/{pid}/photo) is the
// original again, and an approval made with the generated photo as "current" keeps that photo (bfKeepApprovedPatch).
const BF = "bf_campaign_2026";
const bfLog = [];
async function bfFollow(pid, plan) {
  const rec = { pid, items: {}, pick: null, original: plan.original.url };
  for (const section of ["main", "under"]) {
    const cur = await kid(`${BF}/items/${section}/${pid}/photo`);
    if (cur && cur === plan.generated) rec.items[section] = cur;
  }
  const [pick, photos] = await Promise.all([kid(`${BF}/picks/${pid}`), kid(`${BF}/photos/${pid}`)]);
  const keep = bfKeepApprovedPatch({ pick, photos, generated: plan.generated, at: Date.now() + offset });
  if (keep) rec.pick = { prevPhotos: photos ?? null, prevSig: pick.sig, genId: keep.genId };
  if (!Object.keys(rec.items).length && !rec.pick) return;
  // ROLLBACK FIRST for the card too: the record is on disk before its writes.
  bfLog.push(rec); writeFileSync(join(OUT, `restore-bf-${stamp}.json`), JSON.stringify(bfLog, null, 1));
  const upd = {};
  for (const section of Object.keys(rec.items)) upd[`items/${section}/${pid}/photo`] = plan.original.url;
  // The card photo and the approval's pointer move together (one atomic multi-path write).
  if (keep) { upd[`photos/${pid}`] = keep.photos; upd[`picks/${pid}/sig`] = keep.pickSig; }
  await db.ref(BF).update(upd);
}
async function cardPass() {
  if (!APPLY) { console.log("--card-from writes the card: add --apply (its rollback file restore-bf-*.json is written first)"); process.exit(2); }
  const rows = JSON.parse(readFileSync(CARD_FROM, "utf8")).restore.filter((r) => !ONLY || ONLY.has(r.pid));
  let n = 0;
  for (const r of rows) {
    try { const before = bfLog.length; await bfFollow(r.pid, { generated: r.generated, original: r.original }); if (bfLog.length > before) n++; }
    catch (err) { failed.push({ pid: r.pid, error: `card row: ${err.message}` }); console.error(`x card ${r.pid}: ${err.message}`); }
  }
  if (failed.length) writeFileSync(join(OUT, `card-failed-${stamp}.json`), JSON.stringify(failed, null, 1));
  console.log(`card pass: ${rows.length} checked, ${n} followed (approvals kept on their generated photo: ${bfLog.filter((x) => x.pick).length}), failed ${failed.length}`);
  process.exit(0);
}
if (CARD_FROM) await cardPass();

// One Storage listing: which products have objects, and which staff photos still exist.
const objects = new Set(); const pids = new Set(); let tok;
do {
  const [files, nq] = await bucket.getFiles({ prefix: "products/", autoPaginate: false, maxResults: 5000, pageToken: tok });
  for (const f of files) { objects.add(f.name); const m = /^products\/([A-Za-z0-9-][A-Za-z0-9_-]*)\//.exec(f.name); if (m && !m[1].startsWith("_")) pids.add(m[1]); }
  tok = nq && nq.pageToken;
} while (tok);
const list = [...pids].filter((p) => !ONLY || ONLY.has(p));
const tally = {}, todo = [], none = [];
let i = 0;
await Promise.all(Array.from({ length: 12 }, async () => {
  while (i < list.length) {
    const pid = list[i++];
    try {
      const product = await readProduct(pid);
      if (!product.name && !product.photoUrl) { tally["no-product"] = (tally["no-product"] || 0) + 1; continue; }
      const plan = planRestore({ pid, product, objects, at: Date.now() + offset });
      tally[plan.action] = (tally[plan.action] || 0) + 1;
      if (plan.action === "restore") { tally[`from:${plan.original.from.split("/")[0].replace(`products`, "storage")}`] = (tally[`from:${plan.original.from.split("/")[0].replace(`products`, "storage")}`] || 0) + 1; todo.push({ pid, product, plan }); }
      if (plan.action === "no-original") none.push({ pid, name: product.name || null, generated: plan.generated });
    } catch (e) { tally.error = (tally.error || 0) + 1; console.error(`x ${pid}: ${e.message}`); }
  }
}));
todo.sort((a, b) => a.pid.localeCompare(b.pid));
console.log(APPLY ? "APPLY" : "CENSUS", JSON.stringify(tally));
writeFileSync(join(OUT, `census-${stamp}.json`), JSON.stringify({ tally, restore: todo.map(({ pid, product, plan }) => ({ pid, name: product.name || null, generated: plan.generated, original: plan.original })), noOriginal: none }, null, 1));
console.log("census file:", join(OUT, `census-${stamp}.json`));
if (!APPLY) process.exit(0);

const batch = todo.slice(0, LIMIT);
// ROLLBACK FIRST: every field this run changes, as it is now, before the first write.
const rbFile = join(OUT, `restore-${stamp}.json`);
writeFileSync(rbFile, JSON.stringify(batch.map(({ pid, product, plan }) => restoreRollbackEntry(pid, product, plan)), null, 1));
console.log("rollback file:", rbFile);
for (const { pid, product, plan } of batch) {
  try {
    const again = await readProduct(pid);                 // a change in between wins
    if ((again.photoUrl ?? null) !== (product.photoUrl ?? null)) { console.log(`skip ${pid}: photo changed meanwhile`); continue; }
    const buf = await fetchBuf(plan.original.url);         // the original must really be there before anything moves
    // The card FIRST: once photoUrl is the original a rerun no longer sees this product, so a card step that
    // failed after it could never be redone (architect review). Card failed → the product is left for a rerun.
    await bfFollow(pid, plan);
    await rebuildThumb(pid, buf, "photokeep_restore");
    await db.ref(`products/${pid}`).update(plan.patch);    // child keys only
    done++;
  } catch (err) { failed.push({ pid, error: err.message }); console.error(`x write ${pid}: ${err.message}`); }
}
if (failed.length) writeFileSync(join(OUT, `restore-failed-${stamp}.json`), JSON.stringify(failed, null, 1));
console.log(`restored ${done}/${batch.length}; failed ${failed.length}; black friday rows followed ${bfLog.length} (approvals kept on their generated photo: ${bfLog.filter((r) => r.pick).length})`);
process.exit(0);
