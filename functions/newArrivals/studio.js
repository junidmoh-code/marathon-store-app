// ─── NEW ARRIVALS — THE PHOTO STUDIO (one streaming callable) ────────────────
// newArrivalsStudio   Junid taps Generate / Regenerate on ONE item. This calls
//                     Gemini directly and answers on the same connection: the
//                     thought summary and the interim drafts while it works,
//                     then the finished photo. No request queue, no Mac mini.
//
// TWO ENGINES, one interface: Gemini (the default) or OpenAI's gpt-image-1,
// picked per item on the card. Same prompt, same process; never blended.
//
// One tap = ONE Gemini call from the ORIGINAL photo, no automatic check, no automatic retry: Junid approves every
// photo himself (29 Nov 2026 evening — #1037's fidelity gate is off the generation path, docs/steam-live-path.md).
//
// The generation code is studio/*.mjs (ES modules, loaded on first use). The
// plates and references are Junid's own photos, read from Storage
// (new_arrivals/assets/plates) and verified against studio/config/plates.lock.json;
// the brand box library is read from new_arrivals/assets/boxes by its index.
//
// Deploy BY NAME, never a bare --only functions:
//   firebase deploy --only functions:newArrivalsStudio --project=marathon-club
"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const crypto = require("node:crypto");
const core = require("./core.cjs");
const pauseSwitch = require("./pause.cjs");
const na = require("./newArrivals.js");
const { CONDITION_CLAUSE } = require("../lib/photo-prompt.cjs");

const geminiApiKey = defineSecret("GEMINI_API_KEY");
// The second provider (gpt-image-1): the same secret the older AI Studio already uses.
const openaiApiKey = defineSecret("OPENAI_API_KEY");
// THE PHOTOROOM STAGES (Ironing, Ghost Mannequin — lib/photoroom.cjs): its TWO keys live beside Gemini's —
// PHOTOROOM_SANDBOX_KEY ("Trial": free, watermarked, never for use) and PHOTOROOM_LIVE_KEY ("Live": paid). Until
// Junid has set a real one a secret holds a placeholder and that mode is "not connected"; Gemini alone works regardless.
const photoroomSandboxKey = defineSecret("PHOTOROOM_SANDBOX_KEY");
const photoroomLiveKey = defineSecret("PHOTOROOM_LIVE_KEY");
const photoroom = require("../lib/photoroom.cjs");
const BUCKET = "marathon-club.firebasestorage.app";
const ASSETS = "new_arrivals/assets";

const generation = require("./studio/config/generation.json");
const spec = require("./studio/config/layout-spec.json");
const prices = require("./studio/config/prices.json");
const platesLock = require("./studio/config/plates.lock.json");
const examplesLock = require("./studio/config/examples.lock.json");

// The ES modules, loaded once per instance.
let modsP = null;
const mods = () => (modsP ||= Promise.all([
  import("./studio/studio.mjs"), import("./studio/gemini-stream.mjs"), import("./studio/record.mjs"), import("./studio/compose.mjs"), import("./studio/split.mjs"), import("./studio/openai-image.mjs"),
  import("./studio/kit.mjs"), import("./studio/stages.mjs"), import("../lib/photo-stages.mjs"), import("./studio/photoroom-stages.mjs"),
]).then(([studio, gemini, record, compose, split, openai, kit, stages, stageLib, prStages]) => ({ studio, gemini, record, compose, split, openai, kit, stages, stageLib, prStages }))
  .catch((e) => { modsP = null; throw e; }));

const val = async (db, path) => (await db.ref(path).once("value")).val();
// Concrete's APPROVED fixed plate (studio/concrete.mjs), or null.
const loadConcretePlate = async (db, bucket, which) => (await import("./studio/concrete.mjs")).loadApprovedPlate(db, bucket, which);
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

// THE CLEANED INPUT (20 Nov 2026): the product cut out of its staff photo (the background-removal matte the
// lookbook already uses), for the shared generator's one retry after the model gave back the original photo.
// Loaded lazily: only a generation that needs it pays for the matte model.
// One matte at a time per instance: the ONNX model is large, and it runs right after a 4K photo (2 GiB, concurrency 3).
const { outlineMask } = require("../lib/product-outline.cjs");
let cutoutQueue = Promise.resolve();
const cutoutForStudio = (buf) => {
  const run = cutoutQueue.then(() => require("../lib/lookbook-render.cjs").cutout(buf, { edge: 2048 }));
  cutoutQueue = run.catch(() => {});
  return run;
};

// ── storage ──────────────────────────────────────────────────────────────────
const downloadUrl = (bucketName, objectPath, token) =>
  `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(objectPath)}?alt=media&token=${token}`;

/** Upload bytes with a Firebase download token; never overwrites. → { path, url } */
async function uploadImmutable(bucket, objectPath, buffer, contentType) {
  const token = crypto.randomUUID();
  await bucket.file(objectPath).save(buffer, {
    resumable: false,
    preconditionOpts: { ifGenerationMatch: 0 },
    metadata: { contentType, cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: token } },
  });
  return { path: objectPath, url: downloadUrl(bucket.name, objectPath, token) };
}

