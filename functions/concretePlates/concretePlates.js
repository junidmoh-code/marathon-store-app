// ── CONCRETE PLATES — make, approve, remake (Junid, 30 Nov 2026) ─────────────
// The fixed Concrete backgrounds (newArrivals/studio/concrete.mjs): PLATE-SINGLE, PLATE-SET and PLATE-BAG. A plate
// is made ONCE from Junid's Concrete reference photo with ONE Gemini call that removes the product and keeps the
// stand / hangers / plinth; it waits on the House Styles page until Junid approves it. Only the APPROVED plate is
// ever used for a real product.
//
// TEST (Junid, 30 Nov 2026): right after a plate is made, one test photo is made on the DRAFT plate for a sample
// product (the real Concrete pipeline, one paid Gemini call). It is stored ONLY on the plate record (draft.test) and
// under products/concrete-plates/{which}/ — never on the product, the BF card, New Arrivals or Shopify.
//
//   /config/concrete_plates/{single|set|bag} = {
//     approved: { url, path, sourceUrl, sourcePath, spec, specSource, boxes, version, madeAt, madeBy, approvedAt, approvedBy, costZar, model } | null,
//     draft:    { …the same, without approvedAt/By, test? } | null, // the newest plate, awaiting Junid
//               test = { url, path, whiteUrl, pid, name, at, costZar } | { error, pid, name, at, costZar }
//     previous: { …the last approved plate }                       // kept, never deleted
//     making:   { at, by, what: "plate" | "test" } | null          // one make (or test) at a time
//   }
// Files: products/concrete-plates/{which}/source-<ts>.jpg (his photo), plate-<ts>.png (the plate, lossless),
//        test-<ts>.jpg (the test photo) and test-<ts>-white.jpg (Gemini's cleaned product on white).
// Admin SDK only: no database rule is needed (the page reads and writes through this callable).
//   firebase deploy --only functions:concretePlates
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const pauseSwitch = require("../newArrivals/pause.cjs");
const { isSuperAdminToken } = require("../lib/super-admins.cjs");

const geminiApiKey = defineSecret("GEMINI_API_KEY");
const MAKING_STALE_MS = 10 * 60 * 1000;
const MAX_UPLOAD_BYTES = 9 * 1024 * 1024;

let engineP = null;
const engine = () => (engineP ||= Promise.resolve().then(() => require("../newArrivals/studio.js").engine));
let concreteP = null;
const concreteMod = () => (concreteP ||= import("../newArrivals/studio/concrete.mjs"));

/** The owners only (Junid / Jafer — lib/super-admins.cjs): a plate costs a Gemini call and drives every Concrete photo. */
async function assertPlateAccess(db, request) {
  const t = request.auth && request.auth.token;
  if (!t || (t.firebase && t.firebase.sign_in_provider === "anonymous")) throw new HttpsError("unauthenticated", "Sign in first.");
  if (isSuperAdminToken(t)) return;
  throw new HttpsError("permission-denied", "Only Junid can make or approve the Concrete plates.");
}

/** The page's view of one plate record (no internals). Pure. */
function viewOf(rec) {
  const test = (t) => (t ? { url: t.url || null, whiteUrl: t.whiteUrl || null, error: t.error || null, pid: t.pid || null, name: t.name || null, at: t.at || null, costZar: t.costZar ?? null } : null);
  const pick = (r) => (r ? { url: r.url || null, sourceUrl: r.sourceUrl || null, spec: r.spec || null, specSource: r.specSource || null, version: r.version || null,
    madeAt: r.madeAt || null, approvedAt: r.approvedAt || null, costZar: r.costZar ?? null, test: test(r.test) } : null);
  const making = rec && rec.making && Date.now() - Number(rec.making.at) < MAKING_STALE_MS ? { at: rec.making.at, what: rec.making.what || "plate" } : null;
  return { approved: pick(rec && rec.approved), draft: pick(rec && rec.draft), making };
}

