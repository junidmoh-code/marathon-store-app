// ─── FNB inContact — THE BANK'S OWN WORD THAT MONEY LANDED (PURE) ────────────
// Junid, 14 Dec 2026: FNB inContact credit alerts on the shop's own FNB
// account are the ONLY source of spendable EFT payments for that account. A
// payment is confirmed when inContact says the money landed: at once for an
// instant payment, days later for a normal EFT. A customer's proof-of-payment
// email (any bank's "payment notification" PDF) never makes a payment
// spendable on a covered account any more; it is kept as evidence and linked
// to the inContact credit when that arrives.
//
// THE ALERT (one line, in the subject AND in the text body):
//   FNB :-) R1480.00 paid to Current a/c..654321 @ Payshap. Ref.A Sample. 14Dec 09:46
// A debit says "paid from …", sometimes with "Avail R…." before the Ref.
// A card-machine settlement is a credit "@ Gts Cibffce1 Txn … Ref.Speedpoint…"
// — card money, never an EFT payment.
//
// NO BANK TRANSACTION ID. The identity is synthetic, built from everything the
// alert prints: account, bank date+minute, amount, channel and reference.
// The same alert seen twice (a resend, a forwarded copy) has the same identity
// and is claimed once (eft-fingerprint.cjs); a genuinely identical second
// payment in the same minute is held for the owner, never confirmed twice.
//
// PURE by the house rule: no IO, no clock.
"use strict";

const INCONTACT_READER = "fnbincontact";
const INCONTACT_SENDER = "incontact@fnb.co.za";

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// FNB :-) R<amount> paid (to|from) <account name> a/c..<digits> @ <channel>. [Avail R<n>.] Ref.<reference>. <d><Mon> <hh>:<mm>
const ALERT = /FNB\s*:-\)\s*R\s?([\d][\d,\s]*\.\d{2})\s+paid\s+(to|from)\s+(.{1,60}?)\s+a\/c\s*\.\.\s*(\d{4,12})\s+@\s+(.{1,80}?)\.\s+(?:Avail\s+R\s?-?[\d,\s]*(?:\.\d{2})?\.\s+)?Ref\.(.{0,120}?)\.?\s+(\d{1,2})\s?([A-Za-z]{3})\s+(\d{1,2}):(\d{2})(?!\d)/;

const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

/** "1,480.00" → 148000; null for anything that is not plainly money. */
function randsToCents(text) {
  const s = String(text ?? "").replace(/[\s,]/g, "");
  if (!/^\d{1,9}\.\d{2}$/.test(s)) return null;
  const [r, c] = s.split(".");
  return Number(r) * 100 + Number(c);
}

/**
 * The bank's timestamp. The alert prints day, month and time but NO YEAR:
 * the year is the one that puts the alert closest to (and not more than a day
 * after) the moment Gmail received it. SAST, no daylight saving.
 */
function alertTimestamp({ day, mon, hh, mm }, receivedAt) {
  const month = MONTHS[String(mon).toLowerCase()];
  if (month === undefined || !Number.isInteger(receivedAt)) return null;
  const d = Number(day), h = Number(hh), m = Number(mm);
  if (!(d >= 1 && d <= 31 && h >= 0 && h <= 23 && m >= 0 && m <= 59)) return null;
  const recvYear = new Date(receivedAt + SAST_OFFSET_MS).getUTCFullYear();
  for (const y of [recvYear, recvYear - 1]) {
    const ts = Date.UTC(y, month, d, h, m) - SAST_OFFSET_MS;
    if (new Date(ts + SAST_OFFSET_MS).getUTCDate() !== d) continue; // 31 Feb
    if (ts <= receivedAt + DAY_MS) return ts;
  }
  return null;
}

const REVIEW_WORDS = /\b(?:revers\w*|refund\w*|return\w*|unpaid|chargeback|recall\w*|dishonou?r\w*)\b/i;
// In the customer's own reference only the unmistakable bank words count —
// "Unpaid invoice 12" or "Return of shoes" is a customer's note, not a reversal.
const REVIEW_REF_WORDS = /\b(?:reversal|reversed|chargeback|recall(?:ed)?|dishonou?red)\b/i;

