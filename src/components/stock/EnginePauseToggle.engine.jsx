// ─── ENGINE of EnginePauseToggle.jsx ───
// Moved out of EnginePauseToggle.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useEnginePauseEngine: the Pine shop engine pause switch
import { useEffect, useState } from "react";
import { loadEnginePause, setEnginePause } from "./hubCountStore";


export function useEnginePauseEngine({ loc = "marathon-pine", label = "Pine shop" }) {/*@lift useEnginePauseEngine*/
  const [state, setState] = useState(null);   // { paused } | null while loading
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let live = true;
    loadEnginePause(loc).then((s) => { if (live) setState(s); }).catch((e) => { if (live) setMsg(String(e?.message || e)); });
    return () => { live = false; };
  }, [loc]);
  const on = !!state && state.paused;
  const flip = async () => {
    if (busy || !state) return;
    setBusy(true); setMsg("");
    const r = await setEnginePause(loc, !on);
    if (r.state) setState(r.state);
    else if (r.ok) setState({ paused: !on });
    if (!r.ok) setMsg(r.message || "Could not switch.");
    setBusy(false);
  };/*@end useEnginePauseEngine*/
  return {
    state, setState, busy, setBusy, msg, setMsg, on, flip,
  };
}
