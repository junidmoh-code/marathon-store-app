// [S127-DUPLICATES] tests: pure core (lib.mjs)
import { describe, expect, it } from "vitest";
import {
  MAX_GROUPS, buildGroups, buildRecord, currentVerdicts, groupsMap, buildShortlist, connectedComponents, groupIdOf, isDismissed, isEligible,
  pairId, photoKeyOf, planPhotos, productPidOfFeedEntry, readyFingerprint, selectConfirmed, siblingPairSet,
} from "./lib.mjs";

const rec = (o = {}) => ({ name: "Nike Air Max 90", brand: "Nike", category: "Footwear", categoryKey: "sneakers", styleCodeNormalised: null, photo: "https://x/p.jpg", photoKey: "k1", footwear: true, studio: false, mergedInto: null, deactivated: false, ...o });

describe("ids and feed keys", () => {
  it("pairId is order independent and matches /duplicate_candidates", () => {
    expect(pairId("b", "a")).toBe("a__b");
    expect(pairId("a", "b")).toBe(pairId("b", "a"));
  });
  it("feed key parsing: products only, pid before the first slash", () => {
    expect(productPidOfFeedEntry({ n: "products", k: "-Nabc" })).toBe("-Nabc");
    expect(productPidOfFeedEntry({ n: "products", k: "-Nabc/stock/5" })).toBe("-Nabc");
    expect(productPidOfFeedEntry({ n: "stock", k: "-Nabc" })).toBeNull();
    expect(productPidOfFeedEntry({ n: "products", k: "" })).toBeNull();
    expect(productPidOfFeedEntry({ n: "products", k: "/x" })).toBeNull();
    expect(productPidOfFeedEntry(null)).toBeNull();
  });
});

describe("buildRecord / eligibility", () => {
  it("prefers the studio photo and records which one was used", () => {
    const studio = "https://firebasestorage.googleapis.com/v0/b/x/o/products%2Fp1%2Fstudio.jpg?alt=media";
    const r = buildRecord({ name: "A", photoUrl: "https://x/orig.jpg", studioPhotoUrl: studio });
    expect(r.photo).toBe(studio);
    expect(r.studio).toBe(true);
    expect(r.photoKey).toBe(photoKeyOf(studio));
    expect(r.photoKey).toMatch(/^[0-9a-f]{12}$/);
  });
  it("a stale studio photo (re-shot since) falls back to the app photo", () => {
    const studio = "https://firebasestorage.googleapis.com/v0/b/x/o/products%2Fp1%2Fstudio.jpg?alt=media";
    const r = buildRecord({ photoUrl: "https://x/orig.jpg", studioPhotoUrl: studio, studioPhotoSource: { at: 100 }, photoUpdatedAt: 200 });
    expect(r.photo).toBe("https://x/orig.jpg");
    expect(r.studio).toBe(false);
  });
  it("all-empty fields = the product is gone", () => {
    expect(buildRecord({})).toBeNull();
  });
  it("merged / deactivated / photoless products are not eligible", () => {
    expect(isEligible(buildRecord({ name: "A", photoUrl: "https://x/a.jpg" }))).toBe(true);
    expect(isEligible(buildRecord({ name: "A", photoUrl: "https://x/a.jpg", mergedInto: "p2" }))).toBe(false);
    expect(isEligible(buildRecord({ name: "A", photoUrl: "https://x/a.jpg", deactivated: true }))).toBe(false);
    expect(isEligible(buildRecord({ name: "A" }))).toBe(false);
    expect(isEligible({ ...rec(), gone: true })).toBe(false);
  });
  it("footwear: registry key, legacy category, subcategory words", () => {
    expect(buildRecord({ name: "A", categoryKey: "sneakers" }).footwear).toBe(true);
    expect(buildRecord({ name: "A", category: "Footwear" }).footwear).toBe(true);
    expect(buildRecord({ name: "A", categoryKey: "tees" }).footwear).toBe(false);
    expect(buildRecord({ name: "A", subcategory: "Slides" }).footwear).toBe(true);
    expect(buildRecord({ name: "A", category: "Clothing", productType: "T-Shirt" }).footwear).toBe(false);
  });
});

