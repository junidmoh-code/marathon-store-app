// ─── BLACK FRIDAY — the generate QUEUE (Junid, 10 Dec 2026) ─────────────────
// "Generation keeps running if the app is closed or Junid goes offline."
// One tap writes a job here; the cloud makes the photo. The phone is not needed.
//
// bfGenQueue  callable (Junid): { action: "add", items } | { action: "status" } | { action: "seen", pid }
// bfGenRun    runs one job (the SAME generators the card already used: bfGenerate / New Arrivals' studio)
// bfGenSweep  every 5 minutes: wakes a job nobody picked up, closes one that died
//
//   bf_campaign_2026/genQueue/{pid}   { state: "queued" | "running", at, by, section, na, style, pipeline?, boxKey? }
//   bf_campaign_2026/genDone/{pid}    { at, startId, section }      the review list: made, not yet decided
//   bf_campaign_2026/photos/{pid}/queued { at }                     what the card's row shows
//
// ONE TAP = ONE PAID PHOTO: a job is claimed queued → running in a transaction and is never run twice or
// retried; a second tap while a job exists adds nothing.
//
// Deploy BY NAME: firebase deploy --only functions:bfGenQueue,functions:bfGenRun,functions:bfGenSweep
"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onValueWritten } = require("firebase-functions/v2/database");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const core = require("./core.cjs");
const naLib = require("./na.cjs");
const naCore = require("../newArrivals/core.cjs");
const pauseSwitch = require("../newArrivals/pause.cjs");
const { isSuperAdminToken } = require("../lib/super-admins.cjs");

const geminiApiKey = defineSecret("GEMINI_API_KEY");
const openaiApiKey = defineSecret("OPENAI_API_KEY");
const photoroomSandboxKey = defineSecret("PHOTOROOM_SANDBOX_KEY");
const photoroomLiveKey = defineSecret("PHOTOROOM_LIVE_KEY");
const secretOr = (s) => { try { return String(s.value() || ""); } catch { return ""; } };

const QUEUE = `${core.ROOT}/genQueue`;
const DONE = `${core.ROOT}/genDone`;
const MAX_ADD = 200;
const MAX_REVIEW = 60;
const POKE_AFTER_MS = 4 * 60_000;   // still queued after this: written again, so the runner is woken
const DEAD_AFTER_MS = 12 * 60_000;  // running longer than a function can live (9 min): it died
const KEEP_DONE_MS = 14 * 24 * 3600_000;

const val = async (db, path) => (await db.ref(path).once("value")).val();
const bf = () => require("./blackFriday.js")._internals;

/** photos/{pid} changed through its own rev (the card's list is rebuilt by that write). */
async function photoEdit(db, pid, fn) {
  const ref = db.ref(`${core.ROOT}/photos/${pid}`);
  const pre = (await ref.once("value")).val();
  await ref.transaction((cur) => {
    const base = cur === null ? pre : cur;
    const next = fn({ ...(base || {}) });
    return next ? core.withRev(next, base) : undefined;
  });
}
const markQueued = (db, pid, at) => photoEdit(db, pid, (p) => ({ ...p, queued: { at } }));
// made: a photo landed, so an earlier "Failed" line goes too.
const unmarkQueued = (db, pid, { made = false } = {}) => photoEdit(db, pid, (p) => { if (!p.queued && !(made && p.failed)) return null; delete p.queued; if (made) delete p.failed; return p; });
const markFailed = (db, pid, at, reason) => photoEdit(db, pid, (p) => { const n = { ...p, failed: { at, reason: String(reason).slice(0, 200), queue: true } }; delete n.queued; return n; });

/** items: [{ pid, section, na, style, pipeline, boxKey }] → { ok, queued: [pid], already: [pid] } */
async function add(db, items, uid, nowMs) {
  if (!Array.isArray(items) || !items.length || items.length > MAX_ADD) throw new HttpsError("invalid-argument", `1 to ${MAX_ADD} products.`);
  if (await pauseSwitch.isPaused(db, "generation")) throw new HttpsError("failed-precondition", "Paused — generation is switched off on the New Arrivals card.");
  const queued = [], already = [];
  let n = 0;
  for (const it of items) {
    const pid = String((it && it.pid) || "");
    if (!core.PID_RE.test(pid)) throw new HttpsError("invalid-argument", "Not a product id.");
    const job = {
      state: "queued", at: nowMs + n++, by: uid || null, na: it.na === true,
      section: core.SECTIONS.includes(it.section) ? it.section : null,
      style: it.style === "concrete" ? "concrete" : "marathon",
      ...(it.pipeline && typeof it.pipeline === "object" ? { pipeline: it.pipeline } : {}),
      ...(typeof it.boxKey === "string" && it.boxKey ? { boxKey: it.boxKey } : {}),
    };
    // The row says "Queued" first, so a runner that finishes at once never has its mark put back after it.
    const r = await db.ref(`${QUEUE}/${pid}`).once("value");
    if (r.val() && r.val().state) { already.push(pid); continue; }
    await markQueued(db, pid, job.at);
    let res;
    try { res = await db.ref(`${QUEUE}/${pid}`).transaction((cur) => (cur && cur.state ? undefined : job)); }
    catch (e) { await unmarkQueued(db, pid).catch(() => {}); throw e; } // never "Queued" with no job behind it
    if (!res.committed) { already.push(pid); continue; }
    await db.ref(`${DONE}/${pid}`).remove();
    queued.push(pid);
  }
  return { ok: true, queued, already };
}

