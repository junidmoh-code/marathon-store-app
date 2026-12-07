#!/usr/bin/env node
// ─── THE EFT VERDICT EMAIL WATCHDOG (Junid, 7 Dec 2026 09:56) ────────────────
// "Add a watchdog: if payments were processed in the last few hours but no EFT
// email went out, alert Claude (S0-BRAIN)." Run by launchd every 15 minutes
// (com.marathon.eftverdictwatch), separate from the poller, so it still speaks
// when the poller itself is down. It reads two local files (no database); it sends nothing to
// Junid or any customer and changes no record.
//
// It alerts when
//   1. a verdict has been in the poller's outbox (logs/eft-verdict-outbox.json)
//      for more than 30 minutes (written, but its email has not gone out), or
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
import { OUTBOX_FILE, findProblems, withAlert } from "./verdictMailCore.mjs";

const REPEAT_MS = 3 * 3600e3;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, "..", "..");
const BRAIN = process.env.BRAIN_DIR || path.join(os.homedir(), "brain");
const STATUS = path.join(BRAIN, "status", "S16-OFFER.md");
const STATE = path.join(APP, "logs", "eft-verdict-watchdog.state.json");
const dry = process.argv.includes("--dry-run");

function writeAtomic(file, text) {
  const tmp = `${file}.tmp-watchdog`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

async function main() {
  const now = Date.now();
  let outbox = [];
  let outboxProblem = null;
  try {
    outbox = JSON.parse(fs.readFileSync(path.join(APP, "logs", OUTBOX_FILE), "utf8"));
    if (!Array.isArray(outbox)) throw new Error("not a list");
  } catch (err) {
    outbox = [];
    if (err?.code !== "ENOENT") outboxProblem = `the EFT verdict outbox cannot be read (${err?.message || err}): unsent verdict emails cannot be checked`;
  }
  let heartbeatAt = NaN;
  try { heartbeatAt = Number(JSON.parse(fs.readFileSync(path.join(APP, "logs", "card-recon-poll.state.json"), "utf8")).lastOkAt); } catch { /* unreadable = late */ }
  const problems = [...findProblems({ outbox, heartbeatAt, now }), ...(outboxProblem ? [outboxProblem] : [])];
  let state = {};
  try { state = JSON.parse(fs.readFileSync(STATE, "utf8")); } catch { /* first run */ }
  const text = problems.join("; ");
  // What the alert is ABOUT (the oldest waiting verdict, a stopped poller), not its changing counts: repeated at most every 3 h.
  const oldest = outbox.length ? outbox.reduce((a, b) => (Number(a.at) <= Number(b.at) ? a : b)).poolKey : "";
  const about = problems.map((p) => (p.includes("NO verdict email") ? `late:${oldest}` : p.includes("outbox cannot") ? "outbox" : "poller")).join("|");
  const stamp = new Date(now).toISOString();
  if (!problems.length) {
    console.log(`${stamp} eft verdict watchdog: OK (${outbox.length} waiting, none late)`);
    if (dry) return;
    if (state.alert) {
      try { writeAtomic(STATUS, withAlert(fs.readFileSync(STATUS, "utf8"), null)); } catch { return; } // kept: cleared next run
    }
    fs.writeFileSync(STATE, JSON.stringify({ alert: null, at: now }));
    return;
  }
  console.log(`${stamp} eft verdict watchdog: ALERT ${text}`);
  const repeat = state.about !== about || now - Number(state.toldAt || 0) >= REPEAT_MS;
  if (dry || !repeat) return;
  const line = `${new Date(now).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}: ${text}. Check ${path.join(APP, "logs", "card-recon-poll.log")}.`;
  try { fs.writeFileSync(path.join(BRAIN, "reports", `ALERT-eft-verdict-emails-${now}.txt`), `${line}\n`); } catch { /* the status line is the alert */ }
  try {
    writeAtomic(STATUS, withAlert(fs.readFileSync(STATUS, "utf8"), line));
  } catch (err) {
    console.warn(`status file not written (${err.message}): tried again next run`);
    return; // not recorded as told (CodeRabbit on #1135)
  }
  fs.writeFileSync(STATE, JSON.stringify({ alert: text, about, toldAt: now, at: now }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(`eft verdict watchdog failed: ${err?.message || err}`); process.exit(1); });
}
