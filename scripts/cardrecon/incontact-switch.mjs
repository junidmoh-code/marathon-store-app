#!/usr/bin/env node
// ─── FNB inContact CUTOVER (Junid, 14 Dec 2026) — run ONCE, at the switch ────
// After shadow mode has matched cleanly, and with EFT_INCONTACT_MODE=live set:
//
//   1. Every UNUSED payment that a customer's proof of payment made spendable
//      on a covered account is checked against FNB inContact credits:
//        match    → stays spendable; stamped bankConfirmed, AND the credit's
//                   own identity is claimed for it in the fingerprint store,
//                   so if that alert is ever read again it is held — never a
//                   second payment;
//        no match → FROZEN: status "frozen" (not spendable), every other field
//                   kept, listed for Junid. Never deleted, never refunded. A
//                   later inContact credit for that money becomes the payment.
//   2. A shadow-mode credit that matched no payment (paid, no proof sent) is
//      RECORDED LIVE here from its shadow row, exactly as the poller would —
//      the poller marked its message done in shadow and will not re-read it.
//
// Credits: --credits <file.json> ([{id, amountCents, reference, bankTs,
// accountDigits, channel}], exported from the owner's mailbox) plus the
// poller's logs/incontact-shadow.jsonl. Copies of one credit from both sources
// are ONE credit (creditIdentity).
//
// Dry run by default: prints the plan, writes nothing. --apply writes a
// rollback file FIRST, then writes, checking every write committed.
//
//   node scripts/cardrecon/incontact-switch.mjs --credits c.json --out-dir <dir> --accounts <digits> [--apply]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const ic = require("./lib/eft-incontact.cjs");
const { paymentFingerprint, EFT_FINGERPRINT_PATH } = require("./lib/eft-fingerprint.cjs");

const DATABASE_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const POOL = "eft_pool";
const DAYS = 30;     // proofs approved in the last 30 days, by "at"
const CAP = 8000;    // bounded, never the whole node; saturating it stops the run

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };

/** One credit per identity, first source wins. Pure. */
export function dedupeCredits(credits) {
  const seen = new Map();
  for (const c of credits) {
    const id = ic.creditIdentity(c);
    if (!id) continue;
    if (!seen.has(id)) seen.set(id, { ...c, identity: id });
    else if (c.shadowRow && !seen.get(id).shadowRow) seen.set(id, { ...seen.get(id), shadowRow: c.shadowRow });
  }
  return [...seen.values()];
}

/** The synthetic identity of a credit, as the poller would build it. */
export function creditSynthetic(c) {
  return ic.inContactSyntheticRef({ ok: true, amountCents: c.amountCents, bankTs: c.bankTs, accountDigits: c.accountDigits, channel: c.channel, reference: c.reference });
}

/** The cutover decision. Pure; tested. */
export function switchPlan(poolEntries, credits, coveredAccounts) {
  const candidates = poolEntries
    .filter(([, r]) => r && r.outcome === "recorded" && r.status === "unmatched"
      && r.reader !== ic.INCONTACT_READER && r.reader !== "manual" && !r.manualEntry
      && !r.bankConfirmed && ic.recordAccountCovered(r, coveredAccounts))
    .sort(([ka, a], [kb, b]) => ((a.bankTs ?? a.at) - (b.bankTs ?? b.at)) || (ka < kb ? -1 : 1));
  const used = new Set();
  const plan = [];
  for (const [key, r] of candidates) {
    const hit = credits.find((c) => !used.has(c.identity) && ic.sameMoney(c, r));
    if (hit) { used.add(hit.identity); plan.push({ key, action: "confirm", credit: hit, record: r }); }
    else plan.push({ key, action: "freeze", record: r });
  }
  // A shadow credit no payment took (and no used / already-confirmed payment
  // in the pool is this money) is recorded live.
  const alreadyPaid = (c) => poolEntries.some(([, r]) => r && r.reader !== ic.INCONTACT_READER && r.outcome === "recorded"
    && (r.status === "used" || r.bankConfirmed) && ic.recordAccountCovered(r, coveredAccounts) && ic.sameMoney(c, r));
  const record = credits.filter((c) => c.shadowRow && !used.has(c.identity) && !alreadyPaid(c));
  // Listed, never silent: a shadow credit that looks already paid may still be a genuine second payment.
  const skipped = credits.filter((c) => c.shadowRow && !used.has(c.identity) && alreadyPaid(c));
  return { plan, record, skipped };
}

const sast = (ms) => `${new Date(ms + 7200e3).toISOString().slice(0, 16).replace("T", " ")} SAST`;

