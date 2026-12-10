// ─── BLACK FRIDAY 2026 — Generate (one AI photo, on Junid's tap) ─────────────
// bfGenerate  Junid taps Generate / Regenerate on ONE product of the Black
//             Friday card. One tap = one photo. Never automatic, never retried.
//
// ONE SHARED GENERATOR (Junid, 20 Nov 2026): every product, whatever its kind,
// is made by studio.generate (functions/newArrivals/studio/studio.mjs) — the
// SAME function New Arrivals' Generate calls, with the same deps: the
// last-good New Arrivals request (studio-2026-10-04.1: model, prompt text,
// references, layout, Gemini composing the whole photo — no plate-lock paste),
// generation.json's model and size (4K), and one finishing step (the master at
// the model's full resolution, JPEG q92). There is no Black Friday prompt, size
// or finishing of its own here. A kind with no New Arrivals plate (caps,
// perfume, bags …) is handed over as `look`, and the shared generator stages it
// (studio/staging.cjs) through that same model, size and finishing.
// A result that is really the original photo is never shown as generated: the
// shared generator refuses it before it is stored and tries ONCE more with the
// product cut out of the staff photo onto plain white (20 Nov 2026). Only if
// that is refused too does the card say "Failed, tap to retry". Junid can also
// ask for the cleaned input directly (data.input "cutout"), with an explicit
// place-it note (data.place) or a clean catalogue photo already in Storage as
// a second reference (data.secondRefUrl).
// The New Arrivals generation pause stops this too.
//
// GENERATE ON EVERY PRODUCT (Junid, 20 Nov 2026): every kind, every tab —
// New Arrivals not in the build included (their row is made from the product
// now). FROM HIS OWN PHOTO: when the product has a source photo on the card
// (photos/{pid}/srcId — Replace photo or Find online), the shared generator is
// handed THAT photo as the product photo, in place of the app's; nothing else
// about the request changes (same prompt, model, size, finishing — the prompt
// already keeps the product exactly as the photo shows it: colour, logos,
// details). An APPROVED product keeps posting its approved photo: a new photo
// is added beside it until Junid picks it.
//
// Writes only /bf_campaign_2026/photos/{pid} and stats; photos go to
// products/{pid}/black_friday/. Deploy BY NAME: firebase deploy --only functions:bfGenerate
"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const core = require("./core.cjs");
const styles = require("./styles.cjs");
const pauseSwitch = require("../newArrivals/pause.cjs");
const boxFinder = require("../boxFinder/core.cjs");
// Is this product a shoe (for Find box)? Its category (the shared generator then frames it as footwear — checked below).
const isShoe = (p) => !!p && (p.category === "Footwear" || /(^|[^a-z])(sneakers?|shoes?|boots?|slides?|loafers?|sandals?)($|[^a-z])/i.test(String(p.categoryKey || p.productType || "")));
const { isSuperAdminToken } = require("../lib/super-admins.cjs");

const geminiApiKey = defineSecret("GEMINI_API_KEY");
// Photoroom's keys live where the Gemini key lives (Secret Manager) — the same two secrets New Arrivals' studio reads.
const photoroomSandboxKey = defineSecret("PHOTOROOM_SANDBOX_KEY");
const photoroomLiveKey = defineSecret("PHOTOROOM_LIVE_KEY");
const secretOr = (s) => { try { return String(s.value() || ""); } catch { return ""; } };
const photoroom = require("../lib/photoroom.cjs");
// One run has three minutes of model work, whatever its stages (the same budget as New Arrivals' studio).
const RUN_BUDGET_MS = 180_000;
const GEMINI_MIN_MS = 60_000;

// A New Arrival not in the build (lazy: New Arrivals' module is only loaded when needed).
const naRow = (db, pid) => require("./na.cjs").campaignRowOfNa(db, pid, Date.now(), require("../newArrivals/newArrivals.js"));

let engineP = null;
const engine = () => (engineP ||= Promise.resolve().then(() => require("../newArrivals/studio.js").engine));
const val = async (db, path) => (await db.ref(path).once("value")).val();

