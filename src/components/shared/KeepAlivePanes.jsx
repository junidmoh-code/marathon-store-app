// ─── A SECTION YOU LEAVE IS HIDDEN, NOT THROWN AWAY ──────────────────────────
//
// A tab strip that renders `{tab === "a" && <A/>}{tab === "b" && <B/>}`
// UNMOUNTS A the moment B is chosen: every open card, every checked row, the
// scroll position and every data hook in A is destroyed, and coming back
// builds it all again. That was the Source complaint (Junid, 1 Dec 2026):
// "go to the Hub 1 section, come back: it loads again from scratch".
//
// This keeps each section that has been shown mounted and merely HIDES it.
// Wrap the existing conditional children, untouched, and say which key is
// showing:
//
//     <KeepAlivePanes activeKey={tab}>
//       {tab === "a" && <A />}
//       {tab === "b" && <B />}
//     </KeepAlivePanes>
//
// HOW. The children it is given are whatever the parent rendered for the
// ACTIVE key. It remembers the last children it saw for each key, and renders
// every remembered key: the active one with this render's children, the others
// with the children they had when they were last active. React sees the same
// element objects for a hidden pane on every render and so does not re-render
// it from the parent at all — its own hooks (its data stores) still update it
// in place, which is exactly why it is current the instant it is shown.
//
// A hidden pane's PROPS are therefore frozen at the moment it was left. That
// is safe precisely because it is hidden: nothing in it can be tapped, and it
// receives the parent's current props in the same render that shows it again.
//
// MEMORY. At most `max` panes are kept; the one shown longest ago is dropped
// (and unmounts normally). A pane nobody has come back to for `idleMs` (five
// minutes) is dropped too: a mounted pane keeps its data stores and listeners
// held, and the grace period those stores have only starts once it unmounts
// (Sonnet review, #1055). Phones have little memory.
//
// SCROLL. Sections share one scroller (the window on a phone, the workspace
// pane on a desktop), so each key's scroll offset is remembered when it is
// left and put back when it returns.

import React, { createContext, startTransition, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";

// IS THIS PANE SHOWING? (Junid, 6 Dec 2026) A kept pane is hidden, not unmounted, so a list inside it cannot tell
// that the person left. usePaneShown() is true for the pane on screen, false for a hidden one, and true outside any
// KeepAlivePanes. A list that keeps acted rows greyed "until he leaves the tab" listens to it.
const PaneShown = createContext(true);
export const usePaneShown = () => useContext(PaneShown);

export const DEFAULT_MAX_PANES = 4;
export const DEFAULT_IDLE_MS = 5 * 60 * 1000;

// The nearest ancestor that actually scrolls, else the window.
function scrollerOf(node) {
  let el = node ? node.parentElement : null;
  while (el && el !== document.body && el !== document.documentElement) {
    const oy = typeof getComputedStyle === "function" ? getComputedStyle(el).overflowY : "";
    if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) return el;
    el = el.parentElement;
  }
  return null;   // the window
}
const writeScroll = (scroller, y) => {
  if (scroller) scroller.scrollTop = y;
  else if (typeof window !== "undefined" && typeof window.scrollTo === "function") window.scrollTo(0, y);
};

