// ─── FACE ID / FINGERPRINT, THE PAGE'S SIDE (phone apps only, Junid 26 Dec 2026) ──
// The lock itself is in the phone apps (mobile-sky: Unlock.swift, Unlock.java).
// This page never opens it and has no way to: it says who is signed in, shows
// the switch in Settings, and signs out when the phone asks for that (failed or
// cancelled = the normal sign-in). A browser has no `skyLock`, so on the web
// every function here does nothing.

import { useSyncExternalStore } from "react";

const NONE = { name: "", on: false };
let state = NONE;
const watchers = new Set();
let signOut = null;

const shell = () => {
  if (typeof window === "undefined") return null;
  return window.skyLock || window.webkit?.messageHandlers?.skyLock || null;
};
const say = (msg) => { try { shell()?.postMessage(JSON.stringify(msg)); } catch { /* the lock stays as it is */ } };

/** AuthGate says who is signed in, once that is known: a uid, or null for nobody. */
export function tellPhoneWhoIsIn(uid, onSignOut) {
  if (!shell()) return;
  signOut = onSignOut;
  window.skyLockTell = (s) => {
    if (s.signOut) { signOut?.(); return; }
    state = { name: String(s.name || ""), on: s.on === true };
    watchers.forEach((f) => f());
  };
  say({ user: uid });
}

/** { name: "Face ID", on } — name is empty when this phone has nothing to offer, and in every browser. */
export const usePhoneUnlock = () => useSyncExternalStore((f) => { watchers.add(f); return () => watchers.delete(f); }, () => state, () => NONE);

/** The phone asks for the face or finger itself before it changes anything. */
export const askPhoneUnlock = (on) => say({ on });
