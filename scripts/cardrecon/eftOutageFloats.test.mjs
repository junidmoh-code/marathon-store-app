// S47-EFTFLOAT — matching hand floats to their bank proofs (8–9 Dec 2026).
// Names, numbers and keys are stand-ins (public repo).
import { createRequire } from "node:module";
import { describe, it, expect } from "vitest";

const require = createRequire(import.meta.url);
const core = require("./eftOutageFloatsCore.cjs");
const { poolTransactionStep, markUsedOutsidePosDecision } = require("../../functions/lib/eft-settle.cjs");
const { claimHolderCheck } = require("../../functions/lib/eft-fingerprint.cjs");

const T = Date.parse("2026-12-08T13:00:00Z"); // 8 Dec 15:00 SAST
const k = (c) => c.repeat(40).slice(0, 40);

const manualRow = (over = {}) => ({ key: k("a"), at: T, by: "Junid", email: "gunidmoh@gmail.com", reference: "A TESTER", amountCents: 68000, ...over });
const manualRec = (over = {}) => ({ reader: "manual", manualEntry: { by: "Junid" }, outcome: "recorded", status: "used", amountCents: 68000, reference: "A TESTER",
  used: { appliedCents: 68000, sale: { saleId: "-SALE1", receiptNumber: "S-1" }, storeId: "pe", tillId: "till-1" }, ...over });
const proof = (over = {}) => ({ reader: "capitec", outcome: "recorded", status: "unmatched", amountCents: 68000, reference: "A TESTER", bankRef: "111111",
  bankTs: T - 10 * 60 * 1000, receivedAt: T - 5 * 60 * 1000, at: T - 5 * 60 * 1000, ...over });

function run({ rows, pool, sales = {}, proofs }) {
  const floats = core.floatsOf({ manualRows: rows, pool, sales });
  const groups = core.paymentGroupsOf(proofs);
  return core.matchFloats(floats, groups);
}

describe("who entered it", () => {
  it("reads the entry's own email, then its own name", () => {
    expect(core.entererOf({ email: "gunidmoh@gmail.com", by: "Jafer" })).toBe("JUNID");
    expect(core.entererOf({ email: "jafermohammed340@gmail.com" })).toBe("JAFER");
    expect(core.entererOf({ by: "Jafer" })).toBe("JAFER");
    expect(core.entererOf({ email: "someone@else.co.za", by: "Junid" })).toBe("OTHER");
  });
});

describe("reference matching", () => {
  it("exact after normalising, one letter on 5+, never on short references", () => {
    expect(core.referenceMatch("S Maistry", "S MAISTRY")).toBe("exact");
    expect(core.referenceMatch("Z MINISI", "Z MNISI")).toBe("spelling");
    expect(core.referenceMatch("N MAGIBANE", "N MAGUBANE")).toBe("spelling");
    expect(core.referenceMatch("TOM", "TIM")).toBe(null);
    expect(core.referenceMatch("A TESTER", "B WALKER")).toBe(null);
  });
});

