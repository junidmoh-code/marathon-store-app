"use strict";
// S25-FASTSAVE: the cloud thumbnail and the "needs a person" list.
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const core = require("../productSave/core.cjs");
const { _ensureThumb, _handleSaveIssues } = require("../productSave/productSave.js");

const URL_OF = (path) => `https://firebasestorage.googleapis.com/v0/b/${core.BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=t`;

test("thumbPlan: only this product's own stored photo, never the thumbnail itself", () => {
  assert.deepEqual(core.thumbPlan("p1796465633564", URL_OF("products/p1796465633564/photo.jpg")),
    { make: true, source: "products/p1796465633564/photo.jpg", target: "products/p1796465633564/thumb_300.webp" });
  assert.equal(core.thumbPlan("p1796465633564", URL_OF("products/p999/photo.jpg")).make, false);
  assert.equal(core.thumbPlan("p1796465633564", URL_OF("products/p1796465633564/thumb_300.webp")).make, false);
  assert.equal(core.thumbPlan("p1796465633564", "https://cdn.shopify.com/x.jpg").make, false);
  assert.equal(core.thumbPlan("p1796465633564", `https://firebasestorage.googleapis.com/v0/b/other-bucket/o/products%2Fp1796465633564%2Fphoto.jpg`).make, false);
  assert.equal(core.thumbPlan("../x", URL_OF("products/../x/photo.jpg")).make, false);
  assert.equal(core.thumbPlan("p1796465633564", URL_OF("products/p1796465633564/../p1/photo.jpg")).make, false);
  assert.equal(core.thumbPlan("p1796465633564", URL_OF("products/p1796465633564//photo.jpg")).make, false);
  // a studio photo in the product's own folder is fine
  assert.equal(core.thumbPlan("p1796465633564", URL_OF("products/p1796465633564/studio/abc.jpg")).make, true);
});

function fakeBucket(files) {
  return {
    file: (path) => ({
      exists: async () => [files.has(path)],
      download: async () => { if (!files.has(path)) throw new Error("no such object"); return [files.get(path).data]; },
      save: async (data, opts) => {
        if (opts && opts.preconditionOpts && opts.preconditionOpts.ifGenerationMatch === 0 && files.has(path)) throw Object.assign(new Error("precondition"), { code: 412 });
        files.set(path, { data, opts });
      },
    }),
  };
}

test("ensureThumb: makes a 300-wide WebP when there is none", async () => {
  const jpg = await sharp({ create: { width: 600, height: 800, channels: 3, background: "#336699" } }).jpeg().toBuffer();
  const files = new Map([["products/p1796465633564/photo.jpg", { data: jpg }]]);
  const out = await _ensureThumb({ bucket: fakeBucket(files), sharp }, "p1796465633564", URL_OF("products/p1796465633564/photo.jpg"));
  assert.equal(out.made, true);
  const t = files.get("products/p1796465633564/thumb_300.webp");
  const meta = await sharp(t.data).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 300);
  assert.equal(meta.height, 400);                 // height follows, like cwebp -resize 300 0
  assert.equal(t.opts.metadata.contentType, "image/webp");
  assert.equal(t.opts.metadata.cacheControl, core.THUMB_CACHE_CONTROL);
  assert.ok(t.opts.metadata.metadata.firebaseStorageDownloadTokens);
  assert.deepEqual(t.opts.preconditionOpts, { ifGenerationMatch: 0 });
});

test("ensureThumb: the phone's thumbnail landing mid-make wins (atomic only-if-absent)", async () => {
  const jpg = await sharp({ create: { width: 600, height: 800, channels: 3, background: "#336699" } }).jpeg().toBuffer();
  const files = new Map([["products/p1796465633564/photo.jpg", { data: jpg }]]);
  const bucket = fakeBucket(files);
  const realFile = bucket.file;
  let checks = 0;
  bucket.file = (path) => {
    const f = realFile(path);
    if (path.endsWith("thumb_300.webp")) {
      const ex = f.exists;
      f.exists = async () => { const r = await ex(); if (++checks === 1) files.set(path, { data: Buffer.from("phone") }); return r; };
    }
    return f;
  };
  const out = await _ensureThumb({ bucket, sharp }, "p1796465633564", URL_OF("products/p1796465633564/photo.jpg"));
  assert.equal(out.made, false);
  assert.equal(String(files.get("products/p1796465633564/thumb_300.webp").data), "phone");
});

