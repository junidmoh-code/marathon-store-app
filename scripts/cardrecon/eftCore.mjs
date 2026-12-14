// ─── EFT PAYMENT POOL — EVERY DECISION, WITHOUT A MAILBOX (PURE) ─────────────
// Customers paying by EFT enter marathon6631@gmail.com as the notification
// address in their FNB app, and FNB emails a payment notification to the same
// mailbox the card recon poller already reads. This module is the SECOND READER
// on that mailbox: every decision it makes about such a message, kept away from
// IMAP, firebase-admin and the clock so the awkward cases are testable as data.
// The poller (email-poller.mjs) wires it in; nothing else calls it.
//
// WHAT THIS SESSION BUILDS, AND ONLY THIS: ingestion and storage. A verified
// payment notification becomes a record at /eft_pool with status "unmatched".
// Nothing reads the pool yet — no matching, no cashier surface, no release.
// The status field is designed for what is coming (matched, used) but no
// transition exists here.
//
// ── THE From ADDRESS IS ATTACKER-CONTROLLED TEXT ─────────────────────────────
// Anyone can send this mailbox a message whose From says fnb.co.za. The From
// domain decides only that a message is WORTH EXAMINING; whether it is believed
// rests entirely on what Gmail itself verified on delivery — the
// Authentication-Results header Gmail stamps above the message's own headers.
// Two checks, and deliberately no more:
//
//   1. dkim=pass, with the signing domain ALIGNED to the From domain.
//   2. the From domain on the allowlist (fnb.co.za).
//
// Return-Path, the Received chain, Message-ID and TLS are deliberately NOT
// checked: each is attacker-influenced or already subsumed in what Gmail
// verified, and each would add surface without adding certainty.
//
// A message that claims fnb.co.za and fails the check is a FORGERY ATTEMPT,
// recorded as a failed-authentication refusal — distinct from a parse refusal,
// because the person reading the feed does different things about them.
//
// ── A WRONG AMOUNT HERE EVENTUALLY RELEASES STOCK ────────────────────────────
// The parser refuses on any ambiguity rather than guessing. Every refusal
// stores the extracted text (account numbers struck out) so a format change is
// diagnosable from the record alone — card recon's refused files stored nothing
// and cost two diagnostic rounds.
//
// PURE by the house rule: no IMAP, no firebase-admin, no fetch, no clock.
// Tested in eftCore.test.mjs against the REAL headers of real FNB mail pulled
// from this very mailbox.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { clip, messageKey } from "./intakeCore.mjs";

// The money parser is BORROWED from card recon, not rewritten: it has been
// fuzzed and had two real grouping bugs found and fixed in it, and a second
// copy would need the same history to be worth the same trust.
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const { parseRandsToCents } = require("./lib/card-recon.cjs");
// The payment fingerprint is SHARED with the settle callable — one definition,
// so what the poller claims is exactly what the till's settle re-checks.
const { normaliseBankRef, paymentFingerprint, scopedFingerprint, fingerprintCollisionDecision, orphanTakeoverStep, fingerprintClaimStep, EFT_FINGERPRINT_PATH, absaSyntheticRef, isSyntheticIdentity, syntheticIdentityOf } = require("./lib/eft-fingerprint.cjs");
export { paymentFingerprint, scopedFingerprint, fingerprintCollisionDecision, orphanTakeoverStep, fingerprintClaimStep, EFT_FINGERPRINT_PATH, absaSyntheticRef, isSyntheticIdentity, syntheticIdentityOf };
// The bank-timestamp parser, the account-digit sweep and the SAST day moved to
// functions/lib/eft-text.cjs on 29 Oct 2026 so the per-bank readers (now
// functions/lib/eft-banks.cjs, shared with eftPoolManualApprove) can use them
// from Cloud Functions. Re-exported here unchanged: every importer still reads
// them from eftCore.
const { parseBankTimestamp, redactAccountDigits, sastDate, maskAccountValue, nextBusinessDay, settlementDateVerdict } = require("./lib/eft-text.cjs");
export { parseBankTimestamp, redactAccountDigits, sastDate, maskAccountValue, nextBusinessDay, settlementDateVerdict };
// Linked copies of one payment (7 Nov 2026): functions/lib/eft-linked-copies.cjs.
const { linkedHoldOf, applyLinkedHold, crossBankSuspectOf, linkedCopySettleCheck, absaIdentityOf } = require("./lib/eft-linked-copies.cjs");
export { linkedHoldOf, applyLinkedHold, crossBankSuspectOf, linkedCopySettleCheck, absaIdentityOf };

// How many of the pool's newest records the ingest compares a new payment
// against — the settle's own window (eftPool.js EFT_SEARCH_WINDOW).
export const EFT_LINK_WINDOW = 400;

/**
 * INGEST, after the fingerprint claim: a recorded payment whose money another
 * record already holds under a different fingerprint is HELD automatically
 * (a hand entry's later bank notice; a blank-number and a numbered copy of
 * one Absa payment). Otherwise a notice resembling a proof approved from
 * ANOTHER bank's document is recorded with a review flag — never held.
 * @returns {{record:object, crossBank:object|null}}
 */
export function linkedIngestDecision(record, poolKey, siblings, at) {
  if (!record || record.outcome !== "recorded") return { record, crossBank: null };
  const hold = linkedHoldOf(record, poolKey, siblings);
  if (hold) return { record: applyLinkedHold(record, hold), crossBank: null };
  const crossBank = crossBankSuspectOf(record, poolKey, siblings);
  if (!crossBank) return { record, crossBank: null };
  return { record: { ...record, reviewFlag: { ...crossBank, at: Number.isInteger(at) ? at : null } }, crossBank };
}
const {
  parseAllowedAccounts, parseAccountPolicies, accountPolicyProblems, destinationVerdict, destinationBankOf, FNB_BANK_NAMES, EFT_ACCOUNTS_ENV_VAR,
} = require("./lib/eft-destination.cjs");
export { parseAllowedAccounts, parseAccountPolicies, accountPolicyProblems, destinationVerdict, EFT_ACCOUNTS_ENV_VAR };

export const EFT_POOL_PATH = "eft_pool";

// The banks whose notifications are believed at all. THE NOTIFICATION COMES
// FROM THE PAYER'S BANK, not the shop's — the R100 test payment of 2026-08-30
// proved it, arriving from standardbank.co.za — so this is the list of SA
// banks customers pay from, each verified by DKIM against its OWN domain.
// Being listed here only admits a message to the authentication check and the
// per-format readers (eftBanks.mjs); a listed bank with no reader yet is a
// clean refusal that stores the raw text, never a guess.
export const EFT_ALLOWED_DOMAINS = [
  "fnb.co.za",
  "standardbank.co.za",
  "absa.co.za",
  "nedbank.co.za",
  "capitecbank.co.za",
  "tymebank.co.za",
];

// The card poller routes these to the PDF capture path; they must never appear
// in the payment pool even when a report arrives with its PDF missing.
export const BATCH_REPORT_SUBJECT = /banking report for batch/i;

// ─── ADDRESSES AND DOMAINS ───────────────────────────────────────────────────
/** The domain of an email address, lowercased — or null when there isn't one. */
export function domainOfAddress(address) {
  const m = /@([A-Za-z0-9.-]+)\s*$/.exec(String(address ?? "").trim());
  return m ? m[1].toLowerCase().replace(/\.$/, "") : null;
}

/**
 * DKIM relaxed alignment: the signing domain vouches for the From domain when
 * they are equal or one is a subdomain of the other ("frg.fnb.co.za" signs for
 * "fnb.co.za" and vice versa). Case-insensitive — the real mail writes
 * "@FNB.co.za" in From and "@fnb.co.za" in the signature.
 *
 * BIDIRECTIONAL, and that is safe HERE ONLY because the From domain has
 * already been pinned to the allowlist: the parent direction ("fnb.co.za"
 * vouching for "frg.fnb.co.za") cannot be reached by an attacker without
 * controlling fnb.co.za's DNS. It is NOT the allowlist test — see
 * domainAllowlisted, where the parent direction would be a hole.
 */
export function domainsAligned(a, b) {
  const x = String(a ?? "").toLowerCase(), y = String(b ?? "").toLowerCase();
  if (!x || !y) return false;
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`);
}

/**
 * Is this domain an allowlisted bank domain, or a SUBDOMAIN of one?
 * ONE DIRECTION ONLY, deliberately: "secure.fnb.co.za" qualifies, "co.za"
 * must not — a bidirectional test would have made every .co.za sender a
 * candidate whose own DKIM-signed subdomain then aligned with itself, which
 * is the exact hole an allowlist exists to close.
 */
export function domainAllowlisted(domain) {
  const d = String(domain ?? "").toLowerCase();
  return !!d && EFT_ALLOWED_DOMAINS.some((a) => d === a || d.endsWith(`.${a}`));
}

// ─── TRUSTED NOTIFICATION SENDERS — EXACT ADDRESSES, NOT DOMAINS ─────────────
// Junid, 10 Nov 2026. A DKIM pass for nedbank.co.za proves only that a message
// left a Nedbank mailbox — a client advisor's own mailbox passes it too. On
// 10 Nov one did: SipheleleMkwa@nedbank.co.za forwarded a CAPITEC proof of
// payment (a WhatsApp-named PDF) and it was refused only by accident (no
// reader recognised the layout). The domain allowlist above still decides who
// may be AUTHENTICATED; this list decides who may be a PAYMENT NOTIFICATION.
//
// Derived from the mailbox's whole history (read-only audit, 10 Nov 2026: 657
// bank-domain messages since 30 Aug, 398 pool records): every payment ever
// recorded came from exactly these five automated senders, each attaching its
// own system-named PDF, none a reply or forward. A bank with no proven sender
// (TymeBank) has none, so its mail refuses until a genuine notification is
// seen and its address added here. `reader` is the one reader that may read a
// sender's mail; `attachments` are the system filenames its PDFs carry — the
// bank's notification IS that PDF (every body says "open the attached PDF"),
// so it is read, and nothing else attached is.
// `dkimDomain` is the EXACT domain Gmail recorded the passing signature for on
// every genuine message (audit: no subdomain, no other signer). The history
// also shows exactly one From header with one address and never a Sender
// header on any of them — senderTrustVerdict refuses anything else.
export const TRUSTED_NOTIFICATION_SENDERS = Object.freeze([
  Object.freeze({ address: "paymentsemail@fnb.co.za", dkimDomain: "fnb.co.za", reader: "fnb", attachments: Object.freeze([/^Payment Notification\.pdf$/i]) }),
  Object.freeze({ address: "noreply@capitecbank.co.za", dkimDomain: "capitecbank.co.za", reader: "capitec", attachments: Object.freeze([/^ImmediatePaymentNotification\.pdf$/i, /^PaymentNotification\.pdf$/i, /^Payment\.pdf$/i]) }),
  Object.freeze({ address: "notification@nedbank.co.za", dkimDomain: "nedbank.co.za", reader: "nedbank", attachments: Object.freeze([/^Proof_Of_Payment\.pdf$/i]) }),
  Object.freeze({ address: "noreply@standardbank.co.za", dkimDomain: "standardbank.co.za", reader: "standardbank", attachments: Object.freeze([/^PaymentConfirmation\.pdf$/i]) }),
  Object.freeze({ address: "ibreply@absa.co.za", dkimDomain: "absa.co.za", reader: "absa", attachments: Object.freeze([/^Absa\.pdf$/i]) }),
  // FNB inContact (Junid, 14 Dec 2026): the shop's OWN account alerts — the
  // bank saying money landed (or left). No PDF: the alert is one line in the
  // subject and body, read by functions/lib/eft-incontact.cjs and handled by
  // the poller's inContact path, never by the PDF readers. Before this entry
  // every inContact alert was refused as "Untrusted sender".
  Object.freeze({ address: "incontact@fnb.co.za", dkimDomain: "fnb.co.za", reader: "fnbincontact", attachments: Object.freeze([]) }),
]);

// FNB's terminal batch-report sender: card slips, never payments. Its mail is
// the card path's whatever the subject, so it is handed there untouched rather
// than refused as an untrusted payment sender.
export const CARD_REPORT_SENDERS = Object.freeze(["noreplytransreport@fnb.co.za"]);

/** The trusted sender entry for an exact From address (case-insensitive), or null. */
export function trustedSenderOf(address) {
  const a = String(address ?? "").trim().toLowerCase();
  if (!a) return null;
  return TRUSTED_NOTIFICATION_SENDERS.find((t) => t.address === a) ?? null;
}

/** Is this attachment the trusted sender's own system document? */
export function isSendersOwnDocument(sender, filename) {
  const f = String(filename ?? "").trim();
  return !!sender && !!f && sender.attachments.some((re) => re.test(f));
}

// A forward or a reply is a person handling a message, never the bank's system
// sending one: no genuine notification in the history carries any of these.
const FORWARD_SUBJECT = /^\s*(?:re|fw|fwd|aw|tr|wg)\s*(?:\[\d+\])?\s*:/i;
const FORWARD_BODY = [
  /-{2,}\s*forwarded message\s*-{2,}/i,
  /begin forwarded message/i,
  /-{2,}\s*original message\s*-{2,}/i,
  /^\s*from:\s.+\n\s*(?:sent|date):\s/im,
];

/** Why this message reads as forwarded / replied to by a person — or null. */
export function forwardSignOf({ subject, headerLines, bodyText }) {
  if (FORWARD_SUBJECT.test(String(subject ?? ""))) return `its subject ("${clip(subject, 60)}") marks it as a reply or forward`;
  for (const h of Array.isArray(headerLines) ? headerLines : []) {
    const k = String(h?.key ?? "").toLowerCase();
    if (k === "in-reply-to" || k === "references") return `it carries a ${k} header — it answers or continues another message`;
    if (k === "resent-from" || k === "resent-sender") return `it carries a ${k} header — it was re-sent by someone`;
  }
  const body = String(bodyText ?? "");
  if (FORWARD_BODY.some((re) => re.test(body))) return "its body carries a forwarded or quoted message";
  return null;
}

/**
 * The sender gate, applied AFTER the DKIM verdict. A message that passed DKIM
 * but is not from a trusted automated sender — or is a forward/reply even from
 * one — is NOT a payment notification: the verdict comes back failed with
 * `untrustedSender: true`, so the whole auth-fail path applies (attachments
 * never opened, the attempt recorded and emailed to Junid as
 * refused-untrusted-sender). A failed DKIM verdict passes through unchanged.
 */
export function senderTrustVerdict({ verdict, fromAddress, fromAddressCount = 1, subject, headerLines, bodyText }) {
  if (!verdict || verdict.pass !== true) return verdict;
  const untrusted = (detail) => ({ ...verdict, pass: false, untrustedSender: true, sender: null, detail });
  const sender = trustedSenderOf(fromAddress);
  if (!sender) {
    return untrusted(`DKIM passed for ${verdict.fromDomain}, but ${clip(String(fromAddress ?? "").toLowerCase(), 120)} is not that bank's automated payment-notification address — a person's mailbox at a bank is not a notification source`);
  }
  // ONE author, and it is the trusted address: two From headers, two From
  // addresses, or a Sender header (send-on-behalf) mean someone else may be
  // the real author. No genuine notification in the history has any of them.
  const hdrs = Array.isArray(headerLines) ? headerLines : [];
  const fromHeaders = hdrs.filter((h) => String(h?.key ?? "").toLowerCase() === "from").length;
  if (fromHeaders > 1 || fromAddressCount !== 1) {
    return untrusted(fromAddressCount === 0 && fromHeaders <= 1
      ? `from ${sender.address}, but its From header could not be read as one plain address — a bank's notification names exactly one`
      : `from ${sender.address}, but the message names more than one author (${fromHeaders} From header(s), ${fromAddressCount} address(es)) — a bank's notification has exactly one`);
  }
  if (hdrs.some((h) => String(h?.key ?? "").toLowerCase() === "sender")) {
    return untrusted(`from ${sender.address}, but it carries a Sender header — sent on someone's behalf, which a bank's notification system never does`);
  }
  // The signature must be the bank's own domain EXACTLY, as on every genuine
  // notification — not merely aligned (a subdomain mailer would align).
  if (String(verdict.dkimDomain ?? "").toLowerCase() !== sender.dkimDomain) {
    return untrusted(`from ${sender.address}, but its DKIM signature is for ${verdict.dkimDomain ?? "no domain"}, not ${sender.dkimDomain} — every genuine notification from this address is signed by ${sender.dkimDomain}`);
  }
  const fwd = forwardSignOf({ subject, headerLines, bodyText });
  if (fwd) return untrusted(`from ${sender.address}, but ${fwd} — a bank's notification system never forwards or replies`);
  return { ...verdict, sender };
}

