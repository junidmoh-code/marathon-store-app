// ─── LIST LEFT, DETAIL RIGHT (S145-REDESIGN) ─────────────────────────────────
// From 1100px. The same two screens as on a phone: nav.push of a detail from the
// list fills the right side instead of sliding over. A package opts in by wrapping
// its list, and naming the details that may open beside it:
//   export const Locator = () => <SplitView list={<LocatorList />} detail={{ "stock.locator.product": LocatorProduct }} />;
import React, { Suspense, createContext, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import "./parts.css";
import { State } from "../kit";
import * as Nav from "../nav";
import { useOverlay } from "../overlays";
import { mayLeave, useDirty } from "./leave";

const { NavProvider, useNav, useScreen } = Nav; const ScreenCtx = Nav["ScreenCtx"];       // exported by the change in parts.edits.mjs; without it there is only the phone's way
const SplitCtx = createContext({ wide: false, selected: null });
/** In the list: { wide, selected: { key, params } }, to mark the open row with data-on. */
export const useSplit = () => useContext(SplitCtx);
const Q = "(min-width: 1100px)"; const useWide = () => useSyncExternalStore((f) => { const m = window.matchMedia(Q); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, () => window.matchMedia(Q).matches);
let seq = 0; const same = (a, b) => a.key === b.key && JSON.stringify(a.params) === JSON.stringify(b.params);

export function SplitView({ list, detail, empty = { icon: "tray", title: "Nothing Open", text: "Choose something from the list." } }) {
  const nav = useNav(), scr = useScreen(), glass = useWide() && !!ScreenCtx, dirty = useDirty(); const [wide, setWide] = useState(glass), [stack, setStack] = useState([]);
  const st = useRef(); st.current = { stack, nav, detail };
  // Turning a tablet closes and opens the detail anew, so it waits while something is unsaved.
  useLayoutEffect(() => { if (dirty || wide === glass) return; setWide(glass); if (!glass && stack.length) { setStack([]); if (scr.top) stack.forEach((e) => nav.push(e.key, e.params)); } }, [glass, dirty]);   // eslint-disable-line react-hooks/exhaustive-deps
  const fn = useMemo(() => {
    const item = (key, params) => ({ key, params: params || {}, id: `${scr.id}:${++seq}` }), here = (key) => !!st.current.detail[key], ids = (l) => l.map((e) => e.id);
    const open = (key, params) => { if (!here(key)) return st.current.nav.push(key, params); const e = item(key, params), l = st.current.stack; if (l.length === 1 && same(l[0], e)) return undefined; const go = () => setStack([e]); if (mayLeave(ids(l), go)) go(); return undefined; };
    const pop = () => { const l = st.current.stack; if (!l.length) return st.current.nav.pop(); const go = () => setStack((x) => x.slice(0, -1)); if (mayLeave(ids(l.slice(-1)), go)) go(); return true; };
    const push = (key, params) => (here(key) ? setStack((x) => [...x, item(key, params)]) : st.current.nav.push(key, params));
    const replace = (key, params) => { if (!here(key)) return st.current.nav.replace(key, params); const go = () => setStack((x) => [...x.slice(0, -1), item(key, params)]); if (mayLeave(ids(st.current.stack.slice(-1)), go)) go(); return undefined; };
    const popToRoot = () => { const go = () => setStack((x) => x.slice(0, 1)); if (mayLeave(ids(st.current.stack.slice(1)), go)) go(); };
    return { open, pop, push, replace, popToRoot };
  }, [scr.id]);
  useOverlay(wide && stack.length > 1 && scr.active, fn.pop);                                // Android's back goes back inside the right side first
  const left = useMemo(() => (wide ? { ...nav, push: fn.open } : nav), [wide, nav, fn]);
  const right = useMemo(() => ({ ...nav, stacks: { ...nav.stacks, [nav.tab]: stack }, push: fn.push, pop: fn.pop, replace: fn.replace, popToRoot: fn.popToRoot }), [nav, stack, fn]);
  const info = useMemo(() => ({ wide, selected: wide ? stack[0] || null : null }), [wide, stack]);
  return (
    <SplitCtx.Provider value={info}>
      <div className="nx-sv" data-wide={wide ? "" : undefined}>
        <div className="nx-sv__l"><NavProvider nav={left}>{list}</NavProvider></div>
        {wide && <div className="nx-sv__r"><NavProvider nav={right}>
          {!stack.length && <State {...empty} />}
          {stack.map((e, i) => { const C = detail[e.key], top = i === stack.length - 1; return <Pane key={e.id} e={e} top={top} active={scr.active && top} first={i === 0}><C {...e.params} screenKey={e.key} /></Pane>; })}
        </NavProvider></div>}
      </div>
    </SplitCtx.Provider>
  );
}
function Pane({ e, top, active, first, children }) {
  const ctx = useMemo(() => ({ id: e.id, top, active, canBack: !first }), [e.id, top, active, first]);
  return <div className="nx-screen nx-pane" data-pos="top" data-name={e.key} style={{ visibility: top ? undefined : "hidden" }} inert={top ? undefined : ""}><ScreenCtx.Provider value={ctx}><Suspense fallback={<div className="nx-state"><span className="nx-spin" role="status" aria-label="Opening" /></div>}>{children}</Suspense></ScreenCtx.Provider></div>;
}
