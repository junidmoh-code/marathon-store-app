// ─── ONE BRAND-NAME RENAME, WRITTEN THE WAY THE APP WRITES IT (S143-BRANDNAMES) ───
// Same write as functions/productType/setProductName.js: compare-and-set on the name, then ONE multi-path update from
// lib/product-rename.cjs (name, nameChangedAt, previousNames, product_name_log). NAMES ONLY: the brand/category extras are
// deliberately left out. Codes, barcodes, prices, stock, categories and photos are read before and after and must match.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inAlternativesScope, needsVision } from "../../functions/lib/alt-enrich.mjs";
const require = createRequire(import.meta.url);
const { planRename, renameUpdate, NAME_PROPOSALS_ROOT } = require("../../functions/lib/product-rename.cjs");

/** Must be byte-identical before and after a rename. */
export const FROZEN = ["id", "sku", "barcode", "barcodes", "styleCode", "styleCodeNormalised", "retailPrice", "stockPrice", "category", "categoryKey",
  "subcategory", "productType", "sizes", "hubs", "brand", "photo", "photoUrl", "photoUrlOriginal", "studioPhotoUrl", "mergedInto", "deactivated"];
const norm = (v) => (Array.isArray(v) ? v.map(norm) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])])) : v ?? null);
export const changedFrozen = (a, b) => FROZEN.filter((f) => JSON.stringify(norm(a?.[f])) !== JSON.stringify(norm(b?.[f])));

/** The live database through the store app's own firebase-admin install (as the other Mac mini jobs). */
export function openDb() {
  const req = createRequire(join(homedir(), "marathon-store-app", "functions", "package.json"));
  const admin = req("firebase-admin");
  if (!admin.apps.length) admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
  return admin.database();
}
export function saveJson(file, v) { const tmp = `${file}.tmp`; writeFileSync(tmp, JSON.stringify(v, null, 1)); renameSync(tmp, file); }
export const loadJson = (file, dflt) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : dflt);

/** before-state.json / applied.json of one undo folder. Both are written BEFORE the database is touched: a rename cut off
 *  half way can still be undone, and an entry whose rename never happened is harmless (undo only acts on a name we set). */
export function makeUndoStore(dir) {
  mkdirSync(dir, { recursive: true });
  const B = join(dir, "before-state.json"), A = join(dir, "applied.json");
  return {
    before(k, p) { const all = loadJson(B, {}); all[k] = { name: p.name, nameChangedAt: p.nameChangedAt ?? null, previousNames: p.previousNames ?? null }; saveJson(B, all); },
    applied(row) { const all = loadJson(A, []); all.push(row); saveJson(A, all); },
    refused(k) { const all = loadJson(A, []); if (all.at(-1)?.k === k) { all.pop(); saveJson(A, all); } },
  };
}

/** Why this product's name must not change right now, or null. Reads two small nodes. */
export async function guard(db, k, p) {
  // The website title: reconcile.mjs takes it from shopify_publish/{pid}/cleanName, and only without one from the name.
  const web = (await db.ref(`shopify_publish/${k}`).once("value")).val();
  if (web && !web.cleanName && (web.liveState === "on" || web.desiredState === "on")) return "its website title would follow this name";
  // functions/alternativesProfile.js: a name change on such a shoe starts a PAID photo read.
  if (inAlternativesScope({ id: k, ...p }) && needsVision(p, (await db.ref(`product_attributes/${k}`).once("value")).val())) return "a name change would start a paid photo read";
  return null;
}

/**
 * Rename one product. row: { k, from, to }. → { ok, why?, wait?, readBack? }. Never throws for a refused rename.
 */