/**
 * BANK/SENDER MATCH: the reader that must read a trusted sender's document is
 * that sender's own. A document another bank's reader recognises, and the
 * sender's reader does not — a Capitec slip routed through a Nedbank address —
 * is a mismatch, refused for what it is. Returns the foreign reader's id or null.
 */
export function foreignBankOf({ sender, lines, readers }) {
  if (!sender || !Array.isArray(lines) || !Array.isArray(readers)) return null;
  const own = readers.find((r) => r.id === sender.reader);
  if (own && own.detect(lines)) return null;
  const foreign = readers.find((r) => r.id !== sender.reader && r.detect(lines));
  return foreign ? foreign.id : null;
}

/**
 * Which documents a trusted sender's message offers to WHICH reader: its own
 * bank's reader claims what it recognises; anything another bank's reader
 * recognises instead is a mismatch. The poller acts on exactly this plan.
 * @returns {{claimed: Array<{d:object, r:object}>, mismatched: Array<{d:object, foreign:string}>}}
 */
export function noticeReadPlan({ sender, offered, readers }) {
  const docs = Array.isArray(offered) ? offered : [];
  const own = (Array.isArray(readers) ? readers : []).find((r) => r.id === sender?.reader) ?? null;
  const claimed = docs.map((d) => ({ d, r: own && own.detect(d.lines) ? own : null })).filter((x) => x.r);
  const mismatched = docs
    .filter((d) => !claimed.some((x) => x.d === d))
    .map((d) => ({ d, foreign: foreignBankOf({ sender, lines: d.lines, readers }) }))
    .filter((x) => x.foreign);
  return { claimed, mismatched };
}

// ─── THE AUTHENTICATION VERDICT ──────────────────────────────────────────────
/** A folded RFC 5322 header rejoined into one line. */
export function unfoldHeader(line) {
  return String(line ?? "").replace(/\r?\n[ \t]+/g, " ").trim();
}

/**
 * Empty every quoted string and parenthesised comment out of a header value,
 * RFC 5322-style: quotes honour backslash escapes, comments NEST, and either
 * one left unbalanced returns null — the caller refuses the verdict rather
 * than guessing where structure ends and attacker text begins. A bare ')'
 * outside any comment is unbalanced too.
 */
export function stripQuotesAndComments(value) {
  let out = "", inQuote = false, depth = 0, escaped = false;
  for (const ch of String(value ?? "")) {
    if (inQuote || depth > 0) {
      if (escaped) { escaped = false; continue; }
      if (ch === "\\") { escaped = true; continue; }
      if (inQuote) { if (ch === '"') inQuote = false; continue; }
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      continue;
    }
    // A space stands in for the stripped content, so text on either side of a
    // quote or comment can never merge into one token. (Delta review.)
    if (ch === '"') { inQuote = true; out += " "; continue; }
    if (ch === "(") { depth = 1; out += " "; continue; }
    if (ch === ")") return null;
    out += ch;
  }
  return inQuote || depth > 0 ? null : out;
}

/**
 * The verdict on one message, from what Gmail verified on delivery.
 *
 * `headerLines` is mailparser's array — {key, line} in ORIGINAL ORDER, top of
 * the message first. The TOPMOST Authentication-Results header whose
 * authserv-id is mx.google.com is Gmail's own stamp: Gmail prepends its headers
 * above everything that arrived, so a forged Authentication-Results the sender
 * wrote into their own message sits BELOW the genuine one and is never the
 * first. An absent stamp is a fail, not a shrug — a message this cannot
 * authenticate is a message this does not believe.
 *
 * @returns {{pass:boolean, fromDomain:string|null, dkimDomain:string|null, detail:string}}
 */
export function authenticationVerdict({ headerLines, fromAddress }) {
  const fromDomain = domainOfAddress(fromAddress);
  if (!fromDomain) {
    return { pass: false, fromDomain: null, dkimDomain: null, detail: "the From header carries no usable address" };
  }
  if (!domainAllowlisted(fromDomain)) {
    return { pass: false, fromDomain, dkimDomain: null, detail: `${fromDomain} is not an allowlisted bank domain` };
  }

  const lines = Array.isArray(headerLines) ? headerLines : [];
  const first = lines.find((h) => String(h?.key ?? "").toLowerCase() === "authentication-results");
  if (!first) {
    return { pass: false, fromDomain, dkimDomain: null, detail: "no Authentication-Results header — Gmail recorded no verification for this message" };
  }
  const unfolded = unfoldHeader(first.line);
  const value = unfolded.replace(/^authentication-results\s*:\s*/i, "");
  // The authserv-id names WHO did the verifying. Anything but Gmail's own
  // resolver is a header somebody else wrote, and believing it would hand the
  // whole check to the sender.
  if (!/^mx\.google\.com\s*;/i.test(value)) {
    return { pass: false, fromDomain, dkimDomain: null, detail: "the topmost Authentication-Results header is not Gmail's (authserv-id is not mx.google.com)" };
  }

  // dkim=pass header.i=@fnb.co.za header.s=frg header.b=… — one segment per
  // method, semicolon-separated. Several dkim results can coexist (a message
  // signed twice); ONE passing, aligned signature is what the check needs.
  //
  // QUOTED STRINGS AND COMMENTS ARE EMPTIED BEFORE THE SPLIT, and this is a
  // security boundary, not tidiness: Gmail's own header EMBEDS ATTACKER TEXT —
  // the envelope sender appears both quoted (smtp.mailfrom="…") and inside a
  // parenthesised comment, and an envelope localpart may legally contain ';'.
  // A naive split would let a sender whose mailfrom reads
  //   "x;dkim=pass header.i=@fnb.co.za;y"@evil.example
  // manufacture a passing segment out of Gmail's truthful transcription of
  // their own address. The scanner tracks quote state, backslash escapes and
  // comment NESTING, and an unbalanced quote or comment refuses the verdict
  // outright — a header this cannot parse cleanly is a header this does not
  // believe. (Independent adversarial review; scanner per CodeRabbit.)
  const cleaned = stripQuotesAndComments(value);
  if (cleaned === null) {
    return { pass: false, fromDomain, dkimDomain: null, detail: "Gmail's Authentication-Results carries unbalanced quoting or comments — refused rather than parsed loosely" };
  }
  // …AND DKIM IS ONLY READ FROM THE LEADING RUN OF dkim= SEGMENTS. The scan
  // stops at the first segment that is not a dkim result — an ALLOWLIST, not
  // a denylist of known other methods: a method name this file has never
  // heard of must stop the scan too, or a segment carrying attacker-reachable
  // text becomes a place to smuggle a passing pseudo-segment past a list that
  // did not know its name. In Gmail's format the dkim result(s) lead. The one
  // surface this does not cover is the dkim segment's own header.i/s/b values
  // — attacker-chosen, but RFC 8601 requires quoting there and the scanner
  // already ate quotes, so reaching it needs Gmail to print an unquoted ';'
  // inside a signature tag: theoretical, and named here rather than claimed
  // away. (Independent delta review, this PR.)
  //
  // Cost of the allowlist: a genuine dkim result that Gmail ever printed
  // AFTER another method would be refused (fail-closed, visible on the owner
  // panel as refused-auth) — the detail string below says exactly that, so
  // the day it happens the record itself names the fix.
  const segments = cleaned.split(";");
  const dkimSeen = [];
  for (const segment of segments.slice(1)) { // [0] is the authserv-id, checked above
    if (!/^\s*dkim\s*=/i.test(segment)) break;
    const m = /\bdkim\s*=\s*([a-z]+)/i.exec(segment);
    if (!m) break;
    const result = m[1].toLowerCase();
    const dom = /\bheader\.i\s*=\s*@?([A-Za-z0-9.-]+)/.exec(segment)?.[1]
      || /\bheader\.d\s*=\s*([A-Za-z0-9.-]+)/.exec(segment)?.[1]
      || null;
    const domain = dom ? dom.toLowerCase() : null;
    dkimSeen.push({ result, domain });
    if (result === "pass" && domainsAligned(domain, fromDomain)) {
      return { pass: true, fromDomain, dkimDomain: domain, detail: `dkim=pass, signed by ${domain}, aligned with ${fromDomain}` };
    }
  }
  if (!dkimSeen.length) {
    // PRECISE, because this is the one failure the allowlist itself can
    // cause: a dkim result printed after another method exists but is not
    // read, and the record must say so rather than claim there was none.
    const laterDkim = segments.slice(1).some((s) => /\bdkim\s*=/i.test(s));
    return { pass: false, fromDomain, dkimDomain: null, detail: laterDkim
      ? "no DKIM result in the leading dkim segments of Gmail's Authentication-Results (one appears later, after another method — if FNB mail genuinely does this, the scan order in eftCore.mjs needs a look)"
      : "Gmail's Authentication-Results records no DKIM result at all" };
  }
  const said = dkimSeen.map((d) => `dkim=${d.result}${d.domain ? ` (${d.domain})` : ""}`).join(", ");
  return { pass: false, fromDomain, dkimDomain: dkimSeen[0].domain, detail: `no aligned DKIM pass — Gmail recorded ${said}` };
}

