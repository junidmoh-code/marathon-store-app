#!/usr/bin/env node
// S114 Meta WhatsApp send watchdog (18 Dec 2026).
// Why: order notifications were reported down. The Meta path (outboxInstantSend /
// metaFallbackSweep -> Meta Cloud API) turned out healthy, but nothing alarmed on it,
// and Meta's per-message delivery statuses for this number are not stored anywhere,
// so the delivered/sent ratio from WABA analytics is the only view of silent delivery
// failures. Runs once and exits (launchd, every 5 min). Flags: --dry-run (read-only,
// writes and sends nothing, state included). Decision logic: metaSendWatchCore.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { STAFF_SILENT_MS, countFailures, judge, dueAlerts, analyticsTotals, WINDOW_MS } from "./metaSendWatchCore.mjs";

const run = promisify(execFile);
const DRY = process.argv.includes("--dry-run");
const HOME = os.homedir();
const BRAIN = path.join(HOME, "brain");
const STATE_FILE = path.join(BRAIN, "state", "s114-meta-watch.json");
const STATUS_FILE = path.join(BRAIN, "status", "S114-METANOTIFY-WATCH.md");
const INBOX = path.join(BRAIN, "inbox");
const MAIL = path.join(BRAIN, "bin", "mail.mjs");
const PROJECT = "marathon-club";
const PHONE_ID = "1100352259829109", WABA_ID = "1625835505311366", DISPLAY = "27677594437";
const G = "https://graph.facebook.com/v20.0";
const MAX_STATUS_LINES = 25;
const WABA_URL = `https://business.facebook.com/wa/manage/phone-numbers/?waba_id=${WABA_ID}`;

