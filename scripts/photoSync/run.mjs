#!/usr/bin/env node
// ─── APPROVED PHOTO → DISPLAY PHOTO, on the Mac mini (S65-PHOTOSYNC, Junid 10 Dec 2026) ─
// The rule is src/utils/approvedPhoto.js (decide). This file only runs it:
//
//   --watch               the live job (launchd com.marathon.photosync, KeepAlive): listens to
//                         bf_campaign_2026/picks child by child; every approval (Black Friday card,
//                         New Arrivals card — both land in picks) switches products/{pid}/photoUrl
//                         and the till thumbnail within seconds. A start (or a Mac that was off)
//                         catches up on every approval by itself; a full re-check runs every 6 h.
//   --backfill [--apply]  one pass over every approval (dry run without --apply).
//   --pids=a,b --limit=N  narrow a backfill.
//   --undo=<ledger.jsonl> [--apply]  put back the before-state of every product in a ledger whose
//                         photoUrl is still what this job wrote.
//
// SAFE BY CONSTRUCTION
//   - Only an APPROVED photo (picks/{pid}.state "approved", its exact `shown` image).
//   - Never a whole-node read of /products: six child reads per product.
//   - Nothing deleted. The original stays in photoUrlOriginal + photoHistory; before every write the
//     product's photo fields and its old till thumbnail are saved to ~/marathon-rollbacks/s65-photosync/.
//   - The till thumbnail is rebuilt BEFORE photoUrl moves (photoUrl is the offline mirror's content
//     marker; a till that sees the new marker with the old thumbnail would keep it for ever), and put
//     back if the write fails. Marked thumbSource "proposal" so the POS thumbnail script
//     (marathon-pos-app scripts/thumbs/generate.mjs) never regenerates it from photo.jpg.
//   - Kill switch: /config/photoSync/off = true stops every write (the job keeps running, idle).
//   - serverNowMs: the server clock (/.info/serverTimeOffset) stamps every write.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { decide, effectivePick, PRODUCT_FIELDS, publishedPick, samePhoto } from "../../src/utils/approvedPhoto.js";
import { productPhotoThumbPath } from "../../src/utils/productPhotoPaths.js";
import { initAdmin, serverClock, thumbRebuilder } from "../shopify/primaryPhotoNode.mjs";

const arg = (k) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : null; };
const has = (k) => process.argv.includes(`--${k}`);
const WATCH = has("watch"), BACKFILL = has("backfill"), APPLY = WATCH || has("apply");
const UNDO = arg("undo");
const ONLY = arg("pids") ? new Set(arg("pids").split(",").map((s) => s.trim()).filter(Boolean)) : null;
const LIMIT = Number(arg("limit")) || Infinity;
const PUBLISHED = process.argv.includes("--published");
const PICKS = "bf_campaign_2026/picks";
const PUBLISH = "shopify_publish";
const PUBLISHED_SWEEP_MS = 60 * 60 * 1000;
const OFF = "config/photoSync/off";
const BY = "script:s65-photosync";
const SWEEP_MS = 6 * 60 * 60 * 1000;
const DIR = join(homedir(), "marathon-rollbacks", "s65-photosync");
mkdirSync(join(DIR, "thumbs"), { recursive: true });

const { db, bucket } = initAdmin();
const now = await serverClock(db);
const kid = (p) => db.ref(p).once("value").then((s) => s.val());
const log = (...a) => console.log(new Date().toISOString(), ...a);
const day = () => new Date().toISOString().slice(0, 10);
const ledger = () => join(DIR, `ledger-${day()}.jsonl`);

async function readProduct(pid) {
  const v = await Promise.all(PRODUCT_FIELDS.map((f) => kid(`products/${pid}/${f}`)));
  return Object.fromEntries(PRODUCT_FIELDS.map((f, i) => [f, v[i]]));
}

/**
 * Compare-and-set one child. The Admin SDK runs a transaction FIRST against its local cache (null when the child
 * was never listened to): `null` must not abort, or the guard never reaches the server value. Returning null on a
 * cache miss makes the server reject and re-run with the real value (or, if it really is null, writes null = no
 * change). Success = committed AND the stored value is the one we meant to write.
 */
async function cas(path, ok, next) {
  const want = { v: undefined };
  const r = await db.ref(path).transaction((cur) => {
    if (ok(cur)) { want.v = next(cur); return want.v; }
    return cur === null ? null : undefined;
  }, null, false).catch(() => ({ committed: false }));
  if (!r.committed || want.v === undefined) return false;
  return JSON.stringify(r.snapshot.val() ?? null) === JSON.stringify(want.v ?? null);
}