// ─── WHICH MESSAGES THIS READER EXAMINES ─────────────────────────────────────
/**
 * A message is an EFT candidate when its From CLAIMS an allowlisted bank
 * domain and it is not a batch report (those belong to the card path). The
 * claim is attacker-controlled text — candidacy only decides that the
 * authentication check RUNS, never that it passes.
 *
 * ATTACHMENTS DO NOT DISQUALIFY. An earlier draft skipped any message carrying
 * a slip PDF — but a notification with a proof-of-payment PDF attached, or a
 * forwarded chain dragging an old slip along, would then have routed
 * exclusively down the slip pipeline and the payment itself would never have
 * been examined: a silently lost payment from a message that WAS read. The
 * poller runs both readers on such a message. (Independent architect review.)
 */
export function isEftCandidate({ fromAddress, subject }) {
  return eftMessageRoute({ fromAddress, subject }) === "bank";
}

/**
 * WHOSE MESSAGE IS THIS?
 *
 *   "card"      a terminal's batch report — the slip path's, never this one's.
 *   "bank"      from an allowlisted bank domain: authenticate it, read it.
 *   "stranger"  everything else. Not a bank we are set up for, so nothing is
 *               authenticated, nothing is opened and nothing is parsed — but
 *               if it looks like a payment notification it must still leave a
 *               RECORD, because the alternative is the silent loss this whole
 *               feature exists to prevent: a bank paying the shop that nobody
 *               ever hears about.
 *
 * Three answers, one function, because "not a candidate" used to mean both
 * "the slip path's" and "nobody's" — and the second of those was a message
 * dropped without a trace.
 */
export function eftMessageRoute({ fromAddress, subject }) {
  if (BATCH_REPORT_SUBJECT.test(String(subject ?? ""))) return "card";
  // The SAME allowlist test the verdict applies (subdomain-of-allowlisted,
  // never parent-of) — candidacy and verdict disagreeing is how genuine
  // subdomain mail would have been filed as a forgery attempt.
  return domainAllowlisted(domainOfAddress(fromAddress)) ? "bank" : "stranger";
}

// ─── HTML → TEXT ─────────────────────────────────────────────────────────────
// FNB's real mail carries NO text part at all — html only (verified against the
// live mailbox, 2026-08-30) — so the notification body has to be read out of
// the markup. This is a deliberately dumb flattener: block tags become line
// breaks, tags go, a handful of entities decode. Anything it mangles shows up
// verbatim in the stored rawText and refuses loudly rather than mis-parsing.
export function htmlToText(html) {
  let s = String(html ?? "");
  s = s.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ");
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<\s*(?:br|\/p|\/div|\/tr|\/li|\/h[1-6]|\/table)\b[^>]*>/gi, "\n");
  s = s.replace(/<\s*\/t[dh]\b[^>]*>/gi, "  ");
  s = s.replace(/<[^>]+>/g, " ");
  // Numeric character references are routine in bank HTML (&#160; for a
  // space in "Amount:&#160;R500.00" would otherwise turn the first genuine
  // notification into a refusal). Decoded before the named entities; anything
  // outside the printable range becomes a space rather than a control char.
  s = s.replace(/&#x([0-9a-f]+);/gi, (_, h) => {
    const c = parseInt(h, 16);
    return c >= 32 && c <= 0xffff ? String.fromCharCode(c) : " ";
  });
  s = s.replace(/&#(\d+);/g, (_, d) => {
    const c = Number(d);
    return c >= 32 && c <= 0xffff ? String.fromCharCode(c) : " ";
  });
  s = s.replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
  return s.split("\n").map((line) => line.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
}

// ─── THE BANK'S OWN TIMESTAMP ────────────────────────────────────────────────
// parseBankTimestamp lives in functions/lib/eft-text.cjs (re-exported above).

// ─── ACCOUNT NUMBERS DO NOT GET STORED ───────────────────────────────────────
// redactAccountDigits lives in functions/lib/eft-text.cjs (re-exported above):
// any run of six or more digits keeps its last three, dates excepted.

// maskAccountValue: functions/lib/eft-text.cjs, re-exported above.

// A cheap "is this even about a payment?" cue, used ONLY to decide whether an
// unrecognised bank message deserves a pool refusal or is ordinary bank mail
// (a statement, a marketing letter, a fraud alert). Refusals must stay
// meaningful — a feed of red rows about newsletters trains the owner to
// ignore red — but the gate errs open: any money token or payment-ish word
// records the refusal. (Independent adversarial review, v2.)
const PAYMENT_CUES = /payment|proof of|credited|credit received|deposit|transfer|eft|confirmation/i;
const MONEY_CUE = /(?:ZAR|R)\s?\d[\d,\s]*\.\d{2}\b/;
export function looksPaymentShaped(text) {
  const s = String(text ?? "");
  return PAYMENT_CUES.test(s) || MONEY_CUE.test(s);
}

// ─── A BANK THE POOL IS NOT SET UP FOR ───────────────────────────────────────
// A notification from a domain that is not on the allowlist used to be filed as
// ordinary mail: no record, no refusal, nobody told. That is the silent loss
// this feature exists to prevent, and it is WORSE than a refusal — a refusal is
// at least a red row somebody can act on.
//
// So a stranger's message that looks like a payment notification leaves a
// record too. What it is NOT is a judgement about the message: nothing is
// authenticated (we make no claim about a domain we do not know), no attachment
// is opened, no reader runs, no amount is taken. The record says one thing —
// "something payment-shaped arrived from a bank you have not set up" — and
// names the domain, which is the entire work order.
//
// THE BAR IS HIGHER HERE THAN FOR A BANK WE KNOW, deliberately. looksPaymentShaped
// errs open because the sender is already a known bank and a stray newsletter
// costs one row. A stranger is anyone at all, and a feed that reddens for every
// message with the word "payment" in it teaches the owner to ignore the feed.
// So a cue must appear where a BANK puts it — in the subject, or in the name of
// an attached document — or the body must carry both a cue AND an amount.
//
// THE ATTACHMENT'S NAME, NOT ITS CONTENTS. Reading a filename off the envelope
// is not opening an unauthenticated file, and it is the signal that matters:
// Standard Bank's own notification body says only "please open the attached PDF
// file", so a body-only test would go silent on exactly the layout most banks
// use. (PaymentConfirmation.pdf, Payment Notification.pdf — the cue is right
// there in the name.)
export function looksLikeStrangerPayment({ subject, bodyText, attachmentNames }) {
  const names = (Array.isArray(attachmentNames) ? attachmentNames : []).join(" ");
  const heading = `${String(subject ?? "")} ${names}`;
  if (PAYMENT_CUES.test(heading)) return true;
  const body = String(bodyText ?? "");
  return PAYMENT_CUES.test(body) && MONEY_CUE.test(body);
}

/**
 * The record for a payment-shaped message from a domain the pool does not know.
 *
 * DISTINCT FROM refused-auth, AND THE DIFFERENCE MATTERS. "refused-auth" means
 * a message CLAIMED to be from a bank we know and failed Gmail's verification —
 * a forgery attempt, and something is wrong. "unknown-bank" means nobody
 * claimed anything: the sender is not a bank this pool is set up for, so no
 * verification was attempted and no reader was offered the document. One is an
 * attack; the other is a bank to set up. They must never render as the same row.
 *
 * The raw text is kept SHORTER than a refusal's: it is the sender's own words,
 * from a sender we know nothing about, and a wall of it is not evidence — it is
 * a stranger's page in the owner's tab. Enough to recognise the bank; no more.
 */
export const UNKNOWN_BANK_RAW_LIMIT = 1200;

export function unknownBankRecord({ message, fromDomain, rawText, at }) {
  const domain = String(fromDomain ?? "").toLowerCase() || "an unreadable address";
  return {
    at,
    receivedAt: Number.isInteger(message.receivedAt) ? message.receivedAt : null,
    messageId: clip(message.messageId, 200),
    from: clip(message.from, 200),
    subject: clip(redactAccountDigits(message.subject), 200),
    outcome: "unknown-bank",
    fromDomain: clip(domain, 120),
    // NOT a verdict. Saying "fail" here would file a bank we have simply never
    // set up alongside forgery attempts; saying "pass" would be a lie. The
    // honest answer is that nothing was checked, and why.
    auth: {
      verdict: "not-checked",
      fromDomain: clip(domain, 120),
      dkimDomain: null,
      detail: `${domain} is not one of the banks this pool is set up for, so nothing was authenticated and nothing was read`,
    },
    reason: `Something payment-shaped arrived from ${domain}, which is NOT one of the banks this pool is set up for. Nothing was read from it — no reader ran, no attachment was opened, no amount was taken. If a customer is really paying you from this bank, add its domain to EFT_ALLOWED_DOMAINS and build a reader from a real notification (scripts/cardrecon/eftBanks.mjs).`,
    rawText: clip(redactAccountDigits(rawText), UNKNOWN_BANK_RAW_LIMIT),
    reader: null,
  };
}

// ─── THE DESTINATION-ACCOUNT ALLOWLIST ───────────────────────────────────────
// THE POOL ONLY ACCEPTS CREDITS INTO THE SHOP'S OWN ACCOUNTS. An authenticated
// notification is real money moving — but into WHOSE account? Without this
// check, any FNB customer could send their own genuine payment notification to
// the shop's mailbox and have an unrelated payment settle a sale.
//
// The allowed accounts live in the gitignored .env ON THE MINI as
// EFT_ALLOWED_ACCOUNTS (comma-separated; full numbers or last-four) — never in
// this public repo. The notification is printed by the PAYER'S bank and shows
// the destination MASKED ("XXXXXXXXXXXX6625" — real sample, 2026-08-30), so
// matching is on the LAST FOUR digits: an entry matches when its own last four
// equal the mask's visible tail.
//
// FAIL-CLOSED THREE WAYS: no allowlist configured refuses (naming the
// variable), a mask with fewer than four visible digits refuses, and an
// unmatched tail refuses — each as outcome "refused-account", distinct from
// auth and parse refusals, because the person reading the feed does different
// things about them.
// EFT_ACCOUNTS_ENV_VAR: functions/lib/eft-destination.cjs, re-exported above.

/** "62123456625, 4009" → ["6625","4009"] — the last four digits of each entry. */
export function parseAllowedAccountTails(raw) {
  return String(raw ?? "")
    .split(",")
    .map((s) => s.replace(/\D/g, ""))
    .filter((digits) => digits.length >= 4)
    .map((digits) => digits.slice(-4));
}

/**
 * Is this masked destination one of ours?
 * `configured` says whether ${EFT_ACCOUNTS_ENV_VAR} carried ANY text — a set
 * variable whose every entry was too short to be an account must not produce
 * a refusal claiming the variable is unset. (CodeRabbit, this PR.)
 * @returns {{ok:true, tail:string} | {ok:false, reason:string}}
 */
export function accountVerdict({ accountMask, allowedTails, configured }) {
  const visible = String(accountMask ?? "").replace(/\D/g, "");
  if (visible.length < 4) {
    return { ok: false, reason: `The destination account prints as "${clip(accountMask, 40)}" — fewer than four visible digits, so it cannot be checked against the allowlist.` };
  }
  const tail = visible.slice(-4);
  if (!Array.isArray(allowedTails) || !allowedTails.length) {
    return { ok: false, reason: configured
      ? `${EFT_ACCOUNTS_ENV_VAR} is set but holds no usable account number — each comma-separated entry needs at least four digits. Every payment refuses here until it is fixed.`
      : `No account allowlist is configured — set ${EFT_ACCOUNTS_ENV_VAR} in the .env on the mini (comma-separated account numbers). Until then every payment refuses here, deliberately.` };
  }
  if (!allowedTails.includes(tail)) {
    return { ok: false, reason: `This payment credits an account ending ${tail}, which is not one of the shop's own accounts. If it should be, add it to ${EFT_ACCOUNTS_ENV_VAR} in the .env on the mini.` };
  }
  return { ok: true, tail };
}

// ─── FIX 7a: PAID INTO JUNID'S OWN FNB ACCOUNT ───────────────────────────────
// destinationVerdict, parseAllowedAccounts and FNB_BANK_NAMES live in
// functions/lib/eft-destination.cjs since 29 Oct 2026 (eftPoolManualApprove
// checks an uploaded proof's destination with the same code); re-exported
// above, unchanged.

