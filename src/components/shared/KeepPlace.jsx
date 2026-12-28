// ─── A LIST THAT GETS A CARD ON TOP DOES NOT MOVE UNDER THE EYES (Junid, 27 Dec 2026) ───
// Returns shows the newest order first: each finished order pushed everything down by one card for a person further down,
// and a card gone from above pulled everything up. Here the first card on view that is still in the list stays on its
// pixel. At the very top nothing is held: there the newest card is what should be seen.
//   <KeepPlace sig="the cards' names, in order" hold="the view: tab, search">  its cards carry data-place-key and data-room
// While a flick is running nothing comes in (useWhenStill): Safari ends a flick when the page is moved. Come back to with Back,
// wayBack.js puts the page in its place and this one leaves it alone: two that move the page go past each other.
// The cards near the screen are drawn ahead (data-near, sky.css): a fast stroke showed the bare background until they were.
// <KeepPlace ahead> without hold: only that drawing ahead (the Warehouse queue), its cards are named by data-room.
// Held only while `hold` stays the same (another tab or search is another list); hold null: a plain box.
import React, { useEffect, useReducer, useRef } from "react";
import { flushSync } from "react-dom";
import { backInPlace } from "../sky/wayBack.js";
import { PER_FRAME, isLearned, learnRoom, roomFor } from "./knownHeights.js";

const cardsOf = (box) => [...(box?.querySelectorAll?.("[data-place-key]") || [])];
function scrollerOf(el) {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}
/** The cards on view, [{ key, top }], from the first one down. Pure: elements with a rect. */
export function onView(cards, from, to, max = 8) {
  const out = [];
  for (const el of cards) {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0) || r.bottom <= from) continue;
    if (r.top >= to || out.length >= max) break;
    out.push({ key: el.getAttribute("data-place-key"), top: r.top });
  }
  return out;
}
/** How far the first card that is still there has moved. */
export function movedBy(seen, cards) {
  const by = new Map(cards.map((el) => [el.getAttribute("data-place-key"), el]));
  for (const { key, top } of seen) { const el = by.get(key); if (el) return el.getBoundingClientRect().top - top; }
  return 0;
}
/** The cards that came in: their real height at once, not a guess that is put right later. A whole new list is left to useKnownHeights. */
export function measureNew(cards, most = PER_FRAME) {
  const now = cards.filter((el) => el.style.contentVisibility === "auto" && el.dataset?.room && !isLearned(el.dataset.room));
  if (!now.length || now.length > most) return;
  for (const el of now) el.style.contentVisibility = "visible";
  for (const el of now) learnRoom(el.dataset.room, el.offsetHeight);
  for (const el of now) { el.style.containIntrinsicSize = roomFor(el.dataset.room); el.style.contentVisibility = "auto"; }
}

export const STILL_MS = 160, STILL_FRAMES = 3, AHEAD = "2500px 0px";
const AHEAD_WAIT = 350, AHEAD_STEP = 3;   // ahead without hold: first the cards on the glass, then the others, a few in each frame
const FINGER_MS = 5000;   // a finger whose lifting was never told (its button is gone) does not hold the list for ever
/**
 * The list as it was until the page stands still; then the new one. Another view (`hold`), or a first list: at once.
 * Still = no finger on the glass, no movement for a moment AND the same place in three drawn frames: a busy page sends no
 * scroll events for up to 0.4 s in the middle of a flick, so a new place seen here counts as movement too. Then it is drawn in that same frame (flushSync), not when React gets to it.
 */
