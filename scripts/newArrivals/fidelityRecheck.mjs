#!/usr/bin/env node
// ─── NEW ARRIVALS — RE-CHECK EVERY PENDING AI PHOTO (Junid, 29 Nov 2026) ─────
// MANUAL ONLY. Runs the fidelity check (lib/style-kit-drift.mjs checkFidelity — no longer run on generation,
// docs/steam-live-path.md) over every New Arrivals AI photo still waiting for approval: items in the New lanes (new, ready,
// rejected) whose card shows an AI photo. A photo that FAILS is rejected exactly as the gate rejects one:
// the item's AI photo pointers are cleared (it shows the app photo), its lastAttempt says "AI photo rejected"
// with the reason, and the generation itself is marked. The New Arrivals item IS the Black Friday card's
// New Arrivals row, so both cards change together.
//
// Reads: the lane indexes in pages by key (new_arrivals/by_status/{lane}), then per item only the fields
// needed and per product its photo fields — never a whole node.
// Safety: dry run unless --apply. Writes a rollback ledger (JSON) of every item's old fields. Each rejection
// is a transaction that applies only if the item still shows the SAME photo, is still in a New lane and has
// no generation running. A check that cannot run is NOT a rejection: it is reported and the run exits 2.
//
//   GEMINI_API_KEY=… node scripts/newArrivals/fidelityRecheck.mjs [--apply] [--ledger <path>] [--only <pid,…>]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const FN = path.resolve(here, "../../functions");
const require = createRequire(path.join(FN, "package.json"));
const admin = require("firebase-admin");
const sharp = require("sharp");
const sourcePhoto = require(path.join(FN, "newArrivals/sourcePhoto.cjs"));
const { checkFidelity } = await import(path.join(FN, "lib/style-kit-drift.mjs"));

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const LEDGER = arg("--ledger") || `fidelity-recheck-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
// A rollback ledger is never overwritten: an earlier run's is the only record of what it changed.
if (fs.existsSync(LEDGER)) { console.error(`${LEDGER} already exists — choose another --ledger`); process.exit(1); }
const ONLY = arg("--only") ? new Set(arg("--only").split(",")) : null;
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) { console.error("GEMINI_API_KEY is not set"); process.exit(1); }

admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const ROOT = "new_arrivals";
const LANES = ["new", "ready", "rejected"];
const AI_PHOTO_FIELDS = ["generatedUrl", "generatedPath", "currentGen", "plateId", "boxInOriginal", "boxUsed"];
const val = async (p) => (await db.ref(p).once("value")).val();
const PHOTO_HOSTS = new Set(["firebasestorage.googleapis.com", "storage.googleapis.com"]);
async function bytes(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !PHOTO_HOSTS.has(u.hostname)) throw new Error("not the app's own storage");
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

// --repair-lanes: an item already rejected (no AI photo, lastAttempt.aiRejected) that still sits in "ready" or
// "rejected" goes back to "new", with its index — the gate itself now does this on every rejection.
if (args.includes("--repair-lanes")) {
  let moved = 0;
  for (const lane of ["ready", "rejected"]) {
    let after = null;
    for (;;) {
      let q = db.ref(`${ROOT}/by_status/${lane}`).orderByKey();
      if (after) q = q.startAfter(after);
      const page = Object.keys((await q.limitToFirst(500).once("value")).val() || {});
      for (const pid of page) {
        const [rej, url, status] = await Promise.all([val(`${ROOT}/items/${pid}/lastAttempt/aiRejected`), val(`${ROOT}/items/${pid}/generatedUrl`), val(`${ROOT}/items/${pid}/status`)]);
        if (rej !== true || url || status !== lane) continue;
        if (!APPLY) { console.log(`would move ${pid} ${lane} → new`); moved++; continue; }
        const res = await db.ref(`${ROOT}/items/${pid}`).transaction((cur) => {
          if (cur === null) return null;
          if (cur.status !== lane || cur.generatedUrl || !cur.lastAttempt || cur.lastAttempt.aiRejected !== true || cur.generateRequest) return undefined;
          return { ...cur, status: "new", statusAt: admin.database.ServerValue.TIMESTAMP };
        });
        const after2 = res.committed && res.snapshot.val();
        if (after2 && after2.status === "new") {
          await db.ref(ROOT).update({ [`by_status/${lane}/${pid}`]: null, [`by_status/new/${pid}`]: Number(after2.enqueuedAt) || 0 });
          moved++; console.log(`moved ${pid} ${lane} → new`);
        }
      }
      if (page.length < 500) break;
      after = page[page.length - 1];
    }
  }
  console.log(`${APPLY ? "moved" : "would move"} ${moved}`);
  process.exit(0);
}

// 1. Every pid in the New lanes, in pages by key.
const pids = [];
for (const lane of LANES) {
  let after = null;
  for (;;) {
    let q = db.ref(`${ROOT}/by_status/${lane}`).orderByKey();
    if (after) q = q.startAfter(after);
    const page = Object.keys((await q.limitToFirst(500).once("value")).val() || {});
    pids.push(...page.map((pid) => ({ pid, lane })));
    if (page.length < 500) break;
    after = page[page.length - 1];
  }
}

// 2. The ones whose card shows an AI photo (not "Use current photo").
const rows = [];
for (const { pid, lane } of pids) {
  if (ONLY && !ONLY.has(pid)) continue;
  const [generatedUrl, currentGen, useCurrentPhoto, status, name] = await Promise.all(
    ["generatedUrl", "currentGen", "useCurrentPhoto", "status", "name"].map((k) => val(`${ROOT}/items/${pid}/${k}`)));
  if (!generatedUrl || useCurrentPhoto || !LANES.includes(status)) continue;
  rows.push({ pid, lane, status, name: name || pid, generatedUrl, currentGen });
}
console.log(`${pids.length} items in the New lanes; ${rows.length} show an AI photo waiting for approval`);

// 3. Check each against its ORIGINAL photo (the same source rule the generator uses).
const results = [];
let inTok = 0, outTok = 0, calls = 0;
const queue = rows.slice();
async function worker() {
  for (let r = queue.shift(); r; r = queue.shift()) {
    const product = {};
    for (const k of ["photoUrl", "photoUrlOriginal", "name"]) product[k] = await val(`products/${r.pid}/${k}`);
    const item = { pid: r.pid, originalUrl: await val(`${ROOT}/items/${r.pid}/originalUrl`) };
    const src = sourcePhoto.currentSourceUrl(r.pid, product, item);
    let v;
    try {
      if (!src) throw new Error("no original photo");
      const [orig, gen] = await Promise.all([bytes(src), bytes(r.generatedUrl)]);
      for (let k = 0; k < 2; k++) {
        v = await checkFidelity({ original: orig, generated: gen }, { apiKey, sharp, name: product.name || r.name });
        if (v.usage) { inTok += v.usage.promptTokenCount || 0; outTok += v.usage.candidatesTokenCount || 0; calls++; }
        if (v.checked) break;
      }
    } catch (e) { v = { checked: false, pass: false, reason: String(e.message || e).slice(0, 120) }; }
    results.push({ ...r, sourceUrl: src, check: { checked: v.checked, pass: v.pass, failed: v.failed || [], reason: v.reason || "" } });
    console.log(`${v.checked ? (v.pass ? "pass  " : "FAIL  ") : "UNCHK "} ${r.pid} ${r.name}${v.checked && !v.pass ? ` — [${v.failed.join(",")}] ${v.reason}` : !v.checked ? ` — ${v.reason}` : ""}`);
  }
}
await Promise.all(Array.from({ length: 4 }, worker));

const failed = results.filter((x) => x.check.checked && !x.check.pass);
const unchecked = results.filter((x) => !x.check.checked);
console.log(`\nchecked ${results.length - unchecked.length}/${results.length}: ${failed.length} failed, ${unchecked.length} could not be checked`);
if (calls) console.log(`avg tokens per check: in ${Math.round(inTok / calls)}, out ${Math.round(outTok / calls)}`);

// 4. Reject the failures (only with --apply), with a rollback ledger first.
const ledger = { at: new Date().toISOString(), apply: APPLY, results: [] };
for (const x of failed) {
  const old = {};
  for (const k of [...AI_PHOTO_FIELDS, "lastAttempt"]) old[k] = await val(`${ROOT}/items/${x.pid}/${k}`);
  // The generation's own verdict is replaced too: keep what it was (null = absent).
  if (x.currentGen) old.generationFidelity = { genId: x.currentGen, value: await val(`${ROOT}/items/${x.pid}/generations/${x.currentGen}/fidelity`) };
  ledger.results.push({ pid: x.pid, name: x.name, check: x.check, old });
}
fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
console.log(`ledger: ${path.resolve(LEDGER)}`);
if (!APPLY) { console.log("dry run — nothing written (add --apply)"); process.exit(unchecked.length ? 2 : 0); }

let rejected = 0;
for (const x of failed) {
  const reason = `AI photo rejected — ${x.check.reason || "it changed the product"}; the app photo is used`;
  const res = await db.ref(`${ROOT}/items/${x.pid}`).transaction((cur) => {
    // The first call can see an empty local cache: returning it unchanged lets the transaction retry with the server's copy.
    if (cur === null) return null;
    // Only the photo that was checked, still waiting for approval, with no generation running.
    if (cur.generatedUrl !== x.generatedUrl || !LANES.includes(cur.status) || cur.generateRequest) return undefined;
    const next = { ...cur };
    for (const k of AI_PHOTO_FIELDS) delete next[k];
    next.lastAttempt = { at: admin.database.ServerValue.TIMESTAMP, failed: true, aiRejected: true, reason, by: "fidelity re-check", fidelity: { verdict: "rejected", recheck: true, failed: x.check.failed, reason: x.check.reason } };
    if (x.currentGen && next.generations && next.generations[x.currentGen]) {
      next.generations = { ...next.generations, [x.currentGen]: { ...next.generations[x.currentGen], fidelity: { verdict: "rejected", recheck: true, failed: x.check.failed, reason: x.check.reason } } };
    }
    return next;
  });
  if (res.committed && res.snapshot.val() && !res.snapshot.val().generatedUrl) { rejected++; console.log(`rejected ${x.pid} ${x.name}`); }
  else console.log(`left ${x.pid} ${x.name} — it changed since the check`);
}
console.log(`\nrejected ${rejected} of ${failed.length}`);
process.exit(unchecked.length ? 2 : 0);