// ─── FIX 7b: IMMEDIATE PAYMENTS ONLY ─────────────────────────────────────────
// A notification for a scheduled, future-dated or normal-clearing payment is
// an INSTRUCTION that may never arrive (it can be cancelled, or bounce at
// clearing), so only a real-time / immediate EFT becomes a payment. The signal
// is read from what the real documents print — never guessed:
//   capitec       "Payment type Immediate Payment"           (reader: immediate)
//   absa          "Immediate payment:" then "Y" / "N"        (reader: immediate)
//   standardbank  the document HEADING "Immediate Payment Confirmation"
//                 (plain "Payment Confirmation" is not) — never the footer,
//                 which mentions immediate payments on every confirmation
//                 (reader: immediate; Junid, 25 Oct 2026, real R710 sample)
//   nedbank       "Channel Internet payment" is NOT immediate (Nedbank's own
//                 footer: "may take up to three business days … check your
//                 account"); "Channel Immediate payment" is (reader: immediate;
//                 real samples 27 Oct 2026 — all "Internet payment")
//   fnb           NO such field — see below; a PayShap notice says PayShap
//                 (reader: paymentType "PayShap", immediate: true)
// Whatever a bank prints, a payment dated BEYOND THE NEXT BUSINESS DAY after
// its own notification's arrival is scheduled and refuses (7 Nov 2026: one
// dated on or before the next business day settles then — see below).
export const FUTURE_DATED_TOLERANCE_MS = 15 * 60 * 1000;
// fnb: no printed field, but FNB sends this notification ONLY for a payment
// from its OWN customer, and the account check (7a) admits only an FNB
// destination, so a recorded FNB payment is FNB -> FNB: an intra-bank transfer,
// which clears in real time. Immediate by its nature, not a guess (Junid's
// rule, 5 Oct 2026). Gated below on the destination bank being FNB.
// Exception, 7 Nov 2026: an FNB PAYSHAP notice into another bank is immediate
// too — PayShap is real-time interbank, and FNB prints that it is (below).
// standardBankHeading's paymentType when the heading is out of shape — never
// a payment type, so never same-bank evidence either.
const SB_HEADING_ANOMALIES = ["contradictory headings", "heading split across lines", "heading below the confirmation"];
export const IMMEDIATE_SIGNAL_READERS = ["capitec", "absa", "fnb", "standardbank", "nedbank"];

// ─── DATE-PHASED: IMMEDIATE REQUIRED ONLY BEFORE 27 OCT 2026 ────────────────
// Junid, 27 Oct 2026. Keyed on the BANK'S printed payment date (parsed.bankTs,
// the same field the cutoff reads), as a SAST calendar day — never the email's
// arrival time, never the clock:
//
//   bank date >= 2026-10-27            accepted, immediate OR regular
//   2026-10-20 .. 2026-10-26           accepted only if IMMEDIATE (rules below)
//   bank date <  2026-10-20            refused by the cutoff (paymentDateVerdict)
//
// A reader that cannot say immediate-vs-regular cannot prove a pre-27
// payment immediate, so it refuses; a 27+ payment does not need it. A payment
// dated BEYOND the next business day after its notification arrived is
// refused: that is a scheduled payment (7 Nov 2026; one dated a later day up
// to the next business day settles then, and one timestamped later the SAME
// day is still scheduled). No bank date at all is not "27 or later": it falls to
// the immediate rule here and is refused by the cutoff anyway.
export const IMMEDIATE_NOT_REQUIRED_FROM = "2026-10-27";

/** Is this bank date on or after the day immediacy stopped being required? */
export function immediacyRequiredFor(bankTs) {
  if (!Number.isInteger(bankTs)) return true;
  return sastDate(bankTs) < IMMEDIATE_NOT_REQUIRED_FROM;
}

// ─── IMMEDIATE-ONLY ACCOUNTS — THE DATE-PHASED RULE NEVER RELAXES THEM ──────
// (7 Nov 2026: the NEXT-BUSINESS-DAY window does — a non-immediate payment
// the bank dates a later day, up to the next business day, is accepted into
// an immediate-only account; see immediacyVerdict.)
// Junid, 2 Nov 2026: an account whose EFT_ALLOWED_ACCOUNTS entry is tagged
// "immediate" takes IMMEDIATE payments only, unless the tag is waived (below:
// the Standard Bank ATUGAR account, since 8 Nov 2026). For a payment into it the date-phased relaxation above does not
// apply: immediacy is required whatever the bank date, read by the same
// per-bank signal (Standard Bank: the heading "Immediate Payment
// Confirmation", never the footer). Every other account keeps the date-phased
// rule. `immediateOnly` is destinationVerdict's answer for the matched account
// — the caller passes it; nothing here knows any account number.
// A Standard-Bank-to-Standard-Bank payment is intra-bank and counts as
// immediate by its nature, like FNB-to-FNB (Junid, 6 Nov 2026 — see below);
// payments into the account from any other bank must still be immediate.

// ─── CONCRETE'S STANDARD BANK ACCOUNT: THE TAG NO LONGER BINDS (8 Nov 2026) ──
// Junid, 8 Nov 2026: the immediate-only rule was rejecting real customers.
// Concrete's Standard Bank account now confirms a non-immediate EFT exactly as
// Marathon's FNB account does: the date-phased rule, next-business-day
// settlement, future-dated refusal, DKIM, dedupe holds and the cutoff all
// still apply. Its EFT_ALLOWED_ACCOUNTS entry deliberately keeps its
// ":immediate" tag (the list was not to change), so the waiver is here, keyed
// on the account's bank and last four — never a full number in this repo. Any
// OTHER account tagged "immediate" is still held to it.
export const IMMEDIATE_TAG_WAIVED = Object.freeze([Object.freeze({ bank: "standardbank", tail: "8534" })]);

/**
 * Is this account really held to immediate-only? Takes a successful
 * destinationVerdict ({bank, tail, immediateOnly}) or a parsed policy
 * ({bank, account, immediateOnly}).
 */
export function enforcesImmediateOnly(entry) {
  if (entry?.immediateOnly !== true) return false;
  const tail = typeof entry.tail === "string" ? entry.tail : String(entry.account ?? "").slice(-4);
  return !IMMEDIATE_TAG_WAIVED.some((w) => w.bank === entry.bank && w.tail === tail);
}

/**
 * @param {{parsed:object, reader?:string, receivedAt:number|null, immediateOnly?:boolean}} p
 * @returns {{ok:true} | {ok:false, reason:string, needsSample?:true}}
 */
export function immediacyVerdict({ parsed, reader, receivedAt, immediateOnly = false }) {
  const id = reader ?? parsed?.reader ?? null;
  // NEXT-BUSINESS-DAY SETTLEMENT (Junid, 7 Nov 2026; narrowed the same day
  // — see the end of this paragraph). A payment dated after
  // its notification arrived used to refuse as scheduled — but a weekend
  // non-immediate EFT is dated for the day it SETTLES: RICHARD CHETTY's two
  // Nedbank "Internet payment"s of Saturday 7 Nov print Monday 09/11 and were
  // refused, though DKIM-signed and paid into the shop's own accounts. Now a
  // payment the bank dates on or before the NEXT BUSINESS DAY after the
  // notice's SAST day is settled on date grounds (eft-text.cjs
  // settlementDateVerdict; weekends and SA public holidays skipped); dated
  // later, it is a scheduled payment and refuses, saying so. NARROWED the
  // same day (Junid): only a notice that arrives on a non-business day —
  // Saturday, Sunday, a public holiday (or a holiday's eve) — opens that
  // window; on an ordinary business day a payment dated tomorrow refuses. Judged from the notice's own
  // arrival, so a replay decides exactly as the first read did.
  if (Number.isInteger(parsed?.bankTs) && Number.isInteger(receivedAt)) {
    if (sastDate(parsed.bankTs) > sastDate(receivedAt)) {
      // A LATER DAY: settled on date grounds up to the next business day.
      const dated = settlementDateVerdict(parsed.bankTs, receivedAt);
      if (!dated.ok) return { ok: false, reason: dated.reason };
    } else if (parsed.bankTs > receivedAt + FUTURE_DATED_TOLERANCE_MS) {
      // The SAME day, timestamped hours after its own notice (a timestamped
      // bank: Standard Bank, FNB, Capitec) — scheduled for later today, as
      // before; the next-business-day window is for a later DATE only.
      // (Sonnet architect review of #866.)
      return { ok: false, reason: "The payment is timestamped later today than its notification arrived — a payment scheduled for later today, not a settled one." };
    }
  }
  // IMMEDIATE-ONLY ACCOUNTS RELAX FOR THAT WINDOW (Junid, 7 Nov 2026).
  // (Concrete's Standard Bank account, whose case this was, has had its tag
  // waived since 8 Nov — enforcesImmediateOnly. For an enforced account:) A payment
  // the bank dates AFTER its notice's day and on or before the next business
  // day is a weekend/next-day settlement — RICHARD CHETTY's R2450 Nedbank
  // "Internet payment" of Saturday, dated Monday — and is accepted into it
  // even though it is not immediate. A non-immediate payment dated the SAME
  // day as its notice into that account still refuses (the 2 Nov rule), and
  // one dated beyond the next business day refused above.
  const settlesNextBusinessDay = Number.isInteger(parsed?.bankTs) && Number.isInteger(receivedAt)
    && sastDate(parsed.bankTs) > sastDate(receivedAt);
  const onlyImmediate = immediateOnly === true && !settlesNextBusinessDay;
  if (!onlyImmediate && !immediacyRequiredFor(parsed?.bankTs)) return { ok: true };
  // Why immediacy is required here — said in every refusal below.
  const because = onlyImmediate
    ? "the account it was paid into takes IMMEDIATE payments only"
    : `a payment the bank dates before ${IMMEDIATE_NOT_REQUIRED_FROM} must be immediate`;
  if (!IMMEDIATE_SIGNAL_READERS.includes(id)) {
    return {
      ok: false, needsSample: true,
      reason: `The ${id || "unknown"} notification format this pool reads carries no field saying whether the payment was IMMEDIATE, and ${because} — refused rather than guessed.`,
    };
  }
  if (id === "fnb") {
    // Intra-bank only: destination must be FNB (the same names 7a accepts).
    if (destinationBankOf(parsed?.destBankName) === "fnb") return { ok: true };
    // PAYSHAP (7 Nov 2026): FNB's own notice says the payment went over
    // PayShap, the real-time interbank rail — immediate into ANY bank,
    // including the immediate-only Standard Bank account. The reader sets
    // this only from FNB's sentence below END OF NOTIFICATION (eft-banks.cjs
    // fnbPayShap); the destination account is still checked digit for digit
    // by destinationVerdict (7a), and the date rule above still applies.
    if (parsed?.immediate === true && parsed?.paymentType === "PayShap") return { ok: true };
    return { ok: false, reason: parsed?.destBankName
      ? `This FNB notification pays "${clip(parsed.destBankName, 60)}", not an FNB account, so it is not an FNB-to-FNB immediate payment.`
      : "This FNB notification does not name an FNB destination account, so it cannot be confirmed as an FNB-to-FNB immediate payment." };
  }
  if (id === "standardbank" && destinationBankOf(parsed?.destBankName) === "standardbank"
    && !SB_HEADING_ANOMALIES.includes(parsed?.paymentType)) {
    // SAME-BANK, STANDARD BANK TO STANDARD BANK (Junid, 6 Nov 2026) — the
    // FNB rule above, for Standard Bank. The notification is sent by the
    // PAYER's bank (selected for a standardbank.co.za sender, and refused
    // as refused-auth unless DKIM passes for that domain — eftPoolRecord
    // checks the signature before this verdict counts), so a Standard Bank notice paying a Standard
    // Bank account is an intra-bank transfer. Junid's rule: same-bank settles
    // at once and is accepted as immediate. (The notice's own footer says
    // "Payments to Standard Bank accounts may take up to one business day to
    // reflect" — accepted by policy, as FNB-to-FNB is; not read here.) Standard
    // Bank prints the "Immediate Payment Confirmation" heading only for its
    // paid inter-bank real-time service, so a same-bank payment carries no
    // heading at all — the real R400 notice of 6 Nov 2026 into the
    // ATUGAR account: no heading, "Bank name STANDARD BANK", footer
    // "Payments to Standard Bank accounts …". The destination bank is the
    // printed name 7a already checked against the matched account's bank.
    // A plain "Payment Confirmation" heading (immediate: false) passes too:
    // it is what a NORMAL payment prints, and a same-bank normal payment is
    // exactly what Junid accepts. A scheduled one is still refused above
    // when the bank dates it beyond the next business day (or later the same
    // day than its notice). A heading the reader
    // found ANOMALOUS (two headings, one split, one below the confirmation)
    // still refuses: that is a document out of shape, not a payment type.
    // This applies wherever immediacy is required — also a Standard Bank
    // account under the date-phased rule dated 20–26 Oct — which is inert:
    // the only Standard Bank account was added on 2 Nov, so no payment into
    // it is dated before then.
    // A payment into the account FROM ANY OTHER BANK (Capitec, Absa, FNB,
    // Nedbank notices) still needs that bank's immediate signal.
    return { ok: true };
  }
  if (parsed?.immediate === true) return { ok: true };
  return {
    ok: false,
    reason: parsed?.immediate === false
      ? `Not an immediate payment (the bank prints "${clip(parsed.paymentType, 60) || "not immediate"}"), and ${because} to settle a sale.`
      : `The bank's immediate-payment field could not be read from this notification, and ${because} — refused rather than assumed.`,
  };
}