export function useWhenStill(items, hold) {
  const shown = useRef({ items, hold }), go = useRef(false), at = useRef({ last: 0, el: null, y: null, same: 0, finger: 0 }), [, draw] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (hold == null || typeof window === "undefined" || !window.addEventListener) return undefined;
    const on = (e) => { at.current.last = Date.now(); at.current.el = e?.target?.scrollTop !== undefined && e.target !== document ? e.target : null; };
    const down = () => { at.current.finger = Date.now(); }, up = (e) => { at.current.finger = e?.touches?.length ? Date.now() : 0; at.current.last = Date.now(); };
    const all = [["scroll", on], ["touchstart", down], ["touchmove", down], ["touchend", up], ["touchcancel", up]];
    all.forEach(([n, f]) => window.addEventListener(n, f, { capture: true, passive: true }));
    return () => all.forEach(([n, f]) => window.removeEventListener(n, f, { capture: true }));
  }, [hold == null]);
  const was = shown.current;
  const waits = !go.current && hold != null && was.hold === hold && was.items !== items && was.items?.length > 0 && typeof requestAnimationFrame === "function";
  if (!waits) { shown.current = { items, hold }; go.current = false; }
  useEffect(() => {
    if (!waits) return undefined;
    let id = 0;
    const look = () => {
      const a = at.current, y = a.el ? a.el.scrollTop : window.scrollY;
      if (y !== a.y) { if (a.y !== null) a.last = Date.now(); a.y = y; }
      a.same = !(Date.now() - a.finger < FINGER_MS) && Date.now() - a.last >= STILL_MS ? a.same + 1 : 0;
      if (a.same < STILL_FRAMES) { id = requestAnimationFrame(look); return; }
      a.same = 0; go.current = true;
      flushSync(draw);
    };
    id = requestAnimationFrame(look);
    return () => cancelAnimationFrame(id);
  }, [waits, items]);
  return shown.current.items;
}

export class KeepPlace extends React.Component {
  box = React.createRef();
  componentDidMount() { if (this.props.hold == null) { if (this.props.ahead) this.ahead(); return; } measureNew(cardsOf(this.box.current)); this.ahead(); }
  componentWillUnmount() { this.eye?.disconnect(); clearTimeout(this.later); cancelAnimationFrame?.(this.turn); }
  /** Orders are tall cards: all of them drawn in one go left the glass bare for half a second on Back. The nearest first, a few in each frame. */
  mark(all) {
    if (this.props.hold != null) { for (const e of all) e.target.toggleAttribute("data-near", e.isIntersecting); return; }
    this.line ||= new Map();
    for (const e of all) { this.line.delete(e.target); if (e.isIntersecting) this.line.set(e.target, Math.abs(e.boundingClientRect?.top ?? 0)); else e.target.toggleAttribute("data-near", false); }
    const step = () => {
      const next = [...this.line].sort((a, b) => a[1] - b[1]).slice(0, AHEAD_STEP);
      for (const [el] of next) { this.line.delete(el); el.toggleAttribute("data-near", true); }
      this.turn = this.line.size ? requestAnimationFrame(step) : 0;
    };
    if (!this.turn && this.line.size) this.turn = requestAnimationFrame(step);
  }
  /** The cards near the screen are drawn before they come into it. */
  ahead() {
    if (typeof IntersectionObserver === "undefined" || !this.box.current) return;
    if (this.props.hold == null && !this.began) {
      this.later ||= setTimeout(() => { this.began = true; this.ahead(); }, AHEAD_WAIT);
      return;
    }
    const root = scrollerOf(this.box.current);
    if (!this.eye || this.root !== root) {
      this.eye?.disconnect(); this.root = root; this.seen = new WeakSet();
      this.eye = new IntersectionObserver((all) => this.mark(all), { root, rootMargin: AHEAD });
    }
    const cards = this.props.hold == null ? this.box.current.querySelectorAll("[data-room]") : cardsOf(this.box.current);
    for (const el of cards) if (!this.seen.has(el)) { this.seen.add(el); this.eye.observe(el); }
  }
  getSnapshotBeforeUpdate(was) {
    const { hold, sig } = this.props, box = this.box.current;
    if (hold == null || was.hold !== hold || was.sig === sig || !box || typeof getComputedStyle !== "function") return null;
    const pane = scrollerOf(box);
    if (!((pane ? pane.scrollTop : window.scrollY) >= 50)) return null;
    const b = pane?.getBoundingClientRect();
    return { pane, seen: onView(cardsOf(box), b ? b.top : 0, b ? b.bottom : window.innerHeight) };
  }
  componentDidUpdate(was, _state, at) {
    if (this.props.hold == null) { if (this.props.ahead) this.ahead(); return; }
    this.ahead();
    if (was.sig === this.props.sig) return;
    const cards = cardsOf(this.box.current);
    measureNew(cards, at ? 200 : PER_FRAME);   // a place to keep: all of them, or it is lost by the guesses
    if (backInPlace()) return;
    const by = at ? movedBy(at.seen, cards) : 0;
    if (Math.abs(by) < 1) return;
    if (at.pane) at.pane.scrollTop += by; else window.scrollBy(0, by);
  }
  render() { return <div ref={this.box} style={this.props.style}>{this.props.children}</div>; }
}
export default KeepPlace;
