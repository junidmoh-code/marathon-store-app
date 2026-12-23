// ─── ENGINE of AiSpendTab.jsx ───
// Moved out of AiSpendTab.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useAiSpendEngine: what AI runs cost: the last 60 days of the usage log
import { useEffect, useMemo, useState } from "react";
import { ref, onValue, query, orderByKey, limitToLast } from "firebase/database";
import { database } from "../firebase";

/*@lift core1*/

// How many day-buckets to pull. 60 covers "this month and last" — the two
// windows anyone actually asks about — while staying a small, bounded read.
const DAYS = 60;

// The paid run kinds this ledger carries, and how to name them. `kind` is
// written by the function that spent the money; anything unrecognised is shown
// under its raw kind rather than dropped, so a new paid path cannot go
// invisible just because this map was not updated.
const KIND_LABEL = {
  generateProductPhotos: "Product photos",
  generateSocialPosts:   "Social posts",
  analyzeReorderNeeds:   "Reorder analysis",
  cleanProductNames:     "Name cleanup",
  pickupVoice:           "Pickup voice",
  pickupVoiceVocab:      "Pickup voice (vocab)",
};

// A line's cost lives under one of two names depending on which function wrote
// it (estimatedCostUSD for the image/reasoning paths, costUSD for the voice
// ones). Read both rather than showing R0 for half the ledger.
function costOf(row) {
  const v = Number(row?.estimatedCostUSD ?? row?.costUSD ?? 0);
  return Number.isFinite(v) ? v : 0;
}/*@end core1*/
/*@lift core2*/

// Who a line is attributed to, in a form a person can read.
function whoOf(row) {
  if (typeof row?.byEmail === "string" && row.byEmail) return row.byEmail.split("@")[0];
  if (typeof row?.by === "string" && row.by) return row.by.slice(0, 8) + "…";
  return "unknown";
}/*@end core2*/

export {
  DAYS, KIND_LABEL, costOf, whoOf,
};

export function useAiSpendEngine() {/*@lift useAiSpendEngine*/
  const [days, setDays]   = useState(null);   // { "2026-08-23": { pushKey: row } }
  const [error, setError] = useState(null);

  useEffect(() => {
    const q = query(ref(database, "aiAssistant/usage"), orderByKey(), limitToLast(DAYS));
    const unsub = onValue(
      q,
      (snap) => { setDays(snap.val() || {}); setError(null); },
      (err)  => { setError(err.message); setDays({}); },
    );
    return () => unsub();
  }, []);

  // Flatten to rows once, then derive every panel from that. Sorted newest
  // first: the question this screen answers is almost always "what has it cost
  // me lately", not "what did it cost in June".
  const rows = useMemo(() => {
    const out = [];
    for (const [date, bucket] of Object.entries(days || {})) {
      for (const [id, row] of Object.entries(bucket || {})) {
        if (row && typeof row === "object") out.push({ ...row, date, id });
      }
    }
    out.sort((a, b) => (b.at || 0) - (a.at || 0));
    return out;
  }, [days]);

  const totals = useMemo(() => {
    const byPerson = {}, byKind = {};
    let all = 0, images = 0;
    // "This month" is computed from the DATE KEY, not from `at`. The key is the
    // South-African calendar date the run was filed under; `at` is a UTC epoch,
    // and a 01:00 SAST run belongs to the day its key says, not the day UTC
    // thinks it is.
    const monthPrefix = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }).slice(0, 7);
    let month = 0;
    for (const r of rows) {
      const c = costOf(r);
      all += c;
      if (String(r.date).startsWith(monthPrefix)) month += c;
      images += Number(r.imagesGenerated) || 0;
      const who = whoOf(r);
      byPerson[who] = (byPerson[who] || 0) + c;
      const k = KIND_LABEL[r.kind] || r.kind || "other";
      byKind[k] = (byKind[k] || 0) + c;
    }
    const rank = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
    return { all, month, images, byPerson: rank(byPerson), byKind: rank(byKind) };
  }, [rows]);/*@end useAiSpendEngine*/
  return {
    days, setDays, error, setError, rows, totals,
  };
}