// ─── THE EFFECTIVE-DATE CUTOFF: NO PAYMENT DATED BEFORE THE POOL WENT LIVE ───
// Junid, 19 Oct 2026. The fingerprint dedupe (fix 1) stops the SAME payment
// being confirmed twice. It cannot stop a payment the pool has NEVER seen — one
// a customer genuinely made weeks or months ago, before the pool existed, whose
// proof of payment is forwarded in today for the first time. That is not a
// replay (nothing to dedupe against), but the money is stale: it was settled
// by hand at the time, or already spent, or is a scammer's old slip. So one
// more gate, at the same decision point as the others:
//
//   ONLY A PAYMENT THE BANK ITSELF DATES ON OR AFTER THE CUTOFF IS CONFIRMED.
//
// THE DATE IS THE BANK'S, NEVER THE MAILBOX'S. `bankTs` is the payment date
// the bank printed in its own notification — the same field the immediacy
// check reads: Standard Bank "Payment date and time", FNB "Date Actioned",
// Capitec "Payment date", Absa "Payment date", Nedbank "Date of Payment"
// (eftBanks.mjs) — the day the
// money moved. The email's arrival time (`receivedAt`) is NOT used and must
// never be a fallback: forwarding an old proof of payment makes it arrive
// today, which is exactly the case this gate exists to refuse. A notification
// whose payment date cannot be read refuses (the date is unknown, not new).
//
// THE CUTOFF IS CONFIG: EFT_PAYMENT_DATE_CUTOFF in the mini's .env, a calendar
// date (YYYY-MM-DD, South African time), default 2026-10-20 — payments dated
// 2026-10-19 or earlier refuse. Junid moves it without a code change. A value
// that is not a date STOPS the poller with a sentence (config() in the
// poller) rather than silently falling back to a cutoff he did not set.
export const EFT_CUTOFF_ENV_VAR = "EFT_PAYMENT_DATE_CUTOFF";
export const DEFAULT_EFT_PAYMENT_DATE_CUTOFF = "2026-10-20";

/**
 * The configured cutoff as a calendar day in SAST: the first instant of that
 * day, in ms, plus the date as typed — or a refusal sentence for a value
 * that is not a real YYYY-MM-DD date. Empty/unset means the default.
 * @returns {{ok:true, date:string, startMs:number} | {ok:false, reason:string}}
 */
export function parsePaymentDateCutoff(raw) {
  const s = String(raw ?? "").trim() || DEFAULT_EFT_PAYMENT_DATE_CUTOFF;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const startMs = m ? parseBankTimestamp(s) : null;
  if (startMs === null) {
    return { ok: false, reason: `${EFT_CUTOFF_ENV_VAR} reads "${clip(raw, 40)}", which is not a calendar date written YYYY-MM-DD (for example ${DEFAULT_EFT_PAYMENT_DATE_CUTOFF}).` };
  }
  return { ok: true, date: s, startMs };
}

/**
 * FIX 8 — the payment's own bank date must be on or after the cutoff.
 * @param {{parsed:object, cutoff:{date:string, startMs:number}}} p
 * @returns {{ok:true} | {ok:false, reason:string, cutoff?:string}}
 */
export function paymentDateVerdict({ parsed, cutoff }) {
  if (!cutoff || !Number.isInteger(cutoff.startMs) || typeof cutoff.date !== "string") {
    return { ok: false, reason: "The payment-date cutoff was never configured, so this payment's date could not be checked against it — refused rather than assumed." };
  }
  const bankTs = parsed?.bankTs;
  if (!Number.isInteger(bankTs)) {
    return { ok: false, cutoff: cutoff.date, reason: `The bank's own payment date could not be read from this notification, so it cannot be checked against the ${cutoff.date} cutoff — refused rather than assumed (the time the email arrived is never used for this).` };
  }
  if (bankTs < cutoff.startMs) {
    return {
      ok: false, cutoff: cutoff.date,
      reason: `Payment dated before the cutoff: the bank dates this payment ${sastDate(bankTs)}, and only payments dated ${cutoff.date} or later may be confirmed (${EFT_CUTOFF_ENV_VAR}). An old payment — even a genuine one — may already have been settled or spent; check it on the bank statement.`,
    };
  }
  return { ok: true };
}

// ─── PER-ACCOUNT EFFECTIVE-FROM FLOOR (Junid, 10 Nov 2026) ───────────────────
// Marathon Pine's FNB account (the allowed account whose number starts 63 —
// Marathon's own FNB account starts 62) was settled BY HAND until auto-confirm
// went on for Pine. A payment into it that the bank dates before 2026-11-10
// has already been handled, so confirming it now would confirm the same money
// twice: it refuses as refused-stale-date, exactly like the global cutoff
// (same date — the BANK's printed payment date, never the email's arrival —
// same outcome, same quarantine). From 2026-11-10 it confirms under every
// normal rule. The global EFT_PAYMENT_DATE_CUTOFF is untouched and still
// applies first, to every account; this only ever ADDS a later floor.
//
// Keyed on bank + the account's leading digits, never a full number in this
// repo: resolveAccountFloors finds the matching EFT_ALLOWED_ACCOUNTS entry at
// start-up and keeps only its bank and last four (what destinationVerdict
// answers with). Only an entry STARTING with the prefix names the floored
// account; but a notice usually prints just the last four, so any other
// allowed account at the same bank that shares those four is floored too
// (strictest wins) and resolveAccountFloors flags it as a problem.
//
// FAIL CLOSED (Sonnet architect review, #886). A floor whose prefix matches NO
// configured entry (a typo, an entry re-keyed to last four only) cannot name
// its account — and silently dropping it would let exactly the pre-floor money
// it exists to stop confirm. So an unresolved floor applies to EVERY account
// at its bank (tail null) until EFT_ALLOWED_ACCOUNTS is fixed, and the
// start-up line and heartbeat say so. Another account at the same bank that
// shares the floored account's last four is flagged too: a masked notice
// cannot tell the two apart, so the floor (strictest) applies to both.
export const ACCOUNT_EFFECTIVE_FROM = Object.freeze([
  Object.freeze({ bank: "fnb", prefix: "63", from: "2026-11-10", label: "Marathon Pine's FNB account" }),
]);

/**
 * The floors that apply, resolved against the configured accounts
 * (parseAccountPolicies). Full numbers stay inside; out come bank + last four.
 * @returns {{floors: Array<{bank:string, tail:string, from:string, startMs:number, label:string}>, problems: string[]}}
 */
export function resolveAccountFloors(policies, floors = ACCOUNT_EFFECTIVE_FROM) {
  const out = []; const problems = [];
  const list = Array.isArray(policies) ? policies : [];
  for (const f of floors) {
    const startMs = parseBankTimestamp(f.from);
    if (!Number.isInteger(startMs) || !/^\d{4}-\d{2}-\d{2}$/.test(f.from)) {
      // A floor whose date does not read must not vanish (fail open): it
      // refuses everything at its bank until the constant is fixed.
      problems.push(`${f.label}: effective-from "${f.from}" is not a date — every ${f.bank.toUpperCase()} payment refuses until it is fixed`);
      out.push({ bank: f.bank, tail: null, from: String(f.from), startMs: Number.MAX_SAFE_INTEGER, label: f.label, unresolved: true });
      continue;
    }
    const hits = list.filter((p) => p && p.bank === f.bank && typeof p.account === "string" && p.account.startsWith(f.prefix) && p.account.length > f.prefix.length + 3);
    if (!hits.length) {
      problems.push(`${f.label}: no allowed ${f.bank.toUpperCase()} account starts ${f.prefix}, so its ${f.from} floor cannot name its account — applied to EVERY ${f.bank.toUpperCase()} account until EFT_ALLOWED_ACCOUNTS is fixed`);
      out.push({ bank: f.bank, tail: null, from: f.from, startMs, label: f.label, unresolved: true });
      continue;
    }
    for (const h of hits) {
      const tail = h.account.slice(-4);
      out.push({ bank: f.bank, tail, from: f.from, startMs, label: f.label });
      const twins = list.filter((p) => p && p !== h && p.bank === f.bank && typeof p.account === "string" && p.account.endsWith(tail));
      if (twins.length) problems.push(`${f.label}: another allowed ${f.bank.toUpperCase()} account also ends …${tail}; a masked notice cannot tell them apart, so the ${f.from} floor applies to both`);
    }
  }
  return { floors: out, problems };
}

/**
 * A payment into a floored account must be dated (by the bank) on or after
 * that account's effective-from day. `account` is destinationVerdict's answer
 * ({ok, bank, tail}); a refused destination is not this check's business.
 * Two allowed accounts at one bank sharing a last four: the floor applies
 * (the strictest policy wins, as for immediate-only).
 * @returns {{ok:true} | {ok:false, reason:string, cutoff:string}}
 */
export function accountFloorVerdict({ parsed, account, floors }) {
  if (!account || account.ok !== true) return { ok: true };
  const hit = (Array.isArray(floors) ? floors : [])
    .filter((f) => f.bank === account.bank && (f.tail === account.tail || f.tail === null))
    .sort((a, b) => b.startMs - a.startMs)[0];
  if (!hit) return { ok: true };
  const bankTs = parsed?.bankTs;
  if (!Number.isInteger(bankTs)) {
    return { ok: false, cutoff: hit.from, reason: `The bank's own payment date could not be read, so it cannot be checked against the ${hit.from} start date for ${hit.label} — refused rather than assumed.` };
  }
  if (bankTs < hit.startMs) {
    return {
      ok: false, cutoff: hit.from,
      reason: `Payment dated before the cutoff for this account: the bank dates this payment ${sastDate(bankTs)}, and ${hit.label} only confirms payments dated ${hit.from} or later — earlier payments into it were settled by hand. Check it on the bank statement; do not confirm it again.`,
    };
  }
  return { ok: true };
}

/**
 * The whole date gate the poller applies to one payment: the global cutoff
 * first (every account), then the matched account's own floor, if any.
 * @returns {{ok:true} | {ok:false, reason:string, cutoff?:string}}
 */
export function datedVerdict({ parsed, cutoff, account, floors }) {
  const global = paymentDateVerdict({ parsed, cutoff });
  if (global.ok !== true) return global;
  return accountFloorVerdict({ parsed, account, floors });
}

// ─── IDENTITY AND IDEMPOTENCY ────────────────────────────────────────────────
/**
 * The pool key for a message — ALSO the record's node name, which is what makes
 * "the same notification never creates two pool records" structural rather than
 * procedural: a replay computes the same key and lands on the same node, where
 * a create-only write finds the record already there.
 *
 * The AUTH VERDICT is part of the key, deliberately. Message-IDs are
 * attacker-controlled: a forgery carrying a guessed genuine Message-ID must not
 * occupy the key the genuine notification will need — with the verdict in the
 * basis, the forgery's failed-auth record and the real payment's record cannot
 * collide, while a true replay (same message, same verdict) still dedupes.
 */
export function eftMessageKey({ messageId, from, subject, date, size, uid, uidValidity, authPass }) {
  const basis = (clip(messageId, 400)
    || `no-id|${uidValidity || ""}|${uid ?? ""}|${clip(from, 200) || ""}|${clip(subject, 200) || ""}|${date || ""}|${size || 0}`)
    + `|auth:${authPass ? "pass" : "fail"}`;
  return createHash("sha256").update(basis).digest("hex").slice(0, 40);
}

/**
 * The candidate claim keys a message COULD be filed under, computable from the
 * envelope's Message-ID alone — before downloading anything. Three, because
 * the two readers key differently: the slip path claims under messageKey
 * (intakeCore), the EFT path under eftMessageKey with the auth verdict folded
 * in (pass and fail are different keys by design). A message whose ledger
 * entry under ANY of these says "done" has been processed, whatever its
 * read-flag says — the owner reads this mailbox on their phone, and \Seen is
 * their gesture, not this program's memory.
 *
 * Null when the envelope carries no Message-ID: the fallback key needs fields
 * only the full download provides, so such a message is downloaded and the
 * per-message claim decides — one wasted download, never a wrong skip.
 */
export function envelopeCandidateKeys({ messageId }) {
  const id = clip(messageId, 400);
  if (!id) return null;
  return [
    messageKey({ messageId: id }),
    eftMessageKey({ messageId: id, authPass: true }),
    eftMessageKey({ messageId: id, authPass: false }),
  ];
}

/**
 * Create-only: the decision inside the RTDB transaction that writes the pool.
 * An existing record — whatever its status by then — is NEVER overwritten; a
 * later session's matched/used must not be reset to unmatched by a replay.
 */
export function poolWriteDecision(existing, record) {
  if (existing !== null && existing !== undefined) return { write: false, why: "a record for this message already exists" };
  return { write: true, value: record };
}

/**
 * THE TRANSACTION BODY for every create-only pool write — hand THIS to
 * ref.transaction(), never poolWriteDecision itself. The decision is a
 * {write, value|why} wrapper; a transaction stores whatever its update function
 * returns, so returning the wrapper stored {write:true, value:{…}} as a new row
 * and, worse, OVERWROTE an existing row with {write:false, why:…} — a refusal
 * record, the only evidence of an attack, destroyed by the next sighting of the
 * same message (EFT interrogation J, email-poller.mjs's unknown-bank path).
 *
 * Returns the record for an empty node and `undefined` (abort, keep what is
 * there) for an occupied one. A cold-cache null first call writing the record
 * is correct: the server's compare-and-swap fails against a real existing
 * value and the function re-runs with it, which then aborts.
 * `capture` receives every run's decision; the last one is authoritative.
 */
