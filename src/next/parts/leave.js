// Who has unsaved work, and the question before it is lost (S145-REDESIGN).
// No React parts here, so nav.jsx can use it. The alert is drawn by <LeaveAlert /> (leaveguard.jsx).
import { useSyncExternalStore } from "react";
import { setUpdateBusy } from "../../update/updateChecker";

let guards = [], ask = null, passing = false, hosts = 0, seq = 0; const subs = new Set(); const tell = () => subs.forEach((f) => f());
const sub = (f) => { subs.add(f); return () => subs.delete(f); };
export const currentAsk = () => ask;
export const useAsk = () => useSyncExternalStore(sub, currentAsk);
export const anyDirty = () => guards.some((g) => g.dirty);
export const useDirty = () => useSyncExternalStore(sub, anyDirty);
export const hostAsk = () => { hosts++; return () => { hosts--; }; };

/** screen: the id of the screen it is in. words(): { title, message, leaveText }. Returns the guard; call off() when it is clean or gone. */
export function addGuard({ screen, words, onDiscard }) {
  const key = `nx-form-${++seq}`; const g = { screen: String(screen), words, onDiscard, dirty: true, release() { if (g.dirty) { g.dirty = false; setUpdateBusy(key, false); tell(); } }, off() { g.release(); guards = guards.filter((x) => x !== g); } };
  guards = [...guards, g]; setUpdateBusy(key, true); tell(); return g;
}
const inside = (g, id) => g.screen === String(id) || g.screen.startsWith(`${id}:`);       // "12:3" is a detail beside the list on screen 12

/** May these screens go? true: go on. false: the person is being asked, and `go(ids of the screens whose work is dropped)` runs if they
 *  choose to discard. what: a list of screen ids, or one guard. */
export function mayLeave(what, go) {
  if (passing) return true;
  const hit = guards.filter((g) => g.dirty && (Array.isArray(what) ? what.some((id) => inside(g, id)) : g === what)); if (!hit.length) return true;
  const leave = () => {
    ask = null; hit.forEach((g) => { g.release(); g.onDiscard?.(); }); tell();
    passing = true; try { go(hit.map((g) => g.screen)); } finally { passing = false; }
  };
  const words = hit[hit.length - 1].words();
  if (!hosts) { if (window.confirm(`${words.title}\n${words.message}`)) leave(); return false; }     // the alert is not on the page: still never lose work unasked
  ask = { ...words, stay() { ask = null; tell(); }, leave }; tell(); return false;
}
