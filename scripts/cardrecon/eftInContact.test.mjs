// ─── FNB inContact AS THE ONLY EFT SOURCE (Junid, 14 Dec 2026) ───────────────
// Pins: the sender is trusted with DKIM fnb.co.za; only "paid to" credits into
// a covered account are payments; debits and card settlements are ignored;
// one alert = one payment (synthetic identity); a credit that is the money of
// a payment ALREADY in the pool confirms it instead of becoming a second one;
// a proof of payment into a covered account is evidence only.
// ACCOUNT NUMBERS AND NAMES HERE ARE STAND-INS (this repo is public).
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { senderTrustVerdict, trustedSenderOf } from "./eftCore.mjs";
import { verdictMail, eftVerdict, failedCheck } from "./verdictMailCore.mjs";

const require = createRequire(import.meta.url);
const ic = require("../../functions/lib/eft-incontact.cjs");
const { paymentFingerprint } = require("../../functions/lib/eft-fingerprint.cjs");
const { settleDecision } = require("../../functions/lib/eft-settle.cjs");

const ACCT = "654321";
const COVERED = ic.parseCoveredAccounts(ACCT);
// 14 Dec 2026 09:47 SAST, when Gmail received the 09:46 alert.
const RECEIVED = Date.UTC(2026, 11, 14, 7, 47, 0);
const T0946 = Date.UTC(2026, 11, 14, 7, 46, 0);
const credit = `FNB :-) R1480.00 paid to Current a/c..${ACCT} @ Payshap. Ref.A Sample. 14Dec 09:46`;
const body = (line) => `Dear valued customer\n\n * ${line}\n\n\nPlease do NOT reply to this message as it is sent from an unattended mailbox.\n\nDid you know: You can order additional cards.`;
const parse = (line, receivedAt = RECEIVED) => ic.parseInContactAlert({ subject: line, bodyText: body(line), receivedAt });

describe("the inContact sender", () => {
  it("is a trusted automated sender, DKIM fnb.co.za exactly", () => {
    const pass = { pass: true, fromDomain: "fnb.co.za", dkimDomain: "fnb.co.za", detail: "dkim=pass" };
    const v = senderTrustVerdict({ verdict: pass, fromAddress: "inContact@fnb.co.za", subject: credit, headerLines: [{ key: "from" }], bodyText: body(credit) });
    expect(v.pass).toBe(true);
    expect(v.sender.reader).toBe(ic.INCONTACT_READER);
    expect(trustedSenderOf("INCONTACT@FNB.CO.ZA")?.reader).toBe("fnbincontact");
  });
  it("still refuses a forward or a wrong signer", () => {
    const pass = { pass: true, fromDomain: "fnb.co.za", dkimDomain: "fnb.co.za", detail: "dkim=pass" };
    expect(senderTrustVerdict({ verdict: pass, fromAddress: "inContact@fnb.co.za", subject: `Fwd: ${credit}`, headerLines: [], bodyText: "" }).pass).toBe(false);
    expect(senderTrustVerdict({ verdict: { ...pass, dkimDomain: "mail.fnb.co.za" }, fromAddress: "inContact@fnb.co.za", subject: credit, headerLines: [], bodyText: "" }).pass).toBe(false);
  });
});

describe("reading an alert", () => {
  it("a PayShap credit", () => {
    const p = parse(credit);
    expect(p).toMatchObject({ ok: true, kind: "credit", amountCents: 148000, accountDigits: ACCT, accountTail: "4321", channel: "Payshap", reference: "A Sample", bankTs: T0946 });
  });
  it("a debit (money OUT, with Avail) is never a payment", () => {
    const p = parse(`FNB :-) R150.00 paid from Current a/c..${ACCT} @ Smartapp. Avail R447519. Ref.Test. 14Dec 09:53`);
    expect(p).toMatchObject({ ok: true, kind: "debit", amountCents: 15000, reference: "Test" });
  });
  it("a card-machine settlement is never an EFT", () => {
    const p = parse(`FNB :-) R40728.00 paid to Current a/c..${ACCT} @ Gts Cibffce1 Txn Cibffce1 Txn. Ref.Speedpoint11111111fn. 14Dec 04:38`);
    expect(p.kind).toBe("card-settlement");
  });
  it("an app transfer credit (Smartapp) is a credit", () => {
    expect(parse(`FNB :-) R650.00 paid to Current a/c..${ACCT} @ Smartapp. Ref.Babes. 11Dec 13:36`, Date.UTC(2026, 11, 11, 12, 0)).kind).toBe("credit");
  });
  it("amounts with thousands separators", () => {
    expect(parse(`FNB :-) R1,480.00 paid to Current a/c..${ACCT} @ Payshap. Ref.X Y. 14Dec 09:46`).amountCents).toBe(148000);
  });
  it("the year comes from when the mail arrived, across New Year", () => {
    const p = parse(`FNB :-) R100.00 paid to Current a/c..${ACCT} @ Payshap. Ref.NY. 31Dec 23:59`, Date.UTC(2027, 0, 1, 6, 0));
    expect(new Date(p.bankTs).toISOString()).toBe("2026-12-31T21:59:00.000Z");
  });
  it("subject and body disagreeing is unreadable, never a guess", () => {
    const p = ic.parseInContactAlert({ subject: credit, bodyText: body(credit.replace("1480.00", "1840.00")), receivedAt: RECEIVED });
    expect(p).toMatchObject({ ok: false, kind: "unreadable" });
  });
  it("other FNB mail is not an alert", () => {
    expect(ic.parseInContactAlert({ subject: "Your statement is ready", bodyText: "Dear customer", receivedAt: RECEIVED }).kind).toBe("not-an-alert");
  });
});

