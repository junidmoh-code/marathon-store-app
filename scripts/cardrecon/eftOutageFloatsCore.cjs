// ─── S47-EFTFLOAT — EFT floats made by hand during the 8–9 Dec 2026 outages ──
// Junid, 10 Dec 2026. The Mac mini (and with it the EFT confirmer) was down on
// Tue 8 Dec (12:40–21:27 SAST) and Wed 9 Dec (power cut, 13:24–19:24). Junid
// and Jafer floated EFT payments by hand (eftPoolManualEntry →
// /eft_manual_entries) so the tills could sell. The customers' bank proofs
// reached the mailbox anyway and were ingested when the mini came back, or
// were forwarded by the customer from a Gmail address (no reader runs on
// those). Each proof of a floated payment must never be spendable again.
//
// THIS FILE IS PURE: no IO, no clock. It decides
//   · who entered a hand float (JUNID / JAFER / OTHER, from the entry's own
//     email, then its own name);
//   · which floats exist (every hand entry in the window, plus every till EFT
//     leg that did NOT consume a pool payment — "EFT without matching");
//   · which proof belongs to which float: SAME AMOUNT and the same reference
//     (normalised), the bank's date no more than 2 days before the float and
//     not after it (the house twin rule, weekend settlement allowed), and NOT already spent before the float was typed (a
//     repeat customer's earlier payment is earlier business, not this one). One letter different on a reference of 5+ characters
//     (two on 10+) is a spelling match; a proof of the same reference for LESS
//     than the float (a part payment?) or more than one candidate is
//     AMBIGUOUS. Copies of one payment (same fingerprint) count once.
//   · what each matched proof needs:
//       mark-used     unused in the pool → the owner's mark-as-used path
//                     (markUsedOutsidePosDecision), reason names the float
//       claim-spent   HELD by the poller (manual twin / duplicate) → its
//                     fingerprint claim gets spentBy = the float's pool key,
//                     so even a released hold can never settle
//       ingest-used   not in the pool at all (forwarded from Gmail) → filed
//                     as used through the approve-from-proof records
//       already       already used outside the POS for this float (S31)
//       double-spend  USED BY A DIFFERENT SALE — nothing is reversed; Junid
//
// Nothing here deletes, reverses or messages anyone.
"use strict";

const { normaliseText } = require("../../functions/lib/eft-pool.cjs");
const { JUNID_EMAIL, JAFER_EMAIL } = require("../../functions/lib/super-admins.cjs");
const { isPaymentTwin } = require("../../functions/lib/eft-manual.cjs");

const DAY_MS = 24 * 60 * 60 * 1000;
// 8 Dec 2026 00:00 SAST (UTC+2).
const WINDOW_START_MS = Date.parse("2026-12-07T22:00:00Z");
const PROOF_DAYS_BEFORE = 2;
const HELD_OUTCOMES = /^held-/;

const sast = (ms) => {
  if (!Number.isFinite(ms)) return "—";
  const d = new Date(ms + 2 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())} Dec ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};
const rand = (cents) => (Number.isInteger(cents) ? `R${(cents / 100).toFixed(2)}` : "R?");
const sastDay = (ms) => {
  const d = new Date(ms + 2 * 60 * 60 * 1000);
  return `${d.getUTCDate()} Dec`;
};

/** JUNID / JAFER / OTHER, from the entry's own email, then its own name. */
function entererOf(row) {
  const email = String(row?.email ?? "").trim().toLowerCase();
  if (email === JUNID_EMAIL) return "JUNID";
  if (email === JAFER_EMAIL) return "JAFER";
  if (!email) {
    const by = String(row?.by ?? "").trim().toLowerCase();
    if (by === "junid") return "JUNID";
    if (by === "jafer") return "JAFER";
  }
  return "OTHER";
}
const entererName = (who) => ({ JUNID: "Junid", JAFER: "Jafer" }[who] ?? "someone else");

