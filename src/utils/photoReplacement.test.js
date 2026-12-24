import { describe, it, expect, vi } from "vitest";
import {
  photoReplacementQueue, photoReplacementReason, photoReplacementDone, photoAddedBy, canKeepCurrentPhoto,
  productCreatedAtMs, photoReplacedValue, PHOTO_REPLACEMENT_GO_LIVE_MS as LIVE,
} from "./photoReplacement.js";
import { replaceProductPhoto, keepProductPhoto } from "./photoReplacementActions.js";
import { setPrimaryPhoto } from "./setPrimaryPhoto.js";

// ── A fake RTDB update(): child-key paths, null deletes, and — like the real
// database — a child left empty (object OR array) is removed, all the way up.
function prune(v) {
  if (v === null || v === undefined) return undefined;
  if (Array.isArray(v)) {
    const a = v.map(prune);
    return a.some((x) => x !== undefined) ? a : undefined;
  }
  if (typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) { const y = prune(x); if (y !== undefined) o[k] = y; }
    return Object.keys(o).length ? o : undefined;
  }
  return v;
}
function rtdbUpdate(record, patch) {
  const out = structuredClone(record);
  for (const [path, val] of Object.entries(patch)) {
    const segs = path.split("/");
    let node = out;
    for (const s of segs.slice(0, -1)) { if (!node[s] || typeof node[s] !== "object") node[s] = {}; node = node[s]; }
    node[segs.at(-1)] = val === undefined ? null : structuredClone(val);
  }
  return prune(out) || {};
}

const U = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/products%2F";
const photo = (pid, v = "") => `${U}${pid}%2Fphoto.jpg?alt=media&token=t${v}`;

describe("the queue", () => {
  const old = { id: "p1790000000000", name: "old shoe", photoUrl: photo("p1790000000000") };
  const oldNoPhoto = { id: "p1790000000001", name: "old no photo" };
  const fresh1 = { id: `p${LIVE + 5000}`, name: "new A", photoUrl: photo("x"), createdBy: { uid: "u1", at: LIVE + 5000 } };
  const fresh2 = { id: `p${LIVE + 1000}`, name: "new B", createdBy: { uid: "u2", at: LIVE + 1000 } };
  const atLive = { id: "pX", name: "exactly at go-live", photoUrl: photo("y"), createdBy: { at: LIVE } };
  const replaced = { ...fresh1, id: `p${LIVE + 9000}`, createdBy: { at: LIVE + 9000 }, photoReplaced: { at: LIVE + 9500, by: "u9", how: "replaced" } };
  const deactivated = { id: `p${LIVE + 7000}`, name: "gone", deactivated: { at: 1 } };
  const legacyPhoto = { id: "pL", name: "legacy photo field", photo: "https://x/legacy.jpg" };

  it("new from go-live (inclusive) + no-photo; never the existing catalogue, replaced or deactivated", () => {
    const q = photoReplacementQueue([old, oldNoPhoto, fresh1, fresh2, atLive, replaced, deactivated, legacyPhoto]);
    expect(q.map((p) => p.name)).toEqual(["exactly at go-live", "new B", "new A", "old no photo"]);
  });
  it("one millisecond before go-live with a photo is NOT in", () => {
    expect(photoReplacementReason({ id: "pq", photoUrl: "https://a", createdBy: { at: LIVE - 1 } })).toBe(null);
    expect(photoReplacementReason({ id: "pq", createdBy: { at: LIVE - 1 } })).toBe("no-photo");
  });
  it("created time: createdBy.at, else the id, else newArrivalAt", () => {
    expect(productCreatedAtMs({ id: "p1795873880324" })).toBe(1795873880324);
    expect(productCreatedAtMs({ id: "abc", newArrivalAt: 7 })).toBe(7);
    expect(productCreatedAtMs({ id: "abc" })).toBe(null);
  });
  it("done counts", () => {
    const day = LIVE;
    const ps = [replaced, { photoReplaced: { at: day + 1, by: "me", how: "kept" } }, { photoReplaced: { at: day - 1, by: "me", how: "replaced" } }, fresh1];
    expect(photoReplacementDone(ps, { uid: "me", dayStartMs: day })).toEqual({ total: 3, mineToday: 1 });
  });
  it("photoReplacedValue refuses incomplete values", () => {
    expect(photoReplacedValue({ at: 1, by: "u", how: "kept" })).toEqual({ at: 1, by: "u", how: "kept" });
    expect(photoReplacedValue({ at: 0, by: "u", how: "kept" })).toBe(null);
    expect(photoReplacedValue({ at: 1, by: "", how: "kept" })).toBe(null);
    expect(photoReplacedValue({ at: 1, by: "u", how: "other" })).toBe(null);
  });
});