/** Take the plate's one-at-a-time lock (a make or a test). → true, or false when one is already running. */
async function claimMaking(ref, t0, uid, what) {
  const claim = await ref.transaction((cur) => {
    const base = cur || {};
    if (base.making && t0 - Number(base.making.at) < MAKING_STALE_MS) return undefined;
    return { ...base, making: { at: t0, by: uid || null, what } };
  });
  const v = claim.committed && claim.snapshot.val();
  return !!(v && v.making && v.making.at === t0);
}
/** Release the lock this run holds (never another's). The first pass runs on null — undefined there would abort. */
const releaseMaking = (ref, t0) => ref.child("making").transaction((m) => (m === null ? null : m.at === t0 ? null : undefined)).catch(() => {});

/** The USD→ZAR rate for a cost, READ ONLY (the test writes nothing outside the plate record). */
async function fxReadOnly(db, e, nowMs) {
  try {
    const day = new Date(nowMs).toISOString().slice(0, 10);
    const cached = (await db.ref(`bf_campaign_2026/fx/${day}`).once("value")).val();
    if (cached && Number(cached.rate) > 0) return cached;
  } catch { /* the configured rate below */ }
  return { rate: e.prices.usdToZar, fallback: true };
}

const BF_ROOT = "bf_campaign_2026";
const SAMPLE_MAX_READS = 30;
// The Black Friday build's kinds that stand on PLATE-BAG (blackFriday/core.cjs KIND_LABEL), real bags first.
const STANDING_KINDS = ["bags", "headwear", "belts", "sunglasses", "watches", "jewellery", "perfume", "accessories"];

/**
 * A sample product for a plate's test photo, from the Black Friday campaign's own nodes (items/main, then picks —
 * never a whole /products read): a product whose category routes to `which` and that has a photo to work from.
 * Each candidate's own products/{pid} is read (at most SAMPLE_MAX_READS). → { pid, product } | null
 */
async function pickSample(db, c, which, originalUrlOf) {
  const rows = [];
  const main = (await db.ref(`${BF_ROOT}/items/main`).once("value")).val() || {};
  for (const [pid, it] of Object.entries(main)) if (it && typeof it === "object") rows.push({ pid, kind: it.kind || "clothing", qty: Number(it.qty) || 0, photo: !!it.photo });
  if (!rows.length) {
    const picks = (await db.ref(`${BF_ROOT}/picks`).once("value")).val() || {};
    for (const [pid, pk] of Object.entries(picks)) if (pk && pk.state === "approved") rows.push({ pid, kind: pk.kind || "clothing", qty: 0, photo: true });
  }
  const want = which === "bag" ? (k) => STANDING_KINDS.indexOf(k) : (k) => (k === "clothing" ? 0 : -1);
  const ranked = rows.filter((r) => r.photo && want(r.kind) >= 0 && /^[A-Za-z0-9_-]{1,64}$/.test(r.pid))
    .sort((a, b) => want(a.kind) - want(b.kind) || b.qty - a.qty || (a.pid < b.pid ? -1 : 1));
  // A set is rarer than a single garment: the set plate looks further (architect review), every read one product.
  const reads = which === "set" ? SAMPLE_MAX_READS * 4 : SAMPLE_MAX_READS;
  for (const r of ranked.slice(0, reads)) {
    const product = (await db.ref(`products/${r.pid}`).once("value")).val();
    if (!product) continue;
    const route = c.concretePlateFor(product);
    const fits = which === "bag" ? route === "bag" : route === which;
    if (fits && originalUrlOf({ pid: r.pid }, product)) return { pid: r.pid, product };
  }
  return null;
}

/**
 * deps (injectable): { bucket, apiKey, now(), image?(model, parts, cfg, opts), fx? }
 * data: { action: "get" | "make" | "test" | "approve" | "discard", which: "single" | "set" | "bag",
 *         image?: base64 JPEG/PNG (make, a new photo), refPath?: a houseStyles/concrete/{clothing|bags|caps|accessories}/…
 *         photo (make, from the House Styles page), version? (approve / discard / test), pid? (test: the sample product) }
 */
