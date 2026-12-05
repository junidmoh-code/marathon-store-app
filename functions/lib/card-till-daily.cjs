// ─── THE 18:00 PER-TILL CARD REPORT (Junid, 5 Dec 2026 — S26-SIMPLYBLU) ──────
// "Send Junid a report by email every day at 18:00, and email him the same day
// whenever any till does not report." Every active card machine, one line:
// did its day reach Card Recon today (the FNB emailed slip, the Standard Bank
// photo, or the SimplyBLU portal pull), how many card payments and the total
// the report printed, what the POS took by card, and when it last reported.
//
// Built beside the 19:00 watchdog (lib/card-recon-watchdog.cjs), which emails
// only when something is wrong; this one always reports, and its alert mode
// names a till ONCE per day when it took card money and nothing arrived.
//
// assessTills and the text builders are PURE (test/card-till-daily.test.cjs).
// readTillInputs reads only bounded paths: the registry, today's
// /pos/paymentEvents by the indexed `at`, and per terminal its records closing
// since yesterday plus its newest record (indexed slip/closedAt), today's staff
// slip log (one day key) and today's job count (one leaf). Never a whole node.
"use strict";

const { tillAt } = require("./card-terminal-placements.cjs");
const { isRetiredTerminal, reportSource } = require("./card-terminals.cjs");
const { formatCents } = require("./card-recon.cjs");

const DAY_MS = 24 * 60 * 60 * 1000;
const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;
const sastYmd = (ms) => new Date(ms + SAST_OFFSET_MS).toISOString().slice(0, 10);
const sastDayStart = (ymd) => Date.parse(`${ymd}T00:00:00+02:00`);
const SAFE_KEY = /^[A-Za-z0-9_-]{1,40}$/;

const vals = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []).filter((x) => x && typeof x === "object");

/** "17:24" for today, "4 Dec 17:36" for another day (SAST). */
function whenText(ms, nowMs) {
  if (!Number.isFinite(ms) || ms <= 0) return "never";
  const d = new Date(ms + SAST_OFFSET_MS);
  const hm = d.toISOString().slice(11, 16);
  if (sastYmd(ms) === sastYmd(nowMs)) return hm;
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  return `${d.getUTCDate()} ${mon} ${hm}`;
}

const HOW = { email: "FNB, emailed slip", photo: "Standard Bank, photographed slip", portal: "Standard Bank, SimplyBLU portal" };

/**
 * @param {object} p
 * @param {number} p.nowMs
 * @param {object} p.terminals          /config/cardTerminals
 * @param {object|object[]} p.events    today's /pos/paymentEvents
 * @param {Object<string,object>} p.perTid tid → { records, latest, staffSlips, jobsToday }
 * @returns {{ dayYmd: string, tills: object[], unmapped: object[] }}
 */
