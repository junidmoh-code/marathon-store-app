// ── CONCRETE PLATES — make, approve, remake (Junid, 30 Nov 2026) ─────────────
// The two fixed Concrete backgrounds (newArrivals/studio/concrete.mjs): PLATE-SINGLE and PLATE-SET. A plate is
// made ONCE from Junid's Concrete reference photo with ONE Gemini call that removes the garment and keeps the stand
// and hangers; it waits on the House Style page until Junid approves it. Only the APPROVED plate is ever used.
//
//   /config/concrete_plates/{single|set} = {
//     approved: { url, path, sourceUrl, sourcePath, spec, specSource, boxes, version, madeAt, madeBy, approvedAt, approvedBy, costZar, model } | null,
//     draft:    { …the same, without approvedAt/By } | null,      // the newest plate, awaiting Junid
//     previous: { …the last approved plate }                       // kept, never deleted
//     making:   { at, by } | null                                  // one plate at a time
//   }
// Files: products/concrete-plates/{which}/source-<ts>.jpg (his photo), plate-<ts>.png (the plate, lossless).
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
  const pick = (r) => (r ? { url: r.url || null, sourceUrl: r.sourceUrl || null, spec: r.spec || null, specSource: r.specSource || null, version: r.version || null,
    madeAt: r.madeAt || null, approvedAt: r.approvedAt || null, costZar: r.costZar ?? null } : null);
  const making = rec && rec.making && Date.now() - Number(rec.making.at) < MAKING_STALE_MS ? { at: rec.making.at } : null;
  return { approved: pick(rec && rec.approved), draft: pick(rec && rec.draft), making };
}

/**
 * deps (injectable): { bucket, apiKey, now(), image?(model, parts, cfg, opts), fx? }
 * data: { action: "get" | "make" | "approve" | "discard", which: "single" | "set", image?: base64 JPEG/PNG (make, a new photo),
 *         refPath?: a houseStyles/concrete/clothing/… photo (make, from the House Styles page) }
 */
async function concretePlates(db, data, uid, deps) {
  const c = await concreteMod();
  const action = String((data && data.action) || "get");
  if (action === "get") {
    const all = (await db.ref(c.CONFIG_PATH).once("value")).val() || {};
    return { ok: true, plates: Object.fromEntries(c.PLATE_KEYS.map((k) => [k, { ...viewOf(all[k]), label: c.PLATES[k].label, what: c.PLATES[k].what, from: c.PLATES[k].from }])) };
  }
  const which = String((data && data.which) || "");
  if (!c.PLATES[which]) throw new HttpsError("invalid-argument", "which is single or set.");
  const ref = db.ref(`${c.CONFIG_PATH}/${which}`);
  const now = deps.now || (() => Date.now());

  if (action === "approve" || action === "discard") {
    // The plate Junid looked at: a remake that finished meanwhile (or another tab) must never be approved unseen.
    const seen = data && data.version ? String(data.version) : null;
    if (action === "approve" && !seen) throw new HttpsError("invalid-argument", "Which plate? (version)");
    const out = {};
    const res = await ref.transaction((cur) => {
      out.why = null;
      if (cur === null) return null; // the optimistic first pass: never abort on it
      if (!cur.draft) { out.why = "there is no new plate waiting"; return undefined; }
      if (seen && cur.draft.version !== seen) { out.why = "the new plate changed since you looked — look at it again"; return undefined; }
      if (action === "discard") return { ...cur, draft: null };
      return { ...cur, previous: cur.approved || cur.previous || null, approved: { ...cur.draft, approvedAt: now(), approvedBy: uid || null }, draft: null };
    });
    if (out.why || !res.committed || !res.snapshot.val()) throw new HttpsError("failed-precondition", `Can't ${action} — ${out.why || "nothing to " + action}.`);
    return { ok: true, which, plate: viewOf(res.snapshot.val()) };
  }
  if (action !== "make") throw new HttpsError("invalid-argument", "action is get, make, approve or discard.");

  if (await pauseSwitch.isPaused(db, "generation")) throw new HttpsError("failed-precondition", pauseSwitch.PAUSED_MESSAGE);
  // One plate at a time (a double tap must not pay twice).
  const t0 = now();
  const claim = await ref.transaction((cur) => {
    const base = cur || {};
    if (base.making && t0 - Number(base.making.at) < MAKING_STALE_MS) return undefined;
    return { ...base, making: { at: t0, by: uid || null } };
  });
  if (!claim.committed || !claim.snapshot.val() || !claim.snapshot.val().making || claim.snapshot.val().making.at !== t0) {
    throw new HttpsError("failed-precondition", "A plate is already being made — wait for it to finish.");
  }
  const cur = claim.snapshot.val();
  // (The first pass runs on null — returning undefined there would abort before the server is asked.)
  const release = () => ref.child("making").transaction((m) => (m === null ? null : m.at === t0 ? null : undefined)).catch(() => {});
  try {
    const e = await engine();
    const { gemini, record, compose } = await e.mods();
    const sharp = require("sharp");
    const bucket = deps.bucket;
    // The reference photo: a new one from the page, else the one this plate was last made from (Remake).
    let refBuf, sourcePath, sourceUrl;
    if (data.refPath) {
      // A Concrete Clothing reference photo from the House Styles page (houseStyles callable): copied beside the
      // plate as its source, so deleting it from House Styles never breaks Remake.
      const { REF_PATH_RE } = require("../houseStyles/houseStyles.js");
      const rp = String(data.refPath);
      if (!REF_PATH_RE.test(rp) || !rp.startsWith("houseStyles/concrete/clothing/")) throw new HttpsError("invalid-argument", "Pick one of the Concrete Clothing reference photos.");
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

const concretePlatesFn = onCall(
  { region: "europe-west1", memory: "2GiB", cpu: 2, timeoutSeconds: 540, maxInstances: 2, secrets: [geminiApiKey] },
  async (request) => {
    const db = admin.database();
    await assertPlateAccess(db, request);
    const BUCKET = require("../newArrivals/studio.js").engine.BUCKET;
    return concretePlates(db, request.data || {}, request.auth.uid, { bucket: admin.storage().bucket(BUCKET), apiKey: geminiApiKey.value() });
  },
);

module.exports = { concretePlates: concretePlatesFn, _internals: { concretePlates, viewOf, assertPlateAccess } };