async function claim(db, pid, uid, nowMs) {
  const ref = db.ref(`${core.ROOT}/photos/${pid}`);
  const pre = (await ref.once("value")).val();
  const out = {};
  const res = await ref.transaction((cur) => {
    out.refusal = null;
    const base = cur === null ? pre : cur;
    const p = base || {};
    if (p.generating && nowMs - Number(p.generating.at) < core.CLAIM_MS) { out.refusal = "a photo is already being made for it"; return undefined; }
    return core.withRev({ ...p, generating: { at: nowMs, by: uid || null } }, base);
  });
  const v = res && res.committed && res.snapshot && res.snapshot.val();
  if (out.refusal || !v || !v.generating || v.generating.at !== nowMs) throw new HttpsError("failed-precondition", `Can't generate — ${out.refusal || "not saved"}.`);
}

async function release(db, pid, claimAt) {
  try {
    const ref = db.ref(`${core.ROOT}/photos/${pid}`);
    const pre = (await ref.once("value")).val();
    await ref.transaction((cur) => {
      const base = cur === null ? pre : cur;
      if (!base || !base.generating || base.generating.at !== claimAt) return undefined;
      const { generating, ...rest } = base; // eslint-disable-line no-unused-vars
      return core.withRev(rest, base);
    });
  } catch (e) { console.error(`bfGenerate: ${pid} not released — ${e.message}`); }
}

/** The product after a finished photo: added to its generations and made the photo it shows (unless keepChoice). Pure. */
function landed(base, { genId, gen, claimAt, keepChoice = false }) {
  const p = base || {};
  const next = keepChoice ? { ...p, gens: { ...(p.gens || {}), [genId]: gen } } : { ...p, gens: { ...(p.gens || {}), [genId]: gen }, genId, use: "generated" };
  delete next.failed; // a photo landed: no longer "Failed, tap to retry"
  if (p.generating && p.generating.at === claimAt) delete next.generating;
  return core.withRev(next, base);
}

/**
 * deps (injectable for tests): { bucket, apiKey, now(), engine?, image?, fetchBytes?, assets?, correct?, sharp?, fx? }
 * → { ok, pid, genId, kind, costZar, width, height, mime }
 */
