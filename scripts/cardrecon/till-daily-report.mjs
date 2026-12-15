#!/usr/bin/env node
// ─── PER-TILL CARD REPORT, 18:00, + SAME-DAY "TILL NOT REPORTED" ALERTS ──────
// Junid, 5 Dec 2026 (S26-SIMPLYBLU). launchd com.marathon.tillreport on the Mac
// mini (Background session, survives a restart):
//   18:00  --report : one email, every active till: reported today?, count and
//                     total from its own report, POS card takings, last report.
//   18:45  --alert  : one email naming each till that took card money and has
//   21:00  --alert    not reported — once per till per day (state file).
// READ-ONLY on the database (lib/card-till-daily.cjs readTillInputs: bounded
// reads only). Sent through the brain mailer:
//   node ~/brain/bin/mail.mjs note "<subject>" <file>
// (override with TILL_REPORT_MAILER="<cmd> <args…>" — the subject and file are appended).
//
//   node scripts/cardrecon/till-daily-report.mjs --report [--dry-run]
//   node scripts/cardrecon/till-daily-report.mjs --alert  [--dry-run]
//   node scripts/cardrecon/till-daily-report.mjs --auto     # launchd: before 18:30 report, after alert

import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const req = createRequire(join(REPO, "functions", "package.json"));
const { assessTills, dailyReport, sameDayAlert, readTillInputs, whenText, sastYmd } = req("./lib/card-till-daily.cjs");

const args = process.argv.slice(2);
// --auto (launchd): from 18:00, the first fire of the day that finds no report
// sent today sends the report (a mini asleep at 18:00 reports when it wakes —
// launchd runs a missed fire then); every other fire alerts.
const sastMin = () => { const d = new Date(Date.now() + 2 * 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const MODE = args.includes("--alert") ? "alert" : args.includes("--report") ? "report" : args.includes("--auto") ? "auto" : null;
const DRY = args.includes("--dry-run");
const STATE_DIR = process.env.TILL_REPORT_STATE_DIR || join(homedir(), ".marathon", "till-report");
const STATE_FILE = join(STATE_DIR, "state.json");
const SB_DIR = process.env.SB_PORTAL_STATE_DIR || join(homedir(), ".marathon", "sb-portal");
const DATABASE_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const log = (...a) => console.log(new Date().toISOString(), ...a);

function readJson(f) { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return {}; } }
function writeState(next) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(`${STATE_FILE}.tmp`, JSON.stringify(next, null, 2), { mode: 0o600 });
  renameSync(`${STATE_FILE}.tmp`, STATE_FILE);
}

/** The SimplyBLU pull's state in one line (tools/sb-portal-recon state file). */
function portalLine(nowMs) {
  const s = readJson(join(SB_DIR, "state.json"));
  const ok = Number(s.lastOkAt) || 0;
  const blocked = Number(s.loginBlockedAt) || 0;
  if (blocked && blocked > ok && !(Number(s.loginAt) > blocked)) {
    return `the portal pull is STOPPED: ${s.loginBlockedKind === "otp" ? "the portal wants a one-time PIN" : "the saved login was refused or is missing"} (since ${whenText(Number(s.loginAlertAt) > ok && Number(s.loginAlertAt) < blocked ? Number(s.loginAlertAt) : blocked, nowMs)}). Fix: at the Mac mini's screen, bash ~/marathon-store-app/tools/sb-portal-recon/save-login.sh and type the current SimplyBLU password (it is checked at once, every missed day is pulled, and later pulls sign in by themselves)`;
  }
  return ok ? `last successful portal pull ${whenText(ok, nowMs)}.` : "no successful portal pull on record.";
}

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function send(subject, text) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  const file = join(STATE_DIR, `last-${mode}.txt`);
  writeFileSync(file, `${text}\n`, { mode: 0o600 });
  if (DRY) { log(`dry run — not sent: ${subject}\n${text}`); return; }
  const cmd = (process.env.TILL_REPORT_MAILER || `${process.execPath} ${join(homedir(), "brain", "bin", "mail.mjs")} note`).split(" ").filter(Boolean);
  const out = execFileSync(cmd[0], [...cmd.slice(1), subject, file], { encoding: "utf8", timeout: 120000 });
  log(`✉ ${out.trim().split("\n").pop()}`);
}