describe("who added the photo / Use this one", () => {
  const url = photo("p1", "a");
  const withMaster = (by, forUrl = url) => ({ id: "p1", photoUrl: url, createdBy: { uid: "creator" }, photoMaster: { path: "products/p1/master/1.jpg", by, forUrl } });

  it("offered only to the person whose photo it is, and only with a master for THAT photo", () => {
    expect(canKeepCurrentPhoto(withMaster("me"), "me")).toBe(true);
    expect(canKeepCurrentPhoto(withMaster("someone"), "me")).toBe(false);
    expect(canKeepCurrentPhoto(withMaster("me", "https://other"), "me")).toBe(false);   // master of an older photo
    expect(canKeepCurrentPhoto({ id: "p1", photoUrl: url, createdBy: { uid: "me" } }, "me")).toBe(false); // no master
    expect(canKeepCurrentPhoto(withMaster("me"), null)).toBe(false);
    expect(canKeepCurrentPhoto({ id: "p1", photoMaster: { path: "x", by: "me", forUrl: null } }, "me")).toBe(false); // no photo
  });
  it("photoAddedBy: master, then the swap that brought it in, then the creator", () => {
    expect(photoAddedBy(withMaster("m"))).toBe("m");
    expect(photoAddedBy({ id: "p1", photoUrl: url, photoSource: { from: "edit" }, photoHistory: { 5: { url: "o", by: "swapper", replacedWith: url } } })).toBe("swapper");
    expect(photoAddedBy({ id: "p1", photoUrl: url, photoSource: { from: "x" }, photoHistory: { 5: { url: "o", by: "script:backfill", replacedWith: url } } })).toBe(null);
    expect(photoAddedBy({ id: "p1", photoUrl: url, createdBy: { uid: "c" } })).toBe("c");
    expect(photoAddedBy({ id: "p1", photoUrl: url, createdBy: { uid: "c" }, photoSource: { from: "shopify_publish" } })).toBe(null);
  });
});