/** Is this a card-machine settlement rather than an EFT? */
function isCardSettlement({ channel, reference }) {
  return /^speedpoint/i.test(oneLine(reference)) || /^gts\b/i.test(oneLine(channel));
}

/**
 * Read one alert from the subject and/or body.
 * @returns {{ok:true, kind:"credit"|"debit"|"card-settlement", amountCents, accountDigits,
 *   accountTail, accountName, channel, reference, bankTs}
 *  | {ok:false, kind:"not-an-alert"|"unreadable", reason}}
 * A credit is "unreadable" when the subject and the body disagree.
 */
function parseInContactAlert({ subject, bodyText, receivedAt }) {
  const read = (text) => {
    const m = ALERT.exec(oneLine(text));
    if (!m) return null;
    const amountCents = randsToCents(m[1]);
    const bankTs = alertTimestamp({ day: m[7], mon: m[8], hh: m[9], mm: m[10] }, receivedAt);
    return {
      amountCents, direction: m[2].toLowerCase(), accountName: oneLine(m[3]), accountDigits: m[4],
      channel: oneLine(m[5]), reference: oneLine(m[6]), bankTs,
    };
  };
  const fromSubject = read(subject);
  const fromBody = read(bodyText);
  const a = fromSubject || fromBody;
  if (!a) {
    return /paid\s+(to|from)\b/i.test(`${subject ?? ""} ${bodyText ?? ""}`) && /FNB\s*:-\)/.test(`${subject ?? ""} ${bodyText ?? ""}`)
      ? { ok: false, kind: "unreadable", reason: "An FNB inContact alert whose line could not be read (amount, account, channel, reference or time) — not recorded as a payment." }
      : { ok: false, kind: "not-an-alert", reason: "Not an inContact payment alert." };
  }
  if (fromSubject && fromBody) {
    const same = ["amountCents", "direction", "accountDigits", "channel", "reference", "bankTs"].every((k) => fromSubject[k] === fromBody[k]);
    if (!same) return { ok: false, kind: "unreadable", reason: "The inContact subject and body disagree — not recorded as a payment." };
  }
  if (!Number.isInteger(a.amountCents) || a.amountCents <= 0) return { ok: false, kind: "unreadable", reason: "The inContact amount could not be read." };
  if (!Number.isInteger(a.bankTs)) return { ok: false, kind: "unreadable", reason: "The inContact date/time could not be read." };
  const kind = a.direction === "from" ? "debit" : isCardSettlement(a) ? "card-settlement"
    // A credit that names a reversal, refund or returned payment is money the
    // owner must look at — held, never spendable (architect review, #1206).
    : (REVIEW_WORDS.test(a.channel) || REVIEW_REF_WORDS.test(a.reference)) ? "credit-review" : "credit";
  return {
    ok: true, kind,
    amountCents: a.amountCents, accountDigits: a.accountDigits, accountTail: a.accountDigits.slice(-4),
    accountName: a.accountName, channel: a.channel, reference: a.reference, bankTs: a.bankTs,
  };
}

/** The accounts inContact covers: EFT_INCONTACT_ACCOUNTS="654321,…" (digits as the alert prints them). */
function parseCoveredAccounts(raw) {
  // Six digits at least — what the alert prints; four would match other accounts.
  return String(raw ?? "").split(/[,\s]+/).map((s) => s.replace(/\D/g, "")).filter((s) => s.length >= 6);
}

/** Does an alert's account (…654321) belong to a covered account? Every printed digit must match. */
function alertAccountCovered(accountDigits, covered) {
  const d = String(accountDigits ?? "").replace(/\D/g, "");
  return d.length >= 6 && (covered ?? []).some((c) => c.length >= 6 && (c.endsWith(d) || d.endsWith(c)));
}

/** Does a pool record's destination (accountTail, last four) fall in a covered account? */
function recordAccountCovered(record, covered) {
  const tail = String(record?.accountTail ?? "").replace(/\D/g, "") || String(record?.destination?.accountMask ?? "").replace(/\D/g, "").slice(-4);
  return tail.length === 4 && (covered ?? []).some((c) => c.slice(-4) === tail);
}

const normText = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const SYN_REF_MAX = 60;
const SYN_CHANNEL_MAX = 30;

