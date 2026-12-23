// ─── ENGINE of PhotoQueuePill.jsx ───
// Moved out of PhotoQueuePill.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// usePhotoQueuePillEngine: how many photos still wait to be sent
import { useEffect } from "react";
import { useSavingProducts, outbox, startProductOutbox } from "./outboxBrowser";
import { photosPending } from "./outboxCore";
import { setUpdateBusy } from "../update/updateChecker.js";

/*@lift core1*/

export function photoQueueLabel(n) {
  if (!n) return null;
  return n === 1 ? "1 photo uploading" : `${n} photos uploading`;
}/*@end core1*/

export function usePhotoQueuePillEngine() {/*@lift usePhotoQueuePillEngine*/
  // Started at app start, not only on the Add Product screen: after a reload
  // the queue must resume on whatever screen the phone opens.
  useEffect(() => { startProductOutbox(); }, []);
  const drafts = useSavingProducts();
  const n = photosPending(drafts);
  const hold = outbox.holdsReload();
  useEffect(() => { setUpdateBusy("product-outbox", hold); }, [hold]);
  useEffect(() => () => setUpdateBusy("product-outbox", false), []);
  const waiting = drafts.some((d) => d.error && d.error.retrying);
  const label = photoQueueLabel(n);/*@end usePhotoQueuePillEngine*/
  return {
    drafts, n, hold, waiting, label,
  };
}