describe("credits the owner must look at", () => {
  it("a credit naming a reversal or refund is held, never spendable", () => {
    const p = parse(`FNB :-) R500.00 paid to Current a/c..${ACCT} @ Payshap. Ref.Reversal 123. 14Dec 09:46`);
    expect(p.kind).toBe("credit-review");
    const held = ic.asReviewHold(ic.inContactRecord({ base: {}, parsed: p, syntheticRef: "x" }));
    expect(held.status).toBeUndefined();
    expect(held.outcome).toBe(ic.REVIEW);
    expect(failedCheck(held)).toMatch(/reversal/);
  });
  it("a customer's reference that merely says unpaid/return is an ordinary credit", () => {
    expect(parse(`FNB :-) R500.00 paid to Current a/c..${ACCT} @ Payshap. Ref.Unpaid invoice 12. 14Dec 09:46`).kind).toBe("credit");
    expect(parse(`FNB :-) R500.00 paid to Current a/c..${ACCT} @ Payshap. Ref.Return shoes. 14Dec 09:46`).kind).toBe("credit");
  });
});

describe("covered accounts", () => {
  it("needs six digits — four would match other accounts", () => {
    expect(ic.parseCoveredAccounts("4321, 654321")).toEqual(["654321"]);
    expect(ic.alertAccountCovered("4321", ["654321"])).toBe(false);
  });
  it("only the covered account counts", () => {
    expect(ic.alertAccountCovered(ACCT, COVERED)).toBe(true);
    expect(ic.alertAccountCovered("999999", COVERED)).toBe(false);
    expect(ic.recordAccountCovered({ accountTail: "4321" }, COVERED)).toBe(true);
    expect(ic.recordAccountCovered({ accountTail: "6625" }, COVERED)).toBe(false);
  });
});

describe("one alert, one payment", () => {
  const p = parse(credit);
  const syn = ic.inContactSyntheticRef(p);
  it("has a synthetic identity the fingerprint accepts", () => {
    expect(syn).toBe(`INCONTACT|${ACCT}|2026-12-14T0946|148000|PAYSHAP|ASAMPLE`);
    expect(paymentFingerprint({ reader: ic.INCONTACT_READER, bankRef: null, syntheticRef: syn })).toMatch(/^[0-9a-f]{40}$/);
  });
  it("the same alert twice (a resend, a forwarded copy) has the same fingerprint", () => {
    const again = ic.inContactSyntheticRef(parse(credit, RECEIVED + 3600e3));
    expect(paymentFingerprint({ reader: "fnbincontact", syntheticRef: again })).toBe(paymentFingerprint({ reader: "fnbincontact", syntheticRef: syn }));
  });
  it("a different minute, amount, channel or reference is different money", () => {
    for (const other of [credit.replace("09:46", "09:47"), credit.replace("1480.00", "1481.00"), credit.replace("Payshap", "Smartapp"), credit.replace("A Sample", "B Sample")]) {
      expect(ic.inContactSyntheticRef(parse(other))).not.toBe(syn);
    }
  });
  it("the live record is spendable at the till", () => {
    const rec = ic.inContactRecord({ base: { at: RECEIVED }, parsed: p, syntheticRef: syn });
    expect(rec).toMatchObject({ outcome: "recorded", status: "unmatched", reader: "fnbincontact", amountCents: 148000, reference: "A Sample", accountTail: "4321" });
    const fp = paymentFingerprint(rec);
    const s = settleDecision(rec, { attemptId: "a1", cashierUid: "u", cashierName: "C", appliedCents: 148000, wholePaymentMatched: true, fingerprint: fp });
    expect(s.ok).toBe(true);
    expect(eftVerdict(rec)).toBe("APPROVED");
    expect(verdictMail(rec, { poolKey: "k1" }).text).toMatch(/Source: FNB inContact/);
  });
});

