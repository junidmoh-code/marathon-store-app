// ─── THE ONE WAY BACK (Junid, 26 Dec 2026) ───────────────────────────────────
// "When you go from one page to another page and then go back, it should take you exactly where you were."
//
// Every screen that is opened is one step in the browser's own history: a role's screen, an address (#admin/users) and
// Home's two pages (Admin, Settings) alike. So the round button, the iPhone's edge swipe and Android's system back are
// one and the same thing: one step back in that history. There is no second list of where to go.
//   • go()    opens a screen fresh: it starts at the top, with nothing kept.
//   • back()  closes an open sheet or inner page first (innerBack.js), else goes one step back.
//   • Each step keeps the place it was left at: how far it was scrolled, and what useKept() holds (tab, filter, search
//     text, open section). Only coming BACK to that step hands it out again.
//   • Opened straight on a screen (a link, a reload, the app started again): the parents (skyNav.js) are laid under it
//     first, so there too every kind of Back lands on the parent.
// The places live in memory only: nothing a person typed is written to the address, the history or the phone.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { closeFirst } from "./innerBack.js";
import { parentsOf } from "./skyNav.js";

const ROLE_KEY = "marathon_role";
const win = () => (typeof window === "undefined" ? null : window);
const hist = () => { const h = win()?.history; return h && typeof h.pushState === "function" ? h : null; };
const hashNow = () => win()?.location?.hash || "";
const savedRole = () => { try { return localStorage.getItem(ROLE_KEY) || null; } catch { return null; } };

let session = null;            // set while the app itself is on (AppInner); a stored step of another session is not ours
let steps = new Map();         // id → step { id, i, role, hash, panel, place, kept }
let cur = null, ids = 0;
let leaving = false, pending = 0, bounced = 0;
const subs = new Set();
const tell = () => subs.forEach((f) => f());

const same = (a, b) => (a.role || null) === (b.role || null) && (a.hash || "") === (b.hash || "") && (a.panel || null) === (b.panel || null);
const step = (at, i) => ({ id: ++ids, i, role: at.role || null, hash: at.hash || "", panel: at.panel || null, place: null, kept: null });
/** Where the app is: { id, role, hash, panel }. */
export function here() {
  if (!cur || (!session && cur.hash !== hashNow())) cur = step({ role: savedRole(), hash: hashNow() }, 0);
  return cur;
}
const behind = () => { const c = here(); let b = null; for (const s of steps.values()) if (s.i === c.i - 1) b = s; return b; };
/** The screen Back would show, or null on the first one. */
export const cameFrom = () => behind();

const urlOf = (hash) => { const l = win().location; return `${l.pathname || "/"}${l.search || ""}${hash || ""}`; };
const mark = (s) => ({ sky: { s: session, id: s.id, i: s.i } });
function write(s, how) {
  const h = hist(), before = hashNow();
  if (h && session) h[how](mark(s), "", urlOf(s.hash));
  else if (win()?.location && before !== s.hash) win().location.hash = s.hash;
  // pushState says nothing to the parts that listen for the address (AuthGate, the product and user pages).
  if (h && session && before !== s.hash && typeof Event === "function") win().dispatchEvent?.(new Event("hashchange"));
}