async function bfGenerate(db, { pid, section, input = "photo", place = false, secondRefUrl = null, style = "marathon", pipeline: pipelineAsked = null, boxKey = null }, uid, deps, emit = () => {}) {
  if (!["photo", "cutout"].includes(input)) throw new HttpsError("invalid-argument", "input is photo or cutout.");
  if (await pauseSwitch.isPaused(db, "generation")) throw new HttpsError("failed-precondition", "Paused — generation is switched off on the New Arrivals card.");
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Not a product id.");
  const order = core.SECTIONS.includes(section) ? [section, ...core.SECTIONS.filter((s) => s !== section)] : core.SECTIONS;
  let item = null;
  for (const s of order) { item = await val(db, `${core.ROOT}/items/${s}/${pid}`); if (item) break; }
  // A New Arrival not in the build: its row made from the product now.
  if (!item && deps.naRow) item = await deps.naRow(pid).catch(() => null);
  // A BF Candidates row (slow stock on the in-store sale card) that is not in the campaign build: Generate works
  // on it too (Junid 23 Nov: 3 of 775 candidates were refused). Only its kind is needed; the rest is the product's.
  if (!item) { const cand = await val(db, `bf_sales_2026/candidates/items/${pid}`); if (cand) item = { kind: cand.kind || "clothing" }; }
  if (!item) throw new HttpsError("invalid-argument", "That product is not in the campaign.");
  const product0 = await val(db, `products/${pid}`);
  if (!product0) throw new HttpsError("failed-precondition", "Can't generate — the product record no longer exists.");
  // His own photo, when he chose one: the shared generator's source rule picks it up as the product photo.
  const photoNode = await val(db, `${core.ROOT}/photos/${pid}`);
  const source = core.sourceOf(photoNode);
  const product = source ? { ...product0, photoUrl: source.url, photoUrlOriginal: null, photoSourceUrl: null } : product0;
  // Approved now with the photo it shows: the new photo waits beside it (the approved photo keeps posting).
  const pickNow = await val(db, `${core.ROOT}/picks/${pid}`);
  const keepChoice = !!pickNow && pickNow.state === "approved" && (pickNow.src === "na" || core.isApproved(pickNow, photoNode));
  const kind = item.kind || "clothing";
  // FIND BOX (Junid, 5 Dec 2026): the brand box he picked on the card (box_finder/brands/{key}/chosen, written only by
  // boxFind) goes in as the shoe's BOX PHOTO and replaces a plain or brown box. Shoes only; read before anything is claimed.
  let brandBox = null;
  let rememberBox = null;
  if (boxKey !== null && boxKey !== undefined) {
    if (!boxFinder.KEY_RE.test(String(boxKey))) throw new HttpsError("invalid-argument", "Not a brand box.");
    if (style === "concrete") throw new HttpsError("failed-precondition", "Can't generate — Find box makes a Marathon photo; choose Marathon.");
    if (kind !== "sneakers" && !isShoe(product0)) throw new HttpsError("failed-precondition", "Can't generate — Find box is for shoes only.");
    // S38-BOXFIX: the box the BRAND BOX LIBRARY gives this product (its own, its style code's, its model's, its
    // brand's) when it is of that brand; else the box picked with Find box. Kept for the product and its style code.
    // (A failed library read fails the request — never a lower-priority box in its place. The box is kept for the
    // product only AFTER the photo is made — CodeRabbit, PR #1131.)
    const lib = await boxFinder.library.resolve(db, pid).catch(() => { throw new HttpsError("unavailable", "Can't generate — the box library could not be read. Tap again."); });
    let chosen = lib.box && lib.product && lib.product.key === String(boxKey) ? { ...lib.entry, url: lib.box.url, brand: lib.product.brand } : null;
    if (chosen) rememberBox = () => boxFinder.library.rememberFor(db, pid, lib.product, { ...lib.entry, key: lib.product.key, brand: lib.product.brand }).catch(() => {});
    else chosen = await val(db, `${boxFinder.ROOT}/brands/${boxKey}/chosen`);
    if (!chosen || !chosen.url) throw new HttpsError("failed-precondition", "Can't generate — no box has been picked for that brand yet. Tap Find box, then tap a box.");
    brandBox = { url: String(chosen.url), key: String(boxKey), id: chosen.id || null, brand: chosen.brand || null, sourceUrl: chosen.sourceUrl || null };
  }
  const e = deps.engine || await engine();
  const mods = await e.mods();
  const { studio, gemini, record, compose, stages: stageRun, stageLib, prStages } = mods;
  // Find box: the shoe must be framed as footwear by the shared generator (the only request that takes the box) —
  // refused before anything is claimed or paid, never a photo made without the box he picked.
  if (brandBox && compose.kindFor(kind === "sneakers" && !compose.kindFor(product) ? { ...product, categoryKey: "sneakers" } : product) !== "footwear") {
    throw new HttpsError("failed-precondition", "Can't generate — this product is not framed as a shoe, so Find box can't be used on it.");
  }
  // THE STAGE PIPELINE ON EVERY PRODUCT (Junid, 3 Dec 2026: "non clothing product to get the same treatment as
  // clothing … ironing and ghost for bags and sneakers"): Ironing / Ghost Mannequin before Gemini, exactly as New
  // Arrivals' studio runs them (studio/stages.mjs). With no pipeline sent, or Gemini alone: this Generate, unchanged.
  const pipeline = pipelineAsked && typeof pipelineAsked === "object" ? stageLib.setGeminiStyle(stageLib.normalizePipeline(pipelineAsked), style === "concrete" ? "concrete" : "marathon") : null;
  const stageOrder = pipeline ? stageLib.enabledStages(pipeline).map((x) => x.stage) : [stageLib.STAGE_GEMINI];
  const usesPr = !!pipeline && stageLib.usesPhotoroom(pipeline);
  // On this card the photo is always Gemini's: Photoroom's stages prepare the product, Gemini finishes it.
  if (pipeline && !stageOrder.length) throw new HttpsError("invalid-argument", "Can't generate — no stage is switched on. Turn on at least one.");
  if (pipeline && stageOrder[stageOrder.length - 1] !== stageLib.STAGE_GEMINI) throw new HttpsError("failed-precondition", "Can't generate — Gemini runs last on this card. Turn Gemini on, after Ironing or Ghost.");
  const prMode = pipeline ? stageLib.modeOf(pipeline) : null;
  const prKeys = deps.photoroomKeys || {};
  // (The free slot only ever holds a SANDBOX key — the same rule as New Arrivals' studio.)
  const prKey = !usesPr ? "" : prMode === stageLib.MODE_LIVE ? prKeys.live : photoroom.isSandboxKey(prKeys.trial) ? prKeys.trial : "";
  const sandbox = usesPr && (prMode === stageLib.MODE_TRIAL || photoroom.isSandboxKey(prKey));
  const prCount = { calls: 0, ok: 0 };
  const runUntil = Date.now() + RUN_BUDGET_MS;
  const msLeft = () => runUntil - Date.now();
  const beforeCall = async () => { if (await pauseSwitch.isPaused(db, "generation")) { const pe = new Error("generation is paused"); pe.plain = "generation was paused, so this stage was not sent"; throw pe; } };
  const stageRunners = !usesPr ? null : deps.stageRunners || prStages.photoroomRunners({ apiKey: prKey, counter: prCount, msLeft, watermarked: sandbox, beforeCall, ...(deps.photoroomNet || {}) });
  // Photoroom asked for but not connected: refused here, before anything is claimed or any model is called.
  if (usesPr && !stageRunners) throw new HttpsError("failed-precondition", "Can't generate — Photoroom is not connected. Switch Ironing and Ghost off, or add its key.");
  const sharp = deps.sharp || require("sharp");
  const now = deps.now || (() => Date.now());
  const fxAt = (t) => (deps.fx ? deps.fx(t) : e.usdZarToday(db, t)).catch(() => ({ rate: e.prices.usdToZar, fallback: true }));
  const keepFailedCost = async (usages) => {
    for (const u of usages) {
      if (!u) continue;
      const c = record.generationCost({ model: e.generation.imageModel, usage: u, prices: e.prices, fx: await fxAt(now()), imageSize: e.generation.imageSize });
      if (Number.isFinite(c.zar) && c.zar > 0) await db.ref(`${core.ROOT}/stats`).update({ failedZar: admin.database.ServerValue.increment(c.zar) }).catch(() => {});
    }
  };
  const t0 = now();
  await claim(db, pid, uid, t0);
  const genId = `g${t0}`;
  const model = e.generation.imageModel;
  const bucket = deps.bucket;
  let res, final = null, ran = null;
  try {
    // Sneakers and clothing: the product's own category whenever New Arrivals can frame it; only an unknown
    // one is mapped to a plate. Every other kind: the shared generator's staging for that kind (`look`).
    const established = styles.ESTABLISHED.includes(kind);
    const asProduct = !established || compose.kindFor(product) ? product
      : { ...product, categoryKey: kind === "sneakers" ? "sneakers" : styles.clothingKeyFor(product.categoryKey) };
    const upload = async (p, buf, mime) => {
      const bfPath = String(p).replace("/new_arrivals/", "/black_friday/");
      const r = await e.uploadImmutable(bucket, bfPath, buf, mime);
      if (/\/gen_\d+\.(png|jpg|webp)$/.test(bfPath)) { const m = await sharp(buf).metadata().catch(() => ({})); final = { width: m.width || null, height: m.height || null, mime, bytes: buf.length }; }
      return r;
    };
    const args = {
      item: { pid, categoryKey: asProduct.categoryKey || null, name: product.name || null }, product: asProduct, genId, method: "full", provider: "gemini",
      // Marathon (the house style as it is) or Concrete (the fixed Concrete plate, clothing only).
      style: style === "concrete" ? "concrete" : "marathon",
      look: established ? null : kind, input, placeNote: place === true, ...(brandBox ? { brandBox } : {}), secondRef: secondRefUrl ? { url: String(secondRefUrl) } : null, emit,
      deps: {
        fetchBytes: deps.fetchBytes || e.fetchBytes,
        loadPlate: (k) => e.loadRoleFile(bucket, compose.ROLES[k].plate, compose.forModel),
        loadConcretePlate: deps.loadConcretePlate || ((which) => e.loadConcretePlate(db, bucket, which)),
        loadReference: (k) => (compose.ROLES[k].reference ? e.loadRoleFile(bucket, compose.ROLES[k].reference, compose.forModel) : null),
        loadPlateFile: (file) => e.loadRoleFile(bucket, file, compose.forModel),
        libraryBox: (k) => e.libraryBox(bucket, k),
        loadExamples: (k, { brand = null } = {}) => e.loadExamples(bucket, compose.forModel, brand),
        ...(deps.assets || {}),
        // New Arrivals' own settings: the same objects New Arrivals' Generate passes. Nothing of Black Friday's.
        spec: e.spec, generation: e.generation, conditionClause: e.CONDITION_CLAUSE,
        ...(deps.correct ? { correct: deps.correct } : {}),
        image: e.atModelCall(db, deps.image || ((m, p, c, o) => {
          // After Photoroom's stages Gemini gets what is left of the run's three minutes — and is not started at
          // all with under a minute of it (said plainly; nothing is charged).
          if (usesPr && msLeft() < GEMINI_MIN_MS) { const te = new Error("the steps before it took too long, so the photo was not started — tap Generate again"); te.studioRefusal = true; throw te; }
          return gemini.streamImage(m, p, c, { ...o, apiKey: deps.apiKey, ...(usesPr ? { timeoutMs: Math.min(gemini.IMAGE_TIMEOUT_MS, msLeft()) } : {}) });
        })),
        cutout: deps.cutout || e.cutout,
        // The product's outline for the frame headroom check (a test may pass its own or null).
        outline: "outline" in deps ? deps.outline : e.outline,
        upload, now, log: (m) => console.warn(`bfGenerate: ${pid} — ${m}`),
        // The Style Kit Catalogue + the drift check (studio/kit.mjs) — the same two deps New Arrivals passes.
        ...(deps.kit === true ? mods.kit.studioKitDeps({ db, apiKey: deps.apiKey, fetchBytes: deps.fetchBytes || e.fetchBytes, log: (m) => console.warn(`bfGenerate: ${pid} — ${m}`) }) : (deps.kit || {})),
      },
    };
    if (usesPr) {
      // The chain: each Photoroom stage's photo is the next stage's "original"; Gemini (the shared generator, with
      // this very `args`) makes the photo. A stage that fails stops the run before Gemini is ever called.
      ran = await stageRun.generateStaged({ pipeline, generate: studio.generate, runners: stageRunners, args });
      res = ran.res;
    } else res = await studio.generate(args);
  } catch (err) {
    const status = Number(err.status) || 0;
    // A Photoroom stage that failed: said by name (Gemini was never called, so nothing was charged for a photo).
    const prFailed = err.stage && err.stage.stage !== stageLib.STAGE_GEMINI;
    const countPr = async (t) => { try { await e.countPhotoroom(db, t, sandbox ? "trial" : "live", prCount.ok); } catch { /* the count never costs the run */ } };
    const reason = prFailed ? `${stageLib.STAGE_LABEL[err.stage.stage]} failed (${stageRun.stageWhy(err)}) — Gemini was not called; tap Generate to try again`
      : err.echo ? "Failed, tap to retry — the model gave back the original photo, so nothing was kept"
      : err.paid && err.concrete ? `${err.message} — it was charged; tap Generate to make another`
      : err.paid ? "the photo was made but could not be stored — it was charged; tap Generate to make another"
      : err.studioRefusal ? err.message
      : err.guard ? `${err.message} — no photo was kept; tap Generate to try again`
      : err.notAnImage ? "Gemini answered with words, not a photo — no photo was kept or counted as made; tap Generate to try again"
      : err.refusal ? "Gemini declined to make this photo"
      : status === 402 ? "the Gemini prepaid credit has run out — top it up in Google AI Studio, then tap Generate again"
      : status === 429 || status === 503 ? "the photo service is busy — tap Generate again"
      : status === 504 ? "Gemini was stopped — it reached the 3-minute limit before a photo arrived — it may still have been charged; tap Generate to try again"
      : "the photo could not be made — tap Generate again";
    await release(db, pid, t0);
    if (usesPr) {
      await countPr(now());
      // Paid Photoroom calls that returned a photo before the run failed are spent all the same (an estimate).
      if (prCount.ok > 0 && !sandbox) {
        const pr = stageRun.photoroomCost(prCount.ok, await fxAt(now()), e.prices);
        if (pr.zar > 0) await db.ref(`${core.ROOT}/stats`).update({ spentZar: admin.database.ServerValue.increment(pr.zar) }).catch(() => {});
      }
    }
    console.error(`bfGenerate: ${pid} (${kind}) failed${err.paid ? " AFTER the image was made" : ""} — ${err.message}`);
    // The card shows "Failed, tap to retry" from this mark; the next successful photo clears it.
    await db.ref(`${core.ROOT}/photos/${pid}/failed`).set({ at: now(), reason: String(reason).slice(0, 200) }).catch(() => {});
    if (err.echo || err.wastedUsages) {
      // Nothing charged to the item or the card's AI spend; the provider's real cost (a whole image each) is kept apart.
      await keepFailedCost([...(err.wastedUsages || []), ...(err.echo ? [err.usage] : [])]);
    }
    if (!err.echo && (err.paid || err.usage)) {
      const fx = await fxAt(now());
      const lost = err.paid ? record.generationCost({ model, usage: err.usage, prices: e.prices, fx, imageSize: e.generation.imageSize }) : null;
      const zar = lost ? lost.zar : record.failedCallZar({ model, usage: err.usage, prices: e.prices, fx });
      if (Number.isFinite(zar) && zar > 0) await db.ref(`${core.ROOT}/stats`).update({ spentZar: admin.database.ServerValue.increment(zar) }).catch(() => {});
    }
    throw new HttpsError(err.studioRefusal ? "failed-precondition" : status === 402 ? "resource-exhausted" : status === 429 || status === 503 ? "unavailable" : "internal", `No photo — ${reason}.`);
  }

  await keepFailedCost(res.wastedUsages || []);
  const at = now();
  const cost = record.generationCost({ model, usage: res.usage, prices: e.prices, fx: await fxAt(at), imageSize: e.generation.imageSize });
  // A call WE closed (gemini-stream: one photo per call) never sent its closing bill: never below one photo at list
  // price, and marked as an estimate.
  if (res.trace?.streamCutShort) {
    const floor = record.generationCost({ model, usage: null, prices: e.prices, fx: await fxAt(at), imageSize: e.generation.imageSize });
    if (!(Number(cost.zar) >= floor.zar)) Object.assign(cost, floor);
    cost.estimated = true;
  }
  // Photoroom's part: the free key is counted, not costed; a paid call at its rough list price (an estimate).
  if (usesPr) {
    if (prCount.ok > 0 && !sandbox) {
      const pr = stageRun.photoroomCost(prCount.ok, await fxAt(at), e.prices);
      cost.zar = Math.round(((Number(cost.zar) || 0) + pr.zar) * 100) / 100;
      cost.estimated = true;
    }
    try { await e.countPhotoroom(db, at, sandbox ? "trial" : "live", prCount.ok); } catch { /* the count never costs the photo */ }
  }
  const gen = {
    url: res.generated.url, path: res.generated.path || null, at, model, imageSize: e.generation.imageSize, kind,
    pipeline: "shared", finish: studio.SHARED_FINISH, ...(res.look ? { look: res.look } : {}),
    // Which look made it (Concrete: the fixed plate and its version).
    ...(res.style === "concrete" ? { style: "concrete", plate: res.plate, plateVersion: res.plateVersion || null } : {}),
    // The house style, on every photo (Junid, 30 Nov 2026) — the card's small Marathon / Concrete label.
    houseStyle: res.style === "concrete" ? "concrete" : "marathon",
    input: res.input || "photo", ...(res.echoFallback ? { echoFallback: true } : {}), ...(res.placeNote ? { placeNote: true } : {}), ...(res.secondRef ? { secondRef: res.secondRef } : {}),
    costZar: Number.isFinite(cost.zar) ? cost.zar : null, costEstimated: !!cost.estimated,
    ...(final || {}), ...(res.note ? { note: res.note } : {}), ...(res.qualityFlag ? { qualityFlag: res.qualityFlag } : {}),
    // The stages that ran, each with its photo (the card can show them), and which Photoroom key made them.
    ...(ran ? { stages: ran.steps, chain: res.pipeline || null, photoroomMode: sandbox ? "trial" : "live", photoroomCalls: prCount.ok } : {}),
    ...(source ? { fromSrc: source.id, fromSrcKind: source.src } : {}),
    // Which brand box it was made with (Find box), with where that box photo came from.
    ...(brandBox && res.box && res.box.mode === "brand" ? { brandBox: { key: brandBox.key, ...(brandBox.id ? { id: brandBox.id } : {}), ...(brandBox.brand ? { brand: brandBox.brand } : {}), ...(brandBox.sourceUrl ? { sourceUrl: brandBox.sourceUrl } : {}) } } : {}),
    ...(res.styleKit ? { styleKit: res.styleKit } : {}), ...(res.drift ? { drift: res.drift } : {}), ...(res.fidelity ? { fidelity: res.fidelity } : {}), ...(res.driftFallback ? { driftFallback: res.driftFallback } : {}),
  };
  for (const [k, v] of Object.entries(gen)) if (v === null || v === undefined) delete gen[k];
  const ref = db.ref(`${core.ROOT}/photos/${pid}`);
  const pre = (await ref.once("value")).val();
  let saved = null;
  try {
    const done = await studio.withRetries(() => ref.transaction((cur) => {
      const base = cur === null ? pre : cur;
      if (base && base.gens && base.gens[genId]) return undefined;
      return landed(base, { genId, gen, claimAt: t0, keepChoice });
    }));
    saved = done && done.snapshot && done.snapshot.val();
  } catch (err) { console.error(`bfGenerate: ${pid} landing failed — ${err.message}`); }
  await db.ref(`${core.ROOT}/stats`).update({
    ...(Number.isFinite(cost.zar) && cost.zar > 0 ? { spentZar: admin.database.ServerValue.increment(cost.zar) } : {}),
    generations: admin.database.ServerValue.increment(1),
  }).catch((err) => console.error(`bfGenerate: ${pid} spend not counted — ${err.message}`));
  if (!saved || !saved.gens || !saved.gens[genId]) {
    await release(db, pid, t0);
    throw new HttpsError("internal", `No photo — the photo was made (${res.generated.path}) but could not be put on the card. It was charged; tap Generate to make another.`);
  }
  await db.ref(`${core.ROOT}/decisions`).push().set({ at: t0, by: uid || null, action: "generate", pid, genId, kind }).catch(() => {});
  if (rememberBox) await rememberBox();
  return { ok: true, pid, genId, kind, url: gen.url, costZar: gen.costZar || null, costEstimated: gen.costEstimated === true, width: gen.width || null, height: gen.height || null, mime: gen.mime || null, ...(source ? { fromSrc: source.id } : {}), ...(keepChoice ? { keptApproved: true } : {}), ran: stageOrder };
}

