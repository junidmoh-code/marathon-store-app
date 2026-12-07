#!/usr/bin/env node
// ─── THE ONE CATCH-UP EMAIL (Junid, 7 Dec 2026 09:56) ────────────────────────
// "Send Junid ONE catch-up email (to gunidmoh@gmail.com only) listing every EFT
// approved or rejected since 26 Nov that he missed." The verdict emails were off
// from 26 Nov 2026 14:44 (the quiet rule, #1016) until they were turned back on.
//
//   node scripts/cardrecon/verdict-catchup.mjs --since 2026-11-26T14:42:00+02:00            list only
//   node scripts/cardrecon/verdict-catchup.mjs --since 2026-11-26T14:42:00+02:00 --send     send the one email
//
// Every payment the confirmer wrote from --since to now with no "mailed" mark is
// listed; after the email is sent, each listed payment gets a mark
// ({ catchup: true }), so the poller's ledger never emails it again one by one.
// Sent only as the card-recon mailbox, only to Junid. Changes no decision.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nodemailer from "nodemailer";
import { parseEnvText } from "./intakeCore.mjs";
import { VERDICT_MAIL_PATH, EFT_VERDICT_TO, EFT_VERDICT_FROM_NAME, verdictSenderOk, confirmerRecord, catchupMail, eftVerdict } from "./verdictMailCore.mjs";
import { createRequire } from "node:module";
// firebase-admin is borrowed from functions/, as the poller does (email-poller.mjs).
const admin = createRequire(new URL("../../functions/package.json", import.meta.url))("firebase-admin");

const DATABASE_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const argv = process.argv.slice(2);
const val = (k) => (argv.indexOf(`--${k}`) >= 0 ? argv[argv.indexOf(`--${k}`) + 1] : null);
const send = argv.includes("--send");
const since = Date.parse(val("since") || "");
if (!Number.isFinite(since)) {
  console.error("usage: --since <ISO time> [--send]");
  process.exit(2);
}

admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: DATABASE_URL });
const db = admin.database();
try {
  const until = Date.now();
  const pool = (await db.ref("eft_pool").orderByChild("at").startAt(since).once("value")).val() || {};
  // Anything still in the poller's outbox is about to be emailed on its own: not listed (review of #1135).
  let pending = new Set();
  try { pending = new Set(JSON.parse(readFileSync(path.join(val("logs") || path.join(REPO, "logs"), "eft-verdict-outbox.json"), "utf8")).map((x) => x.poolKey)); } catch { /* none */ }
  const rows = [];
  for (const [key, rec] of Object.entries(pool)) {
    if (!confirmerRecord(rec) || Number(rec.at) > until || pending.has(key)) continue;
    const mark = (await db.ref(`${VERDICT_MAIL_PATH}/${key}`).once("value")).val();
    if (!mark) rows.push([key, rec]);
  }
  const mail = catchupMail(rows, { since, until });
  const approved = rows.filter(([, r]) => eftVerdict(r) === "APPROVED").length;
  console.log(`${rows.length} missed verdict(s) since ${new Date(since).toISOString()}: ${approved} APPROVED, ${rows.length - approved} REJECTED`);
  console.log(`subject: ${mail.subject}`);
  if (!send) {
    console.log("(list only: add --send to email Junid)");
  } else if (!rows.length) {
    console.log("nothing missed: no email sent");
  } else {
    const env = parseEnvText(readFileSync(val("env") || path.join(REPO, ".env"), "utf8")); // --env <file>: another checkout's .env
    const user = String(env.CARD_RECON_IMAP_USER || "").trim();
    if (!verdictSenderOk(user)) throw new Error(`the mailbox is ${user || "(none)"}, not the card-recon one: not sent`);
    const port = Number(env.CARD_RECON_SMTP_PORT || 465);
    const transport = nodemailer.createTransport({ host: String(env.CARD_RECON_SMTP_HOST || "smtp.gmail.com").trim(), port, secure: port === 465, auth: { user, pass: String(env.CARD_RECON_IMAP_PASSWORD || "").replace(/\s+/g, "") }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000 });
    const info = await transport.sendMail({ from: { name: EFT_VERDICT_FROM_NAME, address: user }, to: EFT_VERDICT_TO, subject: mail.subject, text: mail.text });
    console.log(`sent to ${EFT_VERDICT_TO} (${info.messageId || "no id"})`);
    const at = Date.now();
    for (const [key, rec] of rows) await db.ref(`${VERDICT_MAIL_PATH}/${key}`).set({ at, verdict: eftVerdict(rec), catchup: true });
    console.log(`${rows.length} payment(s) marked mailed (catch-up)`);
  }
} finally {
  await admin.app().delete().catch(() => {});
}