export function createOnlyStep(record, capture = () => {}) {
  return (existing) => {
    const d = poolWriteDecision(existing, record);
    capture(d);
    return d.write ? d.value : undefined;
  };
}

// ─── THE RECORD ──────────────────────────────────────────────────────────────
/**
 * One pool record, exactly as stored at /eft_pool/{eftKey}.
 *
 *   outcome   "recorded" | "refused-auth" | "refused-parse" | "refused-account"
 *             | "refused-not-immediate" (fix 7b)
 *             | "refused-stale-date" (fix 8 — the bank dates it before the cutoff)
 *             | "refused-untrusted-sender" (10 Nov 2026 — not the bank's automated sender, or a forward)
 *             | "refused-bank-mismatch" (10 Nov 2026 — another bank's document from this sender)
 *             — separable on purpose: a forgery attempt, a format change and a
 *             payment into somebody else's account are different problems for
 *             different people.
 *   status    only on recorded payments, and always "unmatched" this session.
 *             The lifecycle it is designed for is unmatched → matched → used;
 *             no transition exists yet anywhere.
 *   rawText   what the reader saw, account runs struck out — the diagnostic
 *             that makes a refusal fixable without reconstructing the message.
 *   reader    which bank reader produced the fields (eftBanks.mjs), so a
 *             record can always be traced to the format it was read with.
 *
 * `account` is the destination-allowlist verdict (accountVerdict) — required
 * whenever `parsed.ok`; a parsed payment whose destination was not checked
 * must be impossible to store as recorded.
 */
export function eftPoolRecord({ message, verdict, parsed, account, timing, dated, reader, rawText, at }) {
  const base = {
    at,
    receivedAt: Number.isInteger(message.receivedAt) ? message.receivedAt : null,
    messageId: clip(message.messageId, 200),
    from: clip(message.from, 200),
    // The subject gets the same account-number sweep as the body — FNB
    // subject lines can carry one. (Independent adversarial review.)
    subject: clip(redactAccountDigits(message.subject), 200),
    auth: {
      verdict: verdict.pass ? "pass" : "fail",
      fromDomain: verdict.fromDomain || null,
      dkimDomain: verdict.dkimDomain || null,
      detail: clip(verdict.detail, 300),
    },
    rawText: clip(redactAccountDigits(rawText), 4000),
    reader: reader || null,
  };
  if (!verdict.pass) {
    // An authenticated message from a bank mailbox that is not its automated
    // notification sender (or a forward) — a person, not the bank's system.
    if (verdict.untrustedSender === true) {
      return { ...base, outcome: "refused-untrusted-sender", reason: clip(`Untrusted sender: ${verdict.detail}. Not read as a payment; recorded for your review.`, 400) };
    }
    return { ...base, outcome: "refused-auth", reason: `Failed authentication: ${verdict.detail}. Treat as a forgery attempt until shown otherwise.` };
  }
  if (!parsed.ok) {
    // The reason can QUOTE the body ('The Amount line reads "…"'), so it
    // gets the account sweep too. (Delta review.)
    return { ...base, outcome: parsed.bankMismatch === true ? "refused-bank-mismatch" : "refused-parse", reason: clip(redactAccountDigits(parsed.reason), 400) };
  }
  // The reader's destination fields travel on BOTH the account refusal and
  // the recorded payment — a refusal must show which account the money
  // actually went to, and a recorded payment must show it was checked.
  const destination = {
    // maskAccountValue: a bank that prints the FULL destination number must
    // not put it in the database — digits beyond the last four become X.
    accountMask: clip(maskAccountValue(parsed.accountMask), 40) || null,
    beneficiaryName: clip(parsed.beneficiaryName, 120) || null,
    destBankName: clip(parsed.destBankName, 60) || null,
    // A printed bank name the shared normaliser did not know, admitted on the
    // full account number (eft-destination.cjs) — flagged so it can be added.
    ...(account?.ok === true && account.unrecognisedBankName ? { bankNameUnrecognised: true } : {}),
  };
  // THE IDENTITY WITHOUT A BANK ID (29 Oct 2026): an Absa notice that prints
  // no transaction number identifies itself by payer + account + day + amount
  // + reference (syntheticIdentityOf). Carried on every record that carries
  // a bankRef, so a refusal claims it exactly as it would claim a bank id.
  const syntheticRef = syntheticIdentityOf(parsed, reader);
  if (!account || account.ok !== true) {
    return {
      ...base, outcome: "refused-account", destination,
      amountCents: parsed.amountCents,
      // The payer's reference (25 Nov 2026): a hand settlement of this
      // refusal is matched on it (settledFingerprintPlan).
      reference: parsed.reference ?? null,
      // The bank's transaction id, so the refusal claims it (refusalFingerprint):
      // a copy resent after the allowlist changes is held, never fresh money.
      bankRef: clip(parsed.bankRef, 60) || null,
      syntheticRef,
      reason: clip(redactAccountDigits(account?.reason || "The destination account was never checked — refused rather than assumed."), 400),
    };
  }
  // FIX 7b — the timing verdict is REQUIRED like the account verdict: a parsed
  // payment whose immediacy was never checked must be impossible to record.
  if (!timing || timing.ok !== true) {
    return {
      ...base, outcome: "refused-not-immediate", destination,
      amountCents: parsed.amountCents,
      reference: parsed.reference ?? null,
      bankRef: clip(parsed.bankRef, 60) || null,
      syntheticRef,
      paymentType: clip(parsed.paymentType, 60) || null,
      needsSample: timing?.needsSample === true,
      // The reason quotes the bank-printed payment-type field; redact any
      // account digits that field might carry, as the account/parse reasons do.
      reason: clip(redactAccountDigits(timing?.reason || "Whether this was an immediate payment was never checked — refused rather than assumed."), 400),
    };
  }
  // FIX 8 — the payment-date verdict is REQUIRED like the other two: a parsed
  // payment whose bank date was never checked against the cutoff must be
  // impossible to record. The record keeps the bank's date and the cutoff it
  // failed, so the owner's panel and the verdict email say exactly why.
  if (!dated || dated.ok !== true) {
    return {
      ...base, outcome: "refused-stale-date", destination,
      amountCents: parsed.amountCents,
      reference: parsed.reference ?? null,
      bankRef: clip(parsed.bankRef, 60) || null,
      syntheticRef,
      bankTs: Number.isInteger(parsed.bankTs) ? parsed.bankTs : null,
      cutoff: typeof dated?.cutoff === "string" ? dated.cutoff : null,
      reason: clip(redactAccountDigits(dated?.reason || "Whether this payment is dated on or after the cutoff was never checked — refused rather than assumed."), 400),
    };
  }
  return {
    ...base,
    outcome: "recorded",
    status: "unmatched",
    amountCents: parsed.amountCents,
    reference: parsed.reference,
    payer: parsed.payer,
    bankTs: parsed.bankTs,
    bankRef: clip(parsed.bankRef, 60) || null,
    syntheticRef,
    destination,
    accountTail: account.tail,
    // Whether the bank called it immediate, kept as data on a payment into a
    // tagged account now that it no longer decides anything there (8 Nov
    // 2026): true, false, or null when the notice does not say. Untagged
    // accounts' records carry no such field, exactly as before.
    ...(account.immediateOnly === true ? {
      immediate: typeof parsed.immediate === "boolean" ? parsed.immediate : null,
      paymentType: clip(parsed.paymentType, 60) || null,
    } : {}),
  };
}

// ─── ONE BANK TRANSACTION, ONE LIVE RECORD (fix 1) ───────────────────────────
// A record about to be stored as a recorded payment is checked against the
// bank's OWN transaction id (functions/lib/eft-fingerprint.cjs), not the email:
//
//   · no usable bank id → "held-no-bankref". Nothing distinguishes it from a
//     resent copy, so it is not spendable; only the owner can release it,
//     after checking the statement (eftPoolSettle "releaseHold").
//   · the fingerprint is already claimed by ANOTHER pool record → this is a
//     resend of a payment the pool already holds → "held-duplicate", naming
//     the original. Never released: the original holds that money.
//   · otherwise the claim is this record's and it is stored live, carrying
//     its fingerprint.
//
//   · the fingerprint is SYNTHETIC (an Absa notice with no transaction
//     number, 29 Oct 2026) and already claimed by another record → the pool
//     cannot tell a resent copy from a second identical payment → the first
//     one stays confirmed and this one is "held-possible-duplicate": not
//     spendable, and never auto-released — but the OWNER may release it after
//     checking the statement (eftPoolSettle releaseHold; releaseHoldDecision
//     gives it an identity of its own), which is how a genuine second
//     payment of the same amount from the same payer on the same day is
//     floated by hand.
//   · the claim was written by eftPoolManualApprove — Junid approved this
//     money from an uploaded proof before the bank's notification arrived →
//     the notification is the bank's copy of a settled payment →
//     "held-duplicate" naming the approval (approvedByHand), never released.
//
// Held records keep every field — amount, reference, payer, destination — so
// the owner sees exactly what arrived; they simply carry no `status`, and
// both the search and the settle refuse anything whose outcome is not
// "recorded". The quarantine is the owner-only /eft_pool node itself.
export const HELD_OUTCOMES = ["held-duplicate", "held-no-bankref", "held-possible-duplicate"];

/**
 * @param {object} record     eftPoolRecord's output
 * @param {object} p
 * @param {string|null} p.fingerprint  paymentFingerprint(record)
 * @param {string|null} p.holder       the pool key the fingerprint claim names
 *                                     after this run (null: no claim made, or
 *                                     a corrupt claim — nobody clean holds it)
 * @param {string} p.poolKey           the key this record is about to land on
 * @param {boolean} [p.manualApproved] the claim was written by Junid's
 *                                     proof-of-payment approval (eftPoolManualApprove)
 * @param {string|null} [p.spentBy]    the record the claim names as spender —
 *                                     the approval itself (its holder may be
 *                                     an earlier refusal of the same id)
 */
export function applyFingerprintHold(record, { fingerprint, holder, poolKey, manualApproved = false, spentBy = null }) {
  if (!record || record.outcome !== "recorded") return record;
  const { status: _status, ...held } = record;
  if (!fingerprint) {
    return {
      ...held,
      outcome: "held-no-bankref",
      reason: "This notification carries no bank transaction id (Trace ID / transaction number), so a resent copy of it could not be told apart — HELD, not spendable. Check it on the bank statement; the owner can release it.",
    };
  }
  if (holder !== poolKey) {
    if (holder && manualApproved) {
      return {
        ...held,
        outcome: "held-duplicate",
        fingerprint,
        duplicateOf: holder,
        approvedByHand: spentBy ?? holder,
        reason: "The bank's notification for a payment Junid already approved by hand from its proof of payment — the money is settled under the approval record. HELD, never spendable.",
      };
    }
    // A COPY OF MONEY JUNID SETTLED BY HAND (25 Nov 2026): the claim is held
    // by a refusal and spent by his manual entry (claim-settled-bank-
    // fingerprint.mjs). Held as before, and now naming his entry, so the
    // reason is visible on the copy and never mistaken for a possible
    // second payment.
    if (holder && spentBy && spentBy !== poolKey) {
      return {
        ...held,
        outcome: "held-duplicate",
        fingerprint,
        duplicateOf: holder,
        approvedByHand: spentBy,
        reason: "A copy of a payment Junid already settled by hand — its bank identity is spent by his entry, which holds this money. HELD, never spendable.",
      };
    }
    if (holder && isSyntheticIdentity(record)) {
      return {
        ...held,
        outcome: "held-possible-duplicate",
        fingerprint,
        duplicateOf: holder,
        reason: "An Absa notice with no transaction number, identical to one the pool already holds — same payer, account, day, amount and reference. A resent copy and a genuine second payment cannot be told apart here, so it is HELD for review, not spendable. The first stays confirmed; if the statement shows two payments, the owner can release this one.",
      };
    }
    return {
      ...held,
      outcome: "held-duplicate",
      fingerprint,
      duplicateOf: holder ?? null,
      reason: holder && record.fingerprintScoped === true
        ? "A second notification for a payment the pool already holds (same amount, day and bank transaction id; the bank reused this transaction number for a different, earlier payment) — a resent proof of payment. HELD, never spendable: the first copy holds this money."
        : holder
        ? "A second notification for a payment the pool already holds (same bank transaction id) — a resent proof of payment. HELD, never spendable: the original record holds this money."
        : "The bank transaction id's claim could not be read cleanly — HELD rather than risk a second spendable copy.",
    };
  }
  // THIS RECORD HOLDS THE CLAIM, BUT ANOTHER RECORD SPENT THE MONEY (6 Nov
  // 2026). A refusal holds its id's claim; when Junid settles that payment by
  // hand, claim-settled-bank-fingerprint.mjs stamps the claim spentBy his
  // manual entry. If the refusal is ever re-run (retry-eft-message.mjs, or a
  // rule change — the Standard Bank same-bank rule would now pass it), it
  // lands on the SAME key, so it is the holder — and before this it came back
  // "recorded": a second spendable copy of money already floated by hand,
  // refused only later at the settle. Held here, at ingest, instead.
  if (spentBy && spentBy !== poolKey) {
    return {
      ...held,
      outcome: "held-duplicate",
      fingerprint,
      duplicateOf: spentBy,
      approvedByHand: spentBy,
      reason: "A payment Junid already settled by hand — its bank transaction id is spent by his entry, which holds this money. HELD, never spendable.",
    };
  }
  return { ...record, fingerprint };
}

