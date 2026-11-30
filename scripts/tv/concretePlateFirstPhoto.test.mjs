// The clean plate as the first Concrete photo: additive, idempotent, never
// touching Marathon's list, never taking the default from Junid's choice.
// The fake RTDB behaves like the real one where it matters here: multi-path
// update, server timestamps resolved on write, and empty arrays / objects
// deleted (RTDB never stores an empty child).
import { describe, it, expect } from "vitest";
import { planFirstPhoto, claimDefault, seededPhotoId, CONCRETE_NODE, SEED_MARK } from "./concrete-plate-first-photo.mjs";

function fakeDb(initial) {
  const root = JSON.parse(JSON.stringify(initial || {}));
  const prune = (v) => {
    if (Array.isArray(v)) { const a = v.map(prune).filter((x) => x !== undefined); return a.length ? a : undefined; }
    if (v && typeof v === "object") {
      if (v[".sv"] === "timestamp") return 1764500000000;
      const o = {}; for (const [k, x] of Object.entries(v)) { const p = prune(x); if (p !== undefined) o[k] = p; }
      return Object.keys(o).length ? o : undefined;
    }
    return v === null ? undefined : v;
  };
  const get = (path) => path.split("/").reduce((n, k) => (n == null ? undefined : n[k]), root);
  const update = (base, patch) => {
    for (const [rel, val] of Object.entries(patch)) {
      const keys = `${base}/${rel}`.split("/");
      let n = root; for (const k of keys.slice(0, -1)) n = n[k] ??= {};
      const p = prune(val); if (p === undefined) delete n[keys.at(-1)]; else n[keys.at(-1)] = p;
    }
    // an emptied parent goes too, all the way up
    const whole = prune(root) || {};
    for (const k of Object.keys(root)) delete root[k];
    Object.assign(root, whole);
  };
  return { root, get, update };
}
const asset = (id) => ({ id, url: `https://x/${id}.jpg`, path: `products/tv-backgrounds/concrete/${id}.jpg`, thumbUrl: `https://x/${id}_t.jpg`, thumbPath: `products/tv-backgrounds/concrete/${id}_thumb.jpg` });
const MARATHON = { photos: { m1: { url: "https://x/m1.jpg", days: [1, 3] } }, defaultId: "m1", mode: "rotate" };

describe("planFirstPhoto", () => {
  it("adds the plate first, as the default, with server time — and touches only the Concrete node", () => {
    const db = fakeDb({ settings: { tvBackgrounds: MARATHON } });
    const before = JSON.stringify(db.get("settings/tvBackgrounds"));
    const plan = planFirstPhoto({ photos: db.get(`${CONCRETE_NODE}/photos`) || {}, defaultId: "" }, asset("c1"));
    db.update(CONCRETE_NODE, plan);
    expect(plan).not.toHaveProperty("defaultId");                              // claimed separately
    db.update(CONCRETE_NODE, { defaultId: claimDefault("c1")(db.get(`${CONCRETE_NODE}/defaultId`) ?? null) });
    const c = db.get(CONCRETE_NODE);
    expect(c.defaultId).toBe("c1");
    expect(c.photos.c1).toMatchObject({ order: 0, enabled: true, seed: SEED_MARK, uploadedAt: 1764500000000, path: "products/tv-backgrounds/concrete/c1.jpg" });
    expect(JSON.stringify(db.get("settings/tvBackgrounds"))).toBe(before);      // Marathon untouched
    expect(Object.keys(plan).every((k) => !k.startsWith("/") && !k.includes(".."))).toBe(true);
  });
  it("a second run does nothing", () => {
    const db = fakeDb({});
    db.update(CONCRETE_NODE, planFirstPhoto({}, asset("c1")));
    expect(planFirstPhoto({ photos: db.get(`${CONCRETE_NODE}/photos`), defaultId: db.get(`${CONCRETE_NODE}/defaultId`) }, asset("c2"))).toBeNull();
  });
  it("never takes the default from a photo Junid already chose, and keeps his photos", () => {
    const db = fakeDb({ settings: { tvBackgroundsConcrete: { photos: { j1: { url: "https://x/j1.jpg", order: 5 } }, defaultId: "j1" } } });
    const plan = planFirstPhoto({ photos: db.get(`${CONCRETE_NODE}/photos`), defaultId: db.get(`${CONCRETE_NODE}/defaultId`) }, asset("c1"));
    expect(plan).not.toHaveProperty("defaultId");
    db.update(CONCRETE_NODE, plan);
    // the default claim aborts on a set default — even one set after the read
    expect(claimDefault("c1")("j1")).toBeUndefined();
    expect(claimDefault("c1")("")).toBe("c1");
    expect(claimDefault("c1")(null)).toBe("c1");
    expect(db.get(`${CONCRETE_NODE}/defaultId`)).toBe("j1");
    expect(Object.keys(db.get(`${CONCRETE_NODE}/photos`)).sort()).toEqual(["c1", "j1"]);
  });
  it("a re-run after an interrupted default claim can find the plate to finish it", () => {
    const db = fakeDb({});
    db.update(CONCRETE_NODE, planFirstPhoto({}, asset("c1")));        // written, claim never ran
    const photos = db.get(`${CONCRETE_NODE}/photos`);
    expect(planFirstPhoto({ photos, defaultId: "" }, asset("c2"))).toBeNull();
    expect(seededPhotoId(photos)).toBe("c1");
    expect(claimDefault("c1")(db.get(`${CONCRETE_NODE}/defaultId`) ?? null)).toBe("c1");
    expect(seededPhotoId({ j1: { url: "u" } })).toBeNull();
  });
  it("the fake really drops empty children, like RTDB", () => {
    const db = fakeDb({});
    db.update("a", { b: [], c: {}, d: { e: [] } });
    expect(db.get("a")).toBeUndefined();
  });
});
