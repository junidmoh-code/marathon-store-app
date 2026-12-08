// ─── S31-EFTFLOAT — block bank proofs whose sale was floated by hand (8 Dec 2026) ─
// The Mac mini was off from 12:36 to 21:29 SAST on Tue 8 Dec 2026. Junid and
// Jafer floated EFT sales by hand (eftPoolManualEntry) while the confirmer was
// down. When the poller caught up, most of the customers' bank proofs were
// HELD as manual twins (same reference + amount as a hand entry). A proof
// whose hand entry had a typo in the reference was not caught: it went into
// the pool UNUSED, so it was spendable a second time.
//
// This marks each such proof USED through the owner's existing mark-as-used
// path: the same transaction (poolTransactionStep + markUsedOutsidePosDecision)
// and the same create-only fingerprint claim that eftPoolSettle's markUsed
// branch makes. No new status. Nothing is deleted. The reason names the sale.
//
// Server time: the mark's moment is the database server's clock
// (.info/serverTimeOffset), never this machine's.
//
// Dry run by default. `--apply` writes.
//   GOOGLE_APPLICATION_CREDENTIALS=… node scripts/cardrecon/block-floated-proofs-20261208.cjs [--apply]
"use strict";
const admin = require("../../functions/node_modules/firebase-admin");
const { poolTransactionStep, markUsedOutsidePosDecision } = require("../../functions/lib/eft-settle.cjs");
const { EFT_FINGERPRINT_PATH, fingerprintClaimStep, paymentFingerprint } = require("../../functions/lib/eft-fingerprint.cjs");

const DB_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const ACTOR = { uid: "s31-eftfloat", name: "S31-EFTFLOAT for Junid" };

// One row per proof. Matched by exact amount, same day, forgiving reference.
const BLOCKS = [
  {
    poolKey: "16bd660ad24979afa114dde52d0c40deaafc3f8b", // Capitec R680 "Z MNISI", received 15:47
    expectCents: 68000,
    reason: "Manually floated while Mac mini was down 8 Dec — sale -P8KvIdr2sxHwfQ1UFVc (S-58153, PE till-1, R680). Hand entry ae8d5b58 typed \"Z MINISI\".",
  },
  {
    // FNB R2250 "STORE" from DECIOUSK (PTY) LTD, received 16:27–16:37. Junid
    // floated R4600 "STORE" at PE till-2 at 17:13 (sale -P8LDWqeIiEwVc1ozNNO,
    // S-60495). Same reference, different amount: possibly part of that sale.
    // Blocked, not left spendable; Junid reverses it if it is unrelated.
    poolKey: "86fcbf0f44e7fdbe76017ba6db8a9c8578c5647c",
    expectCents: 225000,
    reason: "ambiguous — Junid to review. Same reference STORE as R4600 hand float 8 Dec (Mac mini down) — sale -P8LDWqeIiEwVc1ozNNO (S-60495, PE till-2); amount differs. Reverse if unrelated.",
  },
];

async function serverNowMs(db) {
  const off = (await db.ref(".info/serverTimeOffset").once("value")).val() || 0;
  return Date.now() + off;
}

(async () => {
  const apply = process.argv.includes("--apply");
  admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: DB_URL });
  const db = admin.database();
  for (const b of BLOCKS) {
    const ref = db.ref(`eft_pool/${b.poolKey}`);
    const before = (await ref.once("value")).val();
    if (!before) { console.log(`✗ ${b.poolKey}: not in the pool`); continue; }
    if (before.amountCents !== b.expectCents) { console.log(`✗ ${b.poolKey}: amount ${before.amountCents} ≠ ${b.expectCents} — left alone`); continue; }
    if (before.status === "used") { console.log(`· ${b.poolKey}: already used — nothing to do`); continue; }
    console.log(`${apply ? "→" : "(dry)"} ${b.poolKey} ${before.status} R${before.amountCents / 100} "${before.reference}" — ${b.reason}`);
    if (!apply) continue;
    const at = await serverNowMs(db);
    let decision = null;
    await ref.transaction(poolTransactionStep(
      (current) => markUsedOutsidePosDecision(current, { at, actorUid: ACTOR.uid, actorName: ACTOR.name, reason: b.reason }),
      (d) => { decision = d; },
    ));
    if (!decision?.ok) { console.log(`✗ ${b.poolKey}: refused — ${decision?.code} ${decision?.message}`); continue; }
    const marked = (await ref.once("value")).val();
    const fp = paymentFingerprint(marked ?? {});
    if (fp) await db.ref(`${EFT_FINGERPRINT_PATH}/${fp}`).transaction(fingerprintClaimStep(b.poolKey, at));
    const holder = fp ? (await db.ref(`${EFT_FINGERPRINT_PATH}/${fp}`).once("value")).val() : null;
    console.log(`✓ ${b.poolKey}: now ${marked.status} · fingerprint ${fp || "—"} held by ${JSON.stringify(holder)}`);
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
