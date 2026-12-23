// ─── NAVIGATION: TABS, EACH WITH ITS OWN STACK (S145-REDESIGN) ───────────────
// The way an iPhone app moves: every tab remembers where you were; opening
// something slides it in from the right; back slides it away, by the button, by
// dragging from the left edge, or by Android's back. Screens under the top one
// stay mounted, so back is instant and the list is where you left it.
// Only transform and opacity move. At rest no screen has a transform, so sheets
// and fixed things inside it are safe.
import React, { Suspense, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Boundary } from "./boundary";
import { overlaysOpen, topOverlay, useOverlayCount } from "./overlays";
import { anyDirty, mayLeave, useDirty } from "./parts/leave";

const NavCtx = createContext(null);
export const useNav = () => useContext(NavCtx);
export const ScreenCtx = createContext({ top: true, active: true });
export const useScreen = () => useContext(ScreenCtx);

let seq = 0;
const entry = (key, params) => ({ key, params: params || {}, id: ++seq });

/** tabs: [{ key, root }] this person has; start: { tab, keys } the place to open on. Returns the nav object for <NavProvider>. */
export function useNavState(tabs, start) {
  const [tab, setTabRaw] = useState(start.tab);
  const [stacks, setStacks] = useState(() => Object.fromEntries(tabs.map((t) => [t.key, t.key === start.tab ? [entry(t.root), ...start.keys.map((k) => entry(k, start.params))] : [entry(t.root)]])));
  const [leaving, setLeaving] = useState(null);           // { tab, item } sliding out
  const st = useRef(); st.current = { tab, stacks, first: tabs[0].key };
  const scrollers = useRef(new Map());                    // screen id → its scroll box
  // Tabs can change when permissions arrive: every tab always has a root.
  const full = useMemo(() => { if (tabs.every((t) => stacks[t.key])) return stacks; const o = { ...stacks }; for (const t of tabs) if (!o[t.key]) o[t.key] = [entry(t.root)]; return o; }, [stacks, tabs]);
  useEffect(() => { if (full !== stacks) setStacks((s) => ({ ...full, ...s })); }, [full]);   // eslint-disable-line react-hooks/exhaustive-deps
  const moved = useRef(false);                            // nothing slides while the app is opening
  const push = useCallback((key, params) => { moved.current = true; const t = st.current.tab; setStacks((s) => ({ ...s, [t]: [...(s[t] || []), entry(key, params)] })); }, []);
  /** Swap the top screen for another: back still goes where it went. */
  const replace = useCallback((key, params) => { const t = st.current.tab; if (!mayLeave([(st.current.stacks[t] || []).slice(-1)[0]?.id], () => replace(key, params))) return; moved.current = false; setStacks((s) => ({ ...s, [t]: [...(s[t] || []).slice(0, -1), entry(key, params)] })); }, []);
  const popNow = useCallback((slide = true) => {
    const { tab: t, stacks: s } = st.current; const list = s[t] || []; if (list.length < 2) return false;
    if (!mayLeave([list[list.length - 1].id], () => popNow(slide))) return true;
    if (slide) setLeaving({ tab: t, item: list[list.length - 1] });
    setStacks((x) => ({ ...x, [t]: (x[t] || []).slice(0, -1) })); return true;
  }, []);
  const popToRoot = useCallback((t = st.current.tab) => mayLeave((st.current.stacks[t] || []).slice(1).map((x) => x.id), () => popToRoot(t)) && setStacks((s) => ((s[t] || []).length > 1 ? { ...s, [t]: s[t].slice(0, 1) } : s)), []);
  /** A tap on the tab you are in goes back to its first screen, then to its top. */
  const setTab = useCallback((t, open) => {
    const cur = st.current;
    if (t === cur.tab && !open) {
      if ((cur.stacks[t] || []).length > 1) return popToRoot(t);
      scrollers.current.get(cur.stacks[t]?.[0]?.id)?.scrollTo({ top: 0, behavior: "smooth" }); return undefined;
    }
    // A tab this person lost is left without asking.
    const mine = t !== cur.tab && tabs.some((x) => x.key === cur.tab) ? cur.stacks[cur.tab] || [] : [];
    const drop = (gone) => { setStacks((s) => { const l = s[cur.tab] || [], i = l.findIndex((x) => gone.some((g) => g === String(x.id) || g.startsWith(`${x.id}:`))); return i > 0 ? { ...s, [cur.tab]: l.slice(0, i) } : s; }); setTab(t, open); };
    if (!mayLeave([...mine, ...(open ? cur.stacks[t] || [] : [])].map((x) => x.id), drop)) return undefined;
    moved.current = !open; setLeaving(null); setTabRaw(t);
    if (open) setStacks((s) => ({ ...s, [t]: [(s[t] || [entry(open.root || open.key)])[0], ...(open.key ? [entry(open.key, open.params)] : [])] }));
    return undefined;
  }, [popToRoot, tabs]);
  /** Open a screen from outside its stack (an alert, a link): its tab, then the screen over that tab's first one. */
  const open = useCallback((key, params) => { const t = key.split(".")[0]; const root = tabs.find((x) => x.key === t); if (!root) return; setTab(t, root.root === key ? {} : { key, params }); }, [setTab, tabs]);
  /** Close what this person may no longer open, and put a tab's right first screen under it. */
  const prune = useCallback((may) => setStacks((s) => { let same = true; const o = { ...s }; for (const t of tabs) { const l = s[t.key]; if (!l) continue; const n = l.filter((x, i) => i === 0 || may(x.key)); if (n[0].key !== t.root) n[0] = entry(t.root); if (n.length !== l.length || n[0] !== l[0]) { o[t.key] = n; same = false; } } return same ? s : o; }), [tabs]);
  // ── Android's back and the browser's ──
  // One spare history entry stands in front of the real one. Back uses it up: that
  // closes what is on top (alert, sheet), or goes one screen back, or to the first
  // tab. With nothing left to go back to, the next press leaves the app.
  const guard = useRef(false); const overlays = useOverlayCount(), dirty = useDirty(); const depth = (full[tab] || []).length;
  const arm = useCallback(() => { const { tab: t, stacks: s, first: f } = st.current; if (!guard.current && (overlaysOpen() || anyDirty() || (s[t] || []).length > 1 || t !== f)) { guard.current = true; window.history.pushState({ nx: 1 }, ""); } }, []);
  useEffect(arm, [arm, depth, tab, overlays, dirty]);
  useEffect(() => {
    const on = (e) => {
      if (!guard.current) return; guard.current = false;
      const o = topOverlay();
      if (o) o.close(); else if (!popNow(!e.hasUAVisualTransition)) { const { tab: t, stacks: s, first: f } = st.current; const home = () => { if (t !== f) setTabRaw(f); }; if (mayLeave((s[t] || []).map((x) => x.id), home)) home(); }
      setTimeout(arm, 80);
    };
    window.addEventListener("popstate", on); return () => window.removeEventListener("popstate", on);
  }, [popNow, arm]);
  return useMemo(() => ({ tab, stacks: full, leaving, clearLeaving: () => setLeaving(null), push, replace, pop: popNow, popToRoot, setTab, open, prune, moved, scrollers: scrollers.current }), [tab, full, leaving, push, replace, popNow, popToRoot, setTab, open, prune]);
}
export const NavProvider = ({ nav, children }) => <NavCtx.Provider value={nav}>{children}</NavCtx.Provider>;