/** INCONTACT|<account digits>|<YYYY-MM-DDTHHMM SAST>|<cents>|<CHANNEL>|<REFERENCE> */
function inContactSyntheticRef(p) {
  if (!p?.ok || !Number.isInteger(p.amountCents) || !Number.isInteger(p.bankTs)) return null;
  const t = new Date(p.bankTs + SAST_OFFSET_MS).toISOString(); // 2026-12-14T09:46:00.000Z
  const when = `${t.slice(0, 10)}T${t.slice(11, 13)}${t.slice(14, 16)}`;
  return `INCONTACT|${String(p.accountDigits).replace(/\D/g, "")}|${when}|${p.amountCents}|${normText(p.channel).slice(0, SYN_CHANNEL_MAX)}|${normText(p.reference).slice(0, SYN_REF_MAX)}`;
}

// ─── LINKING A CREDIT AND A PROOF OF PAYMENT ─────────────────────────────────
// Same money = same amount, the same depositor reference, and the proof dated
// no later than shortly after the credit and no earlier than a few days
// before it (a normal EFT clears in 1-3 working days; a weekend adds two).
const LINK_BEFORE_MS = 10 * DAY_MS; // the year-end slow-clearing weeks included
const LINK_AFTER_MS = 2 * 60 * 60 * 1000;

/** References agree: equal once normalised, or one the start of the other (FNB can shorten one), at least 3 characters. */
function referencesAgree(a, b) {
  const x = normText(a), y = normText(b);
  if (x.length < 3 || y.length < 3) return false;
  return x === y || x.startsWith(y) || y.startsWith(x);
}

function sameMoney(credit, other) {
  if (!Number.isInteger(credit?.amountCents) || credit.amountCents !== other?.amountCents) return false;
  if (!referencesAgree(credit.reference, other.reference)) return false;
  const ct = credit.bankTs, ot = Number.isInteger(other.bankTs) ? other.bankTs : other.at;
  if (!Number.isInteger(ct) || !Number.isInteger(ot)) return false;
  return ot >= ct - LINK_BEFORE_MS && ot <= ct + LINK_AFTER_MS;
}

/** The oldest first, then by key: deterministic. */
const byTime = ([ka, a], [kb, b]) => ((a.bankTs ?? a.at ?? 0) - (b.bankTs ?? b.at ?? 0)) || (ka < kb ? -1 : ka > kb ? 1 : 0);

/**
 * INGEST OF A CREDIT (live mode): is this money ALREADY a payment in the pool?
 * A proof approved before the switch, or Junid's own hand entry / approval,
 * that is the same money (and not already confirmed by another credit) means
 * this credit CONFIRMS that payment and must not be a second one.
 * Otherwise, the oldest unlinked proof waiting for the bank is its evidence.
 * @returns {{confirms:string|null, evidence:string|null}}
 */
function creditLinkDecision(credit, siblings, opts = {}) {
  const { payments, evidence } = creditLinkCandidates(credit, siblings, opts);
  return { confirms: payments[0] ?? null, evidence: payments.length ? null : (evidence[0] ?? null) };
}

/**
 * Every candidate, best first, so the caller can CLAIM one (create-only) and
 * fall to the next when another run claimed it first.
 *   payments — live or used payments already in the pool for this money (a
 *              FROZEN one is not: its money waits for exactly this credit, so
 *              it becomes evidence and the credit the payment).
 *   evidence — proofs waiting for the bank, and frozen proofs.
 * A hand entry counts when it is for a covered account or names no account.
 */
function creditLinkCandidates(credit, siblings, { covered } = {}) {
  const rows = (siblings ?? []).filter(([, r]) => r && typeof r === "object" && r.reader !== INCONTACT_READER && sameMoney(credit, r));
  const handEntryHere = (r) => (r.reader === "manual" || r.manualEntry) && (!r.accountTail && !r.destination?.accountMask ? true : recordAccountCovered(r, covered));
  const payments = rows
    .filter(([, r]) => r.outcome === "recorded" && (r.status === "unmatched" || r.status === "used") && !r.bankConfirmed
      && (handEntryHere(r) || recordAccountCovered(r, covered)))
    .sort(byTime).map(([k]) => k);
  const evidence = rows
    .filter(([, r]) => !r.confirmedBy && recordAccountCovered(r, covered)
      && (r.outcome === POP_WAITING || (r.outcome === "recorded" && r.status === "frozen")))
    .sort(byTime).map(([k]) => k);
  return { payments, evidence };
}

