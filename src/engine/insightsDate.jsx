// ─── ENGINE: Insights: stepping the period back and forward (InsightsDatePicker) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import {
  dateStrToLocal,
} from "./core";

export function useInsightsDateEngine({ mode, setMode, dateStr, setDateStr }) {/*@lift useInsightsDateEngine*/
  const navigate = (delta) => {
    const base = dateStrToLocal(dateStr);
    if (mode === "day")   base.setDate(base.getDate() + delta);
    if (mode === "week")  base.setDate(base.getDate() + delta * 7);
    if (mode === "month") base.setMonth(base.getMonth() + delta);
    if (mode === "year")  base.setFullYear(base.getFullYear() + delta);
    const y  = base.getFullYear();
    const mo = String(base.getMonth() + 1).padStart(2, "0");
    const d  = String(base.getDate()).padStart(2, "0");
    setDateStr(`${y}-${mo}-${d}`);
  };/*@end useInsightsDateEngine*/
  return {
    navigate,
  };
}