/** One tab's screens. screens: { key: Component }. */
export function Stack({ tab, screens, missing: Missing }) {
  const nav = useNav(); const list = nav.stacks[tab] || []; const active = nav.tab === tab;
  const gone = nav.leaving && nav.leaving.tab === tab ? nav.leaving.item : null;
  const shown = gone && !list.some((i) => i.id === gone.id) ? [...list, gone] : list;
  return shown.map((it, i) => {
    const C = screens[it.key] || Missing; const out = it === gone; const top = i === list.length - 1;
    return <Screen key={it.id} id={it.id} name={it.key} depth={i} state={out ? "out" : top ? "top" : "under"} active={active} first={i === 0}><C {...it.params} screenKey={it.key} /></Screen>;
  });
}

function Screen({ id, name, depth, state, active, first, children }) {
  const nav = useNav(); const el = useRef(null); const [pos, setPos] = useState(first || !nav.moved.current ? "top" : "right"); const [rest, setRest] = useState(false);
  useLayoutEffect(() => {
    if (state === "top" && pos === "right") { el.current.getBoundingClientRect(); setPos("top"); return; }   // measured once, so the slide has a start
    setPos(state === "out" ? "gone" : state === "under" ? "under" : "top");
  }, [state]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setRest(false); const t = setTimeout(() => { setRest(true); if (state === "out") nav.clearLeaving(); }, 420); return () => clearTimeout(t); }, [state]);   // eslint-disable-line react-hooks/exhaustive-deps
  // ── drag from the left edge ──
  useEffect(() => {
    const n = el.current; if (!n || first || state !== "top") return undefined;
    let x0 = null, y0 = 0, dx = 0, live = false, t0 = 0; const below = () => n.previousElementSibling;
    const reset = () => { for (const q of [n, below()]) if (q) { q.style.transition = ""; q.style.transform = ""; q.style.visibility = ""; } };
    const down = (e) => { const t = e.touches[0]; if (e.touches.length === 1 && t.clientX - n.getBoundingClientRect().left <= 26) { x0 = t.clientX; y0 = t.clientY; dx = 0; live = false; t0 = e.timeStamp; } };
    const move = (e) => { if (x0 == null) return; const t = e.touches[0]; dx = Math.max(0, t.clientX - x0);
      if (!live) { if (Math.abs(t.clientY - y0) > 12 && dx < 12) { x0 = null; return; } if (dx < 6) return; live = true; }
      if (e.cancelable) e.preventDefault(); const w = n.offsetWidth, b = below(); n.style.transition = "none"; n.style.transform = `translateX(${dx}px)`; if (b) { b.style.visibility = "visible"; b.style.transition = "none"; b.style.transform = `translateX(${-28 + (28 * dx) / w}%)`; } };
    const up = (e) => { if (x0 == null) return; x0 = null; if (!live) return; const fast = dx / Math.max(1, e.timeStamp - t0) > 0.5; const go = e.type === "touchend" && (dx > n.offsetWidth * 0.36 || (fast && dx > 30)); n.getBoundingClientRect(); reset(); if (go) nav.pop(); };
    n.addEventListener("touchstart", down, { passive: true }); n.addEventListener("touchmove", move, { passive: false }); n.addEventListener("touchend", up); n.addEventListener("touchcancel", up);
    return () => { n.removeEventListener("touchstart", down); n.removeEventListener("touchmove", move); n.removeEventListener("touchend", up); n.removeEventListener("touchcancel", up); };
  }, [state, first, nav]);
  const ctx = useMemo(() => ({ id, top: state === "top", active: active && state === "top", canBack: !first }), [id, state, active, first]);
  return (
    <div ref={el} className="nx-screen" data-pos={pos} data-rest={rest ? "1" : undefined} style={{ zIndex: depth + 1 }} aria-hidden={state !== "top" || undefined} inert={state !== "top" ? "" : undefined}>
      <ScreenCtx.Provider value={ctx}><Boundary name={name} onBack={first ? null : () => nav.pop()}><Suspense fallback={<div className="nx-state"><span className="nx-spin" role="status" aria-label="Opening" /></div>}>{children}</Suspense></Boundary></ScreenCtx.Provider>
    </div>
  );
}