/** The identity of a credit for de-duplication across sources (mail export, shadow log). */
function creditIdentity(c) {
  if (!Number.isInteger(c?.amountCents) || !Number.isInteger(c?.bankTs)) return null;
  return `${String(c.accountDigits ?? "").replace(/\D/g, "").slice(-4)}|${Math.floor(c.bankTs / 60000)}|${c.amountCents}|${normText(c.reference)}`;
}

/** INGEST OF A PROOF (live mode, covered account): the inContact credit it matches, if that arrived first. */
function proofLinkDecision(proof, siblings) {
  return proofLinkCandidates(proof, siblings)[0] ?? null;
}

/** Every inContact credit this proof could be the evidence of, best first. */
function proofLinkCandidates(proof, siblings) {
  return (siblings ?? [])
    .filter(([, r]) => r && r.reader === INCONTACT_READER && r.outcome === "recorded" && !r.popEvidence && sameMoney(r, proof))
    .sort(byTime).map(([k]) => k);
}

const POP_WAITING = "pop-waiting-bank";
const CONFIRMATION = "incontact-confirmation";
const REVIEW = "held-incontact-review";

/**
 * A proof of payment into a covered account, in live mode: never spendable.
 * Kept whole (amount, reference, payer, destination) as evidence; no status.
 */
function asProofEvidence(record, { confirmedBy = null } = {}) {
  const { status, ...rest } = record;
  return {
    ...rest,
    outcome: POP_WAITING,
    proofOnly: true,
    ...(confirmedBy ? { confirmedBy } : {}),
    reason: confirmedBy
      ? `Proof of payment only — FNB inContact has confirmed this money (pool record ${confirmedBy}); that credit is the spendable payment.`
      : "Proof of payment only — waiting for the bank. FNB inContact must confirm the money landed before it can be spent.",
  };
}

/** The pool record for an inContact credit into a covered account (live mode). */
function inContactRecord({ base, parsed, syntheticRef }) {
  return {
    ...base,
    reader: INCONTACT_READER,
    source: "fnb-incontact",
    outcome: "recorded",
    status: "unmatched",
    amountCents: parsed.amountCents,
    reference: parsed.reference || null,
    payer: null,
    bankTs: parsed.bankTs,
    bankRef: null,
    syntheticRef,
    channel: parsed.channel || null,
    destination: { accountMask: `XX${parsed.accountTail}`, beneficiaryName: null, destBankName: "First National Bank" },
    accountTail: parsed.accountTail,
  };
}

/** A credit naming a reversal/refund/return: held for the owner, never spendable. */
function asReviewHold(record) {
  const { status, ...rest } = record;
  return { ...rest, outcome: REVIEW, reason: "An FNB inContact credit whose channel or reference names a reversal, refund or returned payment — held for Junid, never spendable." };
}

/** A credit that is the bank's confirmation of a payment already in the pool. */
function asConfirmation(record, confirms) {
  const { status, ...rest } = record;
  return {
    ...rest,
    outcome: CONFIRMATION,
    duplicateOf: confirms,
    confirmsPayment: confirms,
    reason: `FNB inContact confirms the money of pool record ${confirms}, which is already a payment — recorded as its bank confirmation, never a second payment.`,
  };
}

module.exports = {
  INCONTACT_READER,
  INCONTACT_SENDER,
  POP_WAITING,
  CONFIRMATION,
  REVIEW,
  asReviewHold,
  creditLinkCandidates,
  proofLinkCandidates,
  creditIdentity,
  parseInContactAlert,
  alertTimestamp,
  isCardSettlement,
  parseCoveredAccounts,
  alertAccountCovered,
  recordAccountCovered,
  inContactSyntheticRef,
  referencesAgree,
  sameMoney,
  creditLinkDecision,
  proofLinkDecision,
  asProofEvidence,
  inContactRecord,
  asConfirmation,
};