async function concretePlates(db, data, uid, deps) {
  const c = await concreteMod();
  const action = String((data && data.action) || "get");
  if (action === "get") {
    const all = (await db.ref(c.CONFIG_PATH).once("value")).val() || {};
    return { ok: true, plates: Object.fromEntries(c.PLATE_KEYS.map((k) => [k, { ...viewOf(all[k]), label: c.PLATES[k].label, what: c.PLATES[k].what, from: c.PLATES[k].from }])) };
  }
  const which = String((data && data.which) || "");
  if (!c.PLATES[which]) throw new HttpsError("invalid-argument", `which is ${c.PLATE_KEYS.join(", ")}.`);
  const ref = db.ref(`${c.CONFIG_PATH}/${which}`);
  const now = deps.now || (() => Date.now());

  if (action === "approve" || action === "discard") {
    // The plate Junid looked at: a remake that finished meanwhile (or another tab) must never be approved unseen.
    const seen = data && data.version ? String(data.version) : null;
    if (action === "approve" && !seen) throw new HttpsError("invalid-argument", "Which plate? (version)");
    const out = {};
    const res = await ref.transaction((cur) => {
      out.why = null; out.done = false;
      if (cur === null) return null; // the optimistic first pass (or truly nothing there): never abort on it
      if (!cur.draft) { out.why = "there is no new plate waiting"; return undefined; }
      if (seen && cur.draft.version !== seen) { out.why = "the new plate changed since you looked — look at it again"; return undefined; }
      out.done = true;
      if (action === "discard") return { ...cur, draft: null };
      return { ...cur, previous: cur.approved || cur.previous || null, approved: { ...cur.draft, approvedAt: now(), approvedBy: uid || null }, draft: null };
    });
    // (A discarded draft that was the record's only field leaves the node empty — RTDB removes it, so the snapshot
    // is null. That is a successful discard, not "nothing to discard". An approve always leaves `approved`.)
    if (!out.why && !out.done) out.why = "there is no new plate waiting"; // the record was empty: only the null pass ran
    if (out.why || !res.committed || (action === "approve" && !res.snapshot.val())) throw new HttpsError("failed-precondition", `Can't ${action} — ${out.why || "nothing to " + action}.`);
    return { ok: true, which, plate: viewOf(res.snapshot.val()) };
  }
  if (action === "test") return testPlate(db, c, { which, ref, data, uid, deps, now });
  if (action !== "make") throw new HttpsError("invalid-argument", "action is get, make, test, approve or discard.");

  if (await pauseSwitch.isPaused(db, "generation")) throw new HttpsError("failed-precondition", pauseSwitch.PAUSED_MESSAGE);
  // One plate at a time (a double tap must not pay twice).
  const t0 = now();
  if (!(await claimMaking(ref, t0, uid, "plate"))) throw new HttpsError("failed-precondition", "A plate is already being made — wait for it to finish.");
  const cur = (await ref.once("value")).val() || {};
  const release = () => releaseMaking(ref, t0);
  try {
    const e = await engine();
    const { gemini, record, compose } = await e.mods();
    const sharp = require("sharp");
    const bucket = deps.bucket;
    // The reference photo: a new one from the page, else the one this plate was last made from (Remake).
    let refBuf, sourcePath, sourceUrl;
    if (data.refPath) {
      // A Concrete reference photo from the House Styles page (houseStyles callable) — Clothing for PLATE-SINGLE /
      // PLATE-SET, Bags (or Caps / Accessories) for PLATE-BAG: copied beside the plate as its source, so deleting it
      // from House Styles never breaks Remake.
      const { REF_PATH_RE } = require("../houseStyles/houseStyles.js");
      const rp = String(data.refPath);
      const groups = c.PLATES[which].groups || ["clothing"];
      if (!REF_PATH_RE.test(rp) || !groups.some((g) => rp.startsWith(`houseStyles/concrete/${g}/`))) {
        throw new HttpsError("invalid-argument", `Pick one of the Concrete ${groups.map((g) => g[0].toUpperCase() + g.slice(1)).join(" / ")} reference photos.`);
      }
      [refBuf] = await bucket.file(rp).download().catch((err) => {
        // Only a missing object is "gone"; a passing Storage error goes to the handler below (it says tap again).
        if (Number(err && err.code) === 404) throw new HttpsError("not-found", "That reference photo is gone — upload it again.");
        throw err;
      });
      refBuf = await sharp(refBuf).rotate().jpeg({ quality: 95 }).toBuffer();
      const up = await e.uploadImmutable(bucket, `${c.PLATE_STORAGE}/${which}/source-${t0}.jpg`, refBuf, "image/jpeg");
      sourcePath = up.path; sourceUrl = up.url;
    } else if (data.image) {
      const b64 = String(data.image).replace(/^data:[^,]*,/, "");
      refBuf = Buffer.from(b64, "base64");
      if (!refBuf.length || refBuf.length > MAX_UPLOAD_BYTES) throw new HttpsError("invalid-argument", "The photo must be a JPEG or PNG under 9 MB.");
      const m0 = await sharp(refBuf).metadata().catch(() => ({}));
      if (!m0.width || !m0.height) throw new HttpsError("invalid-argument", "That file is not a photo.");
      refBuf = await sharp(refBuf).rotate().jpeg({ quality: 95 }).toBuffer();
      const up = await e.uploadImmutable(bucket, `${c.PLATE_STORAGE}/${which}/source-${t0}.jpg`, refBuf, "image/jpeg");
      sourcePath = up.path; sourceUrl = up.url;
    } else {
      const last = cur.draft || cur.approved || cur.previous;
      if (!last || !last.sourcePath) throw new HttpsError("failed-precondition", "Add Junid's reference photo first.");
      [refBuf] = await bucket.file(last.sourcePath).download();
      sourcePath = last.sourcePath; sourceUrl = last.sourceUrl;
    }
    const rm = await sharp(refBuf).metadata();
    const refInfo = { width: rm.width, height: rm.height };
    const model = e.generation.imageModel;
    const parts = [gemini.textPart(c.platePrompt(which)), gemini.textPart("THE PHOTOGRAPH:"), gemini.imagePart(await compose.forModel(refBuf, 3072))];
    const imageConfig = { aspectRatio: compose.closestAspect(rm.width, rm.height), imageSize: e.generation.imageSize };
    const image = deps.image || ((m, p, cfg, o) => gemini.streamImage(m, p, cfg, { ...o, apiKey: deps.apiKey }));
    const gen = await e.atModelCall(db, image)(model, parts, imageConfig, {});
    const plate = await c.plateFromModel(gen.buffer, refInfo);
    const measured = await c.measureSpec(refBuf, plate, which);
    const up = await e.uploadImmutable(bucket, `${c.PLATE_STORAGE}/${which}/plate-${t0}.png`, plate.buffer, "image/png");
    const fx = await (deps.fx ? deps.fx(t0) : e.usdZarToday(db, t0)).catch(() => ({ rate: e.prices.usdToZar, fallback: true }));
    const cost = record.generationCost({ model, usage: gen.usage, prices: e.prices, fx, imageSize: e.generation.imageSize });
    const draft = {
      url: up.url, path: up.path, width: plate.width, height: plate.height, sourceUrl, sourcePath,
      spec: measured.spec, specSource: measured.source, boxes: measured.boxes,
      version: `v${t0}`, madeAt: now(), madeBy: uid || null, model, promptVersion: c.PLATE_PROMPT_VERSION,
      costZar: Number.isFinite(cost.zar) ? Math.round(cost.zar * 100) / 100 : null,
    };
    // Only while this make still holds the lock: a make that outlived the stale window never overwrites a newer one.
    const fin = await ref.transaction((x) => (x === null ? { draft, making: null } : x.making && x.making.at === t0 ? { ...x, draft, making: null } : undefined));
    if (!fin.committed) throw new HttpsError("aborted", "Another plate was started meanwhile — this one was not kept.");
    return { ok: true, which, plate: viewOf(fin.snapshot.val()) };
  } catch (err) {
    await release();
    if (err instanceof HttpsError) throw err;
    console.error(`concretePlates: ${which} make failed — ${err.message}`);
    const status = Number(err.status) || 0;
    if (err.studioRefusal) throw new HttpsError("failed-precondition", err.message);
    if (status === 402) throw new HttpsError("resource-exhausted", "The Gemini prepaid credit has run out — top it up, then tap again.");
    if (status === 429 || status === 503) throw new HttpsError("unavailable", "The photo service is busy — tap again.");
    throw new HttpsError("internal", `The plate could not be made — ${String(err.message).slice(0, 160)}.`);
  }
}