const main = async () => {
  const apply = process.argv.includes("--apply");
  const outDir = arg("--out-dir");
  const creditsFile = arg("--credits");
  const covered = ic.parseCoveredAccounts(arg("--accounts") || process.env.EFT_INCONTACT_ACCOUNTS);
  if (!outDir || !creditsFile || !covered.length) {
    console.error("usage: --credits <file.json> --out-dir <dir> --accounts <six+ digits> [--apply]");
    process.exit(2);
  }
  const raw = JSON.parse(readFileSync(creditsFile, "utf8"));
  const shadowFile = new URL("../../logs/incontact-shadow.jsonl", import.meta.url);
  if (existsSync(shadowFile)) {
    for (const line of readFileSync(shadowFile, "utf8").split("\n").filter(Boolean)) {
      const r = JSON.parse(line);
      if (r.kind && r.kind !== "credit") continue; // a review-worthy credit is not recorded by a script
      raw.push({ id: `shadow:${r.key}`, amountCents: r.amountCents, reference: r.reference, bankTs: r.bankTs, accountDigits: r.accountDigits ?? r.accountTail, channel: r.channel, shadowRow: r });
    }
  }
  const credits = dedupeCredits(raw.filter((c) => ic.alertAccountCovered(c.accountDigits, covered)));

  const admin = require("firebase-admin");
  admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: DATABASE_URL });
  const db = admin.database();
  const snap = await db.ref(POOL).orderByChild("at").startAt(Date.now() - DAYS * 86400000).limitToLast(CAP).once("value");
  const entries = Object.entries(snap.val() || {});
  if (entries.length >= CAP) { console.error(`STOP: ${entries.length} records in ${DAYS} days reached the cap — raise CAP before running`); process.exit(1); }
  const { plan, record, skipped } = switchPlan(entries, credits, covered);

  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const lines = [
    ...plan.map((p) => `${p.action.toUpperCase().padEnd(8)} ${p.key}  R${(p.record.amountCents / 100).toFixed(2)}  ref "${p.record.reference ?? ""}"  ${p.record.reader}  bank ${sast(p.record.bankTs ?? p.record.at)}${p.credit ? `  credit ${p.credit.id}` : ""}`),
    ...record.map((c) => `RECORD   ${c.shadowRow.key}  R${(c.amountCents / 100).toFixed(2)}  ref "${c.reference}"  inContact ${sast(c.bankTs)} (shadow credit, no payment in the pool)`),
    ...skipped.map((c) => `SKIPPED  ${c.shadowRow.key}  R${(c.amountCents / 100).toFixed(2)}  ref "${c.reference}"  inContact ${sast(c.bankTs)} (looks already paid by a used payment — Junid to check it is not a second payment)`),
  ];
  console.log(`${entries.length} pool records in ${DAYS} days; ${plan.length} unused PoP payment(s) on covered accounts; ${record.length} shadow credit(s) to record`);
  console.log(lines.join("\n") || "(nothing to do)");
  writeFileSync(join(outDir, `incontact-switch-plan-${stamp}.txt`), `${lines.join("\n")}\n`);
  if (!apply) { console.log("dry run — nothing written"); process.exit(0); }

  const rollbackFile = join(outDir, `incontact-switch-rollback-${stamp}.json`);
  writeFileSync(rollbackFile, JSON.stringify({
    pool: plan.map((p) => ({ key: p.key, before: p.record })),
    created: record.map((c) => ({ key: c.shadowRow.key, before: null })),
    fingerprints: [...plan.filter((p) => p.action === "confirm").map((p) => p.credit), ...record]
      .map((c) => paymentFingerprint({ reader: ic.INCONTACT_READER, syntheticRef: creditSynthetic(c) })).filter(Boolean),
  }, null, 1));
  console.log(`rollback written: ${rollbackFile}`);

  const at = Date.now();
  let failures = 0;
  const report = (what, key, res) => {
    if (res?.committed) console.log(`  ${what} ${key}: done`);
    else { failures += 1; console.log(`  ${what} ${key}: NOT written (changed since the plan — check it by hand)`); }
  };
  for (const p of plan) {
    // A null first call is the SDK's cache guess: answer with the snapshot the
    // plan read, so the server's compare-and-swap retries with the real value.
    const res = await db.ref(`${POOL}/${p.key}`).transaction((cur) => {
      const v = cur ?? p.record;
      if (v.outcome !== "recorded" || v.status !== "unmatched" || v.bankConfirmed) return undefined; // spent or changed since: leave it
      if (p.action === "confirm") return { ...v, bankConfirmed: `incontact:${p.credit.id}`, bankConfirmedAt: at };
      return { ...v, status: "frozen", frozen: { at, by: "S77-INCONTACT cutover", reason: "Proof of payment only, and no FNB inContact credit for this money — not spendable until the bank confirms it. Listed for Junid." } };
    });
    report(p.action, p.key, res);
    if (p.action === "confirm" && res?.committed) {
      const fp = paymentFingerprint({ reader: ic.INCONTACT_READER, syntheticRef: creditSynthetic(p.credit) });
      if (fp) {
        const c = await db.ref(`${EFT_FINGERPRINT_PATH}/${fp}`).transaction((cur) => (cur == null ? { poolKey: p.key, at, incontactCutover: true } : undefined));
        console.log(`    credit identity ${c?.committed ? "claimed for" : "ALREADY claimed — not changed —"} ${p.key}`);
      }
    }
  }
  for (const c of record) {
    const r = c.shadowRow;
    const syntheticRef = creditSynthetic(c);
    const fp = paymentFingerprint({ reader: ic.INCONTACT_READER, syntheticRef });
    const claim = await db.ref(`${EFT_FINGERPRINT_PATH}/${fp}`).transaction((cur) => (cur == null ? { poolKey: r.key, at } : undefined));
    const holder = claim?.snapshot?.val()?.poolKey;
    if (holder !== r.key) { failures += 1; console.log(`  record ${r.key}: NOT written — this credit is already held by ${holder}`); continue; }
    const base = {
      at, receivedAt: r.receivedAt ?? null, messageId: r.messageId ?? null, from: r.from ?? null, subject: r.subject ?? null,
      auth: { verdict: "pass", fromDomain: "fnb.co.za", dkimDomain: r.dkimDomain ?? "fnb.co.za", detail: "DKIM verified by the poller in shadow mode" },
      rawText: null, recordedAtCutover: true,
    };
    const rec = ic.inContactRecord({ base, parsed: { amountCents: c.amountCents, reference: c.reference, bankTs: c.bankTs, channel: c.channel, accountTail: String(c.accountDigits).slice(-4) }, syntheticRef });
    const res = await db.ref(`${POOL}/${r.key}`).transaction((cur) => (cur == null ? rec : undefined));
    report("record", r.key, res);
  }
  console.log(failures ? `${failures} write(s) did not go through — see above` : "all writes committed");
  process.exit(failures ? 1 : 0);
};

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