const bfGenerateFn = onCall(
  { region: "europe-west1", memory: "2GiB", cpu: 2, timeoutSeconds: 540, concurrency: 3, maxInstances: 3, secrets: [geminiApiKey, photoroomSandboxKey, photoroomLiveKey], invoker: "public" },
  async (request, response) => {
    if (!isSuperAdminToken(request.auth && request.auth.token)) throw new HttpsError("permission-denied", "The Black Friday card is Junid's.");
    const emit = request.acceptsStreaming && response ? (ev) => { response.sendChunk(ev); } : () => {};
    const d = request.data || {};
    const e = await engine();
    return bfGenerate(admin.database(), { pid: d.pid, section: d.section, input: d.input === "cutout" ? "cutout" : "photo", place: d.place === true, secondRefUrl: typeof d.secondRefUrl === "string" ? d.secondRefUrl : null, style: d.style === "concrete" ? "concrete" : "marathon", pipeline: d.pipeline && typeof d.pipeline === "object" ? d.pipeline : null, boxKey: typeof d.boxKey === "string" && d.boxKey ? d.boxKey : null }, request.auth.uid,
      { bucket: admin.storage().bucket(e.BUCKET), apiKey: geminiApiKey.value(), photoroomKeys: { trial: secretOr(photoroomSandboxKey), live: secretOr(photoroomLiveKey) }, naRow: (pid) => naRow(admin.database(), pid), kit: true }, emit);
  },
);

module.exports = { bfGenerate: bfGenerateFn, _internals: { bfGenerate, landed, claim, release } };
