// ─── "WRITTEN OFF AFTER REFUSAL" — what the super-admin card shows ───────────
// The records are written by the hourly scan (functions/lib/refusal-writeoff.cjs)
// at /refill_engine/refusalWriteoffs/{id} whenever a location refused one size
// REFUSAL_WRITEOFF_REJECTS times in a row with no stock movement of that size there, and its count was erased. This file turns
// them into card rows: product, size, location, units, who refused and when.
// Pure — the screen only draws what this returns, and the test pins that it
// reads exactly the fields the engine writes.

import { nameOf } from "./sectionRouting";

// The write-off threshold, as the card words it. The ONE source is
// functions/lib/refusal-writeoff.cjs MIN_REJECTS (Junid, 5 Dec 2026: 3 rejects
// in a row with no stock movement, replacing 2 different days);
// refusalWriteoffThreshold.test.js fails if they differ.
export const REFUSAL_WRITEOFF_REJECTS = 3;
// Kept for older imports: the day threshold until 5 Dec 2026.
export const REFUSAL_WRITEOFF_DAYS = 2;

const LOC = { hub1: "Hub 1", hub2: "Hub 2", central: "Central", "marathon-pe": "Marathon PE", trophy: "Trophy" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const locName = (l) => LOC[l] || nameOf(l);   // any other location is named by the network registry
export const dayLabel = (d) => {
  const [, m, day] = String(d || "").split("-");
  return m ? `${Number(day)} ${MON[Number(m) - 1]}` : String(d || "");
};

// Who said no, in words. The Central queue records the account; so does
// Hub 2's "out of stock" on a shop order since 2026-09-23 (the scan copies it
// into resolvedBy). Refusals from before then recorded only the hub — name the
// hub and say no person was recorded, rather than invent a name.
export function refuserLabel(r, loc) {
  if (r?.byName) return r.byName;
  if (r?.byRole) return `${r.byRole} account`;
  const where = r?.byLoc || loc;
  return where ? `${locName(where)} staff (no name recorded)` : "no name recorded";
}

export function writeoffRows(value) {
  const list = Object.entries(value || {})
    .map(([id, r]) => (r && typeof r === "object" ? { ...r, id: r.id || id } : null))
    .filter(Boolean);
  const rows = list.map((r) => {
    const refusals = Array.isArray(r.refusals) ? r.refusals.filter(Boolean) : Object.values(r.refusals || {}).filter(Boolean);
    return {
      id: r.id,
      pid: r.pid,
      productName: r.productName || r.pid,
      size: r.size && r.size !== "_" && r.size !== "Free Size" ? r.size : "one size",
      location: locName(r.loc),
      units: Number(r.qty) || 0,
      left: typeof r.after === "number" ? r.after : null,
      writtenAtMs: Number(r.writtenAtMs) || Date.parse(r.writtenAt || "") || 0,
      refusals: refusals.map((x) => ({
        when: dayLabel(x.day), who: refuserLabel(x, r.loc), forShop: x.dest ? locName(x.dest) : null,
        // The phone's FIRST 4 characters — the same 4 its Mirror Fleet label
        // ends with ("Android Chrome · browser · 2964"; the full id is on that
        // row too). Recorded since 2026-09-25; null before.
        device: typeof x.byDeviceId === "string" && x.byDeviceId ? x.byDeviceId.slice(0, 4) : null,
      })),
    };
  });
  rows.sort((a, b) => b.writtenAtMs - a.writtenAtMs || a.productName.localeCompare(b.productName));
  return rows;
}

// Headline for the stat card: write-offs in the last `days` days.
export function recentCount(rows, nowMs, days = 30) {
  return rows.filter((r) => nowMs - r.writtenAtMs <= days * 864e5).length;
}

// ─── THE DAILY EMAIL'S STATUS (2026-09-23) ────────────────────────────────────
// The 23 Sep digest was logged as sent and never arrived — and nothing said
// so. The digest function now asks Google whether the email left and records
// the answer at /refill_engine/refusalWriteoffDigestStatus; this turns it into
// the one line the card shows. tone: "ok" | "warn" | "fail" (fail = red on
// the Health stat card too). Google gives no inbox receipt for these emails —
// on 23 Sep it raised the alert and the email still never came — so the best
// "ok" says exactly what is known: Google raised the email alert, and no more.
const DIGEST_STALE_MS = 26 * 3600e3;   // the digest runs daily at 19:40
function sastStamp(ms) {
  const d = new Date(ms + 2 * 3600e3);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}
export function digestStatusLine(status, nowMs) {
  if (!status || typeof status !== "object" || !Number(status.atMs)) {
    return { tone: "warn", text: "The daily email has not been checked yet — the check runs with the next digest at 19:40." };
  }
  const at = sastStamp(Number(status.atMs));
  // GMAIL'S ANSWER FIRST (1 Nov 2026): the mini sends the digest over Gmail
  // SMTP to the inbox Junid reads and records Gmail's reply. A receipt beats
  // every Monitoring state, a stale "checking" included (CodeRabbit #831); an
  // unsent mail carried over a quiet day is still shown (pendingCount).
  const m = status.mail;
  const mailRun = status.outcome === "sent" || status.outcome === "nothing_new" || status.outcome === "no_records";
  if (m && typeof m === "object" && mailRun && nowMs - Number(status.atMs) <= DIGEST_STALE_MS) {
    const n0 = Number(status.count) || Number(status.pendingCount) || 0;
    const what0 = `${n0} write-off${n0 === 1 ? "" : "s"}`;
    const mAt = sastStamp(Number(status.pendingAtMs) || Number(status.atMs));
    if (m.state === "sent") return { tone: "ok", text: `Emailed ${what0} to ${m.to} at ${sastStamp(Number(m.atMs) || Number(status.atMs))} — Gmail accepted it${m.messageId ? ` (${m.messageId})` : ""}.` };
    if (m.state === "failed") return { tone: "fail", text: `The ${mAt} email with ${what0} to ${m.to} has NOT gone out after ${m.attempts || "several"} tries: ${m.why || "unknown"} — the mini retries hourly. The full list is below.` };
    if (m.state === "retrying") return { tone: "warn", text: `The ${mAt} email with ${what0} has not gone yet (try ${m.attempts}: ${m.why || "unknown"}) — the mini tries again every 10 minutes.` };
    if (m.state === "queued" && nowMs - (Number(status.pendingAtMs) || Number(status.atMs)) > 30 * 60e3) {
      return { tone: "fail", text: `The ${mAt} email with ${what0} is still waiting for the Mac mini to send it — check that the mini is on (com.marathon.writeoffdigestmail).` };
    }
    if (m.state === "queued") return { tone: "warn", text: `The ${mAt} email with ${what0} is queued — the Mac mini sends it within 10 minutes.` };
  }
  // A check that never finished says so, however old — it is not "never ran".
  if (status.outcome === "sent" && status.delivery?.state === "checking" && nowMs - Number(status.atMs) > 15 * 60e3) {
    return { tone: "fail", text: `The ${at} email check never finished — the run was cut off, so whether the email left is unknown.` };
  }
  if (nowMs - Number(status.atMs) > DIGEST_STALE_MS) {
    return { tone: "fail", text: `The daily email has not run since ${at} — nothing has been sent since then.` };
  }
  // Junid's quiet rule (26 Nov 2026): the digest is kept here, never emailed.
  if (status.outcome === "held") return { tone: "ok", text: `Not emailed (the owner's quiet rule): ${Number(status.count) || 0} write-off(s) on ${at} are in the list below.` };
  if (status.outcome === "error") return { tone: "fail", text: `The daily email failed on ${at}: ${status.why || "unknown error"}. Nothing was sent.` };
  if (status.outcome === "nothing_new" || status.outcome === "no_records") return { tone: "ok", text: `Nothing new to email on ${at}.` };
  // Any other non-sent outcome (e.g. no_channel_delivered) is a failure, never
  // "nothing new" (CodeRabbit, #644).
  if (status.outcome !== "sent") return { tone: "fail", text: `The daily email on ${at} did NOT go out (${status.outcome || "unknown outcome"}). The full list is below.` };
  const d = status.delivery || {};
  const n = Number(status.count) || 0;
  const what = `${n} write-off${n === 1 ? "" : "s"}`;
  if (d.state === "alert_raised") {
    const sentAt = Date.parse(d.alertRaisedAt || "") || Number(status.atMs);
    return { tone: "ok", text: `Google raised the email with ${what} to ${d.to} at ${sastStamp(sentAt)}. Google does not confirm it reached the inbox — if it is not there, look in spam for “Written off after refusal”.` };
  }
  if (d.state === "checking") {
    return { tone: "warn", text: `Checking whether the ${at} email with ${what} left Google…` };
  }
  if (d.state === "not_sent") return { tone: "fail", text: `The ${at} email with ${what} did NOT go out: ${d.why || "unknown"}. The full list is below.` };
  return { tone: "warn", text: `Could not confirm the ${at} email with ${what} left Google: ${d.why || "no answer"}.` };
}