describe("planPhotos", () => {
  it("downloads missing files, removes stale and ineligible ones", () => {
    const products = { p1: rec({ photoKey: "new1" }), p2: rec({ photoKey: "k2" }), p3: rec({ mergedInto: "p1", photoKey: "k3" }) };
    const plan = planPhotos(products, ["p1-old1.jpg", "p2-k2.jpg", "p3-k3.jpg", ".dl-p9-x.jpg"]);
    expect(plan.download.map((d) => d.file)).toEqual(["p1-new1.jpg"]);
    expect(plan.remove.sort()).toEqual([".dl-p9-x.jpg", "p1-old1.jpg", "p3-k3.jpg"]);
  });
});

describe("shortlist signals", () => {
  const A = "pa", B = "pb";
  const base = (over = {}) => ({ pairs: [[A, B, 0.9, 0.9]], products: { pa: rec(), pb: rec() }, ...over });
  it("scores 0.75 dino + 0.25 colour + bonuses", () => {
    const { shortlist } = buildShortlist(base());
    expect(shortlist).toHaveLength(1);
    expect(shortlist[0].score).toBeCloseTo(0.75 * 0.9 + 0.25 * 0.9 + 0.02, 4); // same brand
    expect(shortlist[0].pairId).toBe("pa__pb");
  });
  it("sameCode adds 0.10, via styleCodeNormalised or a label alias", () => {
    const a = buildShortlist(base({ products: { pa: rec({ styleCodeNormalised: "BQ6817302" }), pb: rec({ styleCodeNormalised: "BQ6817302" }) } })).shortlist[0];
    const b = buildShortlist(base({ identity: { pa: { c: ["BQ6817302"], a: [] }, pb: { c: ["BQ6817302"], a: [] } } })).shortlist[0];
    const none = buildShortlist(base()).shortlist[0];
    expect(a.score - none.score).toBeCloseTo(0.1, 4);
    expect(b.signals.sameCode).toBe(true);
  });
  it("siblings (different colourways) are dropped, even at dino 0.99", () => {
    const siblings = siblingPairSet({ BQ6817302: { productId: "pa", siblings: { pb: true } } });
    const r = buildShortlist(base({ pairs: [[A, B, 0.99, 0.99]], siblings }));
    expect(r.shortlist).toHaveLength(0);
    expect(r.drops.siblings).toBe(1);
  });
  it("brand conflict drops unless dino >= 0.95", () => {
    const products = { pa: rec({ brand: "Nike" }), pb: rec({ brand: "Adidas" }) };
    expect(buildShortlist(base({ products, pairs: [[A, B, 0.94, 0.95]] })).drops.brandConflict).toBe(1);
    expect(buildShortlist(base({ products, pairs: [[A, B, 0.96, 0.95]] })).shortlist).toHaveLength(1);
  });
  it("a missing brand is not a conflict", () => {
    const products = { pa: rec({ brand: "Nike" }), pb: rec({ brand: null }) };
    expect(buildShortlist(base({ products })).shortlist).toHaveLength(1);
  });
  it("footwear vs non-footwear is always dropped", () => {
    const products = { pa: rec({ footwear: true }), pb: rec({ footwear: false }) };
    expect(buildShortlist(base({ products, pairs: [[A, B, 0.99, 0.99]] })).drops.crossFamily).toBe(1);
  });
  it("categoryKey differs → drop unless dino >= 0.93", () => {
    const products = { pa: rec({ categoryKey: "sneakers" }), pb: rec({ categoryKey: "boots" }) };
    expect(buildShortlist(base({ products, pairs: [[A, B, 0.92, 0.99]] })).drops.categoryKey).toBe(1);
    expect(buildShortlist(base({ products, pairs: [[A, B, 0.94, 0.99]] })).shortlist).toHaveLength(1);
  });
  it("names are never a signal: identical names, weak photos → not shortlisted", () => {
    const r = buildShortlist(base({ pairs: [[A, B, 0.8, 0.3]] }));
    expect(r.shortlist).toHaveLength(0);
    expect(r.drops.lookOrColour).toBe(1);
    // and different names with the same photo evidence score identically
    const x = buildShortlist(base({ products: { pa: rec({ name: "Totally Different" }), pb: rec({ name: "Other Thing" }) } })).shortlist[0];
    const y = buildShortlist(base()).shortlist[0];
    expect(x.score).toBe(y.score);
  });
  it("dismissed, ineligible and sub-threshold pairs are left out; footwear sorts first, then score", () => {
    const products = { a1: rec({ footwear: false }), a2: rec({ footwear: false }), f1: rec(), f2: rec(), f3: rec(), m: rec({ mergedInto: "f1" }) };
    const pairs = [["a1", "a2", 0.99, 0.99], ["f1", "f2", 0.91, 0.9], ["f1", "f3", 0.97, 0.97], ["f2", "m", 0.99, 0.99], ["f2", "f3", 0.99, 0.99]];
    const { shortlist, drops } = buildShortlist({ pairs, products, dismissed: { f2__f3: { at: 1 } } });
    expect(shortlist.map((r) => r.pairId)).toEqual(["f1__f3", "f1__f2", "a1__a2"]);
    expect(drops).toMatchObject({ ineligible: 1, dismissed: 1 });
  });
  it("[S127 tuning] a different colour or a weak look is not shortlisted; a shared style code lowers the look bar", () => {
    const products = { f1: rec(), f2: rec(), f3: rec({ styleCodeNormalised: "DD1391100" }), f4: rec({ styleCodeNormalised: "DD1391100" }), a1: rec({ footwear: false }), a2: rec({ footwear: false }) };
    const pairs = [["f1", "f2", 0.97, 0.6], ["f1", "f3", 0.89, 0.95], ["f3", "f4", 0.82, 0.5], ["a1", "a2", 0.93, 0.95]];
    const { shortlist, drops } = buildShortlist({ pairs, products });
    expect(shortlist.map((r) => r.pairId)).toEqual(["f3__f4"]);
    expect(drops.lookOrColour).toBe(3);
  });
  it("isDismissed accepts a pairId key or a groupId key", () => {
    expect(isDismissed({ a__b: true }, "b", "a")).toBe(true);
    expect(isDismissed({ a__b__c: { at: 1 } }, "a", "c")).toBe(true);
    expect(isDismissed({ a__b: false }, "a", "b")).toBe(false);
    expect(isDismissed(null, "a", "b")).toBe(false);
  });
});