describe("matching floats to proofs", () => {
  const rows = { r1: manualRow() };
  const pool = { [k("a")]: manualRec() };

  it("same reference and amount → matched, and an unused proof is marked used", () => {
    const [m] = run({ rows, pool, proofs: [[k("b"), proof(), "fp1"]] });
    expect(m.verdict).toBe("matched");
    const a = core.actionFor(m, m.groups[0], null);
    expect(a).toEqual({ action: "mark-used", key: k("b") });
    expect(core.blockReasonOf(m)).toBe("Manually floated during outage 8 Dec: manual entry aaaaaaaa / sale -SALE1 (S-1), entered by Junid");
  });

  it("a different amount is not this float's proof", () => {
    const [m] = run({ rows, pool, proofs: [[k("b"), proof({ amountCents: 69000 }), "fp1"]] });
    expect(m.verdict).toBe("none");
  });

  it("a proof for LESS under the same reference is ambiguous (part payment)", () => {
    const [m] = run({ rows, pool, proofs: [[k("b"), proof({ amountCents: 30000 }), "fp1"]] });
    expect(m.verdict).toBe("ambiguous");
    expect(core.blockReasonOf(m)).toMatch(/^ambiguous, Junid to review\./);
  });

  it("copies of one payment (one fingerprint) count once; two payments are ambiguous", () => {
    const one = run({ rows, pool, proofs: [[k("b"), proof(), "fp1"], [k("c"), proof({ outcome: "held-duplicate", status: undefined }), "fp1"]] });
    expect(one[0].verdict).toBe("matched");
    expect(one[0].groups[0].primary.key).toBe(k("b"));
    const two = run({ rows, pool, proofs: [[k("b"), proof(), "fp1"], [k("c"), proof({ bankRef: "222222" }), "fp2"]] });
    expect(two[0].verdict).toBe("ambiguous");
  });

  it("a proof the bank dates more than two days before the float is not its proof", () => {
    const [m] = run({ rows, pool, proofs: [[k("b"), proof({ bankTs: T - 3 * 86400000 }), "fp1"]] });
    expect(m.verdict).toBe("none");
  });

  it("a payment the bank dates the NEXT weekday after the float is a new payment", () => {
    const next = proof({ bankTs: T + 18 * 3600000, receivedAt: T + 18 * 3600000, at: T + 18 * 3600000 });
    const [m] = run({ rows, pool, proofs: [[k("b"), next, "fp1"]] });
    expect(m.verdict).toBe("none");
  });

  it("a forwarded proof (never in the pool) paid the evening before the float is its proof", () => {
    const fwd = proof({ notIngested: true, status: "not-ingested", bankTs: T - 20 * 3600000, receivedAt: T - 19 * 3600000, at: T - 19 * 3600000 });
    const [m] = run({ rows, pool, proofs: [[k("f"), fwd, null]] });
    expect(m.verdict).toBe("matched");
  });

  it("a repeat customer's payment spent BEFORE the float was typed is earlier business, not a double spend", () => {
    const earlier = proof({ bankTs: T - 86400000, status: "used", used: { at: T - 80000000, sale: { saleId: "-OLD" } } });
    const [m] = run({ rows, pool, proofs: [[k("b"), earlier, "fp1"]] });
    expect(m.verdict).toBe("none");
    expect(m.usedEarlier.map((g) => g.primary.key)).toEqual([k("b")]); // reported, not written
  });

  it("a spelling match only for a payment made within a day of the float", () => {
    const old = proof({ reference: "A TESTERS", bankTs: T - 30 * 3600000 });
    const [m] = run({ rows, pool, proofs: [[k("b"), old, "fp1"]] });
    expect(m.verdict).toBe("none");
  });

  it("a till sale's held proof is spent by a sentinel, so even the proof itself can never settle", () => {
    const sales = { "-S1": { createdAt: T, storeId: "pe", tillId: "till-1", payments: { p1: { method: "eft", amount: 68000, eftReference: "A TESTER" } } } };
    const floats = core.floatsOf({ manualRows: {}, pool: {}, sales });
    const held = proof({ outcome: "held-possible-duplicate", status: undefined });
    const [m] = core.matchFloats(floats, core.paymentGroupsOf([[k("b"), held, "fp1"]]));
    const a = core.actionFor(m, m.groups[0], { poolKey: k("b") });
    expect(a.spender).toBe("sale:-S1");
    expect(claimHolderCheck({ poolKey: k("b"), holder: k("b"), spentBy: a.spender }).ok).toBe(false);
  });

  it("a proof that exactly fits one float is not a part-payment candidate for another", () => {
    const rows2 = { r1: manualRow(), r2: manualRow({ key: k("d"), at: T + 86400000, amountCents: 150000 }) };
    const pool2 = { [k("a")]: manualRec(), [k("d")]: manualRec({ amountCents: 150000, used: { sale: { saleId: "-SALE2" } } }) };
    const ms = run({ rows: rows2, pool: pool2, proofs: [[k("b"), proof(), "fp1"]] });
    expect(ms.map((m) => m.verdict)).toEqual(["matched", "none"]);
  });

  it("one proof fitting two floats is ambiguous for both", () => {
    const rows2 = { r1: manualRow(), r2: manualRow({ key: k("d"), at: T + 60000 }) };
    const pool2 = { ...pool, [k("d")]: manualRec({ used: { sale: { saleId: "-SALE2" } } }) };
    const ms = run({ rows: rows2, pool: pool2, proofs: [[k("b"), proof(), "fp1"]] });
    expect(ms.map((m) => m.verdict)).toEqual(["ambiguous", "ambiguous"]);
  });

  it("a proof already used by a DIFFERENT sale is a double spend — nothing to write", () => {
    const [m] = run({ rows, pool, proofs: [[k("b"), proof({ status: "used", used: { sale: { saleId: "-OTHER", receiptNumber: "S-9" }, storeId: "pe" } }), "fp1"]] });
    expect(core.actionFor(m, m.groups[0], null).action).toBe("double-spend");
  });

  it("a proof already marked used outside the POS for this float is left alone", () => {
    const [m] = run({ rows, pool, proofs: [[k("b"), proof({ status: "used", used: { outsidePos: { reason: "floated — sale -SALE1", actorName: "S31" } } }), "fp1"]] });
    expect(core.actionFor(m, m.groups[0], null).action).toBe("already");
  });

  it("a HELD proof gets its fingerprint spent by the float; an already-spent claim is left", () => {
    const held = proof({ outcome: "held-possible-duplicate", status: undefined, linkedHold: "manual-twin" });
    const [m] = run({ rows, pool, proofs: [[k("b"), held, "fp1"]] });
    expect(core.actionFor(m, m.groups[0], { poolKey: k("b") })).toEqual({ action: "claim-spent", key: k("b"), spender: k("a") });
    expect(core.actionFor(m, m.groups[0], { poolKey: k("b"), spentBy: k("a") }).action).toBe("already");
  });
});

