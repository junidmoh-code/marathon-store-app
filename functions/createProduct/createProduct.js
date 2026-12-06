"use strict";
// ─── createProduct — THE ADD PRODUCT SAVE, FINISHED ON THE SERVER ────────────
//
// Junid, 1 Dec 2026: "when I save a new product, the app accepts me
// immediately and the work finishes elsewhere." The phone sends ONE small
// payload (the form's fields and a key it made up); this does everything the
// form's save did, over the data-centre link instead of a weak phone signal:
//
//   • one SKU, one product barcode and one shop barcode per size, reserved in
//     ONE /products_meta transaction (reserveNextSkuAndBarcode's arithmetic);
//   • the record, built by the SAME buildNewProduct the form uses — category,
//     subcategory and productType from the one category key, productType left
//     out for Perfume;
//   • the /barcodes index, the search identity, and the opening stock written
//     exactly as applyMovement / setCellState write it (ledger row, qty, v,
//     mv, lastType, updatedAt, updatedBy);
//   • all of it in ONE atomic multi-path update, so a product never exists
//     half-made, together with the record that makes a repeat of the same
//     key return the same product instead of making a second one.
//
// Every rule above lives in ./shared.generated.cjs, which is
// src/createProduct/createProductCore.js compiled (see that file). This file
// only reads, locks, reserves and writes.
//
// WHO MAY CALL IT: exactly who may open the Add Product screen — a signed-in
// staff account holding the `product_admin` permission, or a super admin. The
// caller's uid is stamped on the product, the ledger rows and the claim; no
// uid, sku, barcode or timestamp is ever taken from the payload.
//
// WHAT IT WILL NOT DO THAT THE FORM DID NOT: a caller with no stockRole could
// never write /stock or /barcodes from the form (the rules refuse it) and
// still got their product, with a loud message. Same here: the product is
// made, the stock and barcodes are left out, and `warnings` says so.
//
// It creates no refill request and touches no policy, target or request node.
//
// Deploy BY NAME, never a bare functions deploy:
//   firebase deploy --only functions:createProduct

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const core = require("./shared.generated.cjs");
const { isSuperAdminToken } = require("../lib/super-admins.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

const PERMISSION = "product_admin";          // ROLE_TO_PERMISSION[ROLES.ADMIN] in src/App.jsx
const ID_CLAIMS_ROOT = "product_create_ids";  // {productId: key} — admin-only, like the key records
const LOCK_MS = 90 * 1000;                   // longer than the function may run
const val = (snap) => snap.val();

async function assertMayAddProducts(request, db) {
  const auth = request.auth;
  const provider = auth && auth.token && auth.token.firebase && auth.token.firebase.sign_in_provider;
  if (!auth || !auth.uid || provider === "anonymous") throw new HttpsError("unauthenticated", "Sign in first.");
  const user = val(await db.ref(`users/${auth.uid}`).once("value"));
  const isSuper = isSuperAdminToken(auth.token);
  if (!user && !isSuper) throw new HttpsError("permission-denied", "This account is not a Marathon staff account.");
  const permissions = user && Array.isArray(user.permissions) ? user.permissions : [];
  if (!isSuper && !permissions.includes(PERMISSION)) {
    throw new HttpsError("permission-denied", "You don't have permission to add products. Ask an admin.");
  }
  return { uid: auth.uid, canStock: !!(user && user.stockRole) };
}

// The key record is the lock AND the memory. `done` is only ever written in
// the same atomic update as the product, so "done" and "the product exists"
// cannot disagree.
async function takeKey(db, payload, uid, now, attempt) {
  const ref = db.ref(`${core.CREATE_KEYS_ROOT}/${payload.key}`);
  let verdict = "taken";
  const txn = await ref.transaction((cur) => {
    if (cur === null) { verdict = "mine"; return { status: "pending", uid, productId: payload.productId, attempt, lockUntil: now + LOCK_MS, startedAt: now }; }
    if (cur.uid !== uid) { verdict = "foreign"; return undefined; }
    if (cur.status === "done") { verdict = "done"; return undefined; }
    if (cur.attempt !== attempt && Number(cur.lockUntil) > now) { verdict = "busy"; return undefined; }
    verdict = "mine";
    return { ...cur, productId: cur.productId || payload.productId, attempt, lockUntil: now + LOCK_MS };
  });
  return { verdict, record: txn.snapshot ? txn.snapshot.val() : null };
}

async function handleCreateProduct(request, deps) {
  const caller = await assertMayAddProducts(request, deps.db);
  return createProductAs(caller, request.data, deps);
}

// The same save for a caller this code has already vouched for: a trusted
// server-side process (Jamie's stock-in from Junid's own WhatsApp line,
// functions/lib/jamie-stockin.cjs) that has no Firebase sign-in. The caller's
// uid ("system:…") is stamped exactly where a person's would be. Never
// reachable from the callable: only handleCreateProduct above is exported to
// the client, and it always runs assertMayAddProducts first.
async function createProductAs(caller, data, deps) {
  const { db } = deps;
  if (!caller || typeof caller.uid !== "string" || !caller.uid) throw new HttpsError("unauthenticated", "No caller.");
  const cleaned = core.cleanCreatePayload(data);
  if (!cleaned.ok) throw new HttpsError(cleaned.code, cleaned.message);
  let payload = cleaned.payload;
  const now = deps.now();
  const nowIso = new Date(now).toISOString();
  const attempt = deps.newId();
  const keyRef = db.ref(`${core.CREATE_KEYS_ROOT}/${payload.key}`);

  const { verdict, record } = await takeKey(db, payload, caller.uid, now, attempt);
  if (verdict === "foreign") throw new HttpsError("permission-denied", "This save belongs to another account.");
  if (verdict === "done") return { ...core.normaliseResult(record.result), repeated: true };
  if (verdict !== "mine") throw new HttpsError("unavailable", "This product is being saved right now. It will finish by itself.");
  // The id the FIRST attempt of this key used stays the id: a retry that had
  // to pick a new one (below) must not make a second product.
  if (record && record.productId && record.productId !== payload.productId) payload = { ...payload, productId: record.productId };

  try {
    const printed = payload.form.printedBarcode ? core.normalisePrintedBarcode(payload.form.printedBarcode) : null;
    const printedCodes = printed && printed.ok ? core.indexCodesFor(printed.code) : [];
    const [taxRaw, existing, locSnap, ...ownerSnaps] = await Promise.all([
      db.ref(core.TAXONOMY_PATH).once("value").then(val),
      db.ref(`products/${payload.productId}/id`).once("value").then(val),
      db.ref(`locations/${payload.recvLoc}`).once("value"),
      ...printedCodes.map((c) => db.ref(`barcodes/${c}`).once("value").then(val)),
    ]);
    if (existing !== null) {
      // Two devices picked the same millisecond. Nothing was written; the
      // phone picks another id and sends the same key again.
      await keyRef.remove().catch(() => {});
      throw new HttpsError("already-exists", "That product id is already in use.", { kind: "id-taken" });
    }
    // The id is CLAIMED, not just looked at: two phones on different keys that
    // picked the same millisecond would both have read "free" above and the
    // second write would have landed on top of the first product (Sonnet
    // review, #1055). One transaction decides who has it.
    const idClaim = await db.ref(`${ID_CLAIMS_ROOT}/${payload.productId}`).transaction((cur) => (cur === null ? payload.key : undefined));
    const idOwner = idClaim && idClaim.snapshot ? idClaim.snapshot.val() : null;
    if (idOwner !== payload.key) {
      await keyRef.remove().catch(() => {});
      throw new HttpsError("already-exists", "That product id is already in use.", { kind: "id-taken" });
    }
    const printedOwners = printedCodes.length ? printedCodes.map((code, i) => ({
      code,
      productId: ownerSnaps[i] && typeof ownerSnaps[i].productId === "string" ? ownerSnaps[i].productId : null,
      size: ownerSnaps[i] && ownerSnaps[i].size != null ? ownerSnaps[i].size : null,
    })) : null;
    const planArgs = {
      taxonomy: core.resolveTaxonomy(taxRaw), payload, uid: caller.uid, nowMs: now, nowIso,
      canStock: caller.canStock, printedOwners, locationExists: locSnap.exists(),
    };
    if (!core.buildProductRecord(planArgs)) {
      throw new HttpsError("failed-precondition", "That category is no longer available. Pick a category again.");
    }

    let reserved = record && record.reserved ? { sizeCodes: [], ...record.reserved } : null;
    let plan = null;
    for (let pass = 0; ; pass += 1) {
      // Counters: reuse what an interrupted attempt of this key already took.
      const need = core.sizeCodesNeeded(planArgs);
      if (!reserved || reserved.sizeCodes.length < need) {
        let out = null;
        const txn = await db.ref("products_meta").transaction((cur) => {
          out = core.reserveCounters(cur, need);
          return out.error ? undefined : out.meta;
        });
        // Only a counter that has truly run out needs a person. Anything else
        // is tried again (a 429 from the platform is "resource-exhausted" too,
        // which is why the phone looks at details.kind, not the code).
        if (out && out.error) throw new HttpsError("resource-exhausted", out.error, { kind: "counters-exhausted" });
        if (!txn.committed || !out) throw new HttpsError("unavailable", "SKU/barcode reservation did not go through. It will be tried again.");
        reserved = { sku: out.sku, barcode: out.barcode, sizeCodes: out.sizeCodes };
        await keyRef.child("reserved").set(reserved);
      }

      plan = core.buildCreatePlan({ ...planArgs, reserved });
      if (!plan.ok) throw new HttpsError(plan.code === "needs-size-codes" ? "internal" : plan.code, plan.message || "The product could not be planned. Nothing was saved.");

      // A printed barcode is CLAIMED, one transaction per code, before the
      // write: two products saved in the same moment with the same printed
      // code both read it as free above, and the later write would have taken
      // it from the earlier product (CodeRabbit, #1055). Whoever loses plans
      // again and gets shop codes, exactly as if it had read the owner.
      const wanted = printedCodes.filter((c) => plan.updates[`barcodes/${c}`]);
      if (!wanted.length) break;
      const owners = [];
      for (const c of wanted) {
        const res = await db.ref(`barcodes/${c}`).transaction((cur) => (cur === null ? plan.updates[`barcodes/${c}`] : undefined));
        const v = res && res.snapshot ? res.snapshot.val() : null;
        owners.push({ code: c, productId: v && typeof v.productId === "string" ? v.productId : null, size: v && v.size != null ? v.size : null });
      }
      if (owners.every((o) => o.productId === plan.product.id)) break;
      // Lost at least one: give back what was won, and plan again on the truth.
      for (const o of owners) {
        if (o.productId === plan.product.id) await db.ref(`barcodes/${o.code}`).transaction((cur) => (cur && cur.productId === plan.product.id ? null : undefined)).catch(() => {});
      }
      if (pass >= 2) throw new HttpsError("unavailable", "That barcode is being claimed by another save right now. It will be tried again.");
      const fresh = await Promise.all(printedCodes.map((c) => db.ref(`barcodes/${c}`).once("value").then(val)));
      planArgs.printedOwners = printedCodes.map((code, i) => ({
        code,
        productId: fresh[i] && typeof fresh[i].productId === "string" ? fresh[i].productId : null,
        size: fresh[i] && fresh[i].size != null ? fresh[i].size : null,
      }));
    }

    // The style code: create-once, exactly as the form's claim. Someone
    // else's claim is reported, not fatal — the form saved the product too.
    const claim = core.styleCodeClaimFor(plan.product, caller.uid, now);
    // Only for a caller the database rules would let claim one (stockRole):
    // the form's claim was refused for anyone else, and the admin SDK must
    // not hand out what the rules withhold (CodeRabbit, #1055).
    if (claim && caller.canStock) {
      let owner = null;
      await db.ref(claim.path).transaction((cur) => {
        if (cur === null) { owner = plan.product.id; return claim.claim; }
        owner = cur && typeof cur.productId === "string" ? cur.productId : null;
        return undefined;
      });
      if (owner !== plan.product.id) plan.result.warnings.push({ kind: "style_code_taken", code: plan.product.styleCodeNormalised, productId: owner });
    } else if (claim) {
      // No claim is written for this caller — but they are still told when
      // the code is another product's, as the form's own read told them (it
      // is what records their "different colourway" answer).
      const cur = await db.ref(claim.path).once("value").then(val);
      const owner = cur && typeof cur.productId === "string" ? cur.productId : null;
      if (owner && owner !== plan.product.id) plan.result.warnings.push({ kind: "style_code_taken", code: plan.product.styleCodeNormalised, productId: owner });
    }

    await db.ref().update({
      ...plan.updates,
      [`${core.CREATE_KEYS_ROOT}/${payload.key}`]: { status: "done", uid: caller.uid, productId: plan.product.id, doneAt: now, result: plan.result },
    });
    return core.normaliseResult(plan.result);
  } catch (err) {
    // Let the next try in at once instead of waiting out the lock.
    await keyRef.child("lockUntil").transaction((cur) => (cur === null ? null : 0)).catch(() => {});
    if (err instanceof HttpsError) throw err;
    console.error("createProduct failed:", err);
    throw new HttpsError("unavailable", `The product could not be saved (${(err && err.message) || err}). It will be tried again.`);
  }
}

exports.createProduct = onCall(
  { region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, maxInstances: 10 },
  (request) => handleCreateProduct(request, {
    db: admin.database(), now: () => Date.now(), newId: () => require("node:crypto").randomUUID(),
  }),
);
exports._handleCreateProduct = handleCreateProduct;
exports.createProductAs = createProductAs;
