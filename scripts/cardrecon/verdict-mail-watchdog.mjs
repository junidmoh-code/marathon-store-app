#!/usr/bin/env node
// ─── THE EFT VERDICT EMAIL WATCHDOG (Junid, 7 Dec 2026 09:56) ────────────────
// "Add a watchdog: if payments were processed in the last few hours but no EFT
// email went out, alert Claude (S0-BRAIN)." Run by launchd every 15 minutes
// (com.marathon.eftverdictwatch), separate from the poller, so it still speaks
// when the poller itself is down. READ ONLY on the database; it sends nothing to
// Junid or any customer and changes no record.
//
// It alerts when
//   1. a payment the confirmer wrote in the last 6 h has no "mailed" mark
//      (/eft_verdict_mail/<poolKey>) WATCHDOG_LATE_MS after it was written, or
//   2. the poller's heartbeat (logs/card-recon-poll.state.json lastOkAt) is
//      older than 30 minutes (no ticks means no verdicts and no emails).
// THE ALERT: an "ALERT (EFT verdict emails): …" line at the top of
// ~/brain/status/S16-OFFER.md (S0-BRAIN reads every status file each 5-minute
// tick) and a report in ~/brain/reports/. Said again at most every 3 hours while
// it lasts, and cleared from the status file once it is over.
//
//   node scripts/cardrecon/verdict-mail-watchdog.mjs [--dry-run]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VERDICT_MAIL_PATH, findProblems, withAlert, formatSast } from "./verdictMailCore.mjs";
import { createRequire } from "node:module";
// firebase-admin is borrowed from functions/, as the poller does (email-poller.mjs).
const admin = createRequire(new URL("../../functions/package.json", import.meta.url))("firebase-admin");

const DATABASE_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const EFT_POOL_PATH = "eft_pool";
const WINDOW_MS = 6 * 3600e3;
const REPEAT_MS = 3 * 3600e3;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, "..", "..");
const BRAIN = process.env.BRAIN_DIR || path.join(os.homedir(), "brain");
const STATUS = path.join(BRAIN, "status", "S16-OFFER.md");
const STATE = path.join(APP, "logs", "eft-verdict-watchdog.state.json");
const dry = process.argv.includes("--dry-run");

async function main() {
  const now = Date.now();
  admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: DATABASE_URL });
  const db = admin.database();
  let problems;
  try {
    const pool = (await db.ref(EFT_POOL_PATH).orderByChild("at").startAt(now - WINDOW_MS).once("value")).val() || {};
    const entries = Object.entries(pool);
    const marks = {};
    for (const [key] of entries) {
      const m = (await db.ref(`${VERDICT_MAIL_PATH}/${key}`).once("value")).val();
      if (m) marks[key] = m;
    }
    let heartbeatAt = NaN;
    try { heartbeatAt = Number(JSON.parse(fs.readFileSync(path.join(APP, "logs", "card-recon-poll.state.json"), "utf8")).lastOkAt); } catch { /* unreadable = late */ }
    problems = findProblems({ entries, marks, heartbeatAt, now });
  } catch (err) {
    problems = [`the watchdog could not read the EFT pool (${err?.message || err})`];
  } finally {
    await admin.app().delete().catch(() => {});
  }
  let state = {};
  try { state = JSON.parse(fs.readFileSync(STATE, "utf8")); } catch { /* first run */ }
  const text = problems.join("; ");
  const stamp = new Date(now).toISOString();
  if (!problems.length) {
    console.log(`${stamp} eft verdict watchdog: OK`);
    if (state.alert && !dry) {
      try { fs.writeFileSync(STATUS, withAlert(fs.readFileSync(STATUS, "utf8"), null)); } catch { /* the status file is S16's; next run tries again */ }
    }
    if (!dry) fs.writeFileSync(STATE, JSON.stringify({ alert: null, at: now }));
    return;
  }
  console.log(`${stamp} eft verdict watchdog: ALERT ${text}`);
  const repeat = state.alert !== text || now - Number(state.toldAt || 0) >= REPEAT_MS;
  if (dry || !repeat) return;
  const line = `${new Date(now).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}: ${text}. Check ${path.join(APP, "logs", "card-recon-poll.log")}.`;
  try { fs.writeFileSync(STATUS, withAlert(fs.readFileSync(STATUS, "utf8"), line)); } catch (err) { console.warn(`status file not written (${err.message})`); }
  try { fs.writeFileSync(path.join(BRAIN, "reports", `ALERT-eft-verdict-emails-${now}.txt`), `${line}\n`); } catch { /* the status line is the alert */ }
  fs.writeFileSync(STATE, JSON.stringify({ alert: text, toldAt: now, at: now }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(`eft verdict watchdog failed: ${err?.message || err}`); process.exit(1); });
}
