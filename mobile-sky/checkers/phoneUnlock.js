// Stands in for src/device/phoneUnlock.js. The Face ID / fingerprint lock belongs to a real account, so the phone is told that
// NOBODY is signed in, and "turn it on" is never sent: nothing can be kept for anyone. The phone still answers with the name of
// what it has, so the switch is there to see; pressing it says why it does nothing here.
import { useSyncExternalStore } from "react";
const NONE = { name: "", on: false }; let state = NONE; const watchers = new Set();
const shell = () => window.skyLock || window.webkit?.messageHandlers?.skyLock || null;
export function tellPhoneWhoIsIn(_uid, onSignOut) {
  if (!shell()) return;
  window.skyLockTell = (s) => { if (s.signOut) { onSignOut?.(); return; } state = { name: String(s.name || ""), on: false }; watchers.forEach((f) => f()); };
  try { shell().postMessage(JSON.stringify({ user: null })); } catch { /* the lock stays as it is */ }
}
export const usePhoneUnlock = () => useSyncExternalStore((f) => { watchers.add(f); return () => watchers.delete(f); }, () => state, () => NONE);
export const askPhoneUnlock = () => window.__checkersNote("This lock works with a staff account only. The made-up shop has none, so it stays off here.");