describe("replace — one update, through the real setPrimaryPhoto", () => {
  function harness(record, over = {}) {
    let db = structuredClone(record);
    const writes = [];
    const order = [];
    const legs = {
      now: () => 1796000000000,
      readProduct: async () => ({ photoUrl: db.photoUrl ?? null, photo: db.photo ?? null, photoHistory: db.photoHistory ?? null, photoMaster: db.photoMaster ?? null }),
      archiveObject: async (pid, path, at) => { order.push("archive"); return `${U}${pid}%2Fhistory%2F${at}.jpg?alt=media`; },
      removeThumb: async () => {},
      writeProduct: async (pid, patch) => { order.push("write"); writes.push(patch); db = rtdbUpdate(db, patch); },
    };
    const deps = {
      encodeDisplay: async () => { order.push("encode"); return { size: 100000 }; },
      uploadMaster: async (pid, file, { by }) => { order.push("master"); return { record: (forUrl) => ({ path: `products/${pid}/master/1796000000000.jpg`, by, forUrl, width: 4032, height: 3024 }) }; },
      now: () => 1796000000001,
      setPrimary: (pid, args, l) => setPrimaryPhoto(pid, args, { ...legs, ...l }),
      photoPath: (pid) => `products/${pid}/photo.jpg`,
      uploadDisplay: async () => { order.push("display"); return photo("p1", "NEW") + "&v=9"; },
      writeThumb: async () => { order.push("thumb"); return { ok: true }; },
      ...over,
    };
    return { deps, writes, order, get db() { return db; } };
  }
  const prod = { id: "p1", name: "new", photoUrl: photo("p1", "old"), createdBy: { uid: "c", at: LIVE + 1 },
                 photoMaster: { path: "products/p1/master/1.jpg", by: "c", forUrl: photo("p1", "old") } };

  it("master → archive → display → thumb → ONE write carrying photo, master, photoReplaced, history", async () => {
    const h = harness(prod);
    const r = await replaceProductPhoto(prod, { size: 3e6 }, { uid: "iphone" }, h.deps);
    expect(r.ok).toBe(true);
    expect(h.order).toEqual(["encode", "master", "archive", "display", "thumb", "write"]);
    expect(h.writes).toHaveLength(1);
    const db = h.db;
    const newUrl = photo("p1", "NEW") + "&v=9";
    expect(db.photoUrl).toBe(newUrl);
    expect(db.photoMaster).toMatchObject({ path: "products/p1/master/1796000000000.jpg", forUrl: newUrl, by: "iphone", width: 4032 });
    expect(db.photoReplaced).toEqual({ at: 1796000000001, by: "iphone", how: "replaced" });
    expect(db.photoSource.from).toBe("photo_replacement");
    expect(db.photoSourceUrl).toBeUndefined();                // cleared → gone, as RTDB does
    const hist = Object.values(db.photoHistory);
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ by: "iphone", replacedWith: newUrl, master: "products/p1/master/1.jpg" });
    expect(hist[0].url).toContain("history");                  // the old file was archived, never deleted
    // …and it has left the queue
    expect(photoReplacementQueue([db])).toEqual([]);
  });

  it("the history entry names the master of the photo it ACTUALLY replaced (re-read, not the screen's copy)", async () => {
    const snapshot = { ...prod, photoMaster: undefined };          // the screen drew it before the master landed
    const h = harness(prod);
    expect((await replaceProductPhoto(snapshot, { size: 1 }, { uid: "iphone" }, { ...h.deps, readFresh: undefined })).ok).toBe(true);
    expect(Object.values(h.db.photoHistory)[0].master).toBe("products/p1/master/1.jpg");
  });

  it("a failed write puts back the thumbnail OF THE PHOTO THAT STAYS, not the new one", async () => {
    let calls = 0;
    const h = harness(prod);
    const failing = { ...h.deps, setPrimary: (pid, args, l) => setPrimaryPhoto(pid, args, {
      now: () => 1796000000000, readProduct: async () => ({ photoUrl: prod.photoUrl, photo: null, photoHistory: null, photoMaster: prod.photoMaster }),
      archiveObject: async (p2, path, at) => `${U}${p2}%2Fhistory%2F${at}.jpg?alt=media`,
      removeThumb: async () => {}, writeProduct: async () => { calls++; throw new Error("offline"); },
      rebuildThumbFromUrl: async (p2, u) => { h.order.push(`thumbFrom:${u}`); return { ok: true }; }, ...l }) };
    const r = await replaceProductPhoto(prod, { size: 1 }, { uid: "iphone" }, failing);
    expect(r.ok).toBe(false);
    expect(calls).toBe(2);
    const restore = h.order.filter((x) => x.startsWith("thumbFrom:"));
    expect(restore).toHaveLength(1);
    expect(restore[0]).toContain("history");                       // the archived old photo
    expect(h.order.filter((x) => x === "thumb")).toHaveLength(1);  // the new picture written once, forward only
  });

  it("no master → nothing changes at all", async () => {
    const h = harness(prod, { uploadMaster: async () => { throw new Error("network"); } });
    const r = await replaceProductPhoto(prod, { size: 1 }, { uid: "iphone" }, h.deps);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Nothing was changed/);
    expect(h.writes).toHaveLength(0);
    expect(h.order).toEqual(["encode"]);
  });

  it("a product with no photo gets one, and no history entry is invented", async () => {
    const bare = { id: "p2", name: "bare" };
    const h = harness(bare);
    const r = await replaceProductPhoto(bare, { size: 1 }, { uid: "iphone" }, h.deps);
    expect(r.ok).toBe(true);
    expect(h.db.photoHistory).toBeUndefined();
    expect(h.db.photoReplaced.how).toBe("replaced");
  });

  it("refuses, uploading nothing, when another phone already did it", async () => {
    const h = harness(prod, { readFresh: async () => ({ photoUrl: prod.photoUrl, photoReplaced: { at: 5, by: "other", how: "replaced" } }) });
    const r = await replaceProductPhoto(prod, { size: 1 }, { uid: "iphone" }, h.deps);
    expect(r).toMatchObject({ ok: false, already: true });
    expect(h.order).toEqual([]);
  });

  it("re-checks AFTER the slow master upload: done elsewhere meanwhile → refused before any photo write", async () => {
    let reads = 0;
    const h = harness(prod, { readFresh: async () => (++reads === 1 ? { photoUrl: prod.photoUrl, photoReplaced: null }
                                                                      : { photoUrl: prod.photoUrl, photoReplaced: { at: 9, by: "other", how: "replaced" } }) });
    const r = await replaceProductPhoto(prod, { size: 1 }, { uid: "iphone" }, h.deps);
    expect(r).toMatchObject({ ok: false, already: true });
    expect(h.order).toEqual(["encode", "master"]);
    expect(h.writes).toHaveLength(0);
  });

  it("refuses when the photo moved since the screen drew it", async () => {
    const h = harness(prod, { readFresh: async () => ({ photoUrl: "https://moved", photoReplaced: null }) });
    expect((await replaceProductPhoto(prod, { size: 1 }, { uid: "iphone" }, h.deps)).ok).toBe(false);
    expect(h.order).toEqual([]);
  });

  it("refuses without a signed-in person", async () => {
    const h = harness(prod);
    expect((await replaceProductPhoto(prod, { size: 1 }, { uid: null }, h.deps)).ok).toBe(false);
    expect(h.order).toEqual([]);
  });
});

