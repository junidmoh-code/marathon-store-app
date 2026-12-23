// ─── ENGINE: AI name suggestions to approve or reject ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useMemo } from "react";
import { ref, update } from "firebase/database";
import { httpsCallable } from "firebase/functions";
import { database, functions } from "../firebase";
import { serverNowMs } from "../utils/serverTime";
import {
  updateProductName, useNameProposals, NAME_HIGH_CONFIDENCE,
} from "./core";

export function useNameReviewEngine({ products }) {/*@lift useNameReviewEngine*/
  const proposals = useNameProposals();
  const [edits, setEdits]   = useState({});     // id → edited name (overrides the suggestion)
  const [busyId, setBusyId] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [runN, setRunN]     = useState(20);
  const [runBusy, setRunBusy] = useState(false);
  const [runMsg, setRunMsg] = useState(null);

  // Pending rows (undecided), highest-confidence first.
  const pending = useMemo(() => Object.entries(proposals || {})
    .filter(([, v]) => v && v.status !== "approved" && v.status !== "rejected")
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => (b.confidence || 0) - (a.confidence || 0)), [proposals]);
  const decidedCount = useMemo(() => Object.values(proposals || {}).filter(v => v && (v.status === "approved" || v.status === "rejected")).length, [proposals]);
  const highCount = pending.filter(r => (r.confidence || 0) >= NAME_HIGH_CONFIDENCE).length;

  const finalName = (row) => (edits[row.id] ?? row.suggested ?? "").trim();

  const approve = async (row) => {
    const name = finalName(row);
    if (!name) return false;
    setBusyId(row.id);
    try {
      // row.current is the outgoing name the proposal was raised against.
      await updateProductName(row.id, name, { id: row.id, name: row.current });
      await update(ref(database, `aiAssistant/nameProposals/${row.id}`), { status: "approved", appliedName: name, decidedAt: serverNowMs() });
      return true;
    } catch (e) { setRunMsg(`Approve failed for “${row.current || row.id}”: ${e?.message || e}`); return false; }
    finally { setBusyId(null); }
  };
  const reject = async (row) => {
    setBusyId(row.id);
    try { await update(ref(database, `aiAssistant/nameProposals/${row.id}`), { status: "rejected", decidedAt: serverNowMs() }); }
    catch (e) { setRunMsg(`Reject failed for “${row.current || row.id}”: ${e?.message || e}`); }
    finally { setBusyId(null); }
  };
  const approveAllHigh = async () => {
    setBulkBusy(true);
    let okN = 0, failN = 0;
    try { for (const r of pending.filter(r => (r.confidence || 0) >= NAME_HIGH_CONFIDENCE)) { (await approve(r)) ? okN++ : failN++; } }
    finally { setBulkBusy(false); setRunMsg(`Approved ${okN}${failN ? `, ${failN} failed (see above)` : ""}.`); }
  };
  const approveAll = async () => {
    if (!pending.length) return;
    if (!window.confirm(`Approve ALL ${pending.length} suggestions? This renames those products to the suggested names.`)) return;
    setBulkBusy(true);
    let okN = 0, failN = 0;
    try { for (const r of pending) { (await approve(r)) ? okN++ : failN++; } }
    finally { setBulkBusy(false); setRunMsg(`Approved ${okN}${failN ? `, ${failN} failed (see above)` : ""}.`); }
  };
  const runAI = async () => {
    setRunBusy(true); setRunMsg(`Running AI on the next ${runN} products…`);
    try {
      const res = await httpsCallable(functions, "cleanProductNames")({ limit: Number(runN) || 20 });
      const d = res?.data || {};
      setRunMsg(`Done — ${d.processed} suggested, ${d.failed} failed (≈ $${Number(d.totalCostUSD || 0).toFixed(4)}).`);
    } catch (e) {
      const m = String(e?.message || e);
      setRunMsg(`Couldn't run: ${m}${m.toLowerCase().includes("not-found") || m.toLowerCase().includes("internal") ? " — is cleanProductNames deployed?" : ""}`);
    } finally { setRunBusy(false); }
  };/*@end useNameReviewEngine*/
  return {
    proposals, edits, setEdits, busyId, setBusyId, bulkBusy, setBulkBusy, runN, setRunN, runBusy, setRunBusy, runMsg, setRunMsg, pending, decidedCount,
    highCount, finalName, approve, reject, approveAllHigh, approveAll, runAI,
  };
}
