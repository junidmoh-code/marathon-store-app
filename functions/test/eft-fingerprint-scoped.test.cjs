// Capitec reuses its 6-digit notification number (14 Dec 2026): the scoped
// (v2) fingerprint, the collision decision, and the settle sibling check.
// Stand-in data only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  paymentFingerprint, scopedFingerprint, fingerprintCollisionDecision, orphanTakeoverStep,
  consumeFingerprintCheck,
} = require("../lib/eft-fingerprint.cjs");

const DAY = 24 * 3600 * 1000;
const T_OLD = Date.parse("2026-11-09T10:00:00+02:00");
const T_NEW = Date.parse("2026-12-14T09:30:00+02:00");
const old = { reader: "capitec", bankRef: "123456", amountCents: 63000, bankTs: T_OLD, status: "used", outcome: "recorded" };
const fresh = { reader: "capitec", bankRef: "123456", amountCents: 110000, bankTs: T_NEW, status: "unmatched", outcome: "recorded" };

test("v1 is unchanged for unscoped records (pinned hash)", () => {
  assert.equal(paymentFingerprint({ reader: "capitec", bankRef: "123456" }), "1deb6f6de7fc78a4d6920367359730d3264f97af");
  assert.equal(paymentFingerprint(old), paymentFingerprint({ reader: "capitec", bankRef: "123456" }));
  assert.equal(paymentFingerprint({ ...fresh, fingerprintScoped: false }), paymentFingerprint(old));
});

test("scoped fingerprint differs from v1, is stable across a resend, and needs bankTs + amountCents", () => {
  const v1 = paymentFingerprint(fresh);
  const v2 = paymentFingerprint({ ...fresh, fingerprintScoped: true });
  assert.notEqual(v2, v1);
  assert.equal(v2.length, 40);
  assert.equal(paymentFingerprint({ ...fresh, fingerprintScoped: true, payer: "other", reference: "x" }), v2);
  assert.equal(scopedFingerprint({ reader: "capitec", bankRef: "12 34 56", bankTs: T_NEW + 1000, amountCents: 110000 }), v2); // same SAST day
  assert.notEqual(paymentFingerprint({ ...fresh, amountCents: 110001, fingerprintScoped: true }), v2);
  assert.equal(paymentFingerprint({ ...fresh, fingerprintScoped: true, bankTs: null }), null);
  assert.equal(paymentFingerprint({ ...fresh, fingerprintScoped: true, amountCents: undefined }), null);
  assert.equal(paymentFingerprint({ reader: "capitec", fingerprintScoped: true, bankTs: T_NEW, amountCents: 5 }), null);
});

test("settle: an old USED sibling with the same v1 does not block the scoped record; an unscoped twin still does", () => {
  const scoped = { ...fresh, fingerprintScoped: true };
  const r = consumeFingerprintCheck({ poolKey: "new1", record: scoped, siblings: [["old1", old]] });
  assert.equal(r.ok, true);
  assert.equal(r.fingerprint, paymentFingerprint(scoped));
  // an unscoped record with the old one's v1 is still refused
  const twin = consumeFingerprintCheck({ poolKey: "twin", record: { ...old, status: "unmatched" }, siblings: [["old1", old]] });
  assert.equal(twin.code, "duplicate-used");
  // a used scoped sibling (a spent copy of the new payment) blocks a resend
  const used = { ...scoped, status: "used" };
  assert.equal(consumeFingerprintCheck({ poolKey: "new2", record: scoped, siblings: [["new1", used]] }).code, "duplicate-used");
});

test("fingerprintCollisionDecision", () => {
  const d = (o) => fingerprintCollisionDecision({ record: fresh, holderKey: "old1", holderRecord: old, claimAt: 0, now: 0, ...o });
  assert.equal(d({}), "different-payment"); // amount + date differ
  assert.equal(d({ holderRecord: { ...old, amountCents: 110000 } }), "different-payment"); // > 36h apart
  assert.equal(d({ holderRecord: { ...fresh, bankTs: T_NEW - 35 * 3600 * 1000 } }), "same-payment");
  assert.equal(d({ holderRecord: { ...fresh, bankTs: T_NEW - 37 * 3600 * 1000 } }), "different-payment");
  assert.equal(d({ holderRecord: { ...fresh } }), "same-payment");
  assert.equal(d({ holderRecord: { ...fresh, bankTs: undefined } }), "same-payment"); // holder undated, same amount
  assert.equal(d({ holderRecord: { ...old, bankTs: undefined } }), "different-payment"); // undated holder, amounts differ
  assert.equal(d({ record: { ...fresh, bankTs: undefined }, holderRecord: { ...fresh } }), "same-payment");
  assert.equal(d({ holderRecord: null, claimAt: 1000, now: 1000 + 10 * 60 * 1000 + 1 }), "orphan");
  assert.equal(d({ holderRecord: null, claimAt: 1000, now: 1000 + 10 * 60 * 1000 }), "wait");
  assert.equal(d({ holderRecord: undefined, claimAt: 1000, now: 2000 }), "wait");
  assert.equal(d({ holderRecord: null, claimAt: null, now: 99 * DAY }), "wait");
});

test("orphanTakeoverStep replaces only a claim still naming the same missing holder", () => {
  let seen;
  const step = orphanTakeoverStep("new1", 5000, "ghost", (x) => { seen = x; });
  assert.deepEqual(step({ poolKey: "ghost", at: 1 }), { poolKey: "new1", at: 5000, tookOverFrom: "ghost" });
  assert.equal(seen.tookOver, true);
  assert.equal(step({ poolKey: "someone-else", at: 1 }), undefined);
  assert.equal(seen.tookOver, false);
  assert.equal(step({ poolKey: "ghost", at: 1, spentBy: "x" }), undefined);
  assert.equal(step(null), null); // cold cache: never aborts on the first null
});

test("orphanTakeoverStep: a cold-cache null first call does not abort (returns null so the server value re-runs it)", () => {
  const { orphanTakeoverStep } = require("../lib/eft-fingerprint.cjs");
  let cap = null;
  const step = orphanTakeoverStep("NEW", 5, "GONE", (x) => { cap = x; });
  assert.strictEqual(step(null), null);
  assert.deepStrictEqual(step({ poolKey: "GONE", at: 1 }), { poolKey: "NEW", at: 5, tookOverFrom: "GONE" });
  assert.strictEqual(cap.tookOver, true);
  assert.strictEqual(step({ poolKey: "OTHER", at: 1 }), undefined);
});
