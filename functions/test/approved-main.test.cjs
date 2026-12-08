// S33-PHOTOMAIN (Junid, 8 Dec 2026): an approved generated photo becomes the app's main photo,
// the original kept second; the poster and Shopify still fire once from the same approval.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const core = require("../primaryPhoto/approvedMain.cjs");
const { _internals: { applyApproved } } = require("../primaryPhoto/approvedMain.js");
const { _internals: { webQueueChange } } = require("../blackFriday/webQueue.js");

const U = (p) => `https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/${encodeURIComponent(p)}?alt=media`;
const PID = "-Nabc123";
const ORIG = U(`products/${PID}/photo.jpg`);
const GEN1 = U(`products/${PID}/black_friday/gen_1000.jpg`);
const GEN2 = U(`products/${PID}/new_arrivals/gen_2000_ab.jpg`);
const ANGLE = U(`products/${PID}/angle_1.jpg`);

/** A tiny fake RTDB: keyed reads + multi-path update, every write recorded. */
function fakeDb(tree) {
  const writes = [];
  const get = (p) => p.split("/").reduce((o, k) => (o == null ? undefined : o[k]), tree);
  const set = (p, v) => { const ks = p.split("/"); let o = tree; for (const k of ks.slice(0, -1)) o = o[k] ??= {}; if (v === null) delete o[ks.at(-1)]; else o[ks.at(-1)] = v; };
  return {
    writes, tree,
    ref: (p) => ({
      once: async () => ({ val: () => { const v = get(p); return v === undefined ? null : JSON.parse(JSON.stringify(v)); } }),
      update: async (patch) => { writes.push({ path: p, patch }); for (const [k, v] of Object.entries(patch)) set(`${p}/${k}`, v); },
    }),
  };
}
const fakeBucket = () => { const saved = []; return { saved, file: (n) => ({ download: async () => [Buffer.from(n)], save: async () => { saved.push(n); } }) }; };
const fakeSharp = () => ({ rotate() { return this; }, resize() { return this; }, webp() { return this; }, toBuffer: async () => Buffer.from("webp") });

test("the generated-photo rule is the same as the app's (src/utils/aiPhoto.js)", () => {
  const src = fs.readFileSync(path.join(__dirname, "../../src/utils/aiPhoto.js"), "utf8");
  const m = /const AI_PATH_RE = (\/.*\/i);/.exec(src);
  assert.ok(m, "AI_PATH_RE found in aiPhoto.js");
  assert.equal(m[1], String(core.AI_PATH_RE));
});

test("approve: the generated photo is main, the original second, history records it", () => {
  const p = { name: "Tee", photoUrl: ORIG, gallery: [ANGLE] };
  const patch = core.approvedMainPatch(PID, p, GEN1, { at: 5000, by: "junid" });
  assert.equal(patch.photoUrl, GEN1);
  assert.deepEqual(patch.gallery, [ORIG, ANGLE]);
  assert.equal(patch.photoUrlOriginal, ORIG);
  assert.equal(patch.studioPhotoUrl, GEN1);
  assert.deepEqual(patch["photoHistory/5000"], { url: ORIG, at: 5000, by: "junid", source: "approved_generated", replacedWith: GEN1 });
});

test("approving twice adds nothing (idempotent)", () => {
  const p = { name: "Tee", photoUrl: ORIG, gallery: [ANGLE] };
  const after = { ...p, ...core.approvedMainPatch(PID, p, GEN1, { at: 5000 }) };
  assert.equal(core.approvedMainPatch(PID, after, GEN1, { at: 6000 }), null);
});

test("re-approve a newer generation: it replaces the older GENERATED main, the original stays", () => {
  const p = { name: "Tee", photoUrl: GEN1, photoUrlOriginal: ORIG, gallery: [ORIG, ANGLE], studioPhotoUrl: GEN1 };
  const patch = core.approvedMainPatch(PID, p, GEN2, { at: 7000 });
  assert.equal(patch.photoUrl, GEN2);
  assert.equal(patch.gallery, undefined, "gallery unchanged: original still first");
  assert.equal(patch.photoUrlOriginal, undefined);
  assert.equal(patch["photoHistory/7000"].url, GEN1);
  const after = { ...p, ...patch };
  assert.ok(!after.gallery.includes(GEN1), "the older generated photo is not put in the list");
});