/** Plain optimal-string-alignment distance (edits + adjacent swaps). */
function osa(a, b) {
  const n = a.length, m = b.length;
  const d = Array.from({ length: n + 1 }, (_, i) => [i, ...Array(m).fill(0)]);
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[n][m];
}

/** "exact" | "spelling" | null — how a proof's reference relates to a float's. */
function referenceMatch(floatRef, proofRef) {
  const a = normaliseText(floatRef), b = normaliseText(proofRef);
  if (!a || !b) return null;
  if (a === b) return "exact";
  const shorter = Math.min(a.length, b.length);
  if (shorter < 5) return null;
  const allowed = shorter >= 10 ? 2 : 1;
  return osa(a, b) <= allowed ? "spelling" : null;
}

/** A pool record that is a customer's payment proof (not a hand entry). */
function isProofRecord(r) {
  if (!r || typeof r !== "object") return false;
  if (r.reader === "manual" || r.manualEntry) return false;
  if (!Number.isInteger(r.amountCents) || r.amountCents <= 0) return false;
  return r.outcome === "recorded" || HELD_OUTCOMES.test(String(r.outcome ?? ""));
}
const paidAtOf = (r) => (Number.isInteger(r?.bankTs) ? r.bankTs : Number.isInteger(r?.receivedAt) ? r.receivedAt : r?.at ?? null);

/**
 * Every float in the window.
 * @param manualRows  /eft_manual_entries rows (key → row) in the window
 * @param pool        pool records by key (must include each row's own record)
 * @param sales       /pos/sales in the window (key → sale)
 */
function floatsOf({ manualRows, pool, sales }) {
  const floats = [];
  const saleOfPoolKey = new Map();
  for (const [saleId, s] of Object.entries(sales ?? {})) {
    for (const p of Object.values(s?.payments ?? {})) {
      if (p?.eftPoolKey) saleOfPoolKey.set(p.eftPoolKey, { saleId, sale: s, leg: p });
    }
  }
  for (const [rowKey, row] of Object.entries(manualRows ?? {})) {
    if (!row || !Number.isInteger(row.at) || row.at < WINDOW_START_MS) continue;
    const rec = pool?.[row.key] ?? null;
    const used = rec?.used ?? {};
    const viaSale = saleOfPoolKey.get(row.key);
    const saleId = used.sale?.saleId ?? row.saleId ?? viaSale?.saleId ?? null;
    floats.push({
      kind: "manual",
      id: row.key,
      rowKey,
      entryId: row.entryId ?? null,
      enteredBy: entererOf(row),
      enteredByEmail: row.email ?? null,
      at: row.at,
      amountCents: row.amountCents,
      reference: row.reference ?? null,
      poolStatus: rec?.status ?? null,
      reversals: rec?.reversals ? Object.keys(rec.reversals).length : 0,
      appliedCents: Number.isInteger(used.appliedCents) ? used.appliedCents : null,
      remainder: used.remainder ?? null,
      saleId,
      receiptNumber: used.sale?.receiptNumber ?? row.receiptNumber ?? viaSale?.sale?.receiptNumber ?? null,
      storeId: used.storeId ?? row.storeId ?? viaSale?.sale?.storeId ?? null,
      tillId: used.tillId ?? row.tillId ?? viaSale?.sale?.tillId ?? null,
      cashierName: used.cashierName ?? row.cashierName ?? null,
      customerName: used.customerName ?? row.customerName ?? viaSale?.sale?.customerName ?? null,
      customerId: used.customerId ?? row.customerId ?? null,
      note: row.note ?? null,
    });
  }
  // (b) a till EFT leg that consumed NO pool payment (or a key the pool does
  // not hold): "EFT without matching" or a named reason.
  for (const [saleId, s] of Object.entries(sales ?? {})) {
    if (!s || !Number.isInteger(s.createdAt) || s.createdAt < WINDOW_START_MS) continue;
    for (const [paymentId, p] of Object.entries(s.payments ?? {})) {
      const isEft = String(p?.method ?? "").toLowerCase().includes("eft") || p?.eftReference;
      if (!isEft) continue;
      if (p.eftPoolKey && pool?.[p.eftPoolKey]) continue;
      floats.push({
        kind: "sale",
        id: `${saleId}/${paymentId}`,
        saleId,
        paymentId,
        enteredBy: "TILL",
        at: s.createdAt,
        amountCents: Number.isInteger(p.amount) ? p.amount : null,
        reference: p.eftReference ?? p.reference ?? null,
        reason: p.eftWithoutMatchingReason ?? p.reason ?? p.note ?? null,
        poolKeyMissing: p.eftPoolKey ?? null,
        receiptNumber: s.receiptNumber ?? null,
        storeId: s.storeId ?? null,
        tillId: s.tillId ?? null,
        cashierName: s.cashierName ?? null,
        customerName: s.customerName ?? null,
      });
    }
  }
  return floats.sort((a, b) => a.at - b.at);
}