// ── WHAT A STEP KEEPS ────────────────────────────────────────────────────────
const live = new Map();        // name → the useKept() on view under that name
const paneKey = (el) => `${el.tagName}.${typeof el.className === "string" ? el.className : ""}`;
function panesNow() {
  const seen = new Map(), out = [];
  if (typeof document === "undefined" || !document.querySelectorAll) return out;
  for (const el of document.querySelectorAll("#root *")) {
    if (!(el.scrollTop > 0) || el.closest?.("[data-photo-viewer]")) continue;
    const k = paneKey(el);
    if (!seen.has(k)) seen.set(k, [...document.querySelectorAll(`#root ${el.tagName}`)].filter((e) => paneKey(e) === k));
    out.push({ k, tag: el.tagName, n: seen.get(k).indexOf(el), y: el.scrollTop, rows: rowsNow(el) });
  }
  return out;
}
/** The rows on view, in the page or in one scrolling pane, and where each stands. Named by StableRow.jsx, the Order wall's cards and Missing Products. New ones on top move every row on: the rows are the place, not the pixel. */
const NAMES = ["data-stable-key", "data-place-key", "data-slot", "data-order-card"];
function rowsNow(pane = null) {
  const out = [], b = pane?.getBoundingClientRect?.(), from = b ? b.top : 0, to = b ? b.bottom : win()?.innerHeight || 0;
  if (!((pane ? pane.scrollTop : win()?.scrollY || 0) >= 50) || typeof document === "undefined" || !document.querySelectorAll) return out;
  for (const el of (pane || document).querySelectorAll?.(NAMES.map((n) => `${pane ? "" : "#root "}[${n}]`).join(",")) || []) {
    const r = el.getBoundingClientRect?.();
    if (!r || !(r.width > 0) || r.bottom <= from) continue;
    if (r.top >= to || out.length >= 8) break;
    const n = NAMES.find((x) => el.getAttribute(x) !== null);
    out.push({ q: `[${n}="${el.getAttribute(n).replace(/["\\]/g, "\\$&")}"]`, top: r.top });
  }
  return out;
}
const scrollNow = () => placing ? placing.place : { y: win()?.scrollY || 0, panes: panesNow(), rows: rowsNow() };   // on its way to a place: that is the true one
const keptNow = () => [...live].map(([k, r]) => [k, r.current]);
/** Remember how the screen on view stands, on the step it belongs to. Called before anything of it changes. */
function leave() {
  const c = here();
  c.place = scrollNow();
  c.kept = new Map([...(c.kept || []), ...keptNow()]);
  stopPlacing();
}
/** The same for a page opened INSIDE a screen (innerBack.js): what the screen looked like when it was opened… */
export const takePlace = () => (session ? { scroll: scrollNow(), kept: keptNow() } : null);
/** …and there it stands again when Back closes that page. */
export function returnTo(p) { if (!p || !session) return; const c = here(); c.kept = new Map([...(c.kept || []), ...p.kept]); startPlacing(p.scroll); }

/**
 * useState for what a person set on a screen (tab, filter, search text, open section). Opened fresh it starts at
 * `init`, as useState does. Come back to, it starts at what it was. `name` is one per screen: for a row, put its id in.
 */
export function useKept(name, init) {
  const [value, set] = useState(() => { const k = cur?.kept; return k && k.has(name) ? k.get(name) : typeof init === "function" ? init() : init; });
  const now = useRef(value); now.current = value;
  useEffect(() => holdKept(name, now), [name]);
  return [value, set];
}
/** A value of the screen on view, for as long as it is on view. It was handed out once: a tab opened afresh later on is fresh. */
export function holdKept(name, ref) {
  live.set(name, ref); cur?.kept?.delete(name);
  return () => { if (live.get(name) === ref) live.delete(name); };
}
/** An effect for "this was changed, so start the list again": not when the screen opens, or what was kept would be lost. */
export function useOnChange(run, deps) {
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return undefined; } return run(); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
export const keptValue = (name) => cur?.kept?.get(name);

