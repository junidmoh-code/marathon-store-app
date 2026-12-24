"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { planResolve, validateInput, groupTxBody, pairParts } = require("../lib/duplicates-resolve.cjs");

const ACTOR = { uid: "u1", email: "a@b.co" };
const AT = 12345;
const group = () => ({
  pids: ["a", "b", "c"],
  pairs: { a__b: { confidence: 0.9, reason: "x" }, a__c: { confidence: 0.8, reason: "y" }, b__c: { confidence: 0.7, reason: "z" } },
  strength: 0.9, footwear: true,
  products: { a: { name: "A" }, b: { name: "B" }, c: { name: "C" } },
});

// Faithful RTDB fake: applies a multi-path update, null deletes, empty containers vanish.
function apply(data, updates) {
  const out = JSON.parse(JSON.stringify(data));
  for (const [path, v] of Object.entries(updates)) {
    const parts = path.split("/"); const last = parts.pop(); let n = out;
    for (const k of parts) { if (n[k] == null || typeof n[k] !== "object") n[k] = {}; n = n[k]; }
    if (v === null) delete n[last]; else n[last] = v;
  }
  const strip = (x) => {
    if (!x || typeof x !== "object") return x;
    const o = Array.isArray(x) ? [] : {};
    for (const [k, y] of Object.entries(x)) {
      const s = strip(y);
      if (s && typeof s === "object" && Object.keys(s).length === 0) continue;
      o[k] = s;
    }
    return o;
  };
  return strip(out);
}
const db = () => ({ config: { duplicates: { ready: { groups: { g1: group() } } } } });

test("dismissed: every pair remembered, group removed", () => {
  const r = planResolve(group(), "dismissed", null, ACTOR, { groupId: "g1", at: AT });
  assert.ok(r.ok);
  assert.deepStrictEqual(r.updates["config/duplicates/dismissed/a__b"], { a: "a", b: "b", at: AT, by: "u1", byEmail: "a@b.co" });
  assert.strictEqual(Object.keys(r.updates).filter((k) => k.includes("/dismissed/")).length, 3);
  const after = apply(db(), r.updates);
  assert.strictEqual(after.config.duplicates.ready, undefined);
  assert.ok(after.config.duplicates.dismissed.b__c);
});

test("exclude: only pairs with pid dismissed; pid leaves a 3-group", () => {
  const r = planResolve(group(), "exclude", "a", ACTOR, { groupId: "g1", at: AT });
  assert.ok(r.ok);
  assert.deepStrictEqual(Object.keys(r.updates).filter((k) => k.includes("/dismissed/")).sort(),
    ["config/duplicates/dismissed/a__b", "config/duplicates/dismissed/a__c"]);
  const g = apply(db(), r.updates).config.duplicates.ready.groups.g1;
  assert.deepStrictEqual(g.pids, ["b", "c"]);
  assert.deepStrictEqual(Object.keys(g.pairs), ["b__c"]);
  assert.deepStrictEqual(Object.keys(g.products), ["b", "c"]);
});

test("exclude: group left with <2 products is removed", () => {
  const two = { pids: ["a", "b"], pairs: { a__b: { confidence: 1, reason: "r" } }, products: { a: {}, b: {} } };
  const r = planResolve(two, "exclude", "b", ACTOR, { groupId: "g1", at: AT });
  assert.strictEqual(r.updates["config/duplicates/ready/groups/g1"], null);
  assert.ok(!Object.keys(r.updates).some((k) => k.startsWith("config/duplicates/ready/groups/g1/")));
  assert.ok(r.updates["config/duplicates/dismissed/a__b"]);
});

test("exclude: pid not in group refused", () => {
  assert.strictEqual(planResolve(group(), "exclude", "zzz", ACTOR, { groupId: "g1", at: AT }).ok, false);
});

test("merged: needs all but one mergedInto", () => {
  const no = planResolve(group(), "merged", null, ACTOR, { groupId: "g1", mergedInto: { a: "b", b: null, c: null } });
  assert.deepStrictEqual(no, { ok: false, reason: "not-merged" });
  const yes = planResolve(group(), "merged", null, ACTOR, { groupId: "g1", mergedInto: { a: "c", b: "c", c: null } });
  assert.ok(yes.ok);
  assert.deepStrictEqual(yes.updates, { "config/duplicates/ready/groups/g1": null });
  assert.ok(!Object.keys(yes.updates).some((k) => k.includes("dismissed")));
});