describe("the same money already in the pool (the R1,480 case)", () => {
  const p = parse(credit);
  const c = { amountCents: p.amountCents, reference: p.reference, bankTs: p.bankTs };
  // The customer's Capitec proof, approved by the confirmer one minute after the money landed.
  const pop = { outcome: "recorded", status: "unmatched", reader: "capitec", amountCents: 148000, reference: "A SAMPLE", bankTs: T0946, at: T0946 + 60e3, accountTail: "4321" };
  it("a PoP-approved payment is CONFIRMED, never doubled", () => {
    const d = ic.creditLinkDecision(c, [["popKey", pop]], { covered: COVERED });
    expect(d).toEqual({ confirms: "popKey", evidence: null });
    const rec = ic.asConfirmation(ic.inContactRecord({ base: {}, parsed: p, syntheticRef: "x" }), "popKey");
    expect(rec.status).toBeUndefined();
    expect(rec.outcome).toBe(ic.CONFIRMATION);
    expect(settleDecision(rec, { attemptId: "a", cashierUid: "u", cashierName: "C", appliedCents: 1, fingerprintExempt: true, outsidePos: true }).ok).toBe(false);
    expect(failedCheck(rec)).toMatch(/Bank confirmation/);
    expect(verdictMail(rec, { poolKey: "k" }).text).toMatch(/Source: FNB inContact/);
  });
  it("an already USED PoP payment is confirmed too", () => {
    expect(ic.creditLinkDecision(c, [["popKey", { ...pop, status: "used" }]], { covered: COVERED }).confirms).toBe("popKey");
  });
  it("a hand entry of the same money is confirmed", () => {
    expect(ic.creditLinkDecision(c, [["m", { outcome: "recorded", status: "unmatched", reader: "manual", amountCents: 148000, reference: "a sample", at: T0946 - 3600e3 }]], { covered: COVERED }).confirms).toBe("m");
  });
  it("a payment already confirmed by another credit is not confirmed twice", () => {
    expect(ic.creditLinkDecision(c, [["popKey", { ...pop, bankConfirmed: "other" }]], { covered: COVERED }).confirms).toBeNull();
  });
  it("a FROZEN proof is not a payment: the credit becomes the payment, the proof its evidence", () => {
    expect(ic.creditLinkDecision(c, [["f", { ...pop, status: "frozen" }]], { covered: COVERED })).toEqual({ confirms: null, evidence: "f" });
  });
  it("candidates come best first, so a lost claim falls to the next", () => {
    const { payments } = ic.creditLinkCandidates(c, [["b", { ...pop, bankTs: T0946 }], ["a", { ...pop, bankTs: T0946 - 60e3 }]], { covered: COVERED });
    expect(payments).toEqual(["a", "b"]);
  });
  it("a hand entry for ANOTHER account is not this money", () => {
    expect(ic.creditLinkDecision(c, [["m", { outcome: "recorded", status: "unmatched", reader: "manual", amountCents: 148000, reference: "a sample", at: T0946, accountTail: "6625" }]], { covered: COVERED }).confirms).toBeNull();
  });
  it("different amount, reference, or account, or too far apart, is not the same money", () => {
    for (const o of [{ ...pop, amountCents: 78000 }, { ...pop, reference: "SOMEONE ELSE" }, { ...pop, accountTail: "6625" }, { ...pop, bankTs: T0946 - 11 * 864e5 }, { ...pop, bankTs: T0946 + 3 * 3600e3 }]) {
      expect(ic.creditLinkDecision(c, [["o", o]], { covered: COVERED }).confirms).toBeNull();
    }
  });
  it("a normal EFT that lands two days after the proof still confirms it", () => {
    expect(ic.creditLinkDecision({ ...c, bankTs: T0946 + 2 * 864e5 }, [["popKey", pop]], { covered: COVERED }).confirms).toBe("popKey");
  });
  it("two same proofs: the oldest is confirmed first, deterministically", () => {
    const d = ic.creditLinkDecision(c, [["b", { ...pop, bankTs: T0946 }], ["a", { ...pop, bankTs: T0946 - 60e3 }]], { covered: COVERED });
    expect(d.confirms).toBe("a");
  });
});