// ── PUTTING THE PAGE BACK ────────────────────────────────────────────────────
// The list may still be arriving, and Safari moves a new page about by itself (openAtTop.js). So the place is held,
// further down each time there is more page, until it is right and quiet, or the person touches the screen.
const PLACE_MS = 10000, ASKS = ["touchstart", "pointerdown", "wheel", "keydown"];
let placing = null;
/** Where the kept rows stand now: how far the page has to move for most of them to stand as they stood. null: none of them is drawn (yet). */
function offRows(rows, pane = null) {
  if (!rows?.length) return null;
  const by = [];
  for (const { q, top } of rows) {
    const r = (pane ? pane.querySelector(q) : document.querySelector(`#root ${q}`))?.getBoundingClientRect?.();
    if (r && r.width > 0) by.push(r.top - top);
  }
  return by.length ? by.sort((a, b) => a - b)[by.length >> 1] : null;   // the middle one: a single row that went elsewhere does not take the page along
}
function putNow(place) {
  if (placing?.own) return;
  const w = win(); if (!w || typeof document === "undefined") return;
  const room = Math.max(0, (document.documentElement?.scrollHeight || 0) - (w.innerHeight || 0)), off = offRows(place.rows), y = Math.min(off === null ? place.y : Math.max(0, Math.round((w.scrollY || 0) + off)), room);
  if (Math.abs((w.scrollY || 0) - y) > 1) { try { w.scrollTo(0, y); } catch { /* no layout (tests) */ } }
  for (const p of place.panes) {
    const el = [...document.querySelectorAll(`#root ${p.tag}`)].filter((e) => paneKey(e) === p.k)[p.n];
    if (!el) continue;
    const by = offRows(p.rows, el), to = by === null ? p.y : Math.max(0, Math.round(el.scrollTop + by));
    if (Math.abs(el.scrollTop - to) > 1) el.scrollTop = to;
  }
}
/** A big pane that stays when the page in it changes (Hub count) and was at its top then: to its top again. */
function restToTop(place) {
  if (typeof document === "undefined" || !document.querySelectorAll) return;
  const tall = (win()?.innerHeight || 0) * 0.4;
  for (const el of document.querySelectorAll("#root *")) {
    if (el.scrollTop > 0 && el.clientHeight > tall && !el.closest?.("[data-photo-viewer]") && !place.panes.some((p) => p.k === paneKey(el))) el.scrollTop = 0;
  }
}
function stopPlacing() { const p = placing; placing = null; p?.off(); }
function startPlacing(place) {
  stopPlacing();
  const w = win(); if (!w?.addEventListener || !place) return;
  let looks = 3;
  const again = () => { if (looks-- > 0) restToTop(place); putNow(place); }, end = () => { if (placing?.place === place) stopPlacing(); };
  const every = setInterval(again, 100), over = setTimeout(end, PLACE_MS);
  ASKS.forEach((a) => w.addEventListener(a, end, { capture: true, passive: true }));
  // The rows above are still getting their height, and new ones come in: for the first moments looked at before every picture, so other
  // rows never run past. Only where rows are the place.
  const till = Date.now() + 1500, each = () => { if (placing?.place !== place || placing.own || Date.now() > till) return; putNow(place); requestAnimationFrame(each); };
  placing = { place, off: () => { clearInterval(every); clearTimeout(over); ASKS.forEach((a) => w.removeEventListener(a, end, { capture: true })); } };
  if (typeof requestAnimationFrame === "function" && (place.rows?.length || place.panes.some((p) => p.rows?.length))) requestAnimationFrame(each);
}
/** openAtTop.js asks this before it goes to the top: → true when the screen is being come back to, and is put there. */
export function backInPlace() { if (!placing) return false; putNow(placing.place); return true; }
/** A screen that finds its own place again (New Arrivals, by its card): nobody else moves it, and it is not put at the top either. */
export const placeMyself = () => { if (placing) placing.own = true; };
/** Something in the app wants to scroll the screen itself: it may. */
export const letGoOfPlace = () => stopPlacing();

/** A new screen takes the place of whatever lay ahead, as the browser itself does it. */
const forgetFrom = (i) => { for (const o of [...steps.values()]) if (o.i >= i) steps.delete(o.id); };

// ── GOING ────────────────────────────────────────────────────────────────────
/** Open a screen: { role, hash, panel }. What is left out: the role stays under an address, the rest is empty. */
export function go(to, { replace = false } = {}) {
  const c = here(), at = { role: "role" in to ? to.role : c.role, hash: to.hash || "", panel: to.panel || null };
  if (same(c, at)) return;
  if (!replace) leave(); else { stopPlacing(); steps.delete(c.id); }
  const s = step(at, replace ? c.i : c.i + 1);
  if (!replace) forgetFrom(s.i);
  steps.set(s.id, s); cur = s;
  write(s, replace ? "replaceState" : "pushState");
  tell();
}
export const goHome = () => go({ role: null });
/** The remembered screen is not for this account: it goes, an address it was opened with stays (each address has its own gate). */
export const dropRole = () => go({ role: null, hash: here().hash }, { replace: true });

/** One step back, whatever is open. A second tap before it has happened is not a second step. */
export function leaveScreen() {
  const h = hist();
  if (!session || !h || !behind()) { const [up] = parentsOf(here()); if (up) go(up, { replace: true }); return; }
  if (pending && Date.now() - pending < 700) return;
  pending = Date.now(); leaving = true;
  h.back();
}
/** Back, for every button that says so. */
export function back() { if (!closeFirst()) leaveScreen(); }

/** For something that ends later (a delete): back from the step it was started on, and not if the person has left it by then. */
export const leaveIfStillOn = (id) => { if (here().id === id) leaveScreen(); };

