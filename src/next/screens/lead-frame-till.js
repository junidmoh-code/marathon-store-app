// ─── WHAT IS STILL WAITING FOR THE TILL (S145-REDESIGN, newapp/lead-device) ───
// Only for the note while sending is switched off in here (BtHandoffStatus). It reads the tablet's own waiting list and
// changes nothing in it. An order older than MAX_AGE_MS is never sent any more: today's app drops it at its next try
// (btHandoff/queue.js, expire). So it is not counted, and it alone does not bring the note up. It is not dropped here.
import { FAIL_AFTER_MS, readPairing } from "../../btHandoff/handoff.js";
import { MAX_AGE_MS, createQueue } from "../../btHandoff/queue.js";

/** s: the hand-off's own status. list: every waiting entry on this tablet. shop: the paired till's shop. → how many can still go, and whether to say so. */
export function tillWaiting(s, list, shop, now) {
  const mine = list.filter((e) => e?.payload?.order?.destShop === shop), live = mine.filter((e) => e.queuedAt >= now - MAX_AGE_MS), old = mine.length - live.length;
  const n = Math.max(0, s.pending - old);
  // Without old ones the status is right by itself. With them it was their age that counted: look at the others' own.
  // More waiting than the list holds: the storage is full and the rest is in memory only, which today's app reports at once.
  const late = old ? live.some((e) => now - e.queuedAt > FAIL_AFTER_MS) || n > live.length : !!s.failing;
  return { n, show: !!s.enabled && (!!s.needsRepair || (n > 0 && late)) };
}
export const readTillWaiting = (s) => tillWaiting(s, createQueue().list(), readPairing()?.shop, Date.now());