function assessTills({ nowMs, terminals, events, perTid = {} }) {
  const dayYmd = sastYmd(nowMs);
  const start = sastDayStart(dayYmd);
  const end = start + DAY_MS;
  // POS card legs today, by store/till.
  const pos = new Map();
  for (const e of vals(events)) {
    const at = Number(e.at);
    if (e.method !== "card" || !Number.isFinite(at) || at < start || at >= end || !Number.isInteger(e.amount)) continue;
    const k = `${e.storeId}/${e.tillId}`;
    const cur = pos.get(k) || { count: 0, cents: 0 };
    cur.count += e.amount > 0 ? 1 : 0;
    cur.cents += e.amount;
    pos.set(k, cur);
  }
  const claimed = new Set();
  const tills = [];
  for (const [tid, row] of Object.entries(terminals || {})) {
    if (!row || typeof row !== "object" || !row.storeId || isRetiredTerminal(row)) continue;
    const here = tillAt(row, nowMs) || {};
    const storeId = here.storeId || row.storeId;
    const tillId = here.tillId || row.tillId;
    const key = `${storeId}/${tillId}`;
    claimed.add(key);
    const p = perTid[tid] || {};
    const source = reportSource(row);
    // "Closed today" fits these shops: from 28 Nov to 4 Dec every FNB batch
    // closed 17:19–17:58, the photo slips ~17:30 and the portal day at 23:59,
    // so nothing settles between midnight and opening or after the 18:45 alert
    // (architect review, #1107).
    // TODAY'S REPORT = records whose batch CLOSED today, newest revision per
    // printed batch, a record displaced by a later report skipped.
    const today = vals(p.records).filter((r) => {
      const c = Number(r.slip && r.slip.closedAt);
      return !r.displacedBy && Number.isFinite(c) && c >= start && c < end;
    });
    const byBatch = new Map();
    for (const r of today) {
      const b = String(r.printedBatchNo ?? r.batchNo ?? r.batchKey);
      const cur = byBatch.get(b);
      if (!cur || Number(r.submittedAt || 0) > Number(cur.submittedAt || 0)) byBatch.set(b, r);
    }
    const reports = [...byBatch.values()];
    let count = 0, cents = 0, countKnown = true;
    for (const r of reports) {
      if (Number.isInteger(r.slip.txnCount)) count += r.slip.txnCount; else countKnown = false;
      if (Number.isInteger(r.slip.totalCents)) cents += r.slip.totalCents;
    }
    const lastAt = Math.max(0, ...vals(p.latest).concat(vals(p.records)).map((r) => Number(r.submittedAt) || 0));
    const slips = vals(p.staffSlips);
    const posDay = pos.get(key) || { count: 0, cents: 0 };
    let status;
    if (reports.length) status = "reported";
    else if (slips.length || Number(p.jobsToday) > 0) status = "arrived-unread";
    else if (posDay.cents === 0 && posDay.count === 0) status = "no-sales";
    else status = "missing";
    tills.push({
      tid, label: here.label || row.label || key, storeId, tillId, source, how: HOW[source] || source,
      status, reportCount: countKnown ? count : null, reportCents: reports.length ? cents : null,
      posCount: posDay.count, posCents: posDay.cents, lastReportAt: lastAt || null,
      reportedVia: [...new Set(reports.map((r) => r.capturedVia).filter(Boolean))],
    });
  }
  // POS card money on a till no machine stands on: said, never dropped.
  const unmapped = [...pos.entries()].filter(([k, v]) => !claimed.has(k) && v.cents !== 0).map(([k, v]) => ({ key: k, ...v }));
  tills.sort((a, b) => a.label.localeCompare(b.label));
  return { dayYmd, tills, unmapped };
}

/** True when a till should have reported today and has not: it took card money and nothing arrived. */
const notReported = (t) => t.status === "missing" || t.status === "arrived-unread";

function tillLine(t, nowMs) {
  const posTxt = `POS ${t.posCount} card payment${t.posCount === 1 ? "" : "s"}, ${formatCents(t.posCents)}`;
  const last = `last report ${whenText(t.lastReportAt, nowMs)}`;
  if (t.status === "reported") {
    const rep = `${t.reportCount == null ? "?" : t.reportCount} payment${t.reportCount === 1 ? "" : "s"}, ${formatCents(t.reportCents)}`;
    const diff = t.reportCents - t.posCents;
    return `${t.label}: REPORTED. ${rep} (${posTxt}${diff ? `; differs by ${formatCents(Math.abs(diff))}` : ""}). ${last}. [${t.how}]`;
  }
  if (t.status === "no-sales") return `${t.label}: no card sales today, nothing to report. ${last}. [${t.how}]`;
  if (t.status === "arrived-unread") return `${t.label}: NOT REPORTED: a slip arrived but no total has been read yet. ${posTxt}. ${last}. [${t.how}]`;
  return `${t.label}: NOT REPORTED. ${posTxt}. ${last}. [${t.how}]`;
}

/**
 * The 18:00 report.
 * @param {object} a       assessTills' answer
 * @param {object} portal  { line } — the SimplyBLU pull's state in one line, or null
 */