/** The browser moved: our own back(), the edge swipe, Android's back, a link to an address, or a typed one. */
function moved() {
  const h = hist(), c = here(), m = h.state?.sky;
  if (m && m.s === session && m.id === c.id) { bounced = 0; return; }
  if (bounced && Date.now() - bounced < 1000) return;   // on its way back to this step
  const to = m && m.s === session ? steps.get(m.id) : null;
  if (to) {
    const ours = leaving; leaving = false; pending = 0;
    // Something is open on the screen: that closes instead, and the browser is put back on this step.
    if (!ours && to.i < c.i && closeFirst()) { bounced = Date.now(); h.go(c.i - to.i); return; }
    leave(); cur = to; startPlacing(to.place); tell();
    return;
  }
  leaving = false; pending = 0;
  // A step from before a reload, under our own first one: nothing of it is known any more. Home, and all the way down.
  if (m) { if (m.i > 0) { h.go(-m.i); return; } leave(); steps = new Map(); cur = step({}, 0); steps.set(cur.id, cur); write(cur, "replaceState"); tell(); return; }
  if (hashNow() === c.hash) { h.replaceState(mark(c), "", urlOf(c.hash)); return; }
  // A link to an address (<a href="#house-styles">, a notification): a screen opened like any other.
  leave();
  const s = step({ role: c.role, hash: hashNow() }, c.i + 1);
  forgetFrom(s.i);
  steps.set(s.id, s); cur = s; h.replaceState(mark(s), "", urlOf(s.hash)); tell();
}

/** The app is on: lay the parents under the first screen, and listen. → how to stop (signed out). */
export function startWay() {
  const h = hist(), w = win();
  if (!h || !w.addEventListener) return () => {};
  session = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const first = here(), from = h.state?.sky?.i || 0, chain = [...parentsOf(first).reverse(), first];
  steps = new Map();
  chain.forEach((at, n) => {
    const s = at === first ? first : step(at, 0);
    s.i = from + n; steps.set(s.id, s);
    h[n ? "pushState" : "replaceState"](mark(s), "", urlOf(s.hash));
  });
  w.addEventListener("popstate", moved); w.addEventListener("hashchange", moved);
  tell();
  return () => {
    w.removeEventListener("popstate", moved); w.removeEventListener("hashchange", moved);
    stopPlacing(); session = null; steps = new Map(); cur = null; leaving = false; pending = 0; bounced = 0;
  };
}

/** The screen on view: { id, role, hash, panel }. */
export const useHere = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, here, here);

/** The address on view, for a page that opens an item by address. Not the browser's: that one is a moment ahead while a sheet closes on Back. */
export function useAddress() {
  const [hash, set] = useState(() => (session ? here().hash : hashNow()));
  useEffect(() => {
    const on = () => set(session ? here().hash : hashNow());
    on(); subs.add(on); win()?.addEventListener?.("hashchange", on);
    return () => { subs.delete(on); win()?.removeEventListener?.("hashchange", on); };
  }, []);
  return hash;
}

// ── THE EDGE SWIPE WHERE THE BROWSER HAS NONE ────────────────────────────────
// Safari on iPhone and iPad (a tab, the installed app, our own app's web view) and Chrome go back by themselves, and
// that is a step in the same history. Only the web view of our Android app has no swipe of its own: there the page has it.
export const ownSwipe = (nav = typeof navigator === "undefined" ? null : navigator) => /Android/.test(nav?.userAgent || "") && /MarathonSkyApp/.test(nav?.userAgent || "");
export function useEdgeSwipe(on) {
  useEffect(() => {
    if (!on || typeof document === "undefined" || !ownSwipe()) return undefined;
    let x0 = null, id = null;
    const start = (e) => { const x = e.touches[0].clientX; x0 = e.touches.length === 1 && x <= 30 ? x : null; id = here().id; };
    const end = (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (dx > 80 && id === here().id) back(); };
    const off = () => { x0 = null; };
    document.addEventListener("touchstart", start, { passive: true }); document.addEventListener("touchend", end, { passive: true }); document.addEventListener("touchcancel", off, { passive: true });
    return () => { document.removeEventListener("touchstart", start); document.removeEventListener("touchend", end); document.removeEventListener("touchcancel", off); };
  }, [on]);
}