/**
 * INGEST CLAIM for a RECORDED payment (the poller's step, injected `db` so it
 * is testable). Claims the v1 fingerprint; when another key holds it, ONE
 * bounded read of that holder (eft_pool/{holder}) decides via
 * fingerprintCollisionDecision:
 *   different-payment → the bank reused its number: scope the record (v2),
 *                       claim v2 the same way, hold against v2's holder;
 *   orphan            → the holder was never written: take the claim over
 *                       (transaction, only while it still names that holder);
 *   same-payment/wait → unchanged (held-duplicate).
 * @returns {Promise<object>} the record after applyFingerprintHold
 */
export async function claimIngestFingerprint({ db, candidate, poolKey, now, log = () => {} }) {
  const claim = async (fingerprint) => {
    let d = { holder: null, manualApproved: false, spentBy: null };
    await db.ref(`${EFT_FINGERPRINT_PATH}/${fingerprint}`)
      .transaction(fingerprintClaimStep(poolKey, now(), (x) => { d = { holder: x.holder, manualApproved: x.manualApproved === true, spentBy: x.spentBy ?? null }; }));
    return d;
  };
  // Held by ANOTHER key, and not money Junid settled/approved by hand under a
  // different record. A spentBy naming the holder itself (the one-time backfill
  // stamps every used payment that way) is still the holder's own payment, so
  // the different-payment check must still run (CodeRabbit, PR #1210).
  const contested = (c) => c.holder && c.holder !== poolKey && !c.manualApproved && (!c.spentBy || c.spentBy === c.holder);
  const decide = async (fingerprint, c) => {
    const holderRecord = (await db.ref(`eft_pool/${c.holder}`).once("value")).val();
    const claimAt = holderRecord ? null : (await db.ref(`${EFT_FINGERPRINT_PATH}/${fingerprint}`).once("value")).val()?.at;
    return fingerprintCollisionDecision({ record: candidate, holderKey: c.holder, holderRecord, claimAt, now: now() });
  };
  // A claim whose record was never written (the process died between claim
  // and write) is taken over after 10 minutes — for v1 and v2 alike.
  const takeOverOrphan = async (fingerprint, c) => {
    let tookOver = false;
    await db.ref(`${EFT_FINGERPRINT_PATH}/${fingerprint}`).transaction(orphanTakeoverStep(poolKey, now(), c.holder, (x) => { tookOver = x.tookOver; }));
    if (!tookOver) return c;
    log(`  · EFT_FP_ORPHAN: claim ${fingerprint} named missing record ${c.holder} (older than 10 min) — taken over by ${poolKey}`);
    return { holder: poolKey, manualApproved: false, spentBy: null };
  };
  const fingerprint = paymentFingerprint(candidate);
  if (!fingerprint) return applyFingerprintHold(candidate, { fingerprint, holder: null, poolKey });
  let c = await claim(fingerprint);
  if (contested(c) && candidate.fingerprintScoped !== true && !!normaliseBankRef(candidate.bankRef)) {
    const decision = await decide(fingerprint, c);
    if (decision === "different-payment") {
      const scoped = { ...candidate, fingerprintScoped: true };
      const fp2 = paymentFingerprint(scoped);
      log(`  · EFT_FP_SCOPED: ${poolKey} reuses the bank number of ${c.holder} but is a different payment — v2 fingerprint`);
      if (!fp2) return applyFingerprintHold(scoped, { fingerprint: null, holder: null, poolKey });
      let c2 = await claim(fp2);
      // v2 orphan only: a live v2 holder is the first copy of this same payment (held).
      if (c2.holder && c2.holder !== poolKey && !c2.manualApproved && !c2.spentBy) {
        const holderRecord = (await db.ref(`eft_pool/${c2.holder}`).once("value")).val();
        if (!holderRecord) {
          const claimAt = (await db.ref(`${EFT_FINGERPRINT_PATH}/${fp2}`).once("value")).val()?.at;
          if (fingerprintCollisionDecision({ record: scoped, holderKey: c2.holder, holderRecord: null, claimAt, now: now() }) === "orphan") c2 = await takeOverOrphan(fp2, c2);
        }
      }
      return applyFingerprintHold(scoped, { fingerprint: fp2, holder: c2.holder, poolKey, manualApproved: c2.manualApproved, spentBy: c2.spentBy });
    }
    if (decision === "orphan" && !c.spentBy) c = await takeOverOrphan(fingerprint, c);
  }
  return applyFingerprintHold(candidate, { fingerprint, holder: c.holder, poolKey, manualApproved: c.manualApproved, spentBy: c.spentBy });
}

// ─── A TRANSACTION ID SEEN ONCE IS SEEN FOR GOOD (Junid, 25 Oct 2026) ────────
// The fingerprint used to be claimed only by a RECORDED payment. A refusal —
// not immediate, wrong account, dated before the cutoff — claimed nothing, so
// its transaction id stayed free: once the reason no longer applied (the
// Standard Bank immediate heading, #795; a cutoff moved back), a RESENT copy
// of the same payment landed as fresh, spendable money. The R710 Standard
// Bank payment of 25 Oct was exactly that: refused not-immediate, settled by
// Junid by hand, and its id …2085 unclaimed.
//
// So every DKIM-verified notification whose bank transaction id was READ
// claims that id, whatever the decision. The refusal keeps its outcome — it
// is still refused — and now holds the money's one claim, so any later copy
// is held-duplicate (applyFingerprintHold) and the settle refuses it
// (claimHolderCheck). A forgery (refused-auth) has no parse and claims
// nothing: a stranger cannot pre-claim a real customer's transaction id.

/** The fingerprint a NON-recorded record claims, or null when it claims none. */
export function refusalFingerprint(record) {
  if (!record || record.outcome === "recorded" || HELD_OUTCOMES.includes(record.outcome)) return null;
  if (record.auth?.verdict !== "pass") return null;
  return paymentFingerprint({ reader: record.reader, bankRef: record.bankRef, syntheticRef: record.syntheticRef });
}

/**
 * A refusal after its claim: still refused, now naming its fingerprint and,
 * when another record already held that id, which one (a copy of money the
 * pool already knows — shown on the owner's tab, never spendable either way).
 */
export function applyRefusalFingerprint(record, { fingerprint, holder, poolKey }) {
  if (!fingerprint) return record;
  if (holder === poolKey) return { ...record, fingerprint };
  return { ...record, fingerprint, duplicateOf: holder ?? null };
}

// ─── A REFUSAL JUNID SETTLED BY HAND: ITS ID IS SPENT ───────────────────────
// A refusal written BEFORE the change above claimed nothing, and when Junid
// settled it by hand (a manual entry, used at a till) the manual record's
// fingerprint is its own MANUAL-… id — the bank's id stays free, invisible to
// the dedupe. claim-settled-bank-fingerprint.mjs closes that for one payment:
// it claims the BANK's fingerprint as SPENT by the manual record, so a resent
// copy is held at ingest and refused at the settle (duplicate-used). Pure:
// the script reads the two records and writes only the fingerprint node —
// never either pool record.
const sameRef = (a, b) => {
  const n = (x) => String(x ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return !!n(a) && n(a) === n(b);
};

/**
 * `noticeReference` (25 Nov 2026): the reference the bank notice PRINTS, read
 * off the document by a person — for a refusal that stored none (an account
 * refusal kept no reference before 25 Nov 2026). Never overrides one stored.
 * `referenceDiffersOk`: Junid's hand entry was typed with a different
 * spelling ("SHARLEEN" for "sharlene") and he has said it is the same money —
 * allowed only on the same amount, and returned as `referenceDiffers` so the
 * claim and the notice record it.
 * @returns {{ok:true, fingerprint:string, referenceDiffers:null|{notice:string|null, entry:string|null}} | {ok:false, why:string}}
 */
export function settledFingerprintPlan({ refusedKey, refused, spenderKey, spender, noticeReference = null, referenceDiffersOk = false }) {
  if (!refused) return { ok: false, why: `No /eft_pool record at ${refusedKey}.` };
  if (!spender) return { ok: false, why: `No /eft_pool record at ${spenderKey}.` };
  if (refusedKey === spenderKey) return { ok: false, why: "The refused record and the settling record must be two different records." };
  const fingerprint = refusalFingerprint(refused);
  if (!fingerprint) return { ok: false, why: `${refusedKey} is not a DKIM-verified bank refusal carrying a bank transaction id (outcome ${refused.outcome}).` };
  // A manual entry SETTLES the payment the moment Junid floats it, used at a
  // till yet or not: the bank's id must be spent from then, or the bank copy
  // could float beside it (the R400 of 6 Nov 2026 — marked while his entry
  // was still unmatched). Anything else — a reversed or held entry — is not.
  if (spender.outcome !== "recorded" || !["used", "unmatched"].includes(spender.status)) return { ok: false, why: `${spenderKey} is not a floated or used payment (outcome ${spender.outcome}, status ${spender.status ?? "none"}).` };
  // Only Junid's hand entry settles a refusal: a bank record with this id
  // would already hold the claim. (Sonnet architect review.)
  if (spender.reader !== "manual" || !spender.manualEntry) return { ok: false, why: `${spenderKey} is not a manual entry — only Junid's hand entry settles a refused payment.` };
  if (spender.amountCents !== refused.amountCents) return { ok: false, why: `The amounts differ (${refused.amountCents}c refused, ${spender.amountCents}c used) — not the same money.` };
  const noticeRef = refused.reference ?? (noticeReference == null ? null : String(noticeReference));
  if (!sameRef(spender.reference, noticeRef)) {
    if (!referenceDiffersOk) return { ok: false, why: `The references differ ("${clip(noticeRef, 40)}" refused, "${clip(spender.reference, 40)}" used) — not the same money.` };
    if (!String(noticeRef ?? "").trim()) return { ok: false, why: "The refused notice stored no reference — say what it prints (--notice-reference) before linking a differently spelt entry." };
    return { ok: true, fingerprint, referenceDiffers: { notice: clip(noticeRef, 60), entry: clip(spender.reference, 60) || null } };
  }
  return { ok: true, fingerprint };
}

/**
 * THE SAME MONEY'S ABSA IDENTITY WITHOUT ITS NUMBER (25 Nov 2026). Absa leaves
 * "Transaction number:" blank on some copies of a notice; such a copy is keyed
 * by payer + account + day + amount + reference (absaSyntheticRef) — a
 * DIFFERENT fingerprint from the numbered copy's, so spending the bank id
 * alone leaves a blank-numbered resend free to float. This is that identity
 * for a refused Absa notice, from what the notice PRINTS (payer, payment day
 * YYYY-MM-DD, reference) and the record's own amount and account. Pure.
 * @returns {{ok:true, syntheticRef:string, fingerprint:string} | {ok:false, why:string}}
 */
export function settledSyntheticPlan({ refused, payer, paymentDate, reference }) {
  if (refused?.reader !== "absa") return { ok: false, why: "Only an Absa notice has a blank-number identity." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(paymentDate ?? ""))) return { ok: false, why: "The payment date must be YYYY-MM-DD, as the notice prints it." };
  const syntheticRef = absaSyntheticRef({
    payer: clip(redactAccountDigits(String(payer ?? "")), 120), accountMask: refused.destination?.accountMask,
    bankTs: parseBankTimestamp(paymentDate), amountCents: refused.amountCents, reference: refused.reference ?? reference,
  });
  const fingerprint = syntheticRef ? paymentFingerprint({ reader: "absa", syntheticRef }) : null;
  if (!fingerprint) return { ok: false, why: "The payer, account, date and amount do not make an Absa identity." };
  return { ok: true, syntheticRef, fingerprint };
}

/**
 * The refused notice's own mark (6 Nov 2026): `settledByHand` added once to a
 * REFUSED record — never to a recorded or held one, never over an earlier
 * mark, never creating a record that is not there. Every other field is kept.
 */
export function settledByHandStep({ spenderKey, at, referenceDiffers = null }) {
  return (cur) => {
    // null may be only the SDK's empty local cache on the first pass: writing
    // null back is a no-op the server corrects by re-running with the real
    // record (aborting here would end the transaction without ever seeing it).
    if (cur === null || cur === undefined) return null;
    if (typeof cur !== "object") return undefined;
    if (cur.outcome === "recorded" || HELD_OUTCOMES.includes(cur.outcome)) return undefined;
    if (cur.settledByHand) return undefined;
    return { ...cur, settledByHand: { spentBy: spenderKey, at, ...(referenceDiffers ? { referenceDiffers } : {}) } };
  };
}