const pad = (n) => String(n).padStart(2, "0");
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const mmddhhmm = (d) => `${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;

let TOKEN = "";
const scrub = (s) => { let t = String(s); if (TOKEN) t = t.split(TOKEN).join("[token]"); return t; };
const errMsg = (e) => scrub(e?.message || e).split("\n")[0].slice(0, 300);

function logFilter(nowMs) {
  const since = new Date(nowMs - WINDOW_MS).toISOString();
  return `resource.type="cloud_run_revision" AND resource.labels.service_name=("outboxinstantsend" OR "metafallbacksweep") AND textPayload:"meta-send:" AND -textPayload:"\\"outcome\\":\\"sent\\"" AND timestamp>="${since}"`;
}

async function readFailures(nowMs) {
  const { stdout } = await run("gcloud", ["logging", "read", logFilter(nowMs), `--project=${PROJECT}`, "--limit=500", "--format=json"], { timeout: 60e3, maxBuffer: 64e6 });
  const entries = [];
  for (const e of JSON.parse(stdout || "[]")) {
    const tp = e.textPayload || "";
    const i = tp.indexOf("meta-send:");
    if (i < 0) continue;
    try {
      const j = JSON.parse(tp.slice(i + "meta-send:".length).trim());
      entries.push({ timestampMs: Date.parse(e.timestamp), outcome: j.outcome, templateName: j.templateName, error: j.error });
    } catch { /* unparseable line: ignore */ }
  }
  return countFailures(entries, nowMs);
}

// Staff new-order push (orderPlacedPush) log lines, last 30 min, parsed into core entries.
async function gcloudRead(filter, limit) {
  const { stdout } = await run("gcloud", ["logging", "read", filter, `--project=${PROJECT}`, `--limit=${limit}`, "--format=json"], { timeout: 60e3, maxBuffer: 64e6 });
  return JSON.parse(stdout || "[]");
}
async function readStaff(nowMs) {
  const since = new Date(nowMs - 30 * 60e3).toISOString();
  const staffRows = await gcloudRead(`resource.type="cloud_run_revision" AND resource.labels.service_name="orderplacedpush" AND textPayload:("orderPlacedPush:" OR "PUSH_ALARM" OR "token-fail") AND timestamp>="${since}"`, 1000);
  const entries = [];
  for (const e of staffRows) {
    const tp = String(e.textPayload || ""), timestampMs = Date.parse(e.timestamp);
    if (tp.includes("PUSH_ALARM")) { entries.push({ timestampMs, kind: "alarm", text: tp.replace(/^.*?PUSH_ALARM\s*/, "").slice(0, 300) }); continue; }
    const tf = tp.indexOf("token-fail:");
    if (tf >= 0) {
      try { const j = JSON.parse(tp.slice(tf + "token-fail:".length).trim()); entries.push({ timestampMs, kind: "tokenfail", hub: j.hub, code: j.code, pruned: !!j.pruned }); } catch { /* ignore */ }
      continue;
    }
    const m = tp.match(/orderPlacedPush: (\S+) \d+ order\(s\) -> (\d+)\/(\d+) devices/);
    if (m) entries.push({ timestampMs, kind: "sent", hub: m[1], delivered: Number(m[2]), tokens: Number(m[3]) });
  }
  // Order proxy: sendWhatsApp "WhatsApp enqueued:" lines for order_placed in the last 20 min.
  const orderSince = new Date(nowMs - STAFF_SILENT_MS).toISOString();
  const orderRows = await gcloudRead(`resource.type="cloud_run_revision" AND resource.labels.service_name="sendwhatsapp" AND textPayload:"WhatsApp enqueued:" AND textPayload:"order_placed" AND timestamp>="${orderSince}"`, 500);
  const ordersPlaced20m = orderRows.filter((e) => /templateName\W+order_placed/.test(String(e.textPayload || ""))).length;
  return { entries, ordersPlaced20m };
}

async function readToken() {
  const { stdout } = await run("gcloud", ["secrets", "versions", "access", "latest", "--secret=meta-whatsapp-token", `--project=${PROJECT}`], { timeout: 60e3 });
  return stdout.trim();
}

async function graph(url) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(30e3) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(`HTTP ${r.status} ${body?.error?.message || ""}`);
    e.status = r.status; e.code = body?.error?.code;
    throw e;
  }
  return body;
}

const settle = async (fn) => { try { return await fn(); } catch (e) { return { error: errMsg(e), code: e?.code, status: e?.status }; } };

function readJson(f, dflt) {
  try { const v = JSON.parse(fs.readFileSync(f, "utf8")); return v && typeof v === "object" && !Array.isArray(v) ? v : dflt; } catch { return dflt; }
}
function writeJsonAtomic(f, v) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2));
  fs.renameSync(tmp, f);
}
// Local writes must never stop the state from being saved: log and carry on.
function tryWrite(what, fn) { try { fn(); return true; } catch (e) { console.error(`write failed (${what}): ${errMsg(e)}`); return false; } }

function appendStatus(line) {
  fs.mkdirSync(path.dirname(STATUS_FILE), { recursive: true });
  let lines = fs.existsSync(STATUS_FILE) ? fs.readFileSync(STATUS_FILE, "utf8").split("\n").filter((l) => l !== "") : [];
  if (!lines.length) lines = ["STATE: watching", "# S114 Meta WhatsApp send watch: newest entries last (max 25 lines)"];
  lines.push(line);
  while (lines.length > MAX_STATUS_LINES) {
    const i = lines.findIndex((l, k) => k >= 2 && /^(ALERT|OK) /.test(l));
    lines.splice(i < 0 ? 2 : i, 1);
  }
  fs.writeFileSync(STATUS_FILE, lines.join("\n") + "\n");
}

async function sendMail(subject, file) {
  await run("node", [MAIL, "send", subject, file], { timeout: 60e3 });
}

async function main() {
  const now = new Date(), nowMs = now.getTime();
  const state = readJson(STATE_FILE, {});
  state.lastAlert = state.lastAlert && typeof state.lastAlert === "object" ? state.lastAlert : {};
  state.consecutiveErrors = state.consecutiveErrors && typeof state.consecutiveErrors === "object" ? state.consecutiveErrors : {};
  state.pending = Array.isArray(state.pending) ? state.pending : state.pending && typeof state.pending === "object" ? [state.pending] : [];

  const failures = await settle(() => readFailures(nowMs));
  const staff = await settle(() => readStaff(nowMs));
  let tokenInfo, health, analytics;
  try { TOKEN = await readToken(); } catch (e) { const er = { error: "token secret unreadable: " + errMsg(e) }; tokenInfo = health = analytics = er; }
  if (TOKEN) {
    tokenInfo = await settle(() => graph(`${G}/debug_token?input_token=${encodeURIComponent(TOKEN)}`));
    health = await settle(() => graph(`${G}/${PHONE_ID}?fields=health_status`));
    const s = Math.floor(nowMs / 1000) - 4 * 3600, e = Math.floor(nowMs / 1000);
    const fields = `analytics.start(${s}).end(${e}).granularity(HALF_HOUR).phone_numbers(["${DISPLAY}"])`;
    analytics = await settle(async () => (await graph(`${G}/${WABA_ID}?fields=${encodeURIComponent(fields)}`)).analytics ?? {});
  }

  const verdict = judge({ failures, tokenInfo, health, analytics, staff, nowMs, consecutiveErrors: state.consecutiveErrors });
  state.consecutiveErrors = verdict.consecutiveErrors;

  // Retry every mail that failed earlier (files already written, never rewritten).
  const origLast = { ...state.lastAlert };
  const stillPending = [];
  for (const p of state.pending) {
    if (DRY) { console.log(`[dry-run] would retry pending mail ${p.file}`); stillPending.push(p); continue; }
    try { await sendMail(p.subject, p.file); for (const k of p.keys || []) state.lastAlert[k] = nowMs; }
    catch (e) { console.error(`pending mail retry failed: ${errMsg(e)}`); stillPending.push(p); }
  }
  const pendingKeys = new Set(stillPending.flatMap((p) => p.keys || []));
  const causes = verdict.causes;
  const d = dueAlerts(causes, state, nowMs, verdict.held);
  const due = d.due.filter((c) => !pendingKeys.has(c.key));
  const newState = { ...state, lastAlert: d.state.lastAlert, pending: stillPending };
  for (const k of pendingKeys) { if (origLast[k] === undefined) delete newState.lastAlert[k]; else newState.lastAlert[k] = origLast[k]; } // still unsent

  const tot = analytics && !analytics.error ? analyticsTotals(analytics, nowMs) : null;
  const fc = failures?.error ? `ERR(${failures.error})` : failures.count;
  console.log(`${stamp(now)} S114 META failures=${fc} delivered/sent=${tot ? `${tot.delivered}/${tot.sent}` : "n/a"} staff=${staff?.error ? `ERR(${staff.error})` : `pushes30m:${(staff?.entries || []).filter((e) => e.kind === "sent").length},orders20m:${staff?.ordersPlaced20m}`} causes=[${causes.map((c) => c.key).join(",")}]${DRY ? " (dry-run)" : ""}`);

  const ts = stamp(now);
  if (due.length) {
    const file = path.join(INBOX, `to-S0-BRAIN-from-S114-METANOTIFY-${mmddhhmm(now)}.txt`);
    const body = [...due.map((c) => c.line), "", `Check: gcloud logging read '${logFilter(nowMs).replace(/timestamp>=.*$/, "timestamp>=<recent>")}' --project=${PROJECT} --limit=50`, `Meta Business Suite ${WABA_URL}`, ""].join("\n");
    const subject = `[S114-METANOTIFY] Meta WhatsApp alert: ${due.map((c) => c.key).join(", ")}`;
    if (DRY) {
      console.log(`[dry-run] would write ${file} and email "${subject}":\n${body}`);
      for (const c of due) console.log(`[dry-run] would append: ALERT ${ts} S114 META: ${c.line}`);
    } else {
      tryWrite("status", () => { for (const c of due) appendStatus(`ALERT ${ts} S114 META: ${c.line}`); });
      const wrote = tryWrite("inbox", () => { fs.mkdirSync(INBOX, { recursive: true }); fs.writeFileSync(file, body); });
      let sent = false;
      if (wrote) {
        try { await sendMail(subject, file); sent = true; }
        catch (e) { console.error(`alert mail failed, will retry: ${errMsg(e)}`); }
      }
      if (!sent) {
        for (const c of due) { if (origLast[c.key] === undefined) delete newState.lastAlert[c.key]; else newState.lastAlert[c.key] = origLast[c.key]; }
        if (wrote) newState.pending.push({ file, subject, keys: due.map((c) => c.key) });
      }
    }
  }
  if (d.cleared.length) {
    const file = path.join(INBOX, `to-S0-BRAIN-from-S114-METANOTIFY-${mmddhhmm(now)}-ok.txt`);
    const note = `Meta WhatsApp back to normal: ${d.cleared.join(", ")} no longer firing as of ${ts}.\n`;
    if (DRY) { console.log(`[dry-run] would email back-to-normal: ${d.cleared.join(", ")}`); }
    else {
      tryWrite("status", () => { for (const k of d.cleared) appendStatus(`OK ${ts} S114 META: ${k} back to normal`); });
      if (tryWrite("inbox", () => { fs.mkdirSync(INBOX, { recursive: true }); fs.writeFileSync(file, note); })) {
        try { await sendMail("[S114-METANOTIFY] Meta WhatsApp back to normal", file); }
        catch (e) { console.error(`back-to-normal mail failed: ${errMsg(e)}`); }
      }
    }
  }
  if (!DRY) tryWrite("state", () => writeJsonAtomic(STATE_FILE, newState));
}

main().catch((e) => { console.error(`meta-send-watch crashed: ${errMsg(e)}`); process.exit(1); });
