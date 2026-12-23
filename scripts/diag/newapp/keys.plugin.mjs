// Which write key does a job really press? Only in the made-up-data build (vite.qa.mjs); no app file changes, and the preview build never loads this.
// Every src/next file that makes a switch with writeSwitch(PASSED) is named in the call. src/next/writes.js then keeps, in window.__keyLog, each time a key is asked:
//   key    <file>/<key>
//   how    shown    while a screen was drawn: the button exists there, no more than that
//          tap      in the handler of a tap, a typed key, a changed box or a sent form
//          opening  in an effect: by itself, because something was drawn (also when a tap drew it)
//          later    neither: after a wait, a timer, an answer from the database
//   at     how long window.__log was then; end: the same when that effect was over; press: which tap. So writes.mjs can see what wrote.
// window.__keyLog.ranges: what effects wrote while they ran, so a sheet that writes by itself is not laid at the tap that opened it.
// Drawing is known from React itself: while a component draws, its hooks are the real ones; outside, they are missing or all the same refusal.
// Effects are known because useEffect, useLayoutEffect and useInsertionEffect are wrapped here; window.__keyLog.effects says that the wrap is in use.
const WHERE = /\/src\/next\/(?:.*\/)?([^/]+)\.jsx?$/, SWITCH = /\bwriteSwitch\((\{\}|[A-Za-z_$][\w$]*)\)/g;
const RULE = /export const writeSwitch = \(passed, madeUp = MADE_UP\) => \(job\) => /;
const SAY = `import __React from "react";
const __log = (globalThis.__keyLog = globalThis.__keyLog || Object.assign([], { effects: 0, ranges: [] })), __shown = new Set(), __now = () => (globalThis.__log || []).length; let __effect = 0, __press = 0, __last = null;
const __within = (f) => (typeof f !== "function" ? f : (...a) => { const from = __now(), mine = __log.length; __effect++; __log.effects++;
  try { return f(...a); } finally { __effect--; const to = __now(); if (to > from) __log.ranges.push([from, to]); for (const k of __log.slice(mine)) if (k.how === "opening" && k.end === undefined) k.end = to; } });
for (const h of ["useEffect", "useLayoutEffect", "useInsertionEffect"]) { const real = __React[h]; __React[h] = (f, deps) => real(() => __within(__within(f)()), deps); }
const __TAPS = new Set(["click", "dblclick", "pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "keydown", "keyup", "keypress", "input", "change", "submit", "blur", "focusout", "paste", "drop"]);
const __drawing = () => { const d = __React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher.current; return !!d && d.useState !== d.useReducer; };
const __say = (where, job) => {
  const key = where + "/" + job; if (__drawing()) { if (!__shown.has(key)) { __shown.add(key); __log.push({ key, how: "shown" }); } return; }
  const e = globalThis.event, how = __effect ? "opening" : e && __TAPS.has(e.type) ? "tap" : "later"; if (how === "tap" && e !== __last) { __last = e; __press++; }
  __log.push({ key, how, at: __now(), press: __press });
};
`;
export function named(code, file) {
  if (file === "writes") {
    if (!RULE.test(code)) throw new Error("keys.plugin: src/next/writes.js has another rule now, look at it before changing this");
    return SAY + code.replace(RULE, (m) => m.replace("madeUp = MADE_UP)", "madeUp = MADE_UP, where = \"?\")") + "(__say(where, job), false) || ");
  }
  return code.replace(SWITCH, (m, passed) => `writeSwitch(${passed}, undefined, "${file}")`);
}
export const keysPlugin = () => ({ name: "s145t-keys", enforce: "pre", transform(code, id) {
  const m = WHERE.exec(id.split("?")[0]); if (!m || /\.test$/.test(m[1]) || !code.includes("writeSwitch")) return null;
  return { code: named(code, m[1]), map: null };
} });
/** tap, opening, later: asked that way and something was written in that step. tapped-nothing, idle: asked (by a tap, or by itself) and nothing was. */
export const HOWS = ["tap", "opening", "later", "tapped-nothing", "idle", "shown", "unsure"];
/** From one page: which keys wrote. log: window.__log; keyLog, effects, ranges: window.__keyLog; isWrite(entry): does it count as a write, print, send or call?
 *  tap: written after that tap, before any other key was asked, and not by an effect. opening: written while that effect ran.
 *  Written in the step (until the next tap that asks a key) but not certain by whom: unsure, never counted as a pass. */
export function keysOfPage(log, keyLog, effects, ranges, isWrite) {
  const out = Object.fromEntries(HOWS.map((h) => [h, new Set()])); if (keyLog.length && !effects) out.unsure.add("effects-not-seen");
  const byEffect = (n) => ranges.some(([a, b]) => n >= a && n < b), wrote = (from, to, own) => log.some((e, n) => n >= from && n < to && isWrite(e) && (!own || !byEffect(n)));
  keyLog.forEach((k, i) => {
    if (k.how === "shown") { out.shown.add(k.key); return; }
    const after = keyLog.slice(i + 1).filter((n) => n.how !== "shown"), other = after.find((n) => n.key !== k.key)?.at ?? Infinity, step = after.find((n) => n.how === "tap" && n.press !== k.press)?.at ?? Infinity;
    const sure = k.how === "tap" ? wrote(k.at, other, true) : k.how === "opening" ? wrote(k.at, Math.min(k.end ?? k.at, other)) : wrote(k.at, step);
    out[sure ? k.how : wrote(k.at, step) ? "unsure" : k.how === "tap" ? "tapped-nothing" : "idle"].add(k.key);
  });
  for (const k of out.tap) out["tapped-nothing"].delete(k); for (const how of ["tap", "opening", "later", "tapped-nothing"]) for (const k of out[how]) out.idle.delete(k);
  return out;
}
