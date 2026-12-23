// ─── ENGINE of AutoSolveHistory.jsx ───
// Moved out of AutoSolveHistory.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useAutoSolveHistoryEngine: the solve history and its Undo
import { useState } from "react";
import { ref, update } from "firebase/database";
import { database, auth } from "../../firebase";
import { serverNowMs } from "../../utils/serverTime";
import { useSolvedLog, markSolvedUndone } from "./solvedLogStore";
import { undoSneakerRequest } from "./missingActions";

/*@lift core1*/

const SEED_RE = /^stock\/(hub3|hub2|marathon-pe|trophy|concrete|marathon-pine)\/([^/]+)\/[^/]+$/;
const BLOCK_RE = /^settings\/autosolve\/blocked\/(sneakers|clothing)\/[^.#$[\]/]{1,120}$/;

/** Undo one auto-solve row. → { ok, msg? }. Exported for the test. */
export async function undoAutoSolveRow(u, { undo = undoSneakerRequest, write = (patch) => update(ref(database), patch), mark = markSolvedUndone, now = serverNowMs, uid = () => auth.currentUser?.uid || null } = {}) {
  const seedPaths = (u.seedPaths || []).filter((p) => { const m = SEED_RE.exec(String(p)); return !!m && m[2] === u.pid; });
  const ids = u.requestIds || [];
  if (ids.length) {
    const r = await undo({ requestIds: ids, seedPaths, seat: u.seat || null, refusePicking: true });
    if (!r.ok) return r;
  }
  // The pattern block must land, or a later product auto-solves the same way:
  // a failure here is a retryable Undo (the requests above are already
  // cancelled, and a retry finds them so).
  if (typeof u.blockPath === "string" && BLOCK_RE.test(u.blockPath)) {
    try { await write({ [u.blockPath]: { at: now(), by: uid(), pid: u.pid } }); } catch (e) { return { ok: false, retry: true, msg: `Undone, but couldn't stop the pattern — tap Undo again. (${e?.message || "error"})` }; }
  }
  try { await mark(u.key, { at: now(), by: uid() }); } catch (e) { return { ok: false, retry: true, msg: `Couldn't mark it undone — tap Undo again. (${e?.message || "error"})` }; }
  return { ok: true };
}

const when = (at) => (at ? new Date(at).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");/*@end core1*/

export {
  SEED_RE, BLOCK_RE, when,
};

export function useAutoSolveHistoryEngine({ canUndo = true }) {/*@lift useAutoSolveHistoryEngine*/
  const log = useSolvedLog(true);
  const [ui, setUi] = useState({});
  const rows = [...log.entries].sort((a, b) => (b.at || 0) - (a.at || 0));
  const onUndo = async (u) => {
    if (ui[u.key]?.busy) return;
    setUi((m) => ({ ...m, [u.key]: { busy: true } }));
    const r = await undoAutoSolveRow(u);
    setUi((m) => ({ ...m, [u.key]: { busy: false, err: r.ok ? null : r.msg, done: r.ok } }));
  };/*@end useAutoSolveHistoryEngine*/
  return {
    log, ui, setUi, rows, onUndo,
  };
}