/**
 * Proofs grouped by payment: copies with one fingerprint are one payment. The
 * group's primary is the copy that is NOT a held-duplicate (the original the
 * claim names), else the earliest.
 * @param proofs  [[key, record, fingerprint|null]]
 */
function paymentGroupsOf(proofs) {
  const groups = new Map();
  for (const [key, rec, fp] of proofs) {
    if (!isProofRecord(rec)) continue;
    const g = fp ?? `key:${key}`;
    if (!groups.has(g)) groups.set(g, { fingerprint: fp, copies: [] });
    groups.get(g).copies.push({ key, record: rec });
  }
  for (const g of groups.values()) {
    g.copies.sort((a, b) => (a.record.at ?? 0) - (b.record.at ?? 0));
    g.primary = g.copies.find((c) => c.record.outcome !== "held-duplicate") ?? g.copies[0];
  }
  return [...groups.values()];
}

function inProofWindow(f, rec) {
  const paid = paidAtOf(rec);
  if (!Number.isInteger(paid)) return false;
  if (paid < f.at - PROOF_DAYS_BEFORE * DAY_MS) return false;
  // THE HOUSE RULE for the other side (eft-manual.cjs withinManualTwinWindow,
  // through isPaymentTwin): a payment the bank dates AFTER the float was typed
  // is a new payment — a repeat customer's next order — never its proof,
  // except a weekend payment dated for the day it settles. Reference and
  // amount are judged by the caller, so they are made equal here and only
  // the time window is asked.
  // A proof the pool never held (forwarded from Gmail) has no arrival that a
  // hand entry could have seen: only the bank's own date is judged.
  const arrival = rec.notIngested ? { receivedAt: undefined, at: undefined } : {};
  const asEntry = { reader: "manual", manualEntry: { at: f.at }, outcome: "recorded", status: "used", amountCents: 1, reference: "X" };
  return isPaymentTwin(asEntry, { ...rec, reader: rec.reader === "manual" ? "bank" : rec.reader, manualEntry: undefined, outcome: "recorded", amountCents: 1, reference: "X", ...arrival });
}

/**
 * Candidates for every float, then the verdict. A group claimed by two
 * floats is ambiguous for both.
 * @returns {Array<{float, verdict:"matched"|"spelling"|"ambiguous"|"none", groups:Array, why:string}>}
 */