function dailyReport(a, nowMs, portal = null) {
  const active = a.tills;
  const rep = active.filter((t) => t.status === "reported").length;
  const miss = active.filter(notReported);
  const subject = `[S26-SIMPLYBLU] Tills ${a.dayYmd}: ${rep} reported${miss.length ? `, ${miss.length} NOT reported` : ""}`;
  const lines = [
    `Card machines on ${a.dayYmd}, as at ${whenText(nowMs, nowMs)} SAST.`,
    "",
    ...active.map((t) => `- ${tillLine(t, nowMs)}`),
  ];
  if (a.unmapped.length) {
    lines.push("", "Card sales on a till with no card machine registered:");
    for (const u of a.unmapped) lines.push(`- ${u.key}: ${u.count} card payment${u.count === 1 ? "" : "s"}, ${formatCents(u.cents)}`);
  }
  if (portal && portal.line) lines.push("", `SimplyBLU: ${portal.line}`);
  lines.push("", "\"Reported\" means the till's own report (slip email, slip photo or SimplyBLU) reached Card Recon with a batch closing today. A till that has not reported by 18:45 gets its own email, once a day.");
  return { subject, text: lines.join("\n") };
}

/**
 * The same-day alert: tills that took card money and have not reported, minus
 * those already named today. Null when there is nothing new to say.
 */
function sameDayAlert(a, nowMs, alreadyAlerted = [], portal = null) {
  const done = new Set(alreadyAlerted);
  const fresh = a.tills.filter((t) => notReported(t) && !done.has(t.tid));
  if (!fresh.length) return null;
  const names = fresh.map((t) => t.label).join(", ");
  const lines = [
    `These tills took card money today (${a.dayYmd}) but their report has not reached Card Recon by ${whenText(nowMs, nowMs)} SAST:`,
    "",
    ...fresh.map((t) => `- ${tillLine(t, nowMs)}`),
  ];
  if (portal && portal.line && fresh.some((t) => t.source === "portal")) lines.push("", `SimplyBLU: ${portal.line}`);
  lines.push("", "Each till is named once a day; this is not repeated tonight.");
  return { subject: `[S26-SIMPLYBLU] Till not reported today: ${names}`, text: lines.join("\n"), tids: fresh.map((t) => t.tid) };
}

async function readTillInputs(db, { nowMs }) {
  const dayYmd = sastYmd(nowMs);
  const start = sastDayStart(dayYmd);
  const terminals = (await db.ref("config/cardTerminals").once("value")).val() || {};
  const events = (await db.ref("pos/paymentEvents").orderByChild("at").startAt(start).endAt(start + DAY_MS - 1).once("value")).val() || {};
  const perTid = {};
  for (const [tid, row] of Object.entries(terminals)) {
    if (!row || typeof row !== "object" || !row.storeId || isRetiredTerminal(row)) continue;
    if (!SAFE_KEY.test(tid) || !SAFE_KEY.test(String(row.storeId))) continue;
    const base = `card_batches/${row.storeId}/${tid}`;
    const [records, latest, staffSlips, jobsToday] = await Promise.all([
      db.ref(base).orderByChild("slip/closedAt").startAt(start - DAY_MS).once("value").then((s) => s.val()),
      db.ref(base).orderByChild("slip/closedAt").limitToLast(3).once("value").then((s) => s.val()),
      db.ref(`card_batch_overrides/staff_slips/${row.storeId}/${tid}/${dayYmd}`).once("value").then((s) => s.val()),
      db.ref(`card_batch_jobs_count/${tid}/${dayYmd}`).once("value").then((s) => s.val()),
    ]);
    perTid[tid] = { records, latest, staffSlips, jobsToday };
  }
  return { terminals, events, perTid };
}

module.exports = { assessTills, dailyReport, sameDayAlert, notReported, readTillInputs, whenText, sastYmd };