let off = false;
let retryLater = () => {};
const rebuild = thumbRebuilder(bucket, "proposal");
const rebuildOriginal = thumbRebuilder(bucket, "approved_revert");

/** The old till thumbnail, saved locally before it is replaced (best-effort; it is a derived file). */
async function saveOldThumb(pid, at) {
  try {
    const [buf] = await bucket.file(productPhotoThumbPath(pid)).download();
    const f = join(DIR, "thumbs", `${pid}-${at}.webp`);
    writeFileSync(f, buf);
    return f;
  } catch { return null; }
}

const counts = {};
const tally = (k) => { counts[k] = (counts[k] || 0) + 1; };

/** One product: decide, and (when applying) thumbnail first, then the child-key update. */
// The approval that decides (approvedPhoto.effectivePick): the card pick when approved, else the studio photo that
// is the main image of the live website listing (Junid, 10 Dec reopen: published counts as approved).
async function readApproval(pid) {
  const card = await kid(`${PICKS}/${pid}`);
  if (card && card.state === "approved") return card;
  const [studioPhotoUrl, state, liveState] = await Promise.all([kid(`products/${pid}/studioPhotoUrl`), kid(`${PUBLISH}/${pid}/state`), kid(`${PUBLISH}/${pid}/liveState`)]);
  if (state !== "live" || liveState !== "on" || !studioPhotoUrl) return card;
  const [liveAt, m0, m1] = await Promise.all([kid(`${PUBLISH}/${pid}/liveAt`), kid(`${PUBLISH}/${pid}/media/0`), kid(`${PUBLISH}/${pid}/media/1`)]);
  return effectivePick(card, publishedPick({ studioPhotoUrl }, { state, liveState, liveAt, media: [m0, m1] }));
}

async function syncOne(pid, pickIn = undefined) {
  // Always the approval as stored NOW (card or live listing); pickIn only says why this product was queued.
  const pick = await readApproval(pid);
  const product = await readProduct(pid);
  const at = Math.round(now());
  const d = decide(pid, product, pick, { at, by: BY });
  tally(d.action === "none" ? `none:${d.reason.split(":")[0]}` : d.action);
  if (d.action === "none") return d;
  if (!APPLY) { log(`DRY ${d.action} ${pid} → ${d.url}`); return d; }
  if (off || (await kid(OFF)) === true) { tally("skipped-off"); return { ...d, skipped: "off" }; }
  // Fresh pick right before writing: an un-approve a second ago must win.
  if (pickIn !== undefined) {
    const fresh = await readApproval(pid);
    const d2 = decide(pid, product, fresh, { at, by: BY });
    if (d2.action !== d.action || d2.url !== d.url) return syncOne(pid, fresh);
  }
  const oldThumb = await saveOldThumb(pid, at);
  appendFileSync(ledger(), JSON.stringify({ pid, at, action: d.action, reason: d.reason, url: d.url, before: product, oldThumb, pick: pick ? { state: pick.state, shown: pick.shown || null, approvedAt: pick.approvedAt || pick.at || null } : null }) + "\n");
  const thumb = await (d.action === "revert" ? rebuildOriginal : rebuild)(pid, d.url).catch((e) => ({ ok: false, reason: String(e?.message || e) }));
  // NO THUMBNAIL, NO SWITCH: photoUrl is the tills' content marker — moving it with the old thumbnail in place
  // would freeze the old picture on every till. Left for the next pass (watch: retried in 10 min).
  if (!thumb?.ok) {
    tally("thumb-failed");
    log(`THUMB FAILED ${pid} (${thumb?.reason || "?"}) — photo not switched, will retry`);
    if (!thumb?.downloadFailed && product.photoUrl) await rebuildOriginal(pid, product.photoUrl).catch(() => {});
    return { ...d, thumbFailed: true };
  }
  // Decide again on the record as it is NOW (a re-shoot / Undo / edit during the thumbnail wins), and write only
  // if photoUrl is still what was decided on.
  const [after, pickNow] = await Promise.all([readProduct(pid), readApproval(pid)]);
  // The approval as it is NOW: one withdrawn during the thumbnail never installs its photo.
  const d3 = decide(pid, after, pickNow, { at, by: BY });
  // The thumbnail back to whatever photo is shown NOW (read fresh: a racing re-shoot's photo, not ours).
  const putBack = async () => { const cur = (await kid(`products/${pid}/photoUrl`).catch(() => null)) || after.photoUrl || product.photoUrl; if (cur) await rebuildOriginal(pid, cur).catch(() => {}); };
  if (d3.action !== d.action || d3.url !== d.url || (after.photoUrl ?? null) !== (product.photoUrl ?? null)) { tally("raced"); await putBack(); return { ...d, raced: true }; }
  // ORDER: the side fields FIRST (original kept, history, marker, studio photo) — none of them changes what any
  // screen shows while photoUrl is unchanged — then photoUrl LAST, inside a transaction that moves it only if it is
  // still the photo decided on. So a failure can never leave photoUrl moved without its original recorded, and a
  // re-shoot that lands a moment later is written after ours and wins.
  const { photoUrl: _moved, ...rest } = d.patch;
  try {
    await db.ref(`products/${pid}`).update(rest);
  } catch (e) {
    tally("write-failed");
    log(`WRITE FAILED ${pid}: ${e?.message || e} — photo not switched, will retry`);
    await putBack();
    return { ...d, failed: true };
  }
  const moved = await cas(`products/${pid}/photoUrl`, (cur) => (cur ?? null) === (product.photoUrl ?? null), () => d.url);
  if (!moved) {
    // Raced (or the write failed): take back the marker and our history entry; the kept original / studio photo stay
    // (both are true facts), and the thumbnail goes back to the photo shown.
    tally("raced");
    await cas(`products/${pid}/photoSource`, (cur) => !!cur && cur.from === "approved" && Number(cur.at) === at, () => after.photoSource ?? null);
    await db.ref(`products/${pid}/photoHistory/${at}`).set(null).catch(() => {});
    await putBack();
    return { ...d, raced: true };
  }
  log(`${d.action.toUpperCase()} ${pid} (${d.reason}) thumb=${thumb?.ok ? "ok" : `no (${thumb?.reason || "?"})`}`);
  return { ...d, thumb: !!thumb?.ok };
}

