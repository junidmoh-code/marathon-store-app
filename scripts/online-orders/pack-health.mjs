#!/usr/bin/env node
// ─── Pack health watchdog (S42-PACKFIX, 7 Dec 2026) — launchd com.marathon.packhealth, every 5 minutes ─────────────
// Decisions: ./packHealthCore.mjs (why each check exists). This file only reads and reports:
//   - the open-order feeds the packing tablet itself listens to (status equalTo …, indexed) + pos/sales/{saleId}
//     exact reads for each claim; the fulfilState "pending" feed (indexed). No whole-node reads.
//   - an UNSIGNED POST to onlineReservePackRelease (it must answer "unauthenticated"; nothing is released).
//   - the tail of logs/fast-ship.log.
// On trouble: writes ~/brain/alerts/pack-health.txt and an ALERT line in ~/brain/status/PACK-HEALTH.md (the brain's
// tick emails each new ALERT line once), and restarts fast-ship (launchctl kickstart -k) when it is the problem.
// Healthy again: the alert file is removed and the status file says OK. Never writes to the database.
//
// Run by hand: node scripts/online-orders/pack-health.mjs [--dry-run]   (dry run: no restart, no files)

import "../shopify/env.mjs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, openSync, readSync, fstatSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { HOLDING_STATUSES, stuckClaims, stuckShips, judgeCallableProbe, lastFastShipLineMs, fastShipRestartDue } from "./packHealthCore.mjs";

const DRY = process.argv.includes("--dry-run");
const REPO = new URL("../../", import.meta.url).pathname;
const BRAIN = join(homedir(), "brain");
const ALERT_FILE = join(BRAIN, "alerts", "pack-health.txt");
const STATUS_FILE = join(BRAIN, "status", "PACK-HEALTH.md");
const STATE_FILE = join(REPO, "logs", "pack-health.state.json");
const FASTSHIP_LOG = process.env.FASTSHIP_LOG || join(REPO, "logs", "fast-ship.log");
const PROBE_URL = "https://europe-west1-marathon-club.cloudfunctions.net/onlineReservePackRelease";

