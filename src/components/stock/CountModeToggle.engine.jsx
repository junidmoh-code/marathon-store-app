// ─── ENGINE of CountModeToggle.jsx ───
// Moved out of CountModeToggle.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useCountModeEngine: the Hub 3 counting mode switch
import { useEffect, useState } from "react";
import { loadHubCountMode, setHubCountMode } from "./hubCountStore";


export function useCountModeEngine({ hub }) {/*@lift useCountModeEngine*/
  const [state, setState] = useState(null);   // { paused, countMode, on } | null while loading
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let live = true;
    loadHubCountMode(hub).then((s) => { if (live) setState(s); }).catch((e) => { if (live) setMsg(String(e?.message || e)); });
    return () => { live = false; };
  }, [hub]);
  const mixed = !!state && state.paused !== state.countMode;
  const on = !!state && state.on;
  const flip = async () => {
    if (busy || !state) return;
    setBusy(true); setMsg("");
    const want = mixed ? true : !on;
    const r = await setHubCountMode(hub, want);
    if (r.state) setState(r.state);
    else if (r.ok) setState({ paused: want, countMode: want, on: want });
    if (!r.ok) setMsg(r.message || "Could not switch.");
    setBusy(false);
  };/*@end useCountModeEngine*/
  return {
    state, setState, busy, setBusy, msg, setMsg, mixed, on, flip,
  };
}