export async function renameOne(db, row, { by, uid, store, now = Date.now, newId = randomUUID }) {
  const ref = db.ref(`products/${row.k}`);
  const p = (await ref.once("value")).val();
  if (!p) return { ok: false, why: "product is gone" };
  if (p.deactivated || p.mergedInto) return { ok: false, why: "switched off or merged" };
  const plan = planRename(p, row.to, { from: row.from, isManager: true });
  if (!plan.ok) return { ok: false, why: p.name !== row.from ? "name changed since it was proposed" : plan.message };
  if (plan.noop) return { ok: false, why: "already has this name" };
  const stop = await guard(db, row.k, p); if (stop) return { ok: false, wait: true, why: stop };
  const proposal = (await db.ref(`${NAME_PROPOSALS_ROOT}/${row.k}`).once("value")).val();
  store.before(row.k, p); store.applied({ k: row.k, from: row.from, to: row.to, at: now() }); // on disk BEFORE anything is written
  let clash = false;
  const txn = await db.ref(`products/${row.k}/name`).transaction((c) => { if (c === null) return null; if (c !== row.from) { clash = true; return undefined; } clash = false; return row.to; });
  if (!txn.committed || clash || txn.snapshot.val() !== row.to) { store.refused(row.k); return { ok: false, why: "name changed at the moment of writing" }; }
  const at = now();
  try {
    const upd = renameUpdate({ pid: row.k, plan: { ...plan, extras: {} }, now: at, key: `${at}_${newId().slice(0, 8)}`, by: { personName: by, deviceId: null, deviceVerified: false }, uid, manager: true, proposal });
    // This job does not look at open requests (they hang on the product id), so it does not claim a count of them.
    for (const [k, v] of Object.entries(upd)) if (k.startsWith("product_name_log/")) delete v.openRefillRequests;
    await db.ref().update(upd);
  } catch (e) {
    await db.ref(`products/${row.k}/name`).transaction((c) => (c === null ? null : c === row.to ? row.from : undefined));
    return { ok: false, wait: true, why: `write failed, old name put back: ${e.message}` };
  }
  const after = (await ref.once("value")).val();
  const moved = changedFrozen(p, after);
  if (after?.name !== row.to || !(after.previousNames || []).includes(row.from) || moved.length) return { ok: true, readBack: false, why: `read-back differs: ${moved.join(", ") || "name / old name"}` };
  return { ok: true, readBack: true };
}

/** Put one product's name back, only while it still has the name this job gave it. Logged like any rename. */
export async function undoOne(db, row, before, { by, uid, now = Date.now, newId = randomUUID }) {
  let clash = false;
  const txn = await db.ref(`products/${row.k}/name`).transaction((c) => { if (c === null) return null; if (c !== row.to) { clash = true; return undefined; } clash = false; return before.name; });
  if (clash && txn.snapshot.val() === before.name) { // the name is back already: finished earlier, or cut off before the rest was restored
    const p = (await db.ref(`products/${row.k}`).once("value")).val() || {};
    if (JSON.stringify(p.previousNames ?? null) === JSON.stringify(before.previousNames ?? null) && (p.nameChangedAt ?? null) === (before.nameChangedAt ?? null)) return { ok: true, already: true };
    if ((p.previousNames || []).at(-1) !== row.from) return { ok: false, why: "renamed again since; left alone" };
    clash = false;
  } else if (!txn.committed || clash || txn.snapshot.val() !== before.name) return { ok: false, why: "renamed again since; left alone" };
  const at = now();
  try { await db.ref().update({
    [`products/${row.k}/name`]: before.name, [`products/${row.k}/nameChangedAt`]: before.nameChangedAt, [`products/${row.k}/previousNames`]: before.previousNames,
    [`product_name_log/${row.k}/${at}_${newId().slice(0, 8)}`]: { from: row.to, to: before.name, atMs: at, personName: by, deviceId: null, deviceVerified: false, uid, manager: true },
  }); } catch (e) { // the name goes back to what it was, so the undo can simply be run again
    await db.ref(`products/${row.k}/name`).transaction((c) => (c === null ? null : c === before.name ? row.to : undefined));
    return { ok: false, why: `undo not written, run it again: ${e.message}` };
  }
  return { ok: true };
}