// A product's photo lives in the app's own Storage. Only those hosts are
// fetched, over https, with no redirect followed and a size ceiling — a photo
// URL on a product record can never make this function call anything else.
const PHOTO_HOSTS = new Set(["firebasestorage.googleapis.com", "storage.googleapis.com"]);
const PHOTO_MAX_BYTES = 40 * 1024 * 1024;
async function fetchBytes(url, { timeoutMs = 60_000, fetchImpl = fetch } = {}) {
  let u;
  try { u = new URL(String(url)); } catch { throw new Error("the photo's address is not a web address"); }
  if (u.protocol !== "https:" || !PHOTO_HOSTS.has(u.hostname)) throw new Error("the photo is not stored in the app's own storage");
  const res = await fetchImpl(u, { signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
  if (!res.ok) throw new Error(`fetch ${res.status} for the photo`);
  if (Number(res.headers.get("content-length")) > PHOTO_MAX_BYTES) throw new Error("the photo is too large");
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > PHOTO_MAX_BYTES) throw new Error("the photo is too large");
  return { buffer };
}

// Junid's plates and references: read once per instance, verified against the
// lock (a changed file is refused, never used), their model-sized copy kept.
const assetCache = new Map();
function loadRoleFile(bucket, file, forModel) {
  if (!assetCache.has(file)) {
    assetCache.set(file, (async () => {
      const entry = platesLock[file];
      if (!entry) throw new Error(`${file} is not one of Junid's locked plates`);
      const [buffer] = await bucket.file(`${ASSETS}/plates/${file}`).download();
      if (sha256(buffer) !== entry.sha256) throw new Error(`${file} in Storage is not the locked plate — refusing to use it`);
      return { buffer, width: entry.width, height: entry.height, file, sha256: entry.sha256, forModel: await forModel(buffer) };
    })().catch((e) => { assetCache.delete(file); throw e; }));
  }
  return assetCache.get(file);
}

// Junid's own finished photos, shown as more examples of the footwear
// composition (examples.lock.json, in its order), sha-verified.
const EXAMPLES_SENT = 2;
/** Which examples a product is shown: the first two in the lock's order that are NOT its own brand (so their box can never be mistaken for its box). Pure. */
function exampleFiles(brand) {
  return Object.entries(examplesLock).filter(([, e]) => !brand || e.brand !== brand).map(([f]) => f).slice(0, EXAMPLES_SENT);
}
function loadExamples(bucket, forModel, brand = null) {
  const files = exampleFiles(brand);
  return Promise.all(files.map((file) => {
    const k = `example:${file}`;
    if (!assetCache.has(k)) {
      assetCache.set(k, (async () => {
        const [buffer] = await bucket.file(`${ASSETS}/plates/examples/${file}`).download();
        if (sha256(buffer) !== examplesLock[file].sha256) throw new Error(`${file} in Storage is not the locked example — refusing to use it`);
        return { file, forModel: await forModel(buffer) };
      })().catch((e) => { assetCache.delete(k); throw e; }));
    }
    return assetCache.get(k);
  }));
}

// The brand box library: sources.json names each brand's box file.
let boxIndexP = null;
async function libraryBox(bucket, key) {
  if (!key) return null;
  boxIndexP ||= bucket.file(`${ASSETS}/boxes/sources.json`).download().then(([b]) => JSON.parse(b.toString("utf8"))).catch((e) => { boxIndexP = null; throw e; });
  let index;
  try { index = await boxIndexP; } catch { return null; } // unreadable index: no box, never a wrong one
  const e = index[key];
  if (!e) return null;
  const file = e.file || `${key}.png`;
  const k = `box:${file}`;
  if (!assetCache.has(k)) {
    assetCache.set(k, bucket.file(`${ASSETS}/boxes/${file}`).download().then(([buffer]) => ({ buffer, kind: e.kind || "library" })).catch(() => { assetCache.delete(k); return null; }));
  }
  return assetCache.get(k);
}

// ── the day's USD/ZAR rate ───────────────────────────────────────────────────
// One lookup a day (ECB reference rates, frankfurter.app — public, no key),
// kept at new_arrivals/fx/{day}. A failed lookup uses the configured rate and
// is NOT kept, so the next generation tries again.
async function usdZarToday(db, nowMs, fetchImpl = fetch) {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const ref = db.ref(`${core.ROOT}/fx/${day}`);
  const cached = (await ref.once("value")).val();
  if (cached && Number(cached.rate) > 0) return cached;
  try {
    const r = await fetchImpl("https://api.frankfurter.app/latest?from=USD&to=ZAR", { signal: AbortSignal.timeout(8_000) });
    const j = await r.json();
    const rate = Number(j?.rates?.ZAR);
    if (!(rate > 5 && rate < 50)) throw new Error(`implausible rate ${rate}`);
    const out = { rate, day, source: `ECB via frankfurter.app (${j.date})` };
    await ref.set(out);
    return out;
  } catch (e) {
    return { rate: prices.usdToZar, day, source: `configured fallback (rate lookup failed: ${String(e.message).slice(0, 60)})`, fallback: true };
  }
}

// ── the claim ────────────────────────────────────────────────────────────────
// Marks the item "a photo is being made" (generateRequest, stamped studio) so
// Approve, Skip and Use-this-one wait and a second tap is refused. NOTHING
// else on the item changes until a photo has actually landed: a failed
// generation leaves the item exactly as it was.
async function claim(db, pid, uid, nowMs) {
  const out = {};
  let prev = null;
  const res = await db.ref(`${core.ITEMS}/${pid}`).transaction((cur) => {
    // Cold-cache null: commit nothing; the server's compare-and-retry supplies the item.
    if (!cur) { out.refusal = "it is not in the New Arrivals queue"; return null; }
    if (!core.SELECT_LANES.includes(cur.status)) { out.refusal = `it is ${cur.status}, not on the New tab`; return undefined; }
    // Only the studio's own live claim blocks. A request left for the retired
    // Mac mini queue is served by nobody: this tap takes it over.
    if (cur.generateRequest && cur.generateRequest.studio === true && core.requestPending(cur, nowMs)) { out.refusal = "a photo is already being made for it"; return undefined; }
    out.refusal = null;
    prev = cur;
    const fresh = cur.status === "new" && !cur.currentGen;
    // Nothing else: no photo is pinned on the item (the product's current photo is read at every use).
    return { ...cur, generateRequest: { at: nowMs, by: uid || "unknown", studio: true, ...(fresh ? {} : { regenerate: true }) } };
  });
  const item = res && res.committed && res.snapshot && res.snapshot.val();
  if (!item || out.refusal || !item.generateRequest || item.generateRequest.at !== nowMs) {
    throw new HttpsError("failed-precondition", `Can't generate — ${out.refusal || "not saved"}.`);
  }
  return { item, prev };
}

// The item's AI photo — what the card shows and Approve approves. A rejected AI photo clears exactly these.
const AI_PHOTO_FIELDS = Object.freeze(["generatedUrl", "generatedPath", "currentGen", "plateId", "boxInOriginal", "boxUsed"]);

/** Give the item back: this run's request cleared, a plain note left. Never throws. */
// aiRejected (#1037's fidelity gate — NOTHING raises it on generation since 29 Nov 2026 evening, see
// docs/steam-live-path.md; the branch is left inert): the item falls back to the APP photo — its AI photo pointers are
// cleared (its generation history is kept) — and is marked "AI photo rejected" with the reason.
// A rejected item goes back to the NEW lane (with its index): a "ready" item with no photo would show as a photo
// waiting for approval that Approve refuses.
// stages (the stage pipeline, 2 Dec 2026): what a chain that failed half-way had made — kept on the failed attempt so
// the card can still show those photos. They are never the item's photo.
async function release(db, pid, claimAt, nowMs, reason, { aiRejected = false, fidelity = null, stages = null, trial = false } = {}) {
  try {
    let from = null;
    const res = await db.ref(`${core.ITEMS}/${pid}`).transaction((cur) => {
      if (!cur) return null;
      if (!cur.generateRequest || cur.generateRequest.at !== claimAt) return undefined;
      const next = { ...cur, lastAttempt: { at: nowMs, failed: true, reason, ...(Array.isArray(stages) && stages.some((x) => x && x.url) ? { stages: JSON.parse(JSON.stringify(stages)), ...(trial ? { trial: true } : {}) } : {}), ...(aiRejected ? { aiRejected: true, ...(fidelity ? { fidelity: JSON.parse(JSON.stringify(fidelity)) } : {}) } : {}) } };
      from = cur.status;
      if (aiRejected) {
        for (const k of AI_PHOTO_FIELDS) delete next[k];
        if (cur.status !== "new" && core.SELECT_LANES.includes(cur.status)) { next.status = "new"; next.statusAt = nowMs; }
      }
      delete next.generateRequest;
      return next;
    });
    const after = res && res.committed && res.snapshot && res.snapshot.val();
    if (aiRejected && after && from && after.status === "new" && from !== "new") {
      await db.ref(core.ROOT).update(core.indexMove(pid, from, "new", after.enqueuedAt));
    }
  } catch (e) { console.error(`newArrivalsStudio: ${pid} not released — ${e.message}`); }
}

/**
 * The item after a finished photo. Pure.
 * THE CLAIM DECIDES: only while the item still carries THIS run's request, on
 * the New tab, does the photo become its main photo (and start a new lap: the
 * old approval, chain and names are cleared — the new photo needs its own
 * Approve). Otherwise — Junid skipped it, or the run outlived its claim and he
 * has moved on — the photo is only ADDED to the item's generations: the main
 * photo, the lane, an approval and anyone else's request are left alone.
 * → { next, mine }
 */
function landed(cur, { genId, gen, res, at, claimAt }) {
  const generations = { ...(cur.generations || {}), [genId]: gen };
  const mine = !!cur.generateRequest && cur.generateRequest.at === claimAt && core.SELECT_LANES.includes(cur.status);
  // (A photo made on Photoroom's Trial key lands like any other — Junid, 3 Dec 2026: it is his to use or not.)
  if (!mine) return { next: { ...cur, generations }, mine: false };
  const n = (Number(cur.attempts) || 0) + 1;
  const next = {
    ...cur, ...na._internals.NEW_LAP,
    generations,
    currentGen: genId,
    generatedUrl: res.generated.url, generatedPath: res.generated.path || null,
    plateId: `junid-${res.kind}`,
    boxInOriginal: res.box ? res.box.mode === "own" : false,
    boxUsed: res.box ? { mode: res.box.mode, source: res.box.source || null, brand: res.box.brand || null } : null,
    verdict: null, framingFlag: null, layoutCheck: null, colourCheck: null,
    lastRejection: cur.rejection || cur.lastRejection || null,
    // The name suggester runs after Approve (the mini's naming job reads this).
    naming: { status: "pending", since: at, tries: 0, overloads: 0 },
    attempts: n, attemptsSinceRetry: 0, infraErrors: null, busyAnswers: null,
    lastAttempt: { at, n, generatedUrl: res.generated.url },
    generateRequest: null,
    status: "ready", statusAt: at,
  };
  for (const [k, v] of Object.entries(next)) if (v === null || v === undefined) delete next[k];
  return { next, mine: true };
}

/** THE RUN LOG: one row per pipeline run, keyed by day then run (never read whole — nothing in the app reads it). Never throws. */
async function logStageRun(db, { day, id, row }) {
  try { await db.ref(`${core.ROOT}/stageRuns/${day}/${id}`).set(row); }
  catch (e) { console.error(`newArrivalsStudio: stage run ${id} not logged — ${e.message}`); }
}

/**
 * THE MONTH'S PHOTOROOM COUNT, per key: new_arrivals/stageUsage/{YYYY-MM}/{trial|live} — beside the run log, added to
 * as each run is logged, so the sheet reads ONE month's two numbers and never the log itself. Never throws.
 */
async function countPhotoroom(db, at, mode, n) {
  if (!(Number(n) > 0)) return;
  try {
    const { saMonth } = (await mods()).stages;
    await db.ref(`${core.ROOT}/stageUsage/${saMonth(at)}/${mode === "live" ? "live" : "trial"}`).set(admin.database.ServerValue.increment(Number(n)));
  } catch (e) { console.error(`newArrivalsStudio: Photoroom count not kept — ${e.message}`); }
}

/** Add to the spend counters. Never throws; never writes a non-number. */
async function addSpend(db, zar, { estimated = false } = {}) {
  if (!(Number.isFinite(zar) && zar > 0)) return;
  const paths = { "stats/totalSpentZar": admin.database.ServerValue.increment(zar) };
  if (estimated) paths["stats/estimatedPartZar"] = admin.database.ServerValue.increment(zar);
  try { await db.ref(core.ROOT).update(paths); } catch (e) { console.error(`newArrivalsStudio: spend of R${zar} not counted — ${e.message}`); }
}

// ── one generation ───────────────────────────────────────────────────────────
/**
 * deps (all injectable for tests): { bucket, apiKey (Gemini), openaiKey, now(), fetchBytes?, image?, fx?, assets?, correct?, generation? }
 * emit(ev): progress chunks for the card.
 * → { ok, pid, genId, code, seconds, item (as the card shows it) }
 */
/** The image call, refused if the switch was flipped since the tap was accepted. */
const atModelCall = (db, image) => async (...args) => {
  if (await pauseSwitch.isPaused(db, "generation")) { const e = new Error(pauseSwitch.PAUSED_MESSAGE); e.studioRefusal = true; throw e; }
  return image(...args);
};

async function studioGenerate(db, { pid, method, provider, style = "marathon", pipeline: pipelineAsked = null }, uid, deps, emit = () => {}) {
  // THE PAUSE SWITCH (Junid, 8 Oct): while generation is paused no image model is called, whoever taps.
  if (await pauseSwitch.isPaused(db, "generation")) throw new HttpsError("failed-precondition", pauseSwitch.PAUSED_MESSAGE);
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Not a product id.");
  if (method !== undefined && method !== null && !core.METHODS.includes(method)) throw new HttpsError("invalid-argument", "Method is full or split.");
  if (provider !== undefined && provider !== null && !core.PROVIDERS.includes(provider)) throw new HttpsError("invalid-argument", "Provider is gemini or openai.");
  pid = String(pid);
  const { studio, gemini, record, compose, split, openai, kit: kitMod, stages: stageRun, stageLib, prStages } = await mods();
  // THE STAGE PIPELINE (Junid, 2 Dec 2026 — lib/photo-stages.mjs): the stages switched on, in his order. With none
  // sent (an older card) it is Gemini alone in the asked house style — today's Generate, unchanged.
  const pipeline = pipelineAsked ? stageLib.normalizePipeline(pipelineAsked) : stageLib.geminiOnly(style === "concrete" ? "concrete" : "marathon");
  const order = stageLib.enabledStages(pipeline).map((x) => x.stage);
  if (!order.length) throw new HttpsError("invalid-argument", "Can't generate — no stage is switched on. Turn on at least one.");
  const hasGemini = order.includes(stageLib.STAGE_GEMINI);
  const staged = order.length > 1 || !hasGemini;
  style = stageLib.geminiStyleOf(pipeline);
  // The Photoroom stages' runners (null with no usable key) and this run's call count (the cost log).
  const prCount = { calls: 0, ok: 0 };
  // ONE RUN HAS THREE MINUTES of model work (Junid, 3 Dec 2026), whatever its stages: each stage is given what is
  // left (the real clock). Storing and recording a photo that has ARRIVED is never cut — it is paid for.
  const runUntil = Date.now() + RUN_BUDGET_MS;
  // A stage that comes AFTER Gemini is left time to run: Gemini's own limit is that much shorter.
  const afterGeminiMs = hasGemini && order[order.length - 1] !== stageLib.STAGE_GEMINI ? AFTER_GEMINI_MS : 0;
  const modelMsLeft = () => msLeft() - afterGeminiMs;
  // Too little of the run left for the image model (what came before it took too long): not started, said plainly.
  const modelTimeOrRefuse = () => { if (modelMsLeft() < GEMINI_MIN_MS) { const e = new Error("the steps before it took too long, so the photo was not started — tap Generate again"); e.studioRefusal = true; throw e; } };
  const msLeft = () => runUntil - Date.now();
  // WHICH PHOTOROOM KEY: the sheet's Trial / Live switch. Trial = the sandbox key (free, WATERMARKED); Live = the
  // paid key. The asked mode's own key only — never the other one in its place (Live must not cost money by
  // surprise, Trial must not be passed off as usable).
  const prMode = stageLib.modeOf(pipeline);
  const prKeys = deps.photoroomKeys || {};
  // (The Trial slot only ever holds a SANDBOX key: a paid key put there by mistake is "not connected", so a
  // "free trial" can never quietly spend Photoroom credit.)
  const prKey = prMode === stageLib.MODE_LIVE ? prKeys.live : photoroom.isSandboxKey(prKeys.trial) ? prKeys.trial : "";
  const usesPr = stageLib.usesPhotoroom(pipeline);
  // A sandbox key watermarks whichever slot it sits in.
  const sandbox = usesPr && (prMode === stageLib.MODE_TRIAL || photoroom.isSandboxKey(prKey));
  // Which allowance the calls count against: the KEY's kind, whatever the slot is called.
  const usedAs = sandbox ? stageLib.MODE_TRIAL : stageLib.MODE_LIVE;
  // THE PAUSE SWITCH holds for Photoroom too: asked before every call (and its retry), like every model call.
  const beforeCall = async () => { if (await pauseSwitch.isPaused(db, "generation")) { const e = new Error("generation is paused"); e.plain = "generation was paused, so this stage was not sent"; throw e; } };
  // TRIAL: this run used the sandbox key — its photos are for judging only and can never be used.
  const trial = sandbox;
  const stageRunners = deps.stageRunners || prStages.photoroomRunners({ apiKey: prKey, counter: prCount, msLeft, watermarked: sandbox, beforeCall, ...(deps.photoroomNet || {}) });
  // Photoroom asked for but not connected: refused here, before anything is claimed or any model is called.
  if (usesPr && !stageRunners) throw new HttpsError("failed-precondition", `Can't generate — Photoroom ${stageLib.MODE_LABEL[prMode]} is not connected. Switch the Photoroom stages off, or add its key.`);
  const usedLog = { mode: usedAs, trial, sandbox };
  const now = deps.now || (() => Date.now());
  const t0 = now();
  const product = await val(db, `products/${pid}`);
  if (!product) throw new HttpsError("failed-precondition", "Can't generate — the product record no longer exists.");
  const { item, prev } = await claim(db, pid, uid, t0);
  const genId = `g${t0}`;
  const how = studio.methodFor(item, { asked: method || null, defaultMethod: generation.defaultMethod });
  // THE ENGINE: Gemini (the default) or OpenAI's gpt-image-1 — the tap's choice, else the item's.
  // One photo, one engine: the same prompt and process go to whichever was picked.
  // A Concrete photo is always Gemini (its steam call and model are fixed), whatever engine the item chose.
  const engine = style === "concrete" ? "gemini" : studio.providerFor(item, { asked: provider || null, defaultProvider: generation.defaultProvider });
  const model = engine === "openai" ? generation.openaiModel : generation.imageModel;
  const who = core.PROVIDER_LABEL[engine];
  const bucket = deps.bucket;
  const fxOf = (at) => (deps.fx ? deps.fx(at) : usdZarToday(db, at)).catch(() => ({ rate: prices.usdToZar, fallback: true }));
  // S38-BOXFIX: the box chosen for this product with Find box / Upload box (box_library/products/{pid}) goes in as
  // its brand box — a shoe with no box photo of its own only (his own box photo always comes first). Exact-key read.
  let libBox = null;
  if (!product.photoBoxUrl && style !== "concrete") {
    const e = await val(db, `box_library/products/${pid}`).catch(() => null);
    if (e && e.kind !== "generated" && typeof e.url === "string" && /^https:\/\//.test(e.url)) libBox = { url: e.url, key: e.key || null, brand: e.brand || null, sourceUrl: e.sourceUrl || null };
  }
  let res, ran = null;
  try {
    // THE ONE SHARED GENERATOR (20 Nov 2026): the same function Black Friday's Generate calls — run as the Gemini
    // stage of the pipeline (studio/stages.mjs). Gemini alone = one call to it, its result returned as it is.
    // Its house style — Marathon (as it is) or Concrete (the fixed plate, studio/concrete.mjs) — is the Gemini row's.
    ran = await stageRun.generateStaged({
      pipeline, generate: studio.generate, runners: stageRunners,
      args: { item: { ...item, pid }, product, genId, method: how, provider: engine, emit, ...(libBox && compose.kindFor(product) === "footwear" ? { brandBox: libBox } : {}),
      deps: {
        fetchBytes: deps.fetchBytes || fetchBytes,
        loadPlate: (kind) => loadRoleFile(bucket, compose.ROLES[kind].plate, compose.forModel),
        loadConcretePlate: deps.loadConcretePlate || ((which) => loadConcretePlate(db, bucket, which)),
        loadReference: (kind) => (compose.ROLES[kind].reference ? loadRoleFile(bucket, compose.ROLES[kind].reference, compose.forModel) : null),
        libraryBox: (key) => libraryBox(bucket, key),
        // A bag on the Bags kit is sent his own pedestal as the one surface it may rest on (studio.mjs generateKit).
        loadPlateFile: (file) => loadRoleFile(bucket, file, compose.forModel),
        loadExamples: (kind, { brand = null } = {}) => loadExamples(bucket, compose.forModel, brand),
        ...(deps.assets || {}),
        spec, generation: deps.generation || generation, conditionClause: CONDITION_CLAUSE,
        // The footwear correction (studio/correct.mjs unless a test supplies its own).
        ...(deps.correct ? { correct: deps.correct } : {}),
        // The ONE interface both engines sit behind: (model, parts, imageConfig, { onEvent }) → { buffer, usage, … }.
        // THE PAUSE SWITCH is read again HERE, at the model-call boundary: a pause flipped while the photo was being
        // prepared stops the call that would have followed.
        image: atModelCall(db, deps.image || (engine === "openai"
          // (Either engine: its own time limit is what the run has left — never more, never topped up.)
          ? (m, parts, imageConfig, opts) => { modelTimeOrRefuse(); return openai.openaiImage(m, parts, imageConfig, { ...opts, apiKey: deps.openaiKey, timeoutMs: modelMsLeft() }); }
          : (m, parts, imageConfig, opts) => { modelTimeOrRefuse(); return gemini.streamImage(m, parts, imageConfig, { ...opts, apiKey: deps.apiKey, timeoutMs: Math.min(gemini.IMAGE_TIMEOUT_MS, modelMsLeft()) }); })),
        upload: (p, buf, mime) => uploadImmutable(bucket, p, buf, mime),
        now,
        log: (m) => console.warn(`newArrivalsStudio: ${pid} — ${m}`),
        // The Style Kit Catalogue + the drift check (studio/kit.mjs) — the same two deps Black Friday passes.
        ...(deps.kit === true ? kitMod.studioKitDeps({ db, apiKey: deps.apiKey, fetchBytes: deps.fetchBytes || fetchBytes, log: (m) => console.warn(`newArrivalsStudio: ${pid} — ${m}`) }) : (deps.kit || {})),
        // The split method: Gemini makes the product only; code places it on the plate.
        split: split.splitGenerate,
        cutout: deps.cutout || cutoutForStudio,
        ...(deps.matte ? { matte: deps.matte } : {}),
        // The product's outline for the frame headroom check (lib/product-outline.cjs; a test may pass its own or null).
        // (Time-limited, 2 Dec 2026: an outline that never answers must not hold the paid photo — the plain master is kept.)
        outline: "outline" in deps ? deps.outline : withinMs(outlineMask, OUTLINE_LIMIT_MS, "the product outline"),
      } },
    });
    res = ran.res;
  } catch (e) {
    // What Junid is told is one of a few fixed sentences; the detail goes to the log only.
    const status = Number(e.status) || 0;
    const base = e.echo ? "it gave back the original photo, so nothing was kept — tap Generate to try again"
      : e.paid && e.concrete ? `${e.message} — it was charged; tap Generate to make another`
      : e.paid ? "the photo was made but could not be stored — it was charged; tap Generate to make another"
      : e.studioRefusal ? e.message
      // THE GUARD closed the call before a photo arrived (the spend limit): said as that.
      : e.guard ? `${e.message} — no photo was kept; tap Generate to try again`
      : e.notAnImage ? `${who} answered with words, not a photo — nothing was saved and it is not counted; tap Generate to try again`
      : e.refusal ? `${who} declined to make this photo`
      : status === 402 || (engine === "openai" && status === 429 && /quota|billing/i.test(String(e.message))) ? `the ${who}${engine === "openai" ? "" : " prepaid"} credit has run out — top it up${engine === "openai" ? " on the OpenAI platform" : " in Google AI Studio"}, then tap Generate again`
      : engine === "openai" && status === 401 ? "the OpenAI key was refused — it needs replacing in Secret Manager"
      : status === 429 || status === 503 ? "the photo service is busy — tap Generate again"
      : status === 504 && engine === "openai" ? `${who} took too long and the connection was closed — it may still have been charged; tap Generate to try again`
      : status === 504 ? `${who} was stopped — the run reached its ${Math.round(RUN_BUDGET_MS / 60_000)}-minute limit before a photo arrived — it may still have been charged; tap Generate to try again`
      : "the photo could not be made — tap Generate again";
    // A chain: which stage failed, in plain words ("Ghost mannequin failed: …"). Gemini alone: the sentence as it was.
    const failedStage = e.stage ? e.stage.stage : null;
    const reason = staged && failedStage
      ? stageLib.stageFailureText(failedStage, failedStage === stageLib.STAGE_GEMINI ? base : stageRun.stageWhy(e))
      : staged && e.studioRefusal ? e.message : base;
    await release(db, pid, t0, now(), reason, { aiRejected: !!e.aiRejected, fidelity: e.fidelity || null, stages: staged ? e.stageSteps || null : null, trial });
    console.error(`newArrivalsStudio: ${pid} failed${e.paid ? " AFTER the image was made" : ""} — ${e.message}`);
    // What the call cost is counted in the spend even though no photo landed:
    // the whole image when it was made and lost (paid), else its prompt tokens.
    // An image the model made and that was refused as the original is billed in full, like a photo.
    for (const u of [...(e.wastedUsages || []), ...(e.echo ? [e.usage] : [])]) {
      if (u) await addSpend(db, record.generationCost({ model, usage: u, prices, fx: await fxOf(now()), imageSize: (deps.generation || generation).imageSize }).zar);
    }
    if (!e.echo && (e.paid || e.usage)) {
      const fx = await fxOf(now());
      const lost = e.paid ? record.generationCost({ model, usage: e.usage, prices, fx, imageSize: (deps.generation || generation).imageSize }) : null;
      await addSpend(db, lost ? lost.zar : record.failedCallZar({ model, usage: e.usage, prices, fx }), { estimated: !!lost?.estimated });
    }
    // Photoroom's calls that did return a photo before the chain failed were charged too (≈ $0.10 each).
    // (The sandbox key is free: nothing of it is added to the spend.)
    if (prCount.ok > 0 && !sandbox) await addSpend(db, stageRun.photoroomCost(prCount.ok, await fxOf(now()), prices).zar, { estimated: true });
    if (e.stageSteps) await logStageRun(db, stageRun.stageRunRow({ at: now(), pid, genId, uid, order: e.stageOrder || order, steps: e.stageSteps, ok: false, totalMs: now() - t0, counter: prCount, ...usedLog }));
    await countPhotoroom(db, now(), usedAs, prCount.ok);
    // A LATER stage failed after Gemini had made (and been paid for) its photo: that photo is counted in the spend.
    if (e.stageGemini) {
      const fx = await fxOf(now());
      for (const u of [e.stageGemini.usage, ...(e.stageGemini.wastedUsages || [])]) {
        const c = record.generationCost({ model, usage: u, prices, fx, imageSize: (deps.generation || generation).imageSize });
        await addSpend(db, c.zar, { estimated: c.estimated });
      }
    }
    throw new HttpsError(e.studioRefusal ? "failed-precondition" : staged && failedStage && failedStage !== stageLib.STAGE_GEMINI ? "internal" : status === 402 ? "resource-exhausted" : status === 429 || status === 503 ? "unavailable" : "internal", `No photo — ${reason}.`);
  }

  // The photo exists, is stored and is paid for: from here every step is retried.
  const at = now();
  // Gemini's own cost (real when it reported usage). A chain with no Gemini stage made no Gemini call: nothing of its.
  const fxAt = await fxOf(at);
  const cost = hasGemini
    ? record.generationCost({ model, usage: res.usage, prices, fx: fxAt, imageSize: (deps.generation || generation).imageSize })
    : { usd: 0, zar: 0, usdZar: Number(fxAt?.rate) > 0 ? Number(fxAt.rate) : prices.usdToZar, estimated: false };
  // A call WE closed may not have sent its whole bill: the run is never costed below one photo at list price.
  if (hasGemini && res.trace?.streamCutShort) {
    const floor = record.generationCost({ model, usage: null, prices, fx: fxAt, imageSize: (deps.generation || generation).imageSize });
    if (!(Number(cost.zar) >= floor.zar)) Object.assign(cost, floor);
    // The closing bill was never read (we closed the call): whatever was read is an ESTIMATE, and is marked as one.
    cost.estimated = true;
  }
  // Photoroom's part: each call that returned a photo, at its rough list price — an estimate, marked as one.
  if (trial) { res.trial = true; }
  if (usesPr) res.photoroomMode = usedAs;
  if (prCount.ok > 0 && sandbox) res.photoroomCalls = prCount.ok; // free: counted, not costed
  if (prCount.ok > 0 && !sandbox) {
    const pr = stageRun.photoroomCost(prCount.ok, fxAt, prices);
    cost.usd = Math.round(((Number(cost.usd) || 0) + pr.usd) * 1000) / 1000;
    cost.zar = Math.round(((Number(cost.zar) || 0) + pr.zar) * 100) / 100;
    cost.estimated = true;
    res.photoroomCalls = prCount.ok;
  }
  await logStageRun(db, stageRun.stageRunRow({ at, pid, genId, uid, order: ran.order, steps: ran.steps, ok: true, totalMs: at - t0, counter: prCount, ...usedLog }));
  await countPhotoroom(db, at, usedAs, prCount.ok);
  let code = null;
  try {
    const seq = await studio.withRetries(() => db.ref(record.GENSEQ).transaction((cur) => (Number(cur) || 0) + 1));
    if (seq && seq.committed) code = record.formatCode(Number(seq.snapshot.val()));
  } catch (e) { console.error(`newArrivalsStudio: ${pid} has no code — ${e.message}`); }
  const reason = item.generateRequest.regenerate ? "regenerate" : "requested";
  const gen = record.generationEntry(res, { at, cost, model: hasGemini ? model : null, reason, code, draftCount: res.draftFiles.length });
  // Said in the log whenever the guard had to close Gemini's call, and whenever a run still cost more than the limit.
  if (res.trace?.streamCutShort) console.warn(`newArrivalsStudio: ${pid} — Gemini's call was closed: ${res.trace.streamCutShort}`);
  if (Number(cost.zar) > gemini.SPEND_LIMIT_ZAR) console.error(`newArrivalsStudio: ${pid} — this run cost R${cost.zar}, over the R${gemini.SPEND_LIMIT_ZAR} limit`);

  // `from` is the lane the item was claimed in: a retried landing (the first
  // try committed but its answer was lost) must still move the index from there.
  const out = { from: item.status };
  let final = null;
  try {
    const done = await studio.withRetries(() => db.ref(`${core.ITEMS}/${pid}`).transaction((cur) => {
      if (!cur) return null;
      // Already landed by an earlier try: nothing more to write. (It was this
      // run's photo if it is still the card's — a second Generate cannot have
      // started in the few hundred ms between tries: the claim was still held.)
      if (cur.generations && cur.generations[genId]) { out.mine = cur.currentGen === genId; return cur; }
      const l = landed(cur, { genId, gen, res, at, claimAt: t0 });
      out.mine = l.mine;
      if (!l.mine) out.from = cur.status;
      return l.next;
    }));
    final = done && done.committed && done.snapshot && done.snapshot.val();
  } catch (e) { console.error(`newArrivalsStudio: ${pid} landing failed — ${e.message}`); }
  if (!final || !final.generations || !final.generations[genId]) {
    // Stored but not on the item: a rescue row names the file, and the item is given back.
    console.error(`newArrivalsStudio: ${pid} photo ${res.generated.path} made but not saved on the item`);
    await db.ref(`${core.ROOT}/rescue/${pid}/${genId}`).set({ gen, at }).catch(() => {});
    await addSpend(db, cost.zar, { estimated: cost.estimated });
    await release(db, pid, t0, now(), "the photo was made but could not be put on the card — it is kept; tap Generate to make another");
    throw new HttpsError("internal", "No photo — the photo was made but could not be put on the card. It is kept and was charged; tap Generate to make another.");
  }

  // ONE multi-path write: the lane index, Junid's ledger row, the learning log, the spend.
  const full = record.genlogRecord({ code, pid, genId, gen, trace: res.trace, totalMs: at - t0 });
  const paths = {
    ...core.indexMove(pid, out.from, final.status, final.enqueuedAt),
    // Junid's ledger row — only for a photo that became the card's photo (a late one is in the log, not a decision).
    ...(out.mine ? await na._internals.decisionPaths(db, pid, { at: t0, uid, item: prev, action: prev.status === "new" && !prev.currentGen ? "generate" : "regenerate" }) : {}),
    // With no code (the counter could not be read) the record is still kept, under its item and generation.
    [`genlog/${code || `${pid}_${genId}`}`]: record.rtdbGenlog(full),
    "stats/generations": admin.database.ServerValue.increment(1),
    "stats/updatedAt": at,
  };
  // The call that gave back the original (before the cleaned retry) was billed too.
  for (const u of res.wastedUsages || []) {
    const w = record.generationCost({ model, usage: u, prices, fx: await fxOf(at), imageSize: (deps.generation || generation).imageSize });
    if (Number.isFinite(w.zar) && w.zar > 0) cost.zar = (Number(cost.zar) || 0) + w.zar;
  }
  if (Number.isFinite(cost.zar) && cost.zar > 0) {
    paths["stats/totalSpentZar"] = admin.database.ServerValue.increment(cost.zar);
    if (cost.estimated) paths["stats/estimatedPartZar"] = admin.database.ServerValue.increment(cost.zar);
  }
  try { await studio.withRetries(() => db.ref(core.ROOT).update(paths)); }
  catch (e) { console.error(`newArrivalsStudio: ${pid} bookkeeping write failed (lane index, ledger row, learning log, spend) — ${e.message}`); }
  // The FULL record, prompt text included, kept beside the photo (never read by the card).
  try {
    await studio.withRetries(() => bucket.file(`products/${pid}/new_arrivals/${genId}.genlog.json`).save(Buffer.from(JSON.stringify(full, null, 1)), { resumable: false, metadata: { contentType: "application/json" } }));
  } catch (e) { console.error(`newArrivalsStudio: ${pid} full record not stored — ${e.message}`); }

  // The product's photo as it is NOW (it may have been replaced while the photo was being made).
  const liveProduct = await val(db, `products/${pid}`).catch(() => product) || product;
  return {
    // The stages that ran, in order — the card checks it against what it asked for (a server older than the stage
    // pipeline answers without it and would have run Gemini alone).
    ran: ran.order,
    ok: true, pid, genId, code, seconds: Math.round((now() - t0) / 100) / 10, costZar: cost.zar, costEstimated: cost.estimated,
    // Not this run's item any more (skipped, or Junid moved on): the photo was added to it, nothing else changed.
    ...(out.mine ? {} : { addedOnly: true }),
    item: { ...core.cardItem(final), ...core.sourceFields(pid, final, liveProduct) },
  };
}

// What one run's model work may take in all (Junid, 3 Dec 2026: three minutes; it was 500 s, the function's own limit).
const RUN_BUDGET_MS = 180_000;
// How long the product-outline model may take on one photo before the frame finish goes on without it.
const OUTLINE_LIMIT_MS = 60_000;
/** fn, but its answer is awaited for at most `ms` (then it throws — the caller's own fallback takes over). */
const withinMs = (fn, ms, what) => (...args) => {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} did not answer within ${Math.round(ms / 1000)}s`)), ms); });
  return Promise.race([Promise.resolve().then(() => fn(...args)), late]).finally(() => clearTimeout(timer));
};
// The least Gemini needs to make one 4K photo (about half a minute, with room): with less left it is not started.
const GEMINI_MIN_MS = 60_000;
// What is kept back for the stages after Gemini (a Photoroom call is about five seconds; its limit and one resend fit).
const AFTER_GEMINI_MS = 40_000;

/** Photoroom's key, or "" when the secret cannot be read (Gemini alone must work whatever its state). */
const secretOr = (s) => { try { return String(s.value() || ""); } catch { return ""; } };
const photoroomKeysNow = () => ({ trial: secretOr(photoroomSandboxKey), live: secretOr(photoroomLiveKey) });

const newArrivalsStudio = onCall(
  // 2 vCPU for sharp; one generation holds ~200 MB of images. Not retried, not scheduled.
  { region: "europe-west1", memory: "2GiB", cpu: 2, timeoutSeconds: 540, concurrency: 3, maxInstances: 4, secrets: [geminiApiKey, openaiApiKey, photoroomSandboxKey, photoroomLiveKey] },
  async (request, response) => {
    await na._internals.assertNewArrivalsAccess(request);
    const emit = request.acceptsStreaming && response ? (ev) => { response.sendChunk(ev); } : () => {};
    const d = request.data || {};
    return studioGenerate(admin.database(), { pid: d.pid, method: d.method, provider: d.provider, style: d.style === "concrete" ? "concrete" : "marathon", pipeline: d.pipeline && typeof d.pipeline === "object" ? d.pipeline : null }, request.auth?.uid,
      { bucket: admin.storage().bucket(BUCKET), apiKey: geminiApiKey.value(), openaiKey: openaiApiKey.value(), photoroomKeys: photoroomKeysNow(), kit: true }, emit);
  },
);

module.exports = {
  newArrivalsStudio,
  // for tests
  _internals: { exampleFiles, studioGenerate, claim, release, landed, usdZarToday, uploadImmutable, fetchBytes, mods },
  // The engine's pieces, shared with Black Friday's generator (functions/blackFriday/generate.js):
  // the same plates, references, brand boxes, prompt config, rate and pause switch — one house look.
  engine: { mods, countPhotoroom, loadConcretePlate, cutout: cutoutForStudio, outline: outlineMask, fetchBytes, uploadImmutable, usdZarToday, atModelCall, loadRoleFile, loadExamples, libraryBox, generation, spec, prices, CONDITION_CLAUSE, BUCKET },
};
