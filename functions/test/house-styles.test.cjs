// House Styles (Junid, 30 Nov 2026): reference photos per house × group, scene notes, owner only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { _internals, REF_PATH_RE, HOUSES, GROUPS } = require("../houseStyles/houseStyles.js");
const { houseStyles, assertOwner } = _internals;

// A tiny in-memory Realtime Database.
function fakeDb() {
  const root = {};
  const parts = (p) => String(p).split("/").filter(Boolean);
  const get = (p) => parts(p).reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), root);
  const put = (p, v) => {
    const ks = parts(p); let o = root;
    for (const k of ks.slice(0, -1)) { if (!o[k] || typeof o[k] !== "object") o[k] = {}; o = o[k]; }
    if (v === null || v === undefined) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = JSON.parse(JSON.stringify(v));
  };
  const ref = (p) => ({
    child: (c) => ref(`${p}/${c}`),
    once: async () => { const v = get(p); return { val: () => (v === undefined ? null : JSON.parse(JSON.stringify(v))), numChildren: () => (v && typeof v === "object" ? Object.keys(v).length : 0) }; },
    set: async (v) => put(p, v),
    update: async (o) => { for (const [k, v] of Object.entries(o)) put(`${p}/${k}`, v); },
    remove: async () => put(p, null),
  });
  return { ref, root };
}
function fakeBucket() {
  const files = new Map();
  return {
    name: "test-bucket", files,
    file: (path) => ({
      save: async (buf, opts) => { if (files.has(path)) throw new Error("exists"); files.set(path, { buf, opts }); },
      delete: async () => { files.delete(path); },
      download: async () => [files.get(path).buf],
    }),
  };
}
const photo = () => sharp({ create: { width: 60, height: 80, channels: 3, background: "#884422" } }).jpeg().toBuffer().then((b) => b.toString("base64"));

test("two houses, five groups: Clothing now, the rest empty slots", async () => {
  const db = fakeDb();
  const r = await houseStyles(db, { action: "get" }, "u", { bucket: fakeBucket() });
  assert.deepEqual(r.houses, ["marathon", "concrete"]);
  assert.deepEqual(r.groups, ["clothing", "bags", "caps", "accessories", "footwear"]);
  for (const h of HOUSES) for (const g of GROUPS) assert.deepEqual(r.styles[h][g], { note: "", noteAt: null, refs: [] });
});

test("upload → stored at houseStyles/<house>/<group>/, listed newest first; delete removes record and file", async () => {
  const db = fakeDb(); const bucket = fakeBucket();
  let t = 1796000000000;
  const deps = { bucket, now: () => t++ };
  const a = await houseStyles(db, { action: "add", house: "concrete", group: "clothing", image: await photo() }, "u1", deps);
  const b = await houseStyles(db, { action: "add", house: "concrete", group: "clothing", image: `data:image/jpeg;base64,${await photo()}` }, "u1", deps);
  assert.match(a.ref.path, /^houseStyles\/concrete\/clothing\/\d{13}-[a-f0-9]{6}\.jpg$/);
  assert.ok(REF_PATH_RE.test(a.ref.path));
  assert.ok(bucket.files.has(a.ref.path) && bucket.files.has(b.ref.path));
  assert.match(a.ref.url, /firebasestorage\.googleapis\.com\/v0\/b\/test-bucket\/o\/houseStyles%2Fconcrete%2Fclothing%2F.*token=/);
  const g = await houseStyles(db, { action: "get" }, "u1", deps);
  assert.deepEqual(g.styles.concrete.clothing.refs.map((x) => x.id), [b.ref.id, a.ref.id]);
  assert.equal(g.styles.marathon.clothing.refs.length, 0); // each house keeps its own photos
  await houseStyles(db, { action: "delete", house: "concrete", group: "clothing", id: a.ref.id }, "u1", deps);
  assert.ok(!bucket.files.has(a.ref.path));
  const g2 = await houseStyles(db, { action: "get" }, "u1", deps);
  assert.deepEqual(g2.styles.concrete.clothing.refs.map((x) => x.id), [b.ref.id]);
});

test("scene note: trimmed, one line, at most 600 characters", async () => {
  const db = fakeDb();
  await houseStyles(db, { action: "note", house: "marathon", group: "bags", note: "  white  wall,\n soft light  " }, "u", { bucket: fakeBucket(), now: () => 5 });
  const g = await houseStyles(db, { action: "get" }, "u", { bucket: fakeBucket() });
  assert.equal(g.styles.marathon.bags.note, "white wall, soft light");
  await houseStyles(db, { action: "note", house: "marathon", group: "bags", note: "x".repeat(900) }, "u", { bucket: fakeBucket() });
  assert.equal((await houseStyles(db, { action: "get" }, "u", { bucket: fakeBucket() })).styles.marathon.bags.note.length, 600);
});

test("refuses a bad house, group, file or id", async () => {
  const db = fakeDb(); const deps = { bucket: fakeBucket() };
  await assert.rejects(houseStyles(db, { action: "add", house: "pine", group: "clothing", image: "x" }, "u", deps), /house is marathon or concrete/);
  await assert.rejects(houseStyles(db, { action: "add", house: "marathon", group: "shoes", image: "x" }, "u", deps), /group is one of/);
  await assert.rejects(houseStyles(db, { action: "add", house: "marathon", group: "clothing", image: Buffer.from("not a photo").toString("base64") }, "u", deps), /not a photo/);
  await assert.rejects(houseStyles(db, { action: "delete", house: "marathon", group: "clothing", id: "../../x" }, "u", deps), /Which photo/);
});

test("owners only", () => {
  assert.throws(() => assertOwner({}), /Sign in first/);
  assert.throws(() => assertOwner({ auth: { token: { firebase: { sign_in_provider: "anonymous" } } } }), /Sign in first/);
  assert.throws(() => assertOwner({ auth: { token: { email: "staff@x.com", email_verified: true } } }), /Only Junid/);
  assert.throws(() => assertOwner({ auth: { token: { email: "gunidmoh@gmail.com", email_verified: false } } }), /Only Junid/);
  assert.doesNotThrow(() => assertOwner({ auth: { token: { email: "gunidmoh@gmail.com", email_verified: true } } }));
});

test("a plate can only be made from a Concrete Clothing reference path", () => {
  assert.ok(REF_PATH_RE.test("houseStyles/concrete/clothing/1796000000000-abcdef.jpg"));
  assert.ok(!REF_PATH_RE.test("houseStyles/concrete/clothing/../../products/x.jpg"));
  assert.ok(!REF_PATH_RE.test("products/concrete-plates/single/plate-1.png"));
});