/**
 * TEST: one Concrete photo on the DRAFT plate for a sample product (data.pid, else pickSample). The real pipeline
 * (concreteGenerate) with every upload redirected to products/concrete-plates/{which}/test-<ts>… and the result
 * written only to /config/concrete_plates/{which}/draft/test — the product, the BF card, New Arrivals and Shopify
 * are never written. One paid Gemini call; the pause switch and the one-at-a-time lock apply.
 */
async function testPlate(db, c, { which, ref, data, uid, deps, now }) {
  if (await pauseSwitch.isPaused(db, "generation")) throw new HttpsError("failed-precondition", pauseSwitch.PAUSED_MESSAGE);
  const rec0 = (await ref.once("value")).val() || {};
  const draft = rec0.draft;
  if (!draft || !draft.path || !draft.spec) throw new HttpsError("failed-precondition", "There is no new plate to test — make the plate first.");
  const seen = data && data.version ? String(data.version) : null;
  if (seen && draft.version !== seen) throw new HttpsError("failed-precondition", "The new plate changed since you looked — look at it again.");
  const e = await engine();
  const { studio, record } = await e.mods();
  // The sample product: the one named, else one from the Black Friday campaign that routes to this plate.
  let pid = data && data.pid ? String(data.pid) : null, product = null;
  if (pid) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(pid)) throw new HttpsError("invalid-argument", "Not a product id.");
    product = (await db.ref(`products/${pid}`).once("value")).val();
    if (!product) throw new HttpsError("not-found", "That product does not exist.");
    const route = c.concretePlateFor(product);
    if (route !== which) throw new HttpsError("failed-precondition", `That product does not go on ${c.PLATES[which].label}.`);
  } else {
    const s = await pickSample(db, c, which, studio.originalUrlOf);
    if (!s) throw new HttpsError("failed-precondition", `No Black Friday product with a photo goes on ${c.PLATES[which].label} — name one to test with.`);
    pid = s.pid; product = s.product;
  }
  const t0 = now();
  if (!(await claimMaking(ref, t0, uid, "test"))) throw new HttpsError("failed-precondition", "A plate or test is already being made — wait for it to finish.");
  const bucket = deps.bucket;
  const base = `${c.PLATE_STORAGE}/${which}/test-${t0}`;
  const costOf = async (usage) => {
    if (!usage) return null;
    const fx = await (deps.fx ? deps.fx(t0) : fxReadOnly(db, e, t0)).catch(() => ({ rate: e.prices.usdToZar, fallback: true }));
    const cost = record.generationCost({ model: e.generation.imageModel, usage, prices: e.prices, fx, imageSize: e.generation.imageSize });
    return Number.isFinite(cost.zar) ? Math.round(cost.zar * 100) / 100 : null;
  };
  // Only while this test holds the lock and the draft is still the one tested.
  const finish = (test) => ref.transaction((x) => {
    if (x === null) return null;
    if (!x.making || x.making.at !== t0) return undefined;
    if (!x.draft || x.draft.version !== draft.version) return { ...x, making: null };
    return { ...x, draft: { ...x.draft, test }, making: null };
  });
  const name = String(product.name || pid).slice(0, 120);
  try {
    const [buffer] = await bucket.file(draft.path).download();
    const sharp = require("sharp");
    const m = await sharp(buffer).metadata();
    const plate = { buffer, width: m.width, height: m.height, spec: draft.spec, specSource: draft.specSource || null, version: draft.version || null, url: draft.url || null };
    const { gemini } = await e.mods();
    const image = deps.image || ((mm, p, cfg, o) => gemini.streamImage(mm, p, cfg, { ...o, apiKey: deps.apiKey }));
    let res;
    try {
      res = await c.concreteGenerate({
        item: { pid, categoryKey: product.categoryKey || null, name }, product, genId: `t${t0}`,
        deps: {
          fetchBytes: deps.fetchBytes || e.fetchBytes,
          cutout: deps.cutout !== undefined ? deps.cutout : e.cutout,
          image: e.atModelCall(db, image),
          // Every file goes beside the plate — never under the product.
          upload: (p, buf, mime) => e.uploadImmutable(bucket, /steamed-white/.test(String(p)) ? `${base}-white.jpg` : `${base}.jpg`, buf, mime),
          now: () => t0, generation: e.generation,
          // Only the DRAFT plate being tested (a standing product's own-group plate is never looked for here).
          loadConcretePlate: async (w) => (w === which ? plate : null),
        },
      });
    } catch (err) {
      if (err && (err.paid || err.echo)) {
        const costZar = await costOf(err.usage).catch(() => null);
        await finish({ error: String(err.message || err).slice(0, 300), pid, name, at: now(), costZar });
        return { ok: false, which, paid: true, error: String(err.message || err), costZar, plate: viewOf((await ref.once("value")).val()) };
      }
      throw err;
    }
    const costZar = await costOf(res.usage).catch(() => null);
    const test = { url: res.generated.url, path: res.generated.path, whiteUrl: (res.uncorrected && res.uncorrected.url) || null, pid, name, at: now(), costZar };
    const fin = await finish(test);
    return { ok: true, which, test: { ...test }, kept: !!(fin.committed && fin.snapshot.val() && fin.snapshot.val().draft && fin.snapshot.val().draft.test), plate: viewOf(fin.snapshot.val()) };
  } catch (err) {
    await releaseMaking(ref, t0);
    if (err instanceof HttpsError) throw err;
    console.error(`concretePlates: ${which} test failed — ${err.message}`);
    const status = Number(err.status) || 0;
    if (err.studioRefusal) throw new HttpsError("failed-precondition", err.message);
    if (status === 402) throw new HttpsError("resource-exhausted", "The Gemini prepaid credit has run out — top it up, then tap again.");
    if (status === 429 || status === 503) throw new HttpsError("unavailable", "The photo service is busy — tap again.");
    throw new HttpsError("internal", `The test photo could not be made — ${String(err.message).slice(0, 160)}.`);
  } finally {
    await releaseMaking(ref, t0);
  }
}

const concretePlatesFn = onCall(
  { region: "europe-west1", memory: "2GiB", cpu: 2, timeoutSeconds: 540, maxInstances: 2, secrets: [geminiApiKey] },
  async (request) => {
    const db = admin.database();
    await assertPlateAccess(db, request);
    const BUCKET = require("../newArrivals/studio.js").engine.BUCKET;
    return concretePlates(db, request.data || {}, request.auth.uid, { bucket: admin.storage().bucket(BUCKET), apiKey: geminiApiKey.value() });
  },
);

module.exports = { concretePlates: concretePlatesFn, _internals: { concretePlates, viewOf, assertPlateAccess, pickSample } };