describe("keep (Use this one)", () => {
  const url = photo("p1", "a");
  const mine = { id: "p1", photoUrl: url, photoMaster: { path: "m", by: "me", forUrl: url } };
  const mk = (fresh) => {
    const writes = [];
    return { writes, deps: { now: () => 1796000000002, readFresh: async () => fresh, writeProduct: async (pid, p) => writes.push([pid, p]) } };
  };
  it("writes only photoReplaced (kept) after a fresh re-check", async () => {
    const h = mk({ photoUrl: url, photoMaster: mine.photoMaster });
    expect((await keepProductPhoto(mine, { uid: "me" }, h.deps)).ok).toBe(true);
    expect(h.writes).toEqual([["p1", { photoReplaced: { at: 1796000000002, by: "me", how: "kept" } }]]);
  });
  it("refuses when the photo moved since the screen drew it", async () => {
    const h = mk({ photoUrl: "https://changed", photoMaster: mine.photoMaster });
    expect((await keepProductPhoto(mine, { uid: "me" }, h.deps)).ok).toBe(false);
    expect(h.writes).toEqual([]);
  });
  it("refuses when another phone already marked it", async () => {
    const h = mk({ photoUrl: url, photoMaster: mine.photoMaster, photoReplaced: { at: 3, by: "other", how: "replaced" } });
    expect(await keepProductPhoto(mine, { uid: "me" }, h.deps)).toMatchObject({ ok: false, already: true });
    expect(h.writes).toEqual([]);
  });
  it("refuses someone else's photo", async () => {
    const h = mk({ photoUrl: url, photoMaster: mine.photoMaster });
    expect((await keepProductPhoto(mine, { uid: "other" }, h.deps)).ok).toBe(false);
    expect(h.writes).toEqual([]);
  });
});

describe("the fake RTDB behaves like the real one", () => {
  it("deletes nulls and empty children (arrays included)", () => {
    expect(rtdbUpdate({ a: 1, b: { c: 1 } }, { "b/c": null })).toEqual({ a: 1 });
    expect(rtdbUpdate({ a: 1 }, { list: [] })).toEqual({ a: 1 });
    expect(rtdbUpdate({ a: 1 }, { list: [null, null] })).toEqual({ a: 1 });
  });
});
