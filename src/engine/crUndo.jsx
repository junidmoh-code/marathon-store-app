// ─── ENGINE: undoing a clothing refill ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState } from "react";

export function useCRUndoEngine({ batch, onUndo }) {/*@lift useCRUndoEngine*/
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await onUndo(batch);
      if (res?.errors?.length) alert(`Undo: ${res.ok} line(s) reversed, ${res.fail} kept — ${res.errors.join("; ")}`);
    } catch (e) {
      alert("Undo failed — check your connection and try again.");
      console.warn("CR undo failed:", e);
    } finally {
      setBusy(false);
    }
  };/*@end useCRUndoEngine*/
  return {
    busy, setBusy, run,
  };
}