test("approving the app's own photo, or another product's photo, moves nothing", () => {
  const p = { name: "Tee", photoUrl: ORIG };
  assert.equal(core.approvedMainPatch(PID, p, ORIG, { at: 1 }), null);
  assert.equal(core.approvedMainPatch(PID, p, U("products/-Other/black_friday/gen_1.jpg"), { at: 1 }), null);
  assert.equal(core.approvedMainPatch(PID, p, U(`products/${PID}/black_friday/src_1.jpg`), { at: 1 }), null, "his own upload is not generated");
});

test("a generated main with no recorded original: the original comes from history", () => {
  const p = { photoUrl: GEN1, photoHistory: { 10: { url: ORIG }, 20: { url: GEN1 } } };
  assert.equal(core.originalOf(p), ORIG);
});

test("applyApproved: thumbnail first, then one write to the product only — never the pick, queue or poster", async () => {
  const db = fakeDb({ products: { [PID]: { name: "Tee", photoUrl: ORIG, gallery: [ANGLE] } }, bf_campaign_2026: { picks: { [PID]: { state: "approved", shown: GEN1 } } } });
  const bucket = fakeBucket();
  const out = await applyApproved({ db, bucket, sharp: fakeSharp, now: () => 9000 }, PID, GEN1, "junid");
  assert.equal(out.done, true);
  assert.deepEqual(bucket.saved, [`products/${PID}/thumb_300.webp`]);
  assert.equal(db.writes.length, 1);
  assert.equal(db.writes[0].path, `products/${PID}`);
  assert.equal(db.tree.products[PID].photoUrl, GEN1);
  assert.deepEqual(db.tree.products[PID].gallery, [ORIG, ANGLE]);
  // Again: nothing.
  const again = await applyApproved({ db, bucket, sharp: fakeSharp, now: () => 9100 }, PID, GEN1, "junid");
  assert.equal(again.done, false);
  assert.equal(db.writes.length, 1);
  assert.equal(bucket.saved.length, 1);
});

test("one approval = one pick write → one website queue entry and one main-photo change", () => {
  const before = { state: "review" };
  const after = { state: "approved", sig: "g1000", shown: GEN1, at: 100 };
  assert.ok(webQueueChange(before, after).queue, "the Shopify publish is queued");
  assert.deepEqual(core.pickChange(before, after), { url: GEN1 });
  // The same pick written again (a retried event, a card refresh): nothing either way.
  assert.equal(webQueueChange(after, { ...after }), null);
  assert.equal(core.pickChange(after, { ...after }), null);
  // Withdrawn: no main-photo change (the original stays where it is).
  assert.equal(core.pickChange(after, { state: "rejected" }), null);
});

test("a non-staff main (a publisher upload) never replaces the recorded staff original; both are kept", () => {
  const UP = U(`products/${PID}/shopify/upload_1.jpg`);
  const p = { name: "Tee", photoUrl: UP, photoUrlOriginal: ORIG, gallery: [] };
  const patch = core.approvedMainPatch(PID, p, GEN1, { at: 5 });
  assert.equal(patch.photoUrlOriginal, undefined, "photoUrlOriginal is only filled, never replaced");
  assert.deepEqual(patch.gallery, [UP, ORIG]);
});

test("Concrete plates and cut-outs are never made the Marathon main photo", () => {
  assert.equal(core.approvedMainPatch(PID, { photoUrl: ORIG }, U(`products/${PID}/concrete/plate_1.jpg`), { at: 5 }), null);
});

test("thumbnail fails → the main photo does not move", async () => {
  const db = fakeDb({ products: { [PID]: { name: "Tee", photoUrl: ORIG } }, bf_campaign_2026: { picks: { [PID]: { state: "approved", shown: GEN1 } } } });
  const bucket = { file: () => ({ download: async () => { throw new Error("gone"); }, save: async () => {} }) };
  const out = await applyApproved({ db, bucket, sharp: fakeSharp, now: () => 9 }, PID, GEN1);
  assert.equal(out.done, false);
  assert.equal(db.writes.length, 0);
});

test("a newer approval landing during the thumbnail rebuild wins", async () => {
  const db = fakeDb({ products: { [PID]: { name: "Tee", photoUrl: ORIG } }, bf_campaign_2026: { picks: { [PID]: { state: "approved", shown: GEN1 } } } });
  const bucket = { file: () => ({ download: async () => { db.tree.bf_campaign_2026.picks[PID].shown = GEN2; return [Buffer.from("x")]; }, save: async () => {} }) };
  const out = await applyApproved({ db, bucket, sharp: fakeSharp, now: () => 9 }, PID, GEN1);
  assert.equal(out.done, false);
  assert.equal(db.writes.length, 0);
});
