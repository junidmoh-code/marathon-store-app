// Was the small "Updating…" / "Couldn't update" / "Offline" pill shown while
// what is on screen is a copy catching up (resumeFreshness.js). Junid had it
// removed from every screen on 9 Dec 2026 (S46): the catch-up it stands for
// keeps running in the background; only the visible pill is gone.
import { useEffect } from "react";
import { MIRROR_LEGS } from "./nodes";
import { isLegServing } from "./serving";
import { useResumeMarkerState, retryUpdate } from "./resumeFreshness";

const anyLegServing = () => MIRROR_LEGS.some((l) => isLegServing(l.name));

// With no pill there is no "Tap to retry", and that tap was the one thing that
// reopened a socket iOS had left half-open (sharedLiveRead.js). So a catch-up
// that fails retries by itself — the same retry the tap ran — at most once a
// minute.
export const AUTO_RETRY_EVERY_MS = 60 * 1000;
let lastAutoRetryAt = 0;
export function autoRetryIfFailed(state, nowMs = Date.now()) {
  if (state !== "failed" || nowMs - lastAutoRetryAt < AUTO_RETRY_EVERY_MS) return false;
  lastAutoRetryAt = nowMs;
  retryUpdate(nowMs);
  return true;
}
export function _resetAutoRetryForTests() { lastAutoRetryAt = 0; }

export function ResumeUpdatingMarker() {
  // NOTHING IS SHOWN (Junid, 9 Dec 2026: "remove the Updating sign", every
  // screen). The hook still runs: while the copy is behind it asks the mirror
  // for a catch-up at once instead of waiting for the next scheduled pass,
  // and keeps the attempt window — all of it silent now.
  const state = useResumeMarkerState(anyLegServing);
  useEffect(() => {
    autoRetryIfFailed(state);
    if (state !== "failed") return undefined;
    // Still failing a minute later: try again (the state may not change).
    const t = setInterval(() => autoRetryIfFailed(state), AUTO_RETRY_EVERY_MS);
    return () => clearInterval(t);
  }, [state]);
  return null;
}