test("ensureThumb: never replaces a thumbnail that exists; never upscales", async () => {
  const small = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#000" } }).jpeg().toBuffer();
  const files = new Map([["products/p1796465633564/photo.jpg", { data: small }], ["products/p1796465633564/thumb_300.webp", { data: Buffer.from("old") }]]);
  const out = await _ensureThumb({ bucket: fakeBucket(files), sharp }, "p1796465633564", URL_OF("products/p1796465633564/photo.jpg"));
  assert.equal(out.made, false);
  assert.equal(String(files.get("products/p1796465633564/thumb_300.webp").data), "old");
  files.delete("products/p1796465633564/thumb_300.webp");
  await _ensureThumb({ bucket: fakeBucket(files), sharp }, "p1796465633564", URL_OF("products/p1796465633564/photo.jpg"));
  assert.equal((await sharp(files.get("products/p1796465633564/thumb_300.webp").data).metadata()).width, 200);
});

const NOW = Date.parse("2026-12-05T15:00:00+02:00");
const prod = (minsAgo, extra = {}) => ({ name: "Nike tech fleece", sku: "4001", barcode: "200", newArrivalAt: NOW - minsAgo * 60e3, createdBy: { at: NOW - minsAgo * 60e3, deviceId: "dca2" }, ...extra });

test("findSaveIssues: a form product still missing its photo 30 min after the save is listed", () => {
  const out = core.findSaveIssues({
    p1796470000001: prod(45, { photoUrl: null }),                    // listed
    p1796470000002: prod(45, { photoUrl: "https://x" }),             // fine
    p1796470000003: prod(10, { photoUrl: null }),                    // still within the 30 min
    p1796470000004: prod(60 * 50, { photoUrl: null }),               // older than 48 h
    p1796470000005: { name: "old style", photoUrl: null },           // not made by the form
    p1796470000006: prod(45, { photoUrl: "https://x", barcode: null }),
    p1796470000007: prod(45, { photoUrl: null, mergedInto: "p1" }),
  }, NOW);
  assert.deepEqual(out.map((x) => [x.productId, x.missing]), [["p1796470000001", ["photo"]], ["p1796470000006", ["barcode"]]]);
  assert.equal(out.length, 2);
});

function fakeDb({ perms = ["product_admin"], products = {} } = {}) {
  const calls = [];
  return {
    calls,
    ref: (path) => {
      const q = { path, startAt: null, endAt: null };
      const api = {
        orderByKey: () => api,
        startAt: (v) => { q.startAt = v; return api; },
        endAt: (v) => { q.endAt = v; return api; },
        once: async () => {
          calls.push({ ...q });
          if (path.endsWith("/permissions")) return { val: () => perms };
          if (path === "products") {
            if (q.startAt === null || q.endAt === null) throw new Error("whole-node read of /products");
            const v = Object.fromEntries(Object.entries(products).filter(([k]) => k >= q.startAt && k <= q.endAt));
            return { val: () => v };
          }
          return { val: () => null };
        },
      };
      return api;
    },
  };
}
const req = (uid = "u1") => ({ auth: { uid, token: { firebase: { sign_in_provider: "password" } } } });

test("productSaveIssues: a keyed range of the last 48 h, never the whole node; staff with Add Product only", async () => {
  const db = fakeDb({ products: { p1796470000001: prod(45, { photoUrl: null }) } });
  db.ref("x");
  const out = await _handleSaveIssues(req(), { db, now: () => NOW });
  assert.equal(out.issues.length, 1);
  const read = db.calls.find((c) => c.path === "products");
  assert.equal(read.startAt, `p${NOW - core.LOOKBACK_MS}`);
  assert.equal(read.endAt, `p${NOW}`);
  await assert.rejects(_handleSaveIssues(req(), { db: fakeDb({ perms: ["stock"] }), now: () => NOW }), /permission/);
  await assert.rejects(_handleSaveIssues({ auth: null }, { db: fakeDb(), now: () => NOW }), /Sign in/);
});