describe("a proof of payment after the switch", () => {
  const pop = { outcome: "recorded", status: "unmatched", reader: "capitec", amountCents: 148000, reference: "A SAMPLE", bankTs: T0946, accountTail: "4321", payer: "A SAMPLE" };
  it("is evidence only — no status, never spendable — waiting for bank", () => {
    const e = ic.asProofEvidence(pop);
    expect(e.status).toBeUndefined();
    expect(e.outcome).toBe(ic.POP_WAITING);
    expect(e.reason).toMatch(/waiting for the bank/);
    expect(settleDecision(e, { attemptId: "a", cashierUid: "u", cashierName: "C", appliedCents: 1, fingerprintExempt: true, outsidePos: true }).ok).toBe(false);
    expect(eftVerdict(e)).toBe("REJECTED");
    expect(failedCheck(e)).toMatch(/waiting for FNB inContact/);
  });
  it("links to the inContact credit that arrived first", () => {
    const p = parse(credit);
    const live = ic.inContactRecord({ base: {}, parsed: p, syntheticRef: "x" });
    expect(ic.proofLinkDecision(pop, [["cr", live]])).toBe("cr");
    expect(ic.proofLinkDecision(pop, [["cr", { ...live, popEvidence: "other" }]])).toBeNull();
    expect(ic.asProofEvidence(pop, { confirmedBy: "cr" }).reason).toMatch(/has confirmed/);
  });
  it("a credit arriving after a waiting proof is the payment, with the proof as evidence", () => {
    const p = parse(credit);
    const d = ic.creditLinkDecision({ amountCents: p.amountCents, reference: p.reference, bankTs: p.bankTs + 864e5 }, [["w", ic.asProofEvidence(pop)]], { covered: COVERED });
    expect(d).toEqual({ confirms: null, evidence: "w" });
  });
});

describe("the cutover plan", async () => {
  const { switchPlan, dedupeCredits } = await import("./incontact-switch.mjs");
  const T = Date.UTC(2026, 11, 14, 7, 46);
  const pop = (o) => ({ outcome: "recorded", status: "unmatched", reader: "capitec", amountCents: 148000, reference: "A SAMPLE", bankTs: T, accountTail: "4321", ...o });
  it("an unused PoP payment with an inContact credit stays; one without is frozen; other accounts and used ones untouched", () => {
    const pool = [["match", pop()], ["nomatch", pop({ amountCents: 99900, reference: "NOBODY" })], ["otheracct", pop({ accountTail: "6625" })], ["used", pop({ status: "used" })], ["manual", pop({ reader: "manual" })]];
    const credits = dedupeCredits([{ id: "c1", amountCents: 148000, reference: "A Sample", bankTs: T, accountDigits: "654321" }]);
    const { plan } = switchPlan(pool, credits, ["654321"]);
    expect(plan.map((p) => [p.key, p.action, p.credit?.id ?? null])).toEqual([["match", "confirm", "c1"], ["nomatch", "freeze", null]]);
  });
  it("one credit confirms one payment only", () => {
    const { plan } = switchPlan([["a", pop()], ["b", pop({ bankTs: T + 60e3 })]], dedupeCredits([{ id: "c1", amountCents: 148000, reference: "A Sample", bankTs: T, accountDigits: "654321" }]), ["654321"]);
    expect(plan.map((p) => p.action)).toEqual(["confirm", "freeze"]);
  });
  it("the same credit from the mail export AND the shadow log is ONE credit — never a second payment", () => {
    const row = { key: "msgkey", amountCents: 148000, reference: "A Sample", bankTs: T };
    const credits = dedupeCredits([
      { id: "gmail:1", amountCents: 148000, reference: "A Sample", bankTs: T, accountDigits: "654321", channel: "Payshap" },
      { id: "shadow:msgkey", amountCents: 148000, reference: "A Sample", bankTs: T, accountDigits: "654321", channel: "Payshap", shadowRow: row },
    ]);
    expect(credits).toHaveLength(1);
    const { plan, record } = switchPlan([["p", pop()]], credits, ["654321"]);
    expect(plan.map((p) => p.action)).toEqual(["confirm"]);
    expect(record).toEqual([]);
  });
  it("a shadow credit with no payment is recorded live; one already used in the pool is not", () => {
    const row = { key: "k2", amountCents: 50000, reference: "Paid No Proof", bankTs: T };
    const credits = dedupeCredits([{ id: "shadow:k2", amountCents: 50000, reference: "Paid No Proof", bankTs: T, accountDigits: "654321", channel: "Payshap", shadowRow: row }]);
    expect(switchPlan([], credits, ["654321"]).record.map((c) => c.shadowRow.key)).toEqual(["k2"]);
    expect(switchPlan([["u", pop({ amountCents: 50000, reference: "PAID NO PROOF", status: "used" })]], credits, ["654321"]).record).toEqual([]);
  });
});
