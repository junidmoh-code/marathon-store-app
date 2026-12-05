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
// --auto (launchd): the 18:00 fire reports; any later fire alerts.
const autoMode = () => { const d = new Date(Date.now() + 2 * 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes() < 18 * 60 + 30 ? "report" : "alert"; };
const MODE = args.includes("--alert") ? "alert" : args.includes("--report") ? "report" : args.includes("--auto") ? autoMode() : null;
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
    return `the portal pull is STOPPED: ${s.loginBlockedKind === "otp" ? "the portal wants a one-time PIN" : "the saved login was refused or is missing"} (since ${whenText(Number(s.loginAlertAt) > ok && Number(s.loginAlertAt) < blocked ? Number(s.loginAlertAt) : blocked, nowMs)}). Fix: in Terminal on the Mac mini, bash ~/marathon-store-app/tools/sb-portal-recon/save-login.sh`;
  }
  return ok ? `last successful portal pull ${whenText(ok, nowMs)}.` : "no successful portal pull on record.";
}

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function send(subject, text) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  const file = join(STATE_DIR, `last-${MODE}.txt`);
  writeFileSync(file, `${text}\n`, { mode: 0o600 });
  if (DRY) { log(`dry run — not sent: ${subject}\n${text}`); return; }
  const cmd = (process.env.TILL_REPORT_MAILER || `${process.execPath} ${join(homedir(), "brain", "bin", "mail.mjs")} note`).split(" ").filter(Boolean);
  const out = execFileSync(cmd[0], [...cmd.slice(1), subject, file], { encoding: "utf8", timeout: 120000 });
  log(`✉ ${out.trim().split("\n").pop()}`);
}

async function main() {
  if (!MODE) { console.error("usage: till-daily-report.mjs --report|--alert [--dry-run]"); return 2; }
  // The 18:00 SimplyBLU pull runs at the same minute: give it up to 8 minutes to finish.
  if (MODE === "report") {
    for (let i = 0; i < 48 && existsSync(join(SB_DIR, "run.lock")); i++) await sleep(10000);
  }
  const admin = req("firebase-admin");
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: DATABASE_URL });
  const nowMs = Date.now();
  const a = assessTills({ nowMs, ...(await readTillInputs(admin.database(), { nowMs })) });
  const portal = { line: portalLine(nowMs) };
  log(a.tills.map((t) => `${t.label}=${t.status}`).join(" | "));
  if (MODE === "report") {
    const r = dailyReport(a, nowMs, portal);
    send(r.subject, r.text);
    return 0;
  }
  const day = sastYmd(nowMs);
  const st = readJson(STATE_FILE);
  const already = (st.alerted && st.alerted[day]) || [];
  const alert = sameDayAlert(a, nowMs, already, portal);
  if (!alert) { log("nothing new to alert"); return 0; }
  send(alert.subject, alert.text);
  if (!DRY) writeState({ alerted: { [day]: [...already, ...alert.tids] } }); // only today's day is kept
  return 0;
}

main().then((c) => process.exit(c)).catch((err) => { log(`✗ ${err && err.stack ? err.stack.split("\n").slice(0, 3).join(" | ") : err}`); process.exit(1); });
