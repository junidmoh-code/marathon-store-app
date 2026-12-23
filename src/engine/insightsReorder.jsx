// ─── ENGINE: Insights report: AI Reorder (two listeners; analyzeReorderNeeds is paid, the owner only) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useMemo } from "react";
import { ref, onValue } from "firebase/database";
import { httpsCallable } from "firebase/functions";
import { database, functions } from "../firebase";
import { usePermissions } from "../components/PermissionsContext";

export function useInsightReorderEngine({ productPhotoMap }) {/*@lift useInsightReorderEngine*/
  const { isSuperAdmin } = usePermissions();
  const [status, setStatus]   = useState(null);
  const [latest, setLatest]   = useState(null);
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [latestLoaded, setLatestLoaded] = useState(false);
  const [triggering,   setTriggering]   = useState(false);
  const [triggerError, setTriggerError] = useState(null);

  // ── Subscribe to both RTDB nodes for the duration of the tab's mount.
  // Cancel callbacks (third arg to onValue) ensure statusLoaded/latestLoaded
  // flip even when Firebase denies the read, so the tab never hangs on
  // "Loading…" forever. CR finding #1.
  useEffect(() => {
    const u1 = onValue(
      ref(database, "insights/reorderPlan/status"),
      snap => { setStatus(snap.val()); setStatusLoaded(true); },
      err  => { console.warn("reorderPlan/status read error:", err.message); setStatusLoaded(true); }
    );
    const u2 = onValue(
      ref(database, "insights/reorderPlan/latest"),
      snap => { setLatest(snap.val()); setLatestLoaded(true); },
      err  => { console.warn("reorderPlan/latest read error:", err.message);  setLatestLoaded(true); }
    );
    return () => { u1(); u2(); };
  }, []);

  const runAnalysis = (force = false) => {
    setTriggering(true);
    setTriggerError(null);
    const callable = httpsCallable(functions, "analyzeReorderNeeds");
    callable(force ? { force: true } : {}).catch(err => {
      const code = err.code || "";
      // deadline-exceeded ≈ "still working" — expected for real runs.
      if (code === "deadline-exceeded" || code === "functions/deadline-exceeded") return;
      setTriggerError(err.message || "Failed to start analysis.");
    });
    // Re-enable the button after ~2 s. By then the function has either rejected
    // at the gate (catch above fires) or written state:"running" (subscription
    // updates the UI). Re-clicking after the lock is held just gets rejected.
    setTimeout(() => setTriggering(false), 2000);
  };

  // ── Display helpers (scoped to this component to keep them grep-near the JSX).
  const fmtDate = ms => {
    if (!ms) return "—";
    const d = new Date(ms);
    return d.toLocaleDateString("en-ZA", { year:"numeric", month:"short", day:"numeric" })
         + " · " + d.toLocaleTimeString("en-ZA", { hour:"2-digit", minute:"2-digit" });
  };
  const fmtDuration = ms => {
    if (!ms || ms < 0) return "—";
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s}s`;
    return `${Math.floor(s / 60)}m ${s % 60}s`;
  };

  const allLoaded = statusLoaded && latestLoaded;
  const state     = status?.state ?? null;
  const running   = state === "running";
  const errored   = state === "error";
  const hasPlan   = !!(latest && latest.plan);
  const canRun    = isSuperAdmin && !triggering && !running;

  // ── Action / priority styling. Kept inline so the badge meaning is visible
  // when reading the JSX below.
  const ACTION_STYLE = {
    reorder:    { label: "Reorder",    bg: "rgba(34,197,94,.12)",  border: "rgba(34,197,94,.5)",  color: "#86EFAC" },
    review:     { label: "Review",     bg: "rgba(245,158,11,.12)", border: "rgba(245,158,11,.5)", color: "#FCD34D" },
    slow_mover: { label: "Slow mover", bg: "rgba(251,146,60,.12)", border: "rgba(251,146,60,.5)", color: "#FDBA74" },
    skip:       { label: "Skip",       bg: "rgba(255,255,255,.04)", border: "rgba(255,255,255,.18)", color: "rgba(255,255,255,.5)" },
  };
  const PRIORITY_COLOR = { high: "#F87171", medium: "#F59E0B", low: "rgba(255,255,255,.45)" };
  const ACTION_ORDER   = ["reorder", "review", "slow_mover", "skip"];
  const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };

  // ── Group + sort recommendations once per plan change.
  const groupedRecs = useMemo(() => {
    if (!hasPlan || !Array.isArray(latest.plan.recommendations)) return {};
    const groups = { reorder: [], review: [], slow_mover: [], skip: [] };
    for (const r of latest.plan.recommendations) {
      const action = ACTION_STYLE[r.action] ? r.action : "skip";
      groups[action].push(r);
    }
    for (const k of Object.keys(groups)) {
      groups[k].sort((a, b) => {
        const ap = PRIORITY_ORDER[a.priority] ?? 9;
        const bp = PRIORITY_ORDER[b.priority] ?? 9;
        if (ap !== bp) return ap - bp;
        return (b.totalSuggested || 0) - (a.totalSuggested || 0);
      });
    }
    return groups;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest && latest.generatedAt]);/*@end useInsightReorderEngine*/
  return {
    isSuperAdmin, status, setStatus, latest, setLatest, statusLoaded, setStatusLoaded, latestLoaded, setLatestLoaded, triggering, setTriggering,
    triggerError, setTriggerError, runAnalysis, fmtDate, fmtDuration, allLoaded, state, running, errored, hasPlan, canRun, ACTION_STYLE, PRIORITY_COLOR,
    ACTION_ORDER, PRIORITY_ORDER, groupedRecs,
  };
}