function matchFloats(floats, groups) {
  const gk = (g) => g.fingerprint ?? g.primary.key;
  const earlier = floats.map(() => []);
  const cand = floats.map((f, fi) => {
    const out = [];
    if (!f.reference || !Number.isInteger(f.amountCents)) return out;
    for (const g of groups) {
      const rec = g.primary.record;
      const how = referenceMatch(f.reference, rec.reference);
      if (!how) continue;
      const paid = paidAtOf(rec);
      // Spent before this float existed: normally an earlier sale's money (a
      // repeat customer) — but it is ALSO what a real double spend looks like
      // (spent at a till, then floated by hand again). Not written; reported.
      if (rec.status === "used" && Number.isInteger(rec.used?.at) && rec.used.at < f.at) {
        if (rec.amountCents === f.amountCents && Number.isInteger(paid) && paid >= f.at - PROOF_DAYS_BEFORE * DAY_MS) earlier[fi].push(g);
        continue;
      }
      if (!inProofWindow(f, rec)) continue;
      // A spelling match only for a payment made within a day of the float.
      if (how === "spelling" && Math.abs(paidAtOf(rec) - f.at) > DAY_MS) continue;
      if (rec.amountCents === f.amountCents) out.push({ group: g, how });
      else if (how === "exact" && rec.amountCents < f.amountCents) out.push({ group: g, how: "part" });
    }
    return out;
  });
  // A proof that is an exact or spelling match for some float is never a
  // "part payment" candidate for another float with the same reference.
  const fullFit = new Set();
  cand.forEach((cs) => cs.forEach((c) => { if (c.how !== "part") fullFit.add(gk(c.group)); }));
  cand.forEach((cs, i) => { cand[i] = cs.filter((c) => c.how !== "part" || !fullFit.has(gk(c.group))); });
  const claimedBy = new Map();
  cand.forEach((cs, i) => cs.forEach((c) => {
    const k = gk(c.group);
    if (!claimedBy.has(k)) claimedBy.set(k, new Set());
    claimedBy.get(k).add(i);
  }));
  return floats.map((f, i) => {
    const cs = cand[i];
    const usedEarlier = earlier[i];
    if (!cs.length) return { float: f, verdict: "none", groups: [], usedEarlier, why: "no proof with this reference and amount" };
    const shared = cs.some((c) => claimedBy.get(gk(c.group)).size > 1);
    const exact = cs.filter((c) => c.how === "exact");
    const spelling = cs.filter((c) => c.how === "spelling");
    const part = cs.filter((c) => c.how === "part");
    if (!shared && exact.length === 1 && !part.length) return { float: f, verdict: "matched", groups: exact.map((c) => c.group), usedEarlier, why: "same reference, same amount" };
    if (!shared && !exact.length && spelling.length === 1 && !part.length) return { float: f, verdict: "spelling", groups: spelling.map((c) => c.group), usedEarlier, why: "same amount, reference spelt one letter differently" };
    const why = shared ? "the same proof also fits another float"
      : part.length && !exact.length && !spelling.length ? "same reference, proof is for LESS than the float (part payment?)"
      : "more than one proof fits";
    return { float: f, verdict: "ambiguous", groups: cs.map((c) => c.group), usedEarlier, why };
  });
}

/** The reason stamped on a proof, as Junid asked for it. */
function blockReasonOf(m) {
  const f = m.float;
  const ids = f.kind === "manual"
    ? `manual entry ${f.id.slice(0, 8)}${f.saleId ? ` / sale ${f.saleId}${f.receiptNumber ? ` (${f.receiptNumber})` : ""}` : " (no sale yet)"}`
    : `sale ${f.saleId}${f.receiptNumber ? ` (${f.receiptNumber})` : ""}`;
  const by = f.kind === "manual" ? entererName(f.enteredBy) : `till ${f.storeId ?? "?"}/${f.tillId ?? "?"} (${f.cashierName ?? "?"})`;
  const base = `Manually floated during outage ${sastDay(f.at)}: ${ids}, entered by ${by}`;
  const text = m.verdict === "ambiguous" ? `ambiguous, Junid to review. ${base} — ${m.why}`
    : m.verdict === "spelling" ? `${base} — reference typed "${f.reference}"`
    : base;
  return text.slice(0, 300);
}

/**
 * What ONE payment group needs, given the float it is matched to.
 * @param claim  the group's /eft_pool_fingerprints value (or null)
 */
