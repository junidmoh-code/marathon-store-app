// ─── A LIST THAT GETS A CARD ON TOP DOES NOT MOVE UNDER THE EYES (Junid, 27 Dec 2026) ───
// Returns shows the newest order first: each finished order pushed everything down by one card for a person further down,
// and a card gone from above pulled everything up. Here the first card on view that is still in the list stays on its
// pixel. At the very top nothing is held: there the newest card is what should be seen.
//   <KeepPlace sig="the cards' names, in order" hold="the view: tab, search">  its cards carry data-place-key and data-room
// While a flick is running nothing comes in (useWhenStill): Safari ends a flick when the page is moved. Come back to with Back,
// wayBack.js puts the page in its place and this one leaves it alone: two that move the page go past each other.
// The cards near the screen are drawn ahead (data-near, sky.css): a fast stroke showed the bare background until they were.
// Held only while `hold` stays the same (another tab or search is another list); hold null: a plain box.
import React, { useEffect, useReducer, useRef } from "react";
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
/** A few cards that came in: their real height at once, not a guess that is put right later. A whole new list is left to useKnownHeights. */
export function measureNew(cards) {
  const now = cards.filter((el) => el.style.contentVisibility === "auto" && el.dataset?.room && !isLearned(el.dataset.room));
  if (!now.length || now.length > PER_FRAME) return;
  for (const el of now) el.style.contentVisibility = "visible";
  for (const el of now) learnRoom(el.dataset.room, el.offsetHeight);
  for (const el of now) { el.style.containIntrinsicSize = roomFor(el.dataset.room); el.style.contentVisibility = "auto"; }
}

export const STILL_MS = 160, AHEAD = "2500px 0px";
/** The list as it was, for as long as the page is moving; then the new one. Another view (`hold`), or a first list: at once. */
export function useWhenStill(items, hold) {
  const shown = useRef({ items, hold }), last = useRef(0), late = useRef(false), [, draw] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (hold == null || typeof window === "undefined" || !window.addEventListener) return undefined;
    let t = 0;
    const on = () => { last.current = Date.now(); clearTimeout(t); t = setTimeout(() => { if (late.current) draw(); }, STILL_MS); };
    window.addEventListener("scroll", on, { capture: true, passive: true });
    return () => { clearTimeout(t); window.removeEventListener("scroll", on, { capture: true }); };
  }, [hold == null]);
  const was = shown.current;
  late.current = hold != null && was.hold === hold && was.items !== items && was.items?.length > 0 && Date.now() - last.current < STILL_MS;
  if (!late.current) shown.current = { items, hold };
  return shown.current.items;
}

export class KeepPlace extends React.Component {
  box = React.createRef();
  componentDidMount() { if (this.props.hold == null) return; measureNew(cardsOf(this.box.current)); this.ahead(); }
  componentWillUnmount() { this.eye?.disconnect(); }
  /** The cards near the screen are drawn before they come into it. */
  ahead() {
    if (typeof IntersectionObserver === "undefined" || !this.box.current) return;
    const root = scrollerOf(this.box.current);
    if (!this.eye || this.root !== root) {
      this.eye?.disconnect(); this.root = root; this.seen = new WeakSet();
      this.eye = new IntersectionObserver((all) => { for (const e of all) e.target.toggleAttribute("data-near", e.isIntersecting); }, { root, rootMargin: AHEAD });
    }
    for (const el of cardsOf(this.box.current)) if (!this.seen.has(el)) { this.seen.add(el); this.eye.observe(el); }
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
    if (this.props.hold == null) return;
    this.ahead();
    if (was.sig === this.props.sig) return;
    const cards = cardsOf(this.box.current);
    measureNew(cards);
    if (backInPlace()) return;
    const by = at ? movedBy(at.seen, cards) : 0;
    if (Math.abs(by) < 1) return;
    if (at.pane) at.pane.scrollTop += by; else window.scrollBy(0, by);
  }
  render() { return <div ref={this.box} style={this.props.style}>{this.props.children}</div>; }
}
export default KeepPlace;