describe("grouping", () => {
  it("union-find joins chained pairs and keeps separate groups apart", () => {
    const c = connectedComponents([{ a: "a", b: "b" }, { a: "b", b: "c" }, { a: "x", b: "y" }]);
    expect(c).toEqual([["a", "b", "c"], ["x", "y"]]);
  });
  it("groupId: two pids joined, more → sha1 16 hex", () => {
    expect(groupIdOf(["b", "a"])).toBe("a__b");
    expect(groupIdOf(["a", "b", "c"])).toMatch(/^[0-9a-f]{16}$/);
    expect(groupIdOf(["c", "b", "a"])).toBe(groupIdOf(["a", "b", "c"]));
  });
});

describe("publish payload", () => {
  const products = { a: rec({ photoKey: "ka", name: "A", styleCodeNormalised: "CODE1", retailPrice: 100, studio: true }), b: rec({ photoKey: "kb", name: "B" }), c: rec({ photoKey: "kc" }), d: rec({ photoKey: "kd", footwear: false }) };
  const row = (id, score = 0.9, footwear = true) => [id, { pairId: id, a: id.split("__")[0], b: id.split("__")[1], score, footwear }];
  const shortlistById = new Map([row("a__b"), row("b__c", 0.85), row("c__d", 0.9, false)]);
  const j = (conf, keys, verdict = "same") => ({ verdict, confidence: conf, reason: "same shoe", photoKeys: keys });
  const judged = { a__b: j(0.9, ["ka", "kb"]), b__c: j(0.8, ["kb", "kc"]), c__d: j(0.7, ["kc", "kd"]) };
  const fresh = { a: {}, b: {}, c: {}, d: {} };
  const sel = (over = {}) => selectConfirmed({ judged, shortlistById, products, fresh, ...over });

  it("confirms same >= 0.6 and builds one group from a chain", () => {
    const confirmed = sel();
    expect(confirmed.map((x) => x.pairId).sort()).toEqual(["a__b", "b__c", "c__d"]);
    const groups = buildGroups(confirmed, products);
    expect(groups).toHaveLength(1);
    expect(groups[0].pids).toEqual(["a", "b", "c", "d"]);
    expect(groups[0].groupId).toMatch(/^[0-9a-f]{16}$/);
    expect(groups[0].strength).toBeCloseTo(0.9 * 0.9, 4);
    expect(groups[0].products.a).toEqual({ name: "A", brand: "Nike", code: "CODE1", price: 100, photo: "https://x/p.jpg", studio: true });
    expect(groups[0].pairs["a__b"]).toEqual({ confidence: 0.9, reason: "same shoe" });
  });
  it("excludes low confidence, different, unsure", () => {
    expect(sel({ judged: { a__b: j(0.59, ["ka", "kb"]) } })).toHaveLength(0);
    expect(sel({ judged: { a__b: j(0.99, ["ka", "kb"], "different") } })).toHaveLength(0);
    expect(sel({ judged: { a__b: j(0.99, ["ka", "kb"], "unsure") } })).toHaveLength(0);
  });
  it("excludes merged / deactivated (stored or fresh), dismissed, and photoKey-changed", () => {
    expect(sel({ fresh: { ...fresh, a: { mergedInto: "z" } } }).map((x) => x.pairId)).not.toContain("a__b");
    expect(sel({ fresh: { ...fresh, b: { deactivated: true } } }).map((x) => x.pairId)).toEqual(["c__d"]);
    expect(sel({ products: { ...products, a: { ...products.a, mergedInto: "z" } } }).map((x) => x.pairId)).not.toContain("a__b");
    expect(sel({ dismissed: { a__b: { at: 1 } } }).map((x) => x.pairId)).not.toContain("a__b");
    expect(sel({ products: { ...products, a: { ...products.a, photoKey: "NEW" } } }).map((x) => x.pairId)).not.toContain("a__b");
    expect(sel({ fresh: {} })).toHaveLength(0); // no fresh read = not confirmed
  });
  it("publishes from judged.json: a pair that fell off the shortlist stays published while its photos and products hold", () => {
    expect(sel({ shortlistById: new Map() })).toHaveLength(0); // old entries without a/b/score need the shortlist row
    const own = { a__b: { ...j(0.9, ["ka", "kb"]), a: "a", b: "b", score: 0.88, footwear: true } };
    const [x] = selectConfirmed({ judged: own, products, fresh });
    expect(x).toMatchObject({ pairId: "a__b", score: 0.88, footwear: true });
    expect(selectConfirmed({ judged: { a__b: { ...own.a__b, score: undefined } }, products, fresh })).toHaveLength(0); // no score anywhere
  });
  it("a deleted product (no name on the fresh read) is excluded", () => {
    expect(sel({ fresh: { ...fresh, a: { deleted: true } } }).map((x) => x.pairId)).not.toContain("a__b");
  });
  it("a component with a 'different' pair inside publishes a non-overlapping set of confirmed pairs as 2-groups", () => {
    const confirmed = sel().filter((x) => x.pairId !== "c__d"); // chain a-b-c
    const verdicts = [{ a: "a", b: "b", verdict: "same" }, { a: "b", b: "c", verdict: "same" }, { a: "a", b: "c", verdict: "different" }];
    const groups = buildGroups(confirmed, products, MAX_GROUPS, verdicts);
    // greedy by confidence × score: a__b (0.9 × 0.9) beats b__c (0.8 × 0.85); b__c would reuse b, so it is left out
    expect(groups.map((g) => g.pids)).toEqual([["a", "b"]]);
    const all = groups.flatMap((g) => g.pids);
    expect(new Set(all).size).toBe(all.length);
    // an 'unsure' inside blocks the merge too; all-same (or no contrary verdict) keeps the whole component
    expect(buildGroups(confirmed, products, MAX_GROUPS, [{ a: "a", b: "c", verdict: "unsure" }])).toHaveLength(1);
    expect(buildGroups(confirmed, products, MAX_GROUPS, [{ a: "a", b: "c", verdict: "same" }])).toHaveLength(1);
    expect(buildGroups(confirmed, products, MAX_GROUPS, [{ a: "a", b: "z", verdict: "different" }])).toHaveLength(1);
  });
  it("currentVerdicts uses stored a/b (or the shortlist row) and ignores entries whose photos changed", () => {
    const v = currentVerdicts({ judged: { a__b: { verdict: "different", photoKeys: ["ka", "kb"], a: "a", b: "b" }, b__c: { verdict: "different", photoKeys: ["OLD", "kc"] } }, shortlistById, products });
    expect(v).toEqual([{ a: "a", b: "b", verdict: "different" }]);
  });
  it("groupsMap keys groups by groupId, order preserved", () => {
    const g = buildGroups(sel(), products);
    const m = groupsMap(g);
    expect(Object.keys(m)).toEqual(g.map((x) => x.groupId));
    expect(m[g[0].groupId].pids).toEqual(["a", "b", "c", "d"]);
  });
  it("caps at 300, strongest first", () => {
    const confirmed = Array.from({ length: 305 }, (_, i) => ({ pairId: `p${i}__q${i}`, a: `p${i}`, b: `q${i}`, confidence: 0.6 + (i % 100) / 1000, score: 0.9, footwear: true, reason: "" }));
    const groups = buildGroups(confirmed, {});
    expect(groups).toHaveLength(MAX_GROUPS);
    for (let i = 1; i < groups.length; i++) expect(groups[i - 1].strength).toBeGreaterThanOrEqual(groups[i].strength);
  });
  it("photoKey changes when the photo was re-shot at the same URL", () => {
    const a = buildRecord({ name: "A", photoUrl: "https://x/a.jpg" }), b = buildRecord({ name: "A", photoUrl: "https://x/a.jpg", photoUpdatedAt: 5 });
    const c = buildRecord({ name: "A", studioPhotoUrl: "https://firebasestorage.googleapis.com/v0/b/x/o/products%2Fp1%2Fstudio.jpg?alt=media", studioPhotoSource: { at: 9 } });
    const d = buildRecord({ name: "A", studioPhotoUrl: "https://firebasestorage.googleapis.com/v0/b/x/o/products%2Fp1%2Fstudio.jpg?alt=media", studioPhotoSource: { at: 10 } });
    expect(a.photoKey).not.toBe(b.photoKey);
    expect(c.photoKey).not.toBe(d.photoKey);
    expect(a.photoKey).toBe(photoKeyOf("https://x/a.jpg"));
  });
  it("fingerprint ignores updatedAt", () => {
    const g = buildGroups(sel(), products);
    expect(readyFingerprint({ v: 1, updatedAt: 1, groups: g })).toBe(readyFingerprint({ v: 1, updatedAt: 2, groups: g }));
  });
});