// ─── …AND ONE REFUSED FOR WANT OF A READER ───────────────────────────────────
// A "No payment-notification reader exists" refusal (refused-parse, reader
// null) stored no bank id, and its raw text has the id's digits struck out
// (redactAccountDigits) — so settledFingerprintPlan has nothing to claim. The
// Nedbank R350 of 27 Oct 2026 was exactly that: four copies refused before
// the reader existed, settled by Junid by hand. Once the reader ships, the
// SAME message's document, fetched again from the mailbox and read by it,
// supplies the id. This is the refusal as the reader now sees it — accepted
// only when the stored raw text begins with that very document (so a
// different message's PDF cannot stand in for it) and the record passed
// DKIM. The result goes to settledFingerprintPlan unchanged. Pure.
//
// The raw-text prefix is a CONSISTENCY check, not identity: redaction strikes
// digit runs, so two ids differing only inside a struck run read the same.
// Identity is the Message-ID (the script's exact search) PLUS, here, the
// fetched message's own arrival time and sender, which must match the record.
// (Sonnet architect review.)
export const REREAD_ARRIVAL_TOLERANCE_MS = 5 * 60 * 1000;
/** @returns {{ok:true, refused:object} | {ok:false, why:string}} */
export function rereadRefusal({ record, readerId, parse, docText, fetched }) {
  if (!record) return { ok: false, why: "No refused record." };
  // Also a refusal by a reader that EXISTED but could not read this layout
  // (7 Nov 2026: FNB's PayShap notice, refused-parse with reader "fnb" and
  // no bank id) — re-read by THAT SAME reader, now fixed. A refusal that did
  // store a bank id goes to claim-settled-bank-fingerprint.mjs instead.
  const readerFailed = record.outcome === "refused-parse" && record.reader
    && record.reader === readerId && !record.bankRef && !Number.isInteger(record.amountCents);
  if (record.outcome !== "refused-parse" || (record.reader && !readerFailed)) {
    return { ok: false, why: `Not a missing-reader or failed-read refusal (outcome ${record.outcome}, reader ${record.reader ?? "none"}) — use claim-settled-bank-fingerprint.mjs.` };
  }
  if (record.auth?.verdict !== "pass") return { ok: false, why: "The record did not pass DKIM — a forgery's document never claims a bank id." };
  const sameFrom = clip(fetched?.from, 200) === clip(record.from, 200);
  const arrival = Number.isInteger(fetched?.receivedAt) && Number.isInteger(record.receivedAt)
    && Math.abs(fetched.receivedAt - record.receivedAt) <= REREAD_ARRIVAL_TOLERANCE_MS;
  if (!sameFrom || !arrival) return { ok: false, why: "The message fetched from the mailbox does not match the record's sender and arrival time — not the refused message." };
  if (!readerId || !parse?.ok) return { ok: false, why: `The message's document does not read as a payment (${clip(parse?.reason, 120) || "no reader claimed it"}).` };
  const head = redactAccountDigits(String(docText ?? "").trim()).slice(0, 1000);
  if (head.length < 40 || !String(record.rawText ?? "").startsWith(head)) {
    return { ok: false, why: "The document fetched from the mailbox is not the one this record refused (its stored raw text does not begin with it)." };
  }
  return { ok: true, refused: { ...record, reader: readerId, bankRef: parse.bankRef ?? null, amountCents: parse.amountCents, reference: parse.reference ?? null } };
}

/** RTDB step: the bank id is spent by `spenderKey`. An existing spender is never overwritten. */
export function settledClaimStep({ spenderKey, refusedKey, at, referenceDiffers = null }) {
  return (existing) => {
    const mark = { spentBy: spenderKey, settledByHandFor: refusedKey, settledClaimAt: at, ...(referenceDiffers ? { referenceDiffers } : {}) };
    if (existing === null || existing === undefined) return { poolKey: spenderKey, at, ...mark };
    if (typeof existing !== "object" || typeof existing.spentBy === "string") return undefined;
    return { ...existing, ...mark };
  };
}

/**
 * The one-off sweep over refusals written before refusals claimed their id
 * (claim-refusal-fingerprints.mjs): what one record needs. Pure.
 * @returns {null | {fingerprint:string}}  null: nothing to claim
 */
export function sweepRefusalClaim(record) {
  const fingerprint = refusalFingerprint(record);
  return fingerprint ? { fingerprint } : null;
}

// ─── SEVERAL PAYMENTS ON ONE MESSAGE ─────────────────────────────────────────
// Standard Bank batches payments: one email, several PaymentConfirmation PDFs,
// each PDF one payment. The earlier shape recorded a message as AT MOST one
// payment and refused when its documents disagreed — correct for a duplicate
// attach, silently-visible-but-wrong for a batch: every payment after the
// first became a refusal a person had to untangle. These two functions are the
// pure heart of the fix: group a message's parsed documents into DISTINCT
// payments (identical parses are one payment printed twice — a reprint, or the
// same figures in body and PDF; different parses are different payments), and
// give every payment its own deterministic pool key so each lands as its own
// /eft_pool record and a replay lands on the same records.

/** What makes two parsed payments THE SAME payment. The bank's own transaction
 *  id carries most of the weight; amount, reference and destination close the
 *  door on a bank that ever reuses one. */
export function paymentIdentity(parse) {
  return [parse.amountCents, parse.bankRef ?? "", parse.reference ?? "", parse.accountMask ?? ""].join("|");
}

/**
 * @param parsedDocs  [{d: {text}, r: {id}, p: parse}] — every document a bank
 *   reader claimed, with that reader's parse of it (ok or not).
 * @returns [{readerId, parse, rawText, copies}] — one entry per DISTINCT
 *   payment (ok parses deduped by paymentIdentity) plus one per unparseable
 *   document (deduped by text, so the same broken attachment twice is one
 *   refusal). Order is stable: first appearance wins.
 */
export function groupEftPayments(parsedDocs) {
  const groups = [];
  const byKey = new Map();
  for (const { d, r, p } of parsedDocs ?? []) {
    const key = p?.ok ? `ok:${paymentIdentity(p)}` : `bad:${createHash("sha256").update(String(d?.text ?? "")).digest("hex")}`;
    const existing = byKey.get(key);
    if (existing) { existing.copies++; continue; }
    const group = { readerId: r?.id ?? null, parse: p, rawText: String(d?.text ?? ""), copies: 1 };
    byKey.set(key, group);
    groups.push(group);
  }
  return groups;
}

/**
 * The pool node for one payment: 40 hex chars like every pool key (the POS
 * callable refuses any other shape).
 *
 * AN OK PARSE IS KEYED BY ITS CONTENT IDENTITY, ALWAYS — never by how many
 * groups the message happened to yield THIS run. A count-dependent key was
 * unstable across a crash-retry: a batched message read as two payments, one
 * written, then retried on a tick where the other PDF transiently failed
 * extraction, would re-derive groupCount 1 and write the SAME bank payment a
 * second time under the message key — two independently settleable records
 * for one deposit. Content identity is what a replay reproduces regardless of
 * its siblings' luck. (Adversarial review, this PR. Records written before
 * batching sit under message keys, are ledger-done, and can never re-enter
 * processing — nothing replays into them.)
 *
 * REFUSALS keep the message key when they are the message's only group: a
 * refusal is about the MESSAGE ("no reader for this"), its text can carry
 * transient placeholders, and a duplicated refusal row would be noise where a
 * duplicated payment is money.
 */
export function eftPaymentKey(baseKey, group, groupCount) {
  if (group.parse?.ok) {
    return createHash("sha256").update(`${baseKey}|doc|ok:${paymentIdentity(group.parse)}`).digest("hex").slice(0, 40);
  }
  if (groupCount === 1) return baseKey;
  return createHash("sha256").update(`${baseKey}|doc|bad:${group.rawText}`).digest("hex").slice(0, 40);
}

// ─── RE-RUNNING A REFUSED NOTIFICATION, AFTER THE REASON IS FIXED ───────────
// A refusal is final by design: the claim is done, the message is read, and
// "try again in five minutes" is the wrong answer to a message the reader has
// judged. When the reason was a MISSING READER (the Absa notification of
// 2026-09-01 refused with "No payment-notification reader exists for
// absa.co.za yet"; the reader shipped the same day in #540) the fix lands and
// the message still has to be re-run by hand — retry-eft-message.mjs is that
// hand, and this is the whole of its judgement, pure so it is testable:
//
//   · a RECORDED payment is never re-run — it is evidence, and re-running it
//     can only produce a duplicate refusal or a second payment;
//   · the record's key must be the MESSAGE key (the claim row lives there).
//     A batched message's per-payment keys differ from the message key and a
//     refusal among them cannot be re-run by this path — say so;
//   · the refused record is NOT deleted (a feed that quietly deletes its own
//     failures cannot be audited) — it is MOVED to `<key>-retried-<ms>` with a
//     retriedAt stamp so the original key is free for the re-run's own
//     create-only write, and the owner's tab keeps showing both.
export function eftRetryPlan({ poolKey, record, seenRow, at }) {
  if (!/^[0-9a-f]{40}$/.test(String(poolKey ?? ""))) {
    return { ok: false, why: "That is not a pool key (40 hex characters — the record's node name on the EFT payments tab)." };
  }
  if (!record || typeof record !== "object") {
    return { ok: false, why: `No /eft_pool record exists at ${poolKey}.` };
  }
  if (record.outcome === "recorded") {
    return { ok: false, why: `That record is a RECORDED payment (${record.status}). A recorded payment is evidence and is never re-run.` };
  }
  if (HELD_OUTCOMES.includes(record.outcome)) {
    return { ok: false, why: `That payment is HELD (${record.outcome}). A hold is never re-run: a resent copy stays held for ever; a payment with no bank transaction id, or an Absa possible duplicate, is released by the owner from the EFT payments tab after checking the statement.` };
  }
  if (record.outcome === "unknown-bank") {
    return { ok: false, why: "That is an unknown-bank sighting, not a refusal: the message was never claimed or marked read, so there is nothing to undo. Add the bank's domain to EFT_ALLOWED_DOMAINS and a reader, and the next tick reads it." };
  }
  if (record.settledByHand) {
    return { ok: false, why: `That notification was settled BY HAND (manual entry ${record.settledByHand.spentBy ?? "?"}). Re-running it could only float the same money twice; it is never re-run.` };
  }
  if (!seenRow) {
    return { ok: false, why: `No claim row exists at card_batch_intake_seen/${poolKey}. Either the message was batched (its payments carry per-payment keys and the claim sits under the message key — find the message key on the sibling records) or the claim was already cleared. Nothing to undo here.` };
  }
  if (!record.messageId) {
    return { ok: false, why: "The record carries no Message-ID, so the message cannot be found in the mailbox to mark unread." };
  }
  if (!Number.isInteger(at)) return { ok: false, why: "No timestamp for the archive key." };
  return {
    ok: true,
    messageId: record.messageId,
    archiveKey: `${poolKey}-retried-${at}`,
    archived: { ...record, retriedAt: at, retriedBy: "retry-eft-message.mjs", retriedFrom: poolKey },
    seenPath: `card_batch_intake_seen/${poolKey}`,
  };
}

// ─── EVICTIONS THE POLLER MUST HONOUR ────────────────────────────────────────
// The poller's local processed cache (logs/card-recon-processed.json) is a
// read-modify-write of one file, and a tick can hold its in-memory copy for
// minutes. A retry script that deletes keys from the file while a tick is in
// flight is silently undone when that tick saves its stale copy — the exact
// "poller skips the message for ever" this eviction exists to end. So the
// retry scripts ALSO append the keys to an eviction list
// (logs/card-recon-evict.json, key → ms), and the poller applies that list to
// its in-memory cache at load AND again at every save. Entries age out with
// the cache's own window. PURE; tested in eftCore.test.mjs.
// An eviction only beats a cache entry OLDER than itself: once the poller has
// re-read the ledger and re-cached the message (a newer timestamp), the
// eviction has done its work and must not keep deleting the fresh entry at
// every save for the rest of its window.
export function applyEvictions(entries, evictions, nowMs, maxAgeMs) {
  let removed = 0;
  for (const [key, at] of Object.entries(evictions ?? {})) {
    if (!Number.isFinite(at) || nowMs - at > maxAgeMs) continue;
    if (!(key in (entries ?? {}))) continue;
    const cachedAt = entries[key];
    if (Number.isFinite(cachedAt) && cachedAt >= at) continue; // re-cached at or after the eviction — keep it
    delete entries[key]; removed++;
  }
  return removed;
}

/** The eviction list with new keys merged in and stale ones dropped. */
export function mergeEvictions(existing, keys, nowMs, maxAgeMs) {
  const out = {};
  for (const [key, at] of Object.entries(existing ?? {})) {
    if (Number.isFinite(at) && nowMs - at <= maxAgeMs) out[key] = at;
  }
  for (const key of keys ?? []) out[key] = nowMs;
  return out;
}
