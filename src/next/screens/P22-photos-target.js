// The publishing target while the Concrete House Style panel is open (S145-REDESIGN, P22).
// publishTarget.js holds ONE target for every screen, and another screen (P23's publishing) may stay open in the stack.
// So: remember the target found on opening, point it at Concrete (approveImage refuses anything else), and on closing
// put back exactly what was found. While a publish holds the target, setPublishTarget throws: nothing is forced, and
// the panel's Approve stays off with the old message.
import { publishTarget, setPublishTarget, TargetBusyError } from "../../components/shopify/publishTarget";

export const BUSY_TEXT = new TargetBusyError().message;   // "A publish is still running — wait for it to finish before switching store."

/** Point the target at Concrete. Returns { busy, restore }: busy is the message when it could not be moved. */
export function enterConcrete() {
  const found = publishTarget();
  try { setPublishTarget("concrete"); }
  catch (e) { return { busy: e instanceof TargetBusyError ? e.message : String(e?.message || e), restore: () => {} }; }
  let done = false;
  const restore = () => {
    if (done) return; done = true;
    try { setPublishTarget(found); } catch { /* held by a running op: it finishes on its own store, as today */ }
  };
  return { busy: null, restore };
}
