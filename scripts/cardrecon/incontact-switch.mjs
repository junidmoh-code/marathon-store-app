#!/usr/bin/env node
// ─── FNB inContact CUTOVER (Junid, 14 Dec 2026) — run ONCE, at the switch ────
// After shadow mode has matched cleanly, and with EFT_INCONTACT_MODE=live set:
//
//   1. Every UNUSED payment in the pool that a customer's proof of payment made
//      spendable on a covered account is checked against FNB inContact credits:
//        match    → stays spendable; stamped bankConfirmed (field only)
//        no match → FROZEN: status "frozen" (no longer spendable), every other
//                   field kept, listed for Junid. Never deleted, never refunded.
//   2. A shadow-mode credit that matched no payment is listed (it is money the
//      bank says landed with no payment in the pool) — re-read it with
//      retry-eft-message.mjs after the switch so it is recorded live.
//
// Credits come from --credits <file.json>: [{amountCents, reference, bankTs,
// accountDigits, id}] — the inContact credits exported from the owner's
// mailbox — plus the poller's own logs/incontact-shadow.jsonl.
//
// Dry run by default: prints the plan, writes nothing. --apply writes a
// rollback file FIRST (every record about to change, as it was), then writes.
//
//   node scripts/cardrecon/incontact-switch.mjs --credits credits.json --out-dir <dir> [--apply]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const ic = require("./lib/eft-incontact.cjs");

const DATABASE_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const POOL = "eft_pool";
const SCAN = 3000; // newest records by "at" — bounded, never the whole node

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };

/** The cutover decision for each candidate. Pure; exported for the test. */
export function switchPlan(poolEntries, credits, coveredAccounts) {
  const candidates = poolEntries
    .filter(([, r]) => r && r.outcome === "recorded" && r.status === "unmatched"
      && r.reader !== ic.INCONTACT_READER && r.reader !== "manual" && !r.manualEntry
      && !r.bankConfirmed && ic.recordAccountCovered(r, coveredAccounts))
    .sort(([, a], [, b]) => (a.bankTs ?? a.at) - (b.bankTs ?? b.at));
  const usedCredits = new Set();
  const plan = [];
  for (const [key, r] of candidates) {
    const hit = credits.find((c) => !usedCredits.has(c.id) && ic.sameMoney(c, r));
    if (hit) { usedCredits.add(hit.id); plan.push({ key, action: "confirm", credit: hit.id, record: r }); }
    else plan.push({ key, action: "freeze", record: r });
  }
  return plan;
}

const main = async () => {
  const apply = process.argv.includes("--apply");
  const outDir = arg("--out-dir");
  const creditsFile = arg("--credits");
  const covered = ic.parseCoveredAccounts(arg("--accounts") || process.env.EFT_INCONTACT_ACCOUNTS);
  if (!outDir || !creditsFile || !covered.length) {
    console.error("usage: --credits <file.json> --out-dir <dir> --accounts <digits> [--apply]");
    process.exit(2);
  }
  const credits = JSON.parse(readFileSync(creditsFile, "utf8"))
    .filter((c) => ic.alertAccountCovered(c.accountDigits, covered));
  const shadowFile = new URL("../../logs/incontact-shadow.jsonl", import.meta.url);
  if (existsSync(shadowFile)) {
    for (const line of readFileSync(shadowFile, "utf8").split("\n").filter(Boolean)) {
      const r = JSON.parse(line);
      credits.push({ id: `shadow:${r.key}`, amountCents: r.amountCents, reference: r.reference, bankTs: r.bankTs, accountDigits: r.accountTail, shadowMatch: r.matchedPoolKey });
    }
  }
  const admin = require("firebase-admin");
  admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: DATABASE_URL });
  const db = admin.database();
  const snap = await db.ref(POOL).orderByChild("at").limitToLast(SCAN).once("value");
  const entries = Object.entries(snap.val() || {});
  const plan = switchPlan(entries, credits, covered);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const lines = plan.map((p) => `${p.action.toUpperCase().padEnd(8)} ${p.key}  R${(p.record.amountCents / 100).toFixed(2)}  ref "${p.record.reference ?? ""}"  ${p.record.reader}  bank ${new Date((p.record.bankTs ?? p.record.at) + 7200e3).toISOString().slice(0, 16)} SAST${p.credit ? `  credit ${p.credit}` : ""}`);
  const unmatchedShadow = credits.filter((c) => String(c.id).startsWith("shadow:") && !c.shadowMatch && !plan.some((p) => p.credit === c.id));
  console.log(`scanned ${entries.length} newest pool records; ${plan.length} unused PoP payment(s) on covered accounts`);
  console.log(lines.join("\n") || "(none)");
  if (unmatchedShadow.length) console.log(`shadow credits with no payment in the pool (re-read after the switch):\n${unmatchedShadow.map((c) => `  ${c.id} R${(c.amountCents / 100).toFixed(2)} ${c.reference}`).join("\n")}`);
  writeFileSync(join(outDir, `incontact-switch-plan-${stamp}.txt`), `${lines.join("\n")}\n`);
  if (!apply) { console.log("dry run — nothing written"); process.exit(0); }

  const rollback = plan.map((p) => ({ key: p.key, before: p.record }));
  const rollbackFile = join(outDir, `incontact-switch-rollback-${stamp}.json`);
  writeFileSync(rollbackFile, JSON.stringify(rollback, null, 1));
  console.log(`rollback written: ${rollbackFile}`);
  const at = Date.now();
  for (const p of plan) {
    await db.ref(`${POOL}/${p.key}`).transaction((cur) => {
      if (!cur || cur.outcome !== "recorded" || cur.status !== "unmatched" || cur.bankConfirmed) return undefined; // spent or changed since: leave it
      if (p.action === "confirm") return { ...cur, bankConfirmed: `incontact:${p.credit}`, bankConfirmedAt: at };
      return { ...cur, status: "frozen", frozen: { at, by: "S77-INCONTACT cutover", reason: "Proof of payment only, and no FNB inContact credit for this money — not spendable until the bank confirms it. Listed for Junid." } };
    });
    console.log(`  ${p.action} ${p.key}`);
  }
  process.exit(0);
};

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