function actionFor(m, group, claim) {
  const f = m.float;
  const rec = group.primary.record;
  const key = group.primary.key;
  const used = rec.used ?? {};
  if (rec.status === "used") {
    const saleId = used.sale?.saleId ?? null;
    if (used.outsidePos) {
      const reason = String(used.outsidePos.reason ?? "");
      const forThis = (f.saleId && reason.includes(f.saleId)) || reason.includes(f.id.slice(0, 8));
      return { action: "already", key, detail: `already marked used outside the POS by ${used.outsidePos.actorName ?? used.cashierName ?? "?"}${forThis ? " for this float" : ` — reason: ${reason.slice(0, 120)}`}` };
    }
    if (saleId && f.saleId && saleId === f.saleId) return { action: "already", key, detail: "used by this float's own sale" };
    if (rec.manualApproved) return { action: "already", key, detail: "already approved by hand from its proof" };
    return {
      action: "double-spend", key,
      detail: `USED BY A DIFFERENT SALE: ${saleId ?? "?"} (${used.sale?.receiptNumber ?? "no slip"}) at ${used.storeId ?? "?"}/${used.tillId ?? "?"} by ${used.cashierName ?? "?"} for ${used.customerName ?? "?"}, ${sast(used.at)}`,
    };
  }
  if (rec.outcome === "recorded" && rec.status === "unmatched") return { action: "mark-used", key };
  if (HELD_OUTCOMES.test(String(rec.outcome ?? ""))) {
    if (!group.fingerprint) return { action: "held-no-fingerprint", key, detail: "held, but carries no fingerprint to claim — stays held" };
    if (claim && typeof claim.spentBy === "string") return { action: "already", key, detail: `held; its fingerprint is already spent by ${claim.spentBy.slice(0, 8)}` };
    // The float's own pool key is the spender. A till sale with no pool
    // record has none: a sentinel that can never equal a pool key, so
    // claimHolderCheck refuses EVERY record, the proof included
    // (spentBy === poolKey would let the proof itself settle — architect review).
    return { action: "claim-spent", key, spender: f.kind === "manual" ? f.id : `sale:${f.saleId}` };
  }
  return { action: "leave", key, detail: `outcome ${rec.outcome}, status ${rec.status ?? "—"}` };
}

/** The fingerprint claim step that spends a HELD proof's fingerprint. Never
 *  replaces a spender; never moves the holder. */
function outageClaimStep({ spenderKey, proofKey, at, reason }) {
  return (existing) => {
    const mark = { spentBy: spenderKey, outageFloatFor: proofKey, outageFloatAt: at, outageFloatReason: reason };
    if (existing === null || existing === undefined) return { poolKey: proofKey, at, ...mark };
    if (typeof existing !== "object" || typeof existing.spentBy === "string") return undefined;
    return { ...existing, ...mark };
  };
}

/** The link a mark-as-used carries: which float spent this proof. Added to
 *  the decision's committed value, inside the same transaction. */
function withFloatLink(decision, m) {
  if (!decision?.ok || decision.already || !decision.value?.used?.outsidePos) return decision;
  const f = m.float;
  return {
    ...decision,
    value: {
      ...decision.value,
      used: {
        ...decision.value.used,
        outsidePos: {
          ...decision.value.used.outsidePos,
          outageFloat: {
            kind: f.kind, floatKey: f.kind === "manual" ? f.id : null, saleId: f.saleId ?? null,
            receiptNumber: f.receiptNumber ?? null, enteredBy: f.kind === "manual" ? entererName(f.enteredBy) : "till",
            verdict: m.verdict,
          },
        },
      },
    },
  };
}

module.exports = {
  WINDOW_START_MS, PROOF_DAYS_BEFORE,
  sast, rand, entererOf, entererName, referenceMatch, isProofRecord, floatsOf, paymentGroupsOf, matchFloats,
  blockReasonOf, actionFor, outageClaimStep, withFloatLink,
};
