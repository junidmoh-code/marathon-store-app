// COMING BACK TO A SCREEN IS NOT A LOAD (S161 round three, Junid 26 Dec 2026).
//
// The shared live reads (sharedLiveRead.js) keep a node's listener open for a while after its last screen closed, and
// the mirror keeps its answers. A screen that came back was handed them in an effect: it drew itself EMPTY first and
// then drew everything again. This puts the held value in the first render, and stops the second, identical one.
//
// It is never an old copy: the value is the open listener's own (or the mirror's current answer), the same thing the
// effect would have handed over a moment later, so every check an action does today is done on the same data.
import { useRef } from "react";
import { peekLive } from "./sharedLiveRead";

export function useHeldValue() {
  const ref = useRef(null);
  if (ref.current) return ref.current;
  let shown;                       // the snapshot (live) or value (mirror) the first render was drawn from
  let has = false;
  const api = {
    /** useState's initial value: `shape(value)` when something is held, else `empty`. */
    first({ key, on, live, mirrored }, shape, empty) {
      has = false; shown = undefined;
      if (!on || !key) return empty;
      if (live) {
        const snap = peekLive(key);
        if (!snap) return empty;
        has = true; shown = snap;
        return shape(snap.val());
      }
      if (!mirrored || !mirrored.settled) return empty;
      has = true; shown = mirrored.value;
      return shape(mirrored.value);
    },
    /** In the effect that subscribes: the held value went, or moved on, since that render → `reset()`. */
    check(key, reset) { if (has && peekLive(key) !== shown) { has = false; shown = undefined; reset(); } },
    /** Is this the very answer already on screen? Asked once: the next one always draws. */
    drawn(answer) { const same = has && answer === shown; has = false; shown = undefined; return same; },
  };
  ref.current = api;
  return api;
}