describe("till EFT legs that consumed no pool payment", () => {
  it("are floats of their own; legs with a pool key are not", () => {
    const sales = {
      "-S1": { createdAt: T, storeId: "pe", tillId: "till-1", receiptNumber: "S-1", payments: { p1: { method: "eft", amount: 50000, eftReference: "B BUYER" } } },
      "-S2": { createdAt: T, payments: { p1: { method: "eft", amount: 50000, eftPoolKey: k("a") } } },
      "-S3": { createdAt: T, payments: { p1: { method: "cash", amount: 50000 } } },
    };
    const floats = core.floatsOf({ manualRows: {}, pool: { [k("a")]: manualRec() }, sales });
    expect(floats.map((f) => f.id)).toEqual(["-S1/p1"]);
  });
});

describe("the writes", () => {
  it("the claim step spends an unspent claim, never replaces a spender, never moves the holder", () => {
    const step = core.outageClaimStep({ spenderKey: k("a"), proofKey: k("b"), at: 5, reason: "r" });
    expect(step({ poolKey: k("b"), at: 1 })).toEqual({ poolKey: k("b"), at: 1, spentBy: k("a"), outageFloatFor: k("b"), outageFloatAt: 5, outageFloatReason: "r" });
    expect(step({ poolKey: k("b"), spentBy: k("z") })).toBe(undefined);
    expect(step(null)).toEqual({ poolKey: k("b"), at: 5, spentBy: k("a"), outageFloatFor: k("b"), outageFloatAt: 5, outageFloatReason: "r" });
    // and a held proof whose claim is spent by the float can never settle
    expect(claimHolderCheck({ poolKey: k("b"), holder: k("b"), spentBy: k("a") }).ok).toBe(false);
  });

  it("mark-as-used through the owner's own decision carries the float link; a used proof is refused", () => {
    const rows = { r1: manualRow() };
    const [m] = run({ rows, pool: { [k("a")]: manualRec() }, proofs: [[k("b"), proof(), "fp1"]] });
    let decision = null;
    const step = poolTransactionStep(
      (cur) => core.withFloatLink(markUsedOutsidePosDecision(cur, { at: 7, actorUid: "s47-eftfloat", actorName: "S47-EFTFLOAT for Junid", reason: core.blockReasonOf(m) }), m),
      (d) => { decision = d; },
    );
    const out = step(proof());
    expect(out.status).toBe("used");
    expect(out.used.outsidePos.reason).toMatch(/^Manually floated during outage 8 Dec/);
    expect(out.used.outsidePos.outageFloat).toMatchObject({ floatKey: k("a"), saleId: "-SALE1", enteredBy: "Junid", verdict: "matched" });
    expect(decision.ok).toBe(true);
    expect(step(out)).toBe(undefined);
  });
});