/** queued → running, once. → the job, or null (someone else has it, or it is gone). */
async function take(db, pid, nowMs) {
  let mine = false;
  const res = await db.ref(`${QUEUE}/${pid}`).transaction((cur) => {
    mine = false;
    // null: the server answers with what it holds. Never rebuilt from an earlier read — a job another run has
    // finished and removed would come back and be paid for twice.
    if (cur === null) return null;
    if (cur.state !== "queued") return undefined;
    mine = true;
    return { ...cur, state: "running", startedAt: nowMs };
  });
  return mine && res.committed ? res.snapshot.val() : null;
}

/** deps: { runBf(job, pid) → { genId, keptApproved }, runNa(job, pid) → {}, now() } */
async function runJob(db, pid, deps) {
  const now = deps.now || (() => Date.now());
  const job = await take(db, pid, now());
  if (!job) return false;
  try {
    const res = job.na ? await deps.runNa(job, pid) : await deps.runBf(job, pid);
    const cost = Number(res && res.costZar);
    await db.ref(`${DONE}/${pid}`).set({ at: now(), startId: job.na ? "na" : (res && res.genId) || null, section: job.section || null, ...(cost > 0 ? { costZar: cost, costEstimated: res.costEstimated === true } : {}) });
    await unmarkQueued(db, pid, { made: true });
  } catch (e) {
    console.error(`bfGenRun: ${pid} — ${e.message}`);
    // Black Friday's generator records its own reason; a refusal before it started (and a New Arrival's) is recorded here.
    const p = await val(db, `${core.ROOT}/photos/${pid}`);
    const own = p && p.failed && Number(p.failed.at) >= Number(job.startedAt);
    if (own) await unmarkQueued(db, pid);
    else await markFailed(db, pid, now(), String(e.message || "the photo could not be made").replace(/^No photo — /, ""));
  } finally {
    await db.ref(`${QUEUE}/${pid}`).remove();
  }
  return true;
}

const oldestQueued = async (db) => Object.entries((await val(db, QUEUE)) || {})
  .filter(([, j]) => j && j.state === "queued").sort((a, b) => a[1].at - b[1].at).map(([pid]) => pid)[0] || null;

/** Wake a waiting job (its write fires the runner). Never creates one. */
const poke = (db, pid, nowMs) => db.ref(`${QUEUE}/${pid}`).transaction((cur) => (cur === null ? null : cur.state === "queued" ? { ...cur, poke: nowMs } : undefined));

/**
 * ONE JOB PER RUN: a photo may need most of the function's 9 minutes, so a run never starts a second one (it could
 * be cut off after it was paid for). When it ends, the oldest one still waiting is woken for a run of its own.
 */
async function runOne(db, pid, deps) {
  if (!(await runJob(db, pid, deps))) return;
  const next = await oldestQueued(db);
  if (next) await poke(db, next, (deps.now || Date.now)());
}

async function sweep(db, nowMs) {
  const q = (await val(db, QUEUE)) || {};
  let poked = 0, dead = 0;
  for (const [pid, j] of Object.entries(q)) {
    if (!j || !j.state) { await db.ref(`${QUEUE}/${pid}`).remove(); await unmarkQueued(db, pid); continue; }
    if (j && j.state === "running" && nowMs - Number(j.startedAt) > DEAD_AFTER_MS) {
      // Never run again by itself: it may already have been paid for.
      await markFailed(db, pid, nowMs, "the photo service stopped before it finished — tap Regenerate to try again");
      await db.ref(`${QUEUE}/${pid}`).remove();
      dead++;
    }
  }
  const waiting = Object.entries(q).filter(([, j]) => j && j.state === "queued" && nowMs - Math.max(Number(j.at) || 0, Number(j.poke) || 0) > POKE_AFTER_MS)
    .sort((a, b) => a[1].at - b[1].at).slice(0, 2);
  for (const [pid] of waiting) { await poke(db, pid, nowMs); poked++; }
  return { poked, dead };
}