async function pool(ids, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < ids.length) { const id = ids[i++]; try { await fn(id); } catch (e) { tally("error"); log(`ERROR ${id}: ${e?.message || e}`); } } }));
}

// Products live on the website (shopify_publish keys read shallow — no whole-node read — then state/liveState per
// product): the candidates for "published counts as approved".
async function liveListingIds() {
  const { access_token: tok } = await db.app.options.credential.getAccessToken();
  const res = await fetch(`${db.app.options.databaseURL}/${PUBLISH}.json?shallow=true`, { headers: { Authorization: `Bearer ${tok}` } });
  if (!res.ok) throw new Error(`shallow ${PUBLISH}: HTTP ${res.status}`);
  const keys = Object.keys((await res.json()) || {}).filter((k) => /^p\d+$/.test(k));
  // Only real candidates: live and on, the first image IS the generated studio photo, and the app does not show
  // it yet. Everything already switched costs four leaf reads per hour and never reaches the queue.
  const live = [];
  await pool(keys, 16, async (pid) => {
    const [state, liveState] = await Promise.all([kid(`${PUBLISH}/${pid}/state`), kid(`${PUBLISH}/${pid}/liveState`)]);
    if (state !== "live" || liveState !== "on") return;
    const [studioPhotoUrl, photoUrl] = await Promise.all([kid(`products/${pid}/studioPhotoUrl`), kid(`products/${pid}/photoUrl`)]);
    if (!studioPhotoUrl || samePhoto(photoUrl, studioPhotoUrl)) return;
    const [m0, m1] = await Promise.all([kid(`${PUBLISH}/${pid}/media/0`), kid(`${PUBLISH}/${pid}/media/1`)]);
    if (publishedPick({ studioPhotoUrl }, { state, liveState, media: [m0, m1] })) live.push(pid);
  });
  return live;
}