test("missing group is gone", () => {
  assert.strictEqual(planResolve(null, "dismissed", null, ACTOR, { groupId: "g1" }).gone, true);
});

test("validateInput", () => {
  assert.ok(validateInput({ groupId: "g1", action: "dismissed" }).ok);
  assert.ok(validateInput({ groupId: "g1", action: "exclude", pid: "p" }).ok);
  assert.strictEqual(validateInput({ groupId: "g1", action: "exclude" }).ok, false);
  assert.strictEqual(validateInput({ groupId: "a/b", action: "merged" }).ok, false);
  assert.strictEqual(validateInput({ groupId: "x".repeat(301), action: "merged" }).ok, false);
  assert.strictEqual(validateInput({ groupId: "g", action: "nuke" }).ok, false);
  assert.strictEqual(validateInput(null).ok, false);
});

// [S127 review] A~B, A~C: excluding A leaves B and C with no confirmed pair → the group goes.
test("exclude: group left with no pair between the rest is removed", () => {
  const star = { ...group(), pairs: { a__b: { confidence: 0.9, reason: "x" }, a__c: { confidence: 0.8, reason: "y" } } };
  const r = planResolve(star, "exclude", "a", ACTOR, { groupId: "g1", at: AT });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.updates["config/duplicates/ready/groups/g1"], null);
  assert.ok(r.updates["config/duplicates/dismissed/a__b"] && r.updates["config/duplicates/dismissed/a__c"]);
  assert.ok(!Object.keys(r.updates).some((k) => k.startsWith("config/duplicates/ready/groups/g1/")));
});

test("pairParts uses group pids when a pid contains __", () => {
  assert.deepStrictEqual(pairParts("a__b__c", ["a__b", "c"]), ["a__b", "c"]);
  assert.deepStrictEqual(pairParts("a__b", undefined), ["a", "b"]);
  const g = { pids: ["x__y", "z"], pairs: { "x__y__z": { confidence: 1, reason: "r" } }, products: { "x__y": {}, z: {} } };
  const r = planResolve(g, "dismissed", null, ACTOR, { groupId: "g1", at: AT });
  assert.deepStrictEqual(r.updates["config/duplicates/dismissed/x__y__z"], { a: "x__y", b: "z", at: AT, by: "u1", byEmail: "a@b.co" });
});

test("groupTxBody: null stays null; dismissed/merged remove only an unchanged pair set", () => {
  const orig = group().pairs;
  assert.strictEqual(groupTxBody(null, "dismissed", null, orig), null);
  assert.strictEqual(groupTxBody(group(), "dismissed", null, orig), null);
  assert.strictEqual(groupTxBody(group(), "merged", null, orig), null);
  const changed = group(); changed.pairs.a__d = { confidence: 0.5, reason: "new" };
  assert.strictEqual(groupTxBody(changed, "dismissed", null, orig), changed);
});

test("groupTxBody exclude recomputes from the current group", () => {
  const cur = group(); cur.pids.push("d"); cur.products.d = {}; cur.pairs.b__d = { confidence: 0.6, reason: "n" };
  const out = groupTxBody(cur, "exclude", "a", group().pairs);
  assert.deepStrictEqual(out.pids, ["b", "c", "d"]);
  assert.deepStrictEqual(Object.keys(out.pairs).sort(), ["b__c", "b__d"]);
  assert.strictEqual(out.products.a, undefined);
  assert.strictEqual(groupTxBody(cur, "exclude", "zzz", {}), cur);
  const two = { pids: ["a", "b"], pairs: { a__b: {} }, products: {} };
  assert.strictEqual(groupTxBody(two, "exclude", "a", two.pairs), null);
});

test("groupTxBody dismissed: removes on a subset of the decided pairs, keeps on an unseen pair", () => {
  const orig = group().pairs;
  const subset = group(); delete subset.pairs.a__b;          // a concurrent exclude took a pair out
  assert.strictEqual(groupTxBody(subset, "dismissed", null, orig), null);
  const unseen = group(); unseen.pairs.c__d = { confidence: 0.4, reason: "new" };
  assert.strictEqual(groupTxBody(unseen, "dismissed", null, orig), unseen);
  // merged stays strict
  assert.strictEqual(groupTxBody(subset, "merged", null, orig), subset);
});
