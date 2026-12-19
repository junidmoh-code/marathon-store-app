"use strict";
// Two skipped scans in a row are never silent (Junid, 19 Dec 2026).
// Called when a run is skipped. If the run before it was skipped too, a record
// goes to /refill_engine/skipAlert (once per streak) and a REFILL_SCAN_SKIPPED_TWICE
// line is logged. The report route to S0-BRAIN reads that record
// (~/brain/bin/refill-watch.mjs → an ALERT line S0-BRAIN's tick mails).
// Never throws into the scan.

async function noteSkip(db, runId, reason) {
  try {
    const snap = await db.ref("refill_engine/runs").orderByKey().endAt(runId).limitToLast(3).once("value");
    const rows = [];
    snap.forEach((c) => { rows.push([c.key, c.val() || {}]); });
    const prior = rows.filter(([k]) => k < runId).pop();
    if (!prior || !prior[1].skipped) return false;
    const streakStart = prior[0];
    const cur = (await db.ref("refill_engine/skipAlert").once("value")).val();
    if (cur && cur.streakStart === streakStart) return false; // already raised for this streak
    const rec = { streakStart, runId, reason, previousReason: String(prior[1].skipped).slice(0, 200), at: new Date().toISOString() };
    await db.ref("refill_engine/skipAlert").set(rec);
    console.error(`REFILL_SCAN_SKIPPED_TWICE: runs ${streakStart} and ${runId} both skipped — ${reason}`);
    return true;
  } catch (e) {
    console.warn(`skip-watch failed: ${e && e.message}`);
    return false;
  }
}

module.exports = { noteSkip };