/** One product's row as the card shows it NOW (not from the precomputed list), so a new photo is there at once. */
async function rowNow(db, pid, section, nowMs) {
  const { item } = await bf().findItem(db, pid, section, nowMs);
  if (!item) return null;
  const R = core.ROOT;
  const [pick, photo, posted, styles, sent, repost, web, sending, sale, naStatus] = await Promise.all([
    ...[`picks/${pid}`, `photos/${pid}`, `posted/${pid}`, "styles", `brain/sent/${pid}`, `repost/${pid}`, `web/${pid}`, `brain/sending/${pid}`].map((p) => val(db, `${R}/${p}`)),
    val(db, `bf_sales_2026/posted/${pid}`), val(db, `${naCore.ITEMS}/${pid}/status`),
  ]);
  if (naStatus && naCore.NEW_LANES.includes(naStatus) && !(pick && pick.state)) {
    return { pick, row: naLib.viewNaRow(pid, item, await naLib.naFields(db, pid), { nowMs, photo }) };
  }
  return { pick, row: core.viewItem(pid, item, { pick, photo, posted, styles: styles || {}, nowMs, sent, repost, na: !!naStatus, web, sale, sending }) };
}

/** → { queued: [pid], review: [{ pid, at, startId, row }] } (newest first). A decision made since removes the entry. */
async function status(db, nowMs, deps = {}) {
  const [q, done] = await Promise.all([val(db, QUEUE), val(db, DONE)]);
  const entries = Object.entries(done || {}).sort((a, b) => b[1].at - a[1].at);
  const review = [];
  for (const [pid, d] of entries) {
    if (nowMs - d.at > KEEP_DONE_MS) { await db.ref(`${DONE}/${pid}`).remove(); continue; }
    if (review.length >= MAX_REVIEW) break;
    const r = await (deps.rowNow || rowNow)(db, pid, d.section, nowMs).catch((e) => { console.error(`bfGenQueue: ${pid} row — ${e.message}`); return null; });
    if (!r || !r.row) continue;
    if (r.pick && Number(r.pick.at) > d.at) { await db.ref(`${DONE}/${pid}`).remove(); continue; }
    review.push({ pid, at: d.at, startId: d.startId || null, row: r.row, ...(d.costZar ? { costZar: d.costZar, costEstimated: d.costEstimated === true } : {}) });
  }
  return { queued: Object.keys(q || {}), review };
}

const bfGenQueue = onCall({ region: "europe-west1", memory: "512MiB", timeoutSeconds: 120, invoker: "public" }, async (request) => {
  if (!isSuperAdminToken(request.auth && request.auth.token)) throw new HttpsError("permission-denied", "The Black Friday card is Junid's.");
  const d = request.data || {};
  const db = admin.database();
  if (d.action === "add") return add(db, d.items, request.auth.uid, Date.now());
  if (d.action === "status") return status(db, Date.now());
  if (d.action === "seen") {
    if (!core.PID_RE.test(String(d.pid || ""))) throw new HttpsError("invalid-argument", "Which product?");
    await db.ref(`${DONE}/${d.pid}`).remove();
    return { ok: true };
  }
  throw new HttpsError("invalid-argument", "add, status or seen.");
});

const liveDeps = (db) => ({
  runBf: async (job, pid) => {
    const e = require("../newArrivals/studio.js").engine;
    return require("./generate.js")._internals.bfGenerate(db, { pid, section: job.section, style: job.style, pipeline: job.pipeline || null, boxKey: job.boxKey || null }, job.by,
      { bucket: admin.storage().bucket(e.BUCKET), apiKey: geminiApiKey.value(), photoroomKeys: { trial: secretOr(photoroomSandboxKey), live: secretOr(photoroomLiveKey) }, naRow: (p) => naLib.campaignRowOfNa(db, p, Date.now(), require("../newArrivals/newArrivals.js")), kit: true });
  },
  runNa: async (job, pid) => {
    const studio = require("../newArrivals/studio.js");
    return studio._internals.studioGenerate(db, { pid, style: job.style, pipeline: job.pipeline || null }, job.by,
      { bucket: admin.storage().bucket(studio.engine.BUCKET), apiKey: geminiApiKey.value(), openaiKey: openaiApiKey.value(), photoroomKeys: { trial: secretOr(photoroomSandboxKey), live: secretOr(photoroomLiveKey) }, kit: true });
  },
});

const bfGenRun = onValueWritten(
  { ref: `/${QUEUE}/{pid}`, instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "2GiB", cpu: 2, timeoutSeconds: 540, concurrency: 1, maxInstances: 3, retry: false, secrets: [geminiApiKey, openaiApiKey, photoroomSandboxKey, photoroomLiveKey] },
  async (event) => {
    const after = event.data.after.val();
    if (!after || after.state !== "queued") return;
    const db = admin.database();
    await runOne(db, event.params.pid, liveDeps(db));
  },
);

const bfGenSweep = onSchedule({ schedule: "every 5 minutes", region: "europe-west1", memory: "256MiB", timeoutSeconds: 120, retryCount: 0 }, async () => {
  const r = await sweep(admin.database(), Date.now());
  if (r.poked || r.dead) console.log(`bfGenSweep: woke ${r.poked}, closed ${r.dead}`);
});

module.exports = { bfGenQueue, bfGenRun, bfGenSweep, _internals: { add, take, runJob, runOne, poke, sweep, status, rowNow } };