let mode = MODE;
async function main() {
  if (!MODE) { console.error("usage: till-daily-report.mjs --report|--alert|--auto [--dry-run]"); return 2; }
  // The day is fixed when the run starts: a run started at 23:50 that waits past
  // midnight must not report (and mark as reported) the new, empty day (architect, #1157).
  const startDay = sastYmd(Date.now());
  if (mode === "auto") {
    if (sastMin() < 18 * 60) { log("auto: before 18:00 — nothing to do"); return 0; }
    mode = readJson(STATE_FILE).reportedDay === sastYmd(Date.now()) ? "alert" : "report";
  }
  // The 18:00 SimplyBLU pull starts the same minute: give it 30 s to take its
  // lock, then wait until the lock has been free for two looks in a row (the
  // hand-over to the desktop frees it for a moment), at most 15 minutes.
  if (mode === "report") {
    await sleep(30000);
    const lock = join(SB_DIR, "run.lock");
    for (let i = 0, free = 0; i < 90 && free < 2; i++) { free = existsSync(lock) ? 0 : free + 1; if (free < 2) await sleep(10000); }
  }
  const admin = req("firebase-admin");
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: DATABASE_URL });
  const nowMs = Date.now();
  // Checked on the very timestamp the run reports for (CodeRabbit, #1157).
  if (sastYmd(nowMs) !== startDay) { log(`the day changed while waiting (${startDay}) — nothing sent`); return 0; }
  // At boot (RunAtLoad) the network may not be up yet: a few tries, 30 s apart.
  let inputs;
  for (let i = 1; ; i++) {
    try { inputs = await readTillInputs(admin.database(), { nowMs }); break; }
    catch (err) { if (i >= 5) throw err; log(`database read failed (${String(err && err.message).split("\n")[0]}) — retry ${i}/4 in 30 s`); await sleep(30000); }
  }
  const a = assessTills({ nowMs, ...inputs });
  const portal = { line: portalLine(nowMs) };
  log(a.tills.map((t) => `${t.label}=${t.status}`).join(" | "));
  const day = sastYmd(nowMs);
  const st = readJson(STATE_FILE);
  if (mode === "report") {
    const r = dailyReport(a, nowMs, portal);
    // Remembered BEFORE sending (as the alert is): a kill or reinstall between the
    // two loses one report rather than repeating it; a failed send is rolled back.
    if (!DRY) writeState({ ...st, reportedDay: day });
    try { send(r.subject, r.text); }
    catch (err) {
      // Undo only our own mark, on the state as it is now (another run may have written since).
      if (!DRY) { const cur = readJson(STATE_FILE); if (cur.reportedDay === day) writeState({ ...cur, reportedDay: st.reportedDay ?? null }); }
      throw err;
    }
    return 0;
  }
  const already = (st.alerted && st.alerted[day]) || [];
  const alert = sameDayAlert(a, nowMs, already, portal);
  if (!alert) { log("nothing new to alert"); return 0; }
  // Remembered BEFORE sending: a crash between the two loses one alert rather than repeating it.
  if (!DRY) writeState({ ...st, alerted: { [day]: [...already, ...alert.tids] } }); // only today's day is kept
  try { send(alert.subject, alert.text); }
  catch (err) {
    // A send that FAILED (not a crash) leaves those tills eligible for the next fire (CodeRabbit, #1157).
    if (!DRY) {
      const cur = readJson(STATE_FILE);
      const mine = new Set(alert.tids);
      const kept = ((cur.alerted && cur.alerted[day]) || []).filter((t) => !mine.has(t) || already.includes(t));
      writeState({ ...cur, alerted: { [day]: kept } });
    }
    throw err;
  }
  return 0;
}

main().then((c) => process.exit(c)).catch((err) => { log(`✗ ${err && err.stack ? err.stack.split("\n").slice(0, 3).join(" | ") : err}`); process.exit(1); });