async function backfill() {
  const picks = (await kid(PICKS)) || {};
  let ids = Object.keys(picks).filter((pid) => picks[pid] && picks[pid].state === "approved");
  if (PUBLISHED) ids = (await liveListingIds()).filter((pid) => !(picks[pid] && picks[pid].state === "approved"));
  if (ONLY) ids = ids.filter((pid) => ONLY.has(pid));
  ids = ids.slice(0, LIMIT);
  if (APPLY) {
    // THE BACKUP FIRST: every approved product's photo fields, before anything is written.
    const backup = {};
    await pool(ids, 8, async (pid) => { backup[pid] = await readProduct(pid); });
    const f = join(DIR, `backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    writeFileSync(f, JSON.stringify(backup, null, 1));
    log(`backup of ${Object.keys(backup).length} products' photo fields: ${f}`);
  }
  log(`${APPLY ? "APPLY" : "DRY RUN"}: ${ids.length} ${PUBLISHED ? "published studio photos not yet shown (no approved card pick)" : "approved products"}`);
  await pool(ids, 4, (pid) => syncOne(pid, picks[pid]));
  log("done", counts);
}

async function undo(file) {
  // Newest first: STAFF → GEN1 → GEN2 in one ledger undoes GEN2, then GEN1.
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).reverse();
  for (const e of lines) {
    if (ONLY && !ONLY.has(e.pid)) continue;
    const cur = await kid(`products/${e.pid}/photoUrl`);
    if (!samePhoto(cur, e.url)) { tally("undo-skip-changed"); continue; }
    const patch = {};
    for (const f of ["photoUrlOriginal", "studioPhotoUrl"]) patch[f] = e.before[f] ?? null;
    // An undo is a decision: marked newer than the approval, so the watcher never switches it back.
    const at = Math.round(now());
    patch.photoSource = { from: "s65_undo", at, url: e.before.photoUrl ?? null };
    patch[`photoHistory/${at}`] = { url: cur, at, by: BY, source: "s65_undo", replacedWith: e.before.photoUrl ?? null };
    if (!APPLY) { log(`DRY undo ${e.pid} → ${e.before.photoUrl}`); tally("undo"); continue; }
    // The thumbnail of the photo put back FIRST; no thumbnail, no undo (the tills would freeze the wrong picture).
    const t = e.before.photoUrl ? await rebuildOriginal(e.pid, e.before.photoUrl).catch((x) => ({ ok: false, reason: String(x) })) : { ok: true };
    if (!t?.ok) { tally("undo-thumb-failed"); log(`UNDO SKIPPED ${e.pid}: thumbnail (${t?.reason})`); continue; }
    if (!(await cas(`products/${e.pid}/photoUrl`, (c) => samePhoto(c, e.url), () => e.before.photoUrl ?? null))) { tally("undo-skip-changed"); continue; }
    await db.ref(`products/${e.pid}`).update(patch);
    tally("undo"); log(`UNDO ${e.pid}`);
  }
  log("undo done", counts);
}

async function watch() {
  db.ref(OFF).on("value", (s) => { off = s.val() === true; log(`kill switch: ${off ? "ON (idle)" : "off (running)"}`); });
  const queue = new Map(); // pid → latest pick value
  let running = false;
  const drain = async () => {
    if (running) return;
    running = true;
    while (queue.size) {
      const [pid, pick] = queue.entries().next().value;
      queue.delete(pid);
      try { const r = await syncOne(pid, pick); if (r?.thumbFailed || r?.failed) retryLater(pid); } catch (e) { tally("error"); log(`ERROR ${pid}: ${e?.message || e}`); retryLater(pid); }
    }
    running = false;
  };
  const known = new Map();
  const push = (s) => { known.set(s.key, s.val()); queue.set(s.key, s.val()); drain(); };
  // A listener refused (permissions, auth): exit non-zero so launchd restarts the job — never a silent stop.
  const fail = (e) => { log(`LISTENER FAILED: ${e?.message || e}`); process.exit(1); };
  const ref = db.ref(PICKS);
  ref.on("child_added", push, fail);
  ref.on("child_changed", push, fail);
  ref.on("child_removed", (s) => { known.delete(s.key); queue.set(s.key, null); drain(); }, fail);
  // A product whose thumbnail could not be made is tried again in 10 minutes.
  retryLater = (pid) => setTimeout(() => { if (known.has(pid) && !queue.has(pid)) { queue.set(pid, known.get(pid)); drain(); } }, 10 * 60 * 1000);
  setInterval(() => { for (const [pid, v] of known) if (!queue.has(pid)) queue.set(pid, v); drain(); log("6-hourly re-check queued", counts); }, SWEEP_MS);
  setInterval(() => log("alive", counts), 30 * 60 * 1000);
  // PUBLISHED COUNTS AS APPROVED: live website listings whose main image is the studio photo, hourly (and now).
  const sweepPublished = async () => {
    try { const ids = await liveListingIds(); for (const pid of ids) if (!queue.has(pid)) queue.set(pid, undefined); drain(); log(`published sweep: ${ids.length} published studio photos not yet shown, queued`); }
    catch (e) { log(`published sweep failed: ${e?.message || e}`); }
  };
  setTimeout(sweepPublished, 60 * 1000);
  setInterval(sweepPublished, PUBLISHED_SWEEP_MS);
  log("watching", PICKS);
}

if (UNDO) { await undo(UNDO); process.exit(0); }
else if (BACKFILL) { await backfill(); process.exit(0); }
else if (WATCH) await watch();
else { console.log("usage: --watch | --backfill [--published] [--apply] [--pids=] [--limit=] | --undo=<ledger> [--apply]"); process.exit(1); }