const fnRequire = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = fnRequire("firebase-admin");
if (!admin.apps.length) admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
// Every read is bounded: a hung once() must never stop the next run (launchd will not start a run while one is live).
const withinMs = (pr, ms, what) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} did not answer within ${ms} ms`)), ms))]);
const val = async (p) => (await withinMs(db.ref(p).once("value"), 30000, p)).val();
const feed = async (child, value) => (await withinMs(db.ref("online_orders").orderByChild(child).equalTo(value).once("value"), 60000, `online_orders ${child}=${value}`)).val() || {};

function tail(path, bytes = 64000) {
  try {
    const fd = openSync(path, "r"); const size = fstatSync(fd).size; const len = Math.min(bytes, size);
    const buf = Buffer.alloc(len); readSync(fd, buf, 0, len, size - len); closeSync(fd); return buf.toString("utf8");
  } catch { return null; } // missing/unreadable: reported, never read as "silent"
}
const readState = () => { try { return JSON.parse(readFileSync(STATE_FILE, "utf8")); } catch { return {}; } };
const sast = (ms) => new Date(ms).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", hour12: false });

async function probeCallable() {
  const t = Date.now();
  try {
    const r = await fetch(PROBE_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: {} }), signal: AbortSignal.timeout(20000) });
    return { status: r.status, body: await r.text(), ms: Date.now() - t };
  } catch (e) { return { error: e?.message || e, ms: Date.now() - t }; }
}

async function main() {
  const now = Date.now();

  // Each problem: [stable condition (decides whether this is a NEW alert), words shown].
  const problems = [];
  const add = (condition, words) => problems.push([condition, words]);
  const list = (xs) => xs.slice(0, 12).map((x) => `#${x.orderNumber ?? x.id}`).join(" ");

  // 1. Stuck claims, from the same feeds the packing tablet shows; one exact read of each claim's sale.
  const open = {};
  for (const s of HOLDING_STATUSES) Object.assign(open, await feed("status", s));
  const sales = new Map();
  for (const o of Object.values(open)) {
    const sid = o?.packClaim?.saleId;
    if (sid && !o.pack && !sales.has(sid)) sales.set(sid, (await val(`pos/sales/${sid}`)) != null);
  }
  const claimed = stuckClaims(open, (sid) => sales.get(sid) === true, now);
  const orphans = claimed.filter((x) => x.orphanSale);
  const stuck = claimed.filter((x) => !x.orphanSale);
  if (stuck.length) {
    add(`stuck:${stuck.map((x) => x.id).join(",")}`, `${stuck.length} website order(s) claimed for a pack but not packed (oldest #${stuck[0].orderNumber ?? stuck[0].id} since ${sast(stuck[0].at)}; ${stuck.filter((x) => x.reserved).length} with reserved units): ${list(stuck)}`);
  }
  if (orphans.length) {
    add(`orphan:${orphans.map((x) => x.id).join(",")}`, `${orphans.length} order(s) whose pack SALE exists but the order is not marked packed — do not re-pack, look first: ${list(orphans)}`);
  }

  // 2. The pack-path callable answers.
  const probe = await probeCallable();
  const bad = judgeCallableProbe(probe);
  if (bad) add(`callable:${bad.replace(/\d+ ms/, "")}`, `onlineReservePackRelease: ${bad}`);

  // 3. fast-ship (books the Courier Guy waybill after the Pack). Waiting waybills: alert only.
  const ships = stuckShips(await feed("fulfilState", "pending"), now);
  if (ships.length) add(`ships:${ships.map((x) => x.id).join(",")}`, `${ships.length} packed order(s) waiting 15+ min for a waybill: ${list(ships)}`);
  const state = readState();
  const logTail = tail(FASTSHIP_LOG);
  const restart = fastShipRestartDue({ logReadable: logTail != null, lastLineMs: lastFastShipLineMs(logTail), lastRestartMs: state.lastRestartMs, nowMs: now });
  if (restart.condition) add(restart.condition, restart.condition);
  if (restart.due && !DRY) {
    try {
      execFileSync("launchctl", ["kickstart", "-k", `gui/${process.getuid()}/com.marathon.fastship`], { stdio: "ignore" });
      state.lastRestartMs = now;
      console.log(`fast-ship restarted ${sast(now)}`);
    } catch (e) { add("fast-ship restart failed", `fast-ship restart FAILED: ${String(e?.message || e).slice(0, 120)}`); }
  }

  const line = problems.length ? `ALERT PACK-HEALTH ${sast(now)} | ${problems.map(([, w]) => w).join(" | ")}` : null;
  console.log(line || `pack health OK ${sast(now)} (open ${Object.keys(open).length}, callable ${probe.ms} ms)`);
  if (DRY) return;
  mkdirSync(join(REPO, "logs"), { recursive: true });
  // An unchanged problem is one alert: the ALERT line only changes when what is wrong changes (the tick emails new lines).
  const key = problems.map(([c]) => c).join("|");
  if (line) {
    mkdirSync(join(BRAIN, "alerts"), { recursive: true });
    writeFileSync(ALERT_FILE, `${line}\n`);
    const shown = state.alertKey === key && state.alertLine ? state.alertLine : line;
    writeFileSync(STATUS_FILE, `STATE: watchdog\n${shown}\nlast check ${sast(now)}\n`);
    state.alertKey = key; state.alertLine = shown;
  } else {
    if (existsSync(ALERT_FILE)) rmSync(ALERT_FILE);
    writeFileSync(STATUS_FILE, `STATE: watchdog\nOK — packing path healthy, last check ${sast(now)}\n`);
    state.alertKey = null; state.alertLine = null;
  }
  writeFileSync(STATE_FILE, JSON.stringify(state));
}

main().then(() => process.exit(0), (e) => {
  console.error(`pack health check failed: ${e?.stack || e}`);
  if (!DRY) {
    // The brain emails ALERT lines from the status file: a failing watchdog must say so there too (one line per day).
    const line = `ALERT PACK-HEALTH ${new Date().toISOString().slice(0, 10)} the pack health check itself is failing: ${String(e?.message || e).slice(0, 160)}`;
    try { mkdirSync(join(BRAIN, "alerts"), { recursive: true }); writeFileSync(ALERT_FILE, `${line}\n`); } catch { /* nothing more to do */ }
    try { writeFileSync(STATUS_FILE, `STATE: watchdog\n${line}\n`); } catch { /* nothing more to do */ }
  }
  process.exit(1);
});