export default function KeepAlivePanes({ activeKey, max = DEFAULT_MAX_PANES, idleMs = DEFAULT_IDLE_MS, children }) {
  // key → the children last rendered for it. Insertion order = least recently
  // shown first, so the first key is the one to drop.
  const panesRef = useRef(new Map());
  const scrollRef = useRef(new Map());   // key → offset it was last seen at
  const shownRef = useRef(null);         // the key the last COMMIT showed
  const markerRef = useRef(null);

  const key = activeKey == null ? "" : String(activeKey);
  const panes = panesRef.current;

  // ── COMING BACK IS A SHOW FIRST, AND AN UPDATE SECOND ─────────────────────
  // Handing a returning section this render's children makes React render the
  // whole section again before anything is painted — on a phone, the very wait
  // this component exists to remove. So the render that SHOWS a kept section
  // re-uses the children it already has (React skips it entirely; the browser
  // only un-hides it), and the parent's current children are adopted straight
  // after, in a transition that never blocks a tap. The section's own data
  // hooks kept it current while it was hidden, so what is shown for that one
  // frame is stale only in what the parent passes down.
  const [adopted, setAdopted] = useState(key);
  const kept = panes.get(key);
  const showKept = adopted !== key && kept !== undefined;
  useEffect(() => {
    if (adopted !== key) startTransition(() => setAdopted(key));
  }, [adopted, key]);

  // True only between the commit that shows a kept pane and the one that
  // hands it this render's children.
  // Set in a layout effect, so only a COMMITTED render moves it: the adoption
  // render is a transition React may start and pause, and a paused render
  // must not lower the guard while the old children are still on screen.
  const staleRef = useRef(false);
  useLayoutEffect(() => { staleRef.current = showKept; }, [showKept]);
  const swallowWhileStale = useRef((e) => { if (staleRef.current) { e.stopPropagation(); e.preventDefault(); } }).current;

  // Written during render, deliberately: the map is this component's memo of
  // what it was last handed, the write is idempotent for a given render, and a
  // render React discards leaves behind only children it would have been
  // given again on the retry.
  panes.delete(key);
  panes.set(key, showKept ? kept : React.Children.toArray(children));
  while (panes.size > Math.max(1, max)) panes.delete(panes.keys().next().value);

  // ── A SECTION LEFT ALONE IS LET GO ────────────────────────────────────────
  // leftAt: key → when it was last the one showing. One timer, for the pane
  // that has been hidden longest; when it fires, every pane hidden for idleMs
  // is forgotten and this component renders once more, which unmounts them.
  const leftAtRef = useRef(new Map());
  const [, forget] = useState(0);
  useEffect(() => {
    const leftAt = leftAtRef.current;
    leftAt.delete(key);
    for (const k of [...leftAt.keys()]) if (!panes.has(k)) leftAt.delete(k);
    for (const k of panes.keys()) if (k !== key && !leftAt.has(k)) leftAt.set(k, Date.now());
    if (!(idleMs > 0) || leftAt.size === 0) return undefined;
    const due = Math.min(...leftAt.values()) + idleMs;
    const timer = setTimeout(() => {
      const now = Date.now();
      let dropped = false;
      for (const [k, at] of [...leftAt]) {
        if (now - at >= idleMs && k !== shownRef.current) { leftAt.delete(k); panes.delete(k); dropped = true; }
      }
      if (dropped) forget((n) => n + 1);
    }, Math.max(0, due - Date.now()));
    return () => clearTimeout(timer);
  });

  // Each key's offset is tracked while it is the one showing, so what is
  // remembered is what the person saw — never a value the browser clamped
  // while the sections swapped (a clamp fires its scroll event after the
  // commit, by which time `shownRef` already names the arriving key).
  // ONE listener on the document, in the capture phase (scroll does not
  // bubble): whichever ancestor turns out to scroll — the window on a phone, a
  // workspace pane on a desktop, and that can change as content loads — its
  // event is seen. Scrollers INSIDE a section do not contain the marker and
  // are ignored (CodeRabbit, #1055).
  useLayoutEffect(() => {
    if (typeof document === "undefined" || typeof document.addEventListener !== "function") return undefined;
    const onScroll = (e) => {
      if (shownRef.current !== key) return;
      const t = e.target;
      const page = t === document || t === document.documentElement || t === document.body;
      if (!page && !(t && typeof t.contains === "function" && t.contains(markerRef.current))) return;
      scrollRef.current.set(key, page ? (window.scrollY || 0) : t.scrollTop);
    };
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, [key]);

  // Arriving at a section: put its offset back, before paint, so it never
  // flashes at the offset of the section just left. The first section shown
  // is left wherever the page already is.
  useLayoutEffect(() => {
    const prev = shownRef.current;
    if (prev === key) return;
    shownRef.current = key;
    if (prev !== null) writeScroll(scrollerOf(markerRef.current), scrollRef.current.get(key) || 0);
    for (const k of [...scrollRef.current.keys()]) if (!panes.has(k)) scrollRef.current.delete(k);
  });

  return (
    <>
      <span ref={markerRef} hidden data-keep-alive-marker="" />
      {[...panes.entries()].map(([k, kids]) => (
        // display:contents — the showing pane's children lay out exactly as
        // if this wrapper were not here (the parent is a flex column with a
        // gap; a box would become one flex item and swallow the gap).
        // The capture handlers: for the instant a returning pane still has
        // the props it was left with, a tap or key on it is swallowed rather
        // than run against a callback from before it was hidden. (An event
        // guard, not pointer-events: a style change here restyles every row
        // in the section — 80 ms on a phone, measured.)
        <div key={k} data-keep-alive-pane={k} hidden={k !== key}
             onClickCapture={swallowWhileStale} onKeyDownCapture={swallowWhileStale}
             style={{ display: k === key ? "contents" : "none" }}>
          <PaneShown.Provider value={k === key}>{kids}</PaneShown.Provider>
        </div>
      ))}
    </>
  );
}
