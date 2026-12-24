// SAME WRITES: does a job done in the new app write exactly what it writes in the old one?
//   node scripts/diag/newapp/writes.mjs <build dir> [filter] [--show] [--old <other build dir>]
// filter = part of "package/job name" (a regular expression). --show prints every write.
// --old takes the old app from another build (for example the untouched live one).
// Exit 0: every job the same. 1: something differs, or a job could not be done. 2: used wrongly.
//
// Each job runs twice, each time in a fresh browser with the same made-up data, the same clock (10:00 on
// 23 Dec 2026) and the same random numbers: once in the old app (/), once in the new one (/new.html). Compared:
//   1. WRITES, from opening the page to the end: kind, path, value and order. Also everything else that leaves the
//      page: transactions, server calls, uploads, sign-in, "on disconnect" writes, printing, links, clipboard; and
//      values the real database would refuse (undefined, NaN).
//   2. SAVED ON THIS DEVICE: the localStorage values the job changed.
//   3. READS: every read and listener the new app opens and the old one does not is reported by path, and is a
//      failure. (Differences are looked at twice, both pages kept open equally long: some reads start on a timer.) A path the new app opens MORE OFTEN is printed as a note, not a failure.
// A job in which neither app writes anything fails too (nothing was proved), unless it says `quiet: true`.
//
// ADDING JOBS. Make one file, scripts/diag/newapp/writes/<your package>.mjs. It is picked up by itself; do not
// touch this file. Example:
//   export const jobs = [{
//     name: "mark an order as sent",
//     as: "warehouse", size: "iphone",                          // who is signed in (seed.js PROFILES), which screen
//     role: "warehouse", store: { warehouseHub: "hub1" },       // the area this device was last in, and saved values
//     old: async (p) => { await p.say("Mark as Sent"); },
//     new: async (p) => { await p.tap("[data-act=sent]"); },
//   }];
// A difference that was looked at and agreed is named, never switched off: expected: { why: "...", differences:
// /^ADDED +set some\/path/, reads: ["path"] }. Anything beyond it still fails, and so does the job when it is gone.
// Optional: hash "#admin/cost"; wait (ms to keep watching at the end, 1500); quiet; expect: "different" for a
// self-check that must be caught; allowReads: ["path"] for an extra read that was looked at and agreed (say why).
// What p can do (each one waits until the app is quiet, and STOPS the job when the thing is not there, is
// switched off, or is covered by something else, so a job never passes by doing nothing):
//   p.tap(css, n = 0)              a real tap on the n-th visible match
//   p.say(text, { in: css, n })    a real tap on the control with this text or label, inside `in`
//   p.quick(css)                   a hurried tap: the moment it is drawn, with no waiting before or after
//   p.type(css, text)              tap a box and type
//   p.sees(text)                   stop unless this text is on the screen
//   p.wait(ms), p.text(css), and everything a puppeteer page has
// EVERY TAP IN THE NEW APP IS A DOUBLE TAP where that is dangerous: when another window, screen or marked row ([data-glide]) lies under the finger 150 ms after
// p.tap or p.say, the same point is tapped once more, as a hurried person does. Today's app is tapped once. So a second tap that goes
// through a closing window, or presses one that just opened, and writes there is a difference (src/next/doubletap.js must stop it).
// The job's line tells how many were sent. A job that is red then is run once more with single taps, and says "DOUBLE TAP" or "not the
// double tap": red either way. single: "why" on a job switches this off for that job, and the reason is printed.
// A job with printer: true (phone sizes) gets a made-up Bluetooth label printer: every label it is sent is compared.
//
// WHAT IS MADE EQUAL BEFORE COMPARING, and why. Nothing else is.
//   - Times (ISO, milliseconds, base 36): the two runs tap at slightly different moments. A time from the start of the
//     run on becomes <now>, <now+5m>, <now+10m>... in steps of 5 minutes, so "in two hours" and "now" still differ.
//     An earlier time (in the made-up data) loses only its seconds, which move with the page's loading time.
//     The same for a time inside a key: a display record's "r20261223080003870", and the 8 time letters of the made-up
//     data's own keys ("-P9PB77f" + "qa" + counter). The counter is compared, so another record is still another record. "r2026..." keys also get
//     their order of first appearance (<id1>, <id2>), so two of them made in one minute stay apart. The made-up data itself
//     holds no such key (looked up 23 Dec): if it ever does, a job on ONE wrong old record of the same minute is not seen.
//   - Random keys (UUIDs, and the 8 letters of this device's random code after a time): become <id1>, <id2>... in the order they first appear, so the same key used
//     twice must still be used twice. Keys from push() are a plain counter in the fakes and are compared as they are.
//     Any other random text is compared as it is: both runs draw the same random numbers. If a job ever shows a
//     difference only in such a text, the two apps drew a different amount of numbers: look before forgiving it.
//   - The order of fields inside one value, which has no meaning in the database. The order of writes is kept.
//   - "How long it took" numbers (fields ending in Ms, duration, elapsed, latency): <dur>.
//   - A slash in front of a path: "/a/b" and "a/b" are the same place.
//   - The web address of the page, and the names of built files.
//   - On the device: the new app's own memory (nx.*) and marathon_role (which screen is open) are left out.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
import { SIZES, launch, serve } from "../signal-studio/drive.mjs";
import { boot } from "../signal-studio/press-page.js"; import { HOWS, keysOfPage } from "./keys.plugin.mjs";

const T0 = Date.parse("2026-12-23T08:00:00Z"), STEP = 5 * 60000, YEAR = 366 * 864e5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (v) => JSON.stringify(v);

/* ── making two runs comparable ── */
const when = (ms) => { if (ms < T0) return `<${new Date(Math.floor(ms / 60000) * 60000).toISOString().slice(0, 16)}>`; const m = Math.floor((ms - T0) / STEP) * 5; return m ? `<now+${m}m>` : "<now>"; };
const isTime = (n) => n > T0 - YEAR && n < T0 + YEAR;
const PUSH = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
export function normaliser() {
  const ids = new Map(); const id = (s) => { if (!ids.has(s)) ids.set(s, `<id${ids.size + 1}>`); return ids.get(s); };
  const str = (s) => String(s)
    .replace(/\d{4}-\d\d-\d\dT\d\d[:_-]\d\d[:_-]\d\d(?:[._-]\d+)?Z/g, (m) => { const t = Date.parse(m.replace(/T(\d\d)[:_-](\d\d)[:_-](\d\d)(?:[._-](\d+))?Z/, (_, h, i, x, f) => `T${h}:${i}:${x}.${(f || "0").slice(0, 3)}Z`)); return isTime(t) ? when(t) : m; })
    .replace(/(?<![0-9A-Za-z])r(20\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d{3})(?!\d)/g, (m, y, mo, d, h, i, x, f) => { const t = Date.parse(`${y}-${mo}-${d}T${h}:${i}:${x}.${f}Z`); return isTime(t) ? `r${when(t)}#${id(m)}` : m; })
    .replace(/(?<![0-9A-Za-z_-])([-0-9A-Z_a-z]{8})qa(\d{10})(?!\d)/g, (m, k, n) => { const t = [...k].reduce((a, c) => a * 64 + PUSH.indexOf(c), 0); return isTime(t) ? `<seed ${when(t)} ${n}>` : m; })
    .replace(/(?<=(?:start|end)At\()[-0-9A-Z_a-z]{8}(?=\))/g, (m) => { const t = [...m].reduce((a, c) => a * 64 + PUSH.indexOf(c), 0); return isTime(t) ? `key of ${when(t)}` : m; })   // a time written as the start of a push key
    .replace(/(?<!\d)\d{13}(?!\d)/g, (m) => (isTime(+m) ? when(+m) : m))
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, id)
    .replace(/(?<![0-9a-z])m[0-9a-z]{7}(?![0-9a-z])/g, (m) => { const t = parseInt(m, 36); return t >= T0 && t < T0 + STEP * 12 ? when(t) : m; })
    .replace(/(<now(?:\+\d+m)?>_)([0-9a-f]{8})(?![0-9a-z])/g, (_, t, d) => t + id(d))
    .replace(/http:\/\/127\.0\.0\.1:\d+/g, "<host>").replace(/\/assets\/[\w.-]+/g, "/assets/<file>").replace(/blob:[^\s"')]+/g, "blob:<x>");
  // A kept scroll place ({ scrollY, anchor: { pid, top }, heights }): pixels differ in two layouts and are not compared. Which row it holds on to, that it holds one
  // at all, and whether any heights are kept are compared, each field on its own line, so a job can agree to one field by name and to nothing else.
  const place = (s) => {
    if (!s.startsWith("{") || !s.includes('"scrollY":')) return null; let o; try { o = JSON.parse(s); } catch { return null; }
    if ("scrollY" in o) o.scrollY = "<px>"; if (o.anchor && "top" in o.anchor) o.anchor.top = "<px>"; if (o.heights && typeof o.heights === "object") o.heights = Object.keys(o.heights).length ? "<some>" : "<none>"; return o;
  };
  const norm = (v, key = "") => {
    if (Array.isArray(v)) return v.map((x) => norm(x));
    if (v && typeof v === "object") {   // two keys that differ only in their time must both stay: the second becomes "key (2)"
      const seen = new Map(); return Object.fromEntries(Object.keys(v).sort().map((k) => { const n = str(k), c = (seen.get(n) || 0) + 1; seen.set(n, c); return [c > 1 ? `${n} (${c})` : n, norm(v[k], k)]; }));
    }
    if (typeof v === "number") return /(Ms|duration|elapsed|latency)$/i.test(key) && v >= 0 && v < 120000 ? "<dur>" : isTime(v) ? when(v) : v;
    if (typeof v !== "string") return v; const o = place(v); return o ? norm(o) : str(v);
  };
  return norm;
}

/* ── comparing ── */
const READS = new Set(["read", "listen", "get", "rest"]), NOT_OUTSIDE = new Set([...READS, "unlisten", "vibrate", "goOffline", "goOnline", "downloadURL"]);
const bare = (p) => (typeof p === "string" ? p.replace(/^\/+/, "") : p);   // "/a/b" and "a/b" are one place in the database
const nameOf = (e) => [e.k === "write" ? e.op : e.k, e.k !== "write" && e.op, e.path ?? e.name].filter((x) => x != null && x !== false).join(" ");
const cut = (v, n = 260) => { const s = v === undefined ? "(not there)" : J(v); return s.length > n ? `${s.slice(0, n)}…` : s; };
function deep(a, b, at = "", out = []) {
  if (J(a) === J(b)) return out;
  const obj = (x) => x && typeof x === "object";
  if (obj(a) && obj(b)) for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) deep(a[k], b[k], at ? `${at} › ${k}` : k, out);
  else out.push(`${at || "value"}: old ${cut(a)}  new ${cut(b)}`);
  return out;
}
/** Differences between two lists of writes, in plain words. Empty = the same. */
export function compareWrites(a, b) {
  const A = a.map(J), B = b.map(J), n = A.length, m = B.length, out = [];
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const la = [], lb = []; let i = 0, j = 0;
  while (i < n || j < m) { if (i < n && j < m && A[i] === B[j]) { i++; j++; } else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) la.push(i++); else lb.push(j++); }
  const take = (same, say) => { for (const x of [...la]) { const y = lb.find((q) => same(x, q)); if (y === undefined) continue; la.splice(la.indexOf(x), 1); lb.splice(lb.indexOf(y), 1); out.push(...say(x, y)); } };
  take((x, y) => A[x] === B[y], (x, y) => [`ORDER   ${nameOf(a[x])}: old number ${x + 1}, new number ${y + 1}`]);
  take((x, y) => nameOf(a[x]) === nameOf(b[y]), (x, y) => [`VALUE   ${nameOf(a[x])}`, ...deep(a[x], b[y]).map((d) => `          ${d}`)]);
  for (const x of la) out.push(`MISSING ${nameOf(a[x])} (only the old app) ${cut(a[x].value)}`);
  for (const y of lb) out.push(`ADDED   ${nameOf(b[y])} (only the new app) ${cut(b[y].value)}`);
  return out;
}

/** Before anything else: the comparison must catch a changed value, a lost write, an extra one and a swapped pair, and forgive only times and keys. */
function checkMyself() {
  const w = (path, value) => ({ k: "write", op: "set", path, value });
  const at = (ms, uid) => [w("orders/1", { size: "8", at: new Date(T0 + ms).toISOString(), due: T0 + 72e5 + ms, uid }), w(`log/${uid}`, { size: "8" })];
  const u = "10000000-1000-4000-8000-10000000000", base = at(100, `${u}1`); const cmp = (b) => compareWrites(normaliser()(base), normaliser()(b)).length;
  const bad = [];
  if (cmp(at(4000, `${u}2`))) bad.push("times and keys were not made equal");
  const edit = (f) => { const c = JSON.parse(J(base)); f(c); return c; };
  for (const [what, f] of [["a changed value", (c) => { c[0].value.size = "9"; }], ["a number turned into text", (c) => { c[0].value.size = 8; }], ["a lost write", (c) => c.pop()], ["an extra write", (c) => c.push(w("x", 1))], ["a swapped order", (c) => c.reverse()],
    ["another path", (c) => { c[0].path = "orders/2"; }], ["set instead of update", (c) => { c[0].op = "update"; }], ["a missing field", (c) => { delete c[0].value.uid; }], ["a time two hours off", (c) => { c[0].value.due -= 72e5; }], ["a key used once instead of twice", (c) => { c[1].path = `log/${u}9`; }]]) if (!cmp(edit(f))) bad.push(`missed ${what}`);
  // times inside keys: another moment is the same, another record, another day or a second record is not
  const key = (ms, n) => { let k = "", t = T0 - 9e6 + ms; for (let i = 0; i < 8; i++) { k = PUSH[t % 64] + k; t = Math.floor(t / 64); } return `${k}qa${String(n).padStart(10, "0")}`; };
  const row = (ms, n, d = "23") => [w(`rows/${key(ms, n)}`, 1), w(`rows/r202612${d}080003${String(ms).padStart(3, "0")}`, 1)], same = (a, b) => !compareWrites(normaliser()(a), normaliser()(b)).length;
  if (!same(row(100, 7), row(900, 7))) bad.push("times inside keys were not made equal");
  if (same(row(100, 7), row(100, 8))) bad.push("missed another record of the made-up data");
  if (same(row(100, 7), row(100, 7, "22"))) bad.push("missed a record key of another day");
  const ev = (ms, n = 1) => [w("rows/1", Object.fromEntries(Array.from({ length: n }, (_, i) => [`sent_2026-12-23T08-00-0${i + 2}-${ms}Z`, { size: "8" }])))];
  if (!same(ev(624), ev(692))) bad.push("a time written with dashes was not made equal");
  if (same(ev(624, 2), ev(624, 1))) bad.push("missed one of two events of the same minute");
  const spot = (scrollY, anchor, heights = { a: 90 }) => [w("kept", JSON.stringify({ tab: "review", scrollY, anchor, heights }))];
  if (!same(spot(0, { pid: "a", top: 203 }), spot(125, { pid: "a", top: 60 }, { a: 72, b: 72 }))) bad.push("pixels of a kept scroll place were not made equal");
  if (same(spot(0, { pid: "a", top: 1 }), spot(0, { pid: "b", top: 1 }))) bad.push("missed another row in a kept scroll place");
  if (same(spot(0, { pid: "a", top: 1 }), spot(0, null)) || same(spot(0, null), spot(0, null, {}))) bad.push("missed a kept scroll place without its row or heights");
  const cursor = (ms) => [w(`insights_log orderByKey() startAt(${key(ms, 0).slice(0, 8)})`, 1)];
  if (!same(cursor(100), cursor(900))) bad.push("a push key used as a time was not made equal");
  if (same(cursor(100), cursor(100 - 864e5))) bad.push("missed a read that starts a day earlier");
  const print = (h, n = 1) => Array.from({ length: n }, () => ({ k: "print", op: "label", bytes: 9727, picture: `fingerprint ${[...String(h)].join(".")}` }));
  if (!same(print(3735928559), print(3735928559)) || same(print(3735928559), print(3735928558)) || same(print(1), print(1, 2))) bad.push("missed another label or another number of copies");
  const two = (last) => [w("rows/r20261223080003100", 1), w("rows/r20261223080003200", 2), { k: "write", op: "remove", path: `rows/${last}` }], A1 = "r20261223080003100", A2 = "r20261223080003200";
  if (!same(two(A1), two(A1)) || same(two(A1), two(A2))) bad.push("missed the wrong one of two record keys made in the same minute");
  if (bad.length) { console.error(`writes: the comparison itself is broken: ${bad.join("; ")}`); process.exit(2); }
}

/* ── one page, and what a job can do on it ── */
export async function openPage(browser, base, at, job) {
  const [width, height] = SIZES[job.size || "iphone"], phone = job.size !== "desktop";
  const ctx = await browser.createBrowserContext(), p = await ctx.newPage(); p.done = () => ctx.close().catch(() => {}); p.errors = [];
  await p.setViewport({ width, height, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone });
  if (phone) await p.setUserAgent("Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36");
  p.on("pageerror", (e) => p.errors.push(String(e.message || e).slice(0, 300))); p.on("dialog", (d) => d.accept().catch(() => {}));
  await p.setRequestInterception(true); p.on("request", (r) => (r.url().startsWith(base) || /^(data|blob):/.test(r.url()) ? r.continue() : r.abort()).catch(() => {}));
  await p.evaluateOnNewDocument(boot, T0, job.role || null, job.store || {});
  // No real printer can be reached here: both apps are told the person closed the list, and that they asked is compared. A job with printer: true
  // gets a made-up Phomemo label printer instead (components/stock/printers/phomemo.js: service ff00, characteristic ff02). It prints nothing; each
  // label is one line in the comparison, its size and a fingerprint of its bytes, so another product, size, code or number of copies is a difference.
  await p.evaluateOnNewDocument((printer) => {
    const uuid = (x) => `0000${x}-0000-1000-8000-00805f9b34fb`; let label = null;
    const take = async (v) => {
      const b = new Uint8Array(v.buffer || v, v.byteOffset || 0, v.byteLength); if (!label) { label = { k: "print", op: "label", bytes: 0, picture: "" }; label.h = 2166136261; Object.defineProperty(label, "h", { enumerable: false }); label.end = []; Object.defineProperty(label, "end", { enumerable: false }); (window.__log = window.__log || []).push(label); }
      for (const x of b) { label.h = Math.imul(label.h ^ x, 16777619) >>> 0; label.end = [...label.end.slice(-3), x]; }
      label.bytes += b.length; label.picture = `fingerprint ${[...String(label.h)].join(".")}`; if (label.end.join() === "31,240,5,0") label = null;   // 1F F0 05 00 ends a label
    };
    const phomemo = () => { const char = { uuid: uuid("ff02"), properties: { write: true, writeWithoutResponse: true, notify: false }, writeValue: take, writeValueWithResponse: take, writeValueWithoutResponse: take };
      const server = { connected: true, getPrimaryServices: async () => [{ uuid: uuid("ff00"), getCharacteristics: async () => [char] }], disconnect() { server.connected = false; } }; server.connect = async () => { server.connected = true; return server; };
      return { id: "qa-phomemo", name: "Made-up M110", gatt: server, addEventListener() {}, removeEventListener() {} }; };
    if (printer) { const api = { requestDevice: async (o) => { (window.__log = window.__log || []).push({ k: "printer", op: "bluetooth" }); if (o?.acceptAllDevices) return phomemo(); throw new DOMException("User cancelled", "NotFoundError"); }, getDevices: async () => [], getAvailability: async () => true, addEventListener() {}, removeEventListener() {} };
      try { Object.defineProperty(navigator, "bluetooth", { value: api, configurable: true }); } catch { /* not in this browser */ } }
    for (const [k, ask] of [["bluetooth", "requestDevice"], ["usb", "requestDevice"], ["serial", "requestPort"]].slice(printer ? 1 : 0)) {
      const api = { [ask]: async () => { (window.__log = window.__log || []).push({ k: "printer", op: k }); throw new DOMException("User cancelled", "NotFoundError"); }, getDevices: async () => [], getPorts: async () => [], getAvailability: async () => true, addEventListener() {}, removeEventListener() {} };
      try { Object.defineProperty(navigator, k, { value: api, configurable: true }); } catch { /* not in this browser */ }
    }
  }, job.printer === true);
  await p.goto(`${base}${at}?as=${job.as || "super"}${job.hash || ""}`, { waitUntil: "load", timeout: 30000 });

  p.wait = sleep;
  /** Until the fake database, the screen and its animations have been still for a moment. */
  p.settle = async (min = 200, max = 9000) => {
    const t = Date.now(); let n = -1, since = t; await sleep(min);
    while (Date.now() - t < max) {
      const s = await p.evaluate(() => ({ p: window.__pending || 0, age: performance.now() - (window.__mut || 0), n: (window.__log || []).length, a: document.getAnimations().filter((x) => x.playState === "running" && Number.isFinite(x.effect?.getComputedTiming().endTime)).length })).catch(() => null);
      if (s && s.n !== n) { n = s.n; since = Date.now(); }
      if (s && !s.p && !s.a && s.age > 250 && Date.now() - since > 250) return;
      await sleep(60);
    }
  };
  // What lies under the finger: the window, the screen or the marked row, by a number of its own.
  const under = (x, y) => p.evaluate((x, y) => { const e = document.elementFromPoint(x, y), at = e?.closest("[data-glide], .nx-hold, .nx-screen"); if (!at) return 0; const ids = (window.__places = window.__places || new WeakMap()); if (!ids.has(at)) ids.set(at, (window.__placeN = (window.__placeN || 0) + 1)); return ids.get(at); }, x, y).catch(() => 0);
  p.doubles = []; p.slow = 0;
  const again = async (x, y, was, back, what, t) => {
    await sleep(Math.max(0, 150 - (Date.now() - t))); const is = await under(x, y); if (!was || !is || is === was || back) return;
    if (Date.now() - t > 330) { p.slow++; return; }   // too late to be a double tap: a slow computer, no fault of the app
    await p.mouse.click(x, y); lastTap = Date.now(); p.doubles.push(what);   // straight to the mouse: the 500 ms below are for the job's next step only
  };
  let lastTap = 0;
  const press = async (find, args, what) => {
    // The new app ignores taps for 450 ms after an action that opens or closes something. A person reads before the next tap: both apps get 500 ms.
    const rest = 500 - (Date.now() - lastTap); if (rest > 0) await sleep(rest);
    let why = "not found";
    for (let go = 0; go < 12; go++) {
      const h = await p.evaluateHandle(find, ...args), el = h.asElement();
      if (el) {
        const spot = await el.evaluate((e) => {
          if (e.disabled || e.closest("[inert]")) return { why: "switched off" };
          // As a finger does: what is in view and free is tapped where it is; only what is not gets scrolled to the middle first.
          let r; for (const scroll of [false, true]) { if (scroll) e.scrollIntoView({ block: "center", inline: "center" }); r = e.getBoundingClientRect(); for (const [fx, fy] of [[.5, .5], [.5, .15], [.5, .85], [.1, .5], [.9, .5]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; const top = document.elementFromPoint(x, y); if (top && (e.contains(top) || (top.contains(e) && top.closest("button,a,label,[role=button]") === e.closest("button,a,label,[role=button]") && e.closest("button,a,label,[role=button]")))) return { x, y, back: !!e.closest(".nx-back") }; } }
          const c = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { why: `covered by ${c ? `<${c.tagName.toLowerCase()} class="${c.className}"> ${c.textContent.slice(0, 40)}` : "nothing (off the screen)"}` };
        });
        if (!spot.why) {
          const twice = at === "/new.html" && !job.single, was = twice ? await under(spot.x, spot.y) : 0, t = Date.now();
          await p.mouse.click(spot.x, spot.y); lastTap = Date.now(); if (twice) await again(spot.x, spot.y, was, spot.back, what, t); await p.settle(); return;
        }
        why = spot.why;
      }
      await sleep(250);
    }
    throw new Error(`${what}: ${why}`);
  };
  p.tap = (sel, n = 0) => press((sel, n) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length && !e.closest("[inert]"))[n] || null, [sel, n], `tap ${sel}${n ? ` (number ${n + 1})` : ""}`);
  p.say = (text, { in: scope = "body", n = 0 } = {}) => press((text, scope, n) => {
    const t = (s) => (s || "").replace(/\s+/g, " ").trim(), all = [...document.querySelectorAll(scope)].flatMap((s) => [...s.querySelectorAll("*")]).filter((e) => e.getClientRects().length && !e.closest("[inert]"));
    const rank = (e) => { const s = t(e.textContent), l = e.getAttribute("aria-label"); return s === text || l === text ? 0 : s.startsWith(text) || l?.startsWith(text) ? 1 : s.includes(text) ? 2 : 9; };
    const c = all.map((e) => ({ e, r: rank(e), b: e.matches("button,a,label,[role=button],[role=tab],[role=switch],[role=menuitem]") ? 0 : 1, s: t(e.textContent).length })).filter((x) => x.r < 9).sort((a, b) => a.r - b.r || a.b - b.b || a.s - b.s);
    return c.length ? c.filter((x) => x.r === c[0].r && x.b === c[0].b && (x.b === 0 || x.s === c[0].s))[n]?.e || null : null;
  }, [text, scope, n], `say "${text}"${scope === "body" ? "" : ` in ${scope}`}`);
  /** A hurried finger: taps the thing the moment it is drawn, where it is drawn then, and waits for nothing after. */
  p.quick = async (sel) => {
    const at = await p.evaluate((sel) => new Promise((ok) => { const t = performance.now(); const look = () => { const e = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length && !x.disabled && !x.closest("[inert]")); if (e) { const r = e.getBoundingClientRect(); return ok([r.left + r.width / 2, r.top + r.height / 2]); } return performance.now() - t > 4000 ? ok(null) : requestAnimationFrame(look); }; look(); }), sel);
    if (!at) throw new Error(`quick ${sel}: not found`);
    await p.mouse.click(...at); lastTap = Date.now();
  };
  // A tap puts the cursor where the finger lands, and the two apps draw a field at different widths: typing always goes on at the end.
  const toEnd = () => p.evaluate(() => { const e = document.activeElement; if (!e || !/^(INPUT|TEXTAREA)$/.test(e.tagName) || !e.value || /^(date|time|datetime-local|month|week|file|checkbox|radio|range|color)$/.test(e.type)) return false; e.select(); return true; });
  p.type = async (sel, text) => { await p.tap(sel); if (await toEnd()) await p.keyboard.press("ArrowRight"); await p.keyboard.type(text, { delay: 15 }); await p.settle(); };
  /** Selects all that is in the nth box that fits, types the new value over it with the keys and makes sure the box holds it. Three clicks do not select
      a number box's text, and emptying it first leaves a 0 in a box that falls back to 0. */
  p.refill = async (sel, text, n = 0) => {
    const h = (await p.$$(sel))[n]; if (!h) throw new Error(`refill ${sel}: not found`);
    await h.evaluate((e) => { e.scrollIntoView({ block: "center" }); e.focus(); }); await sleep(200); await h.evaluate((e) => e.select());
    if (!text) await p.keyboard.press("Backspace");
    await p.keyboard.type(text, { delay: 15 }); await p.settle(); const has = await h.evaluate((e) => e.value); if (has !== text) throw new Error(`refill ${sel}: the box holds "${has}", not "${text}"`);
  };
  // Is the new app already on this screen (a saved role opens one by itself)? Going there again would open it twice, and every call it makes would count twice.
  p.at = async (title) => { for (let i = 0; i < 12; i++) { if (await p.evaluate((t) => [...document.querySelectorAll(".nx-tabpane[data-on] .nx-screen[data-pos=top] h1")].some((h) => h.textContent.trim() === t), title)) return true; await sleep(250); } return false; };
  p.text = (sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].map((e) => e.textContent).join("\n"), sel);
  p.sees = async (text) => { for (let i = 0; i < 12; i++) { if (await p.evaluate((t) => document.body.innerText.replace(/\s+/g, " ").toLowerCase().includes(t.toLowerCase()), text)) return; await sleep(250); } throw new Error(`"${text}" is not on the screen`); };
  await p.settle(700, 15000);
  return p;
}
async function run(browser, base, side, job, minAge = 0) {
  const none = { age: 0, writes: [], reads: new Map(), kept: {}, errors: [] }; let timer;
  const late = new Promise((ok) => { timer = setTimeout(() => ok({ ...none, stopped: "the page stopped answering for 2 minutes" }), 120000 + minAge); });
  return Promise.race([once(browser, base, side, job, minAge).catch((e) => ({ ...none, stopped: String(e.message || e).slice(0, 300) })), late]).finally(() => clearTimeout(timer));
}
async function once(browser, base, side, job, minAge) {
  const t0 = Date.now();
  const p = await openPage(browser, base, side === "old" ? "/" : "/new.html", job); let stopped = null;
  const device = () => p.evaluate(() => Object.fromEntries(Object.entries(localStorage))).catch(() => ({}));
  const before = { ...(job.store || {}) };
  try { await job[side](p); await sleep(Math.max(job.wait ?? 1500, minAge - (Date.now() - t0))); await p.settle(); } catch (e) { stopped = e.message; if (process.env.WRITES_PICTURES) await p.screenshot({ path: path.join(process.env.WRITES_PICTURES, `${job.id.replace(/\W+/g, "-")}-${side}.png`) }).catch(() => {}); }
  const age = Date.now() - t0;
  const got = await p.evaluate(() => ({ log: window.__log || [], kids: window.__childListens || [], lost: window.__lost || [], keyLog: [...(window.__keyLog || [])], effects: window.__keyLog?.effects || 0, ranges: window.__keyLog?.ranges || [] })); const now = await device(); await p.done();
  const norm = normaliser();
  const writes = norm([...got.log.filter((e) => !NOT_OUTSIDE.has(e.k)).map((e) => (e.path ? { ...e, path: bare(e.path) } : e)), ...got.lost.map((path) => ({ k: "refused by the real database", path }))]);
  const reads = new Map(); for (const e of [...got.log.filter((x) => READS.has(x.k)), ...got.kids.map((x) => ({ path: x.path }))]) { const k = norm(bare(String(e.path))); reads.set(k, (reads.get(k) || 0) + 1); }
  const kept = Object.fromEntries(Object.keys({ ...before, ...now }).filter((k) => !/^nx\.|^marathon_role$/.test(k) && before[k] !== now[k]).sort().map((k) => [k, norm(now[k] === undefined ? "(removed)" : now[k])]));
  return { stopped, age, writes, reads, kept, errors: [...new Set(p.errors)], doubles: p.doubles, slow: p.slow, keys: keysOfPage(got.log, got.keyLog, got.effects, got.ranges, (e) => !NOT_OUTSIDE.has(e.k)) };
}

/** --home: what today's app reads on its own home screen, for the same person on the same device. Measured, never written down.
    A person passes the first screen in both apps, and it closes when a job opens (App.jsx mounts HomeHost only while a first
    screen is on top; homeleft.mjs proves it). A job that starts today's app past its home (`role`) lacks those reads. Agreed: S145-REDESIGN, 23 Dec. */
const homes = new Map();
async function homeReads(browser, base, job) {
  const store = Object.fromEntries(Object.entries(job.store || {}).filter(([k]) => k !== "marathon_role")), k = J([job.as || "super", job.size || "iphone", store]);
  if (!homes.has(k)) { const r = await run(browser, base, "old", { as: job.as, size: job.size, store, id: "home", wait: 6000, old: async () => {} }); if (r.stopped || !r.reads.size) throw new Error(`today's home could not be measured: ${r.stopped || "no reads"}`); homes.set(k, new Set(r.reads.keys())); }
  return homes.get(k);
}

/* ── the run ── */
async function main() {
  const argv = process.argv.slice(2), show = argv.includes("--show"), o = argv.indexOf("--old"), oldDir = o >= 0 ? argv[o + 1] : null;
  const [dir, filter = ""] = argv.filter((a, i) => !a.startsWith("--") && !(o >= 0 && i === o + 1));
  if (!dir || !fs.existsSync(path.join(dir, "new.html"))) { console.error("writes.mjs <build dir with index.html and new.html> [filter] [--show] [--old <build dir>]"); process.exit(2); }
  checkMyself(); process.env.TZ = "Africa/Johannesburg";
  const home = fileURLToPath(new URL("./writes/", import.meta.url)), re = new RegExp(filter, "i"), jobs = [];
  for (const f of fs.readdirSync(home).filter((x) => x.endsWith(".mjs")).sort()) for (const j of (await import(pathToFileURL(path.join(home, f)))).jobs) jobs.push({ ...j, id: `${f.slice(0, -4)}/${j.name}` });
  const todo = jobs.filter((j) => re.test(j.id)); if (!todo.length) { console.error(`no job matches ${filter}`); process.exit(2); }
  const S = await serve(dir), O = oldDir ? await serve(oldDir) : S, B = await launch(); let bad = 0, doubles = 0; const extra = new Map();
  for (const job of todo) {
    let a = await run(B, O.url, "old", job), b = await run(B, S.url, "new", job); const say = [];
    const home = argv.includes("--home") ? await homeReads(B, O.url, job) : new Set();
    // Some reads start on a timer, so the page that was open longer has more of them. Any difference is looked at
    // once more with both pages kept open equally long; that second look decides, and the first is still told.
    const odd = () => [...compareWrites(a.writes, b.writes).map((x) => x.trim()), ...[...b.reads.keys()].filter((k) => !a.reads.has(k)).map((k) => `read ${k}`)];
    const keysOf = () => { if (job.single) console.log(`    tapped once only: ${job.single}`); if (b.doubles?.length) console.log(`    double taps sent: ${b.doubles.length} (${[...new Set(b.doubles)].join("; ").slice(0, 300)})`); if (b.slow) console.log(`    note: ${b.slow} double taps not sent, this computer was too slow`); doubles += b.doubles?.length || 0; for (const k of HOWS) if (b.keys?.[k].size) console.log(`    keys ${k}: ${[...b.keys[k]].sort().join(", ")}`); };   // for a result per key
    if (job.expect !== "different" && !a.stopped && !b.stopped && odd().length) { const first = odd(), hold = Math.max(a.age, b.age) + 2000; a = await run(B, O.url, "old", job, hold); b = await run(B, S.url, "new", job, hold); if (J(first) !== J(odd())) say.push(`note: the first look differed (pages open for different times?): ${first.slice(0, 4).join(" | ").slice(0, 400)}`); }
    if (a.stopped) say.push(`STOPPED in the old app: ${a.stopped}`); if (b.stopped) say.push(`STOPPED in the new app: ${b.stopped}`);
    const diff = [...compareWrites(a.writes, b.writes), ...deep(a.kept, b.kept).map((d) => `DEVICE  ${d}`)];
    const allow = new Set(job.allowReads || []), extraOnes = [...b.reads].filter(([k]) => !a.reads.has(k) && !allow.has(k)), more = extraOnes.filter(([k]) => !home.has(k)), byHome = extraOnes.filter(([k]) => home.has(k)), often = [...b.reads].filter(([k, n]) => a.reads.has(k) && n > a.reads.get(k));
    const tapWhy = async () => {
      if (!b.doubles?.length || a.stopped || job.expect === "different") return;
      const c = await run(B, S.url, "new", { ...job, single: "to find out what the second tap does" }, a.age), ag = job.expected;
      const left = c.stopped ? [c.stopped] : [...compareWrites(a.writes, c.writes), ...deep(a.kept, c.kept).map((d) => `DEVICE  ${d}`)].filter((d) => !ag?.differences?.test(d)).concat([...c.reads.keys()].filter((k) => !a.reads.has(k) && !allow.has(k) && !home.has(k) && !(ag?.reads || []).includes(k)));
      if (!left.length && ag && !c.stopped && !deep(a.kept, c.kept).length && !compareWrites(a.writes, c.writes).length && ![...c.reads.keys()].some((k) => !a.reads.has(k) && !allow.has(k) && !home.has(k))) { console.log("    not the double tap: tapped once, the agreed difference is gone too"); return; }
      console.log(left.length ? `    not the double tap: tapped once it is red too (${String(left[0]).trim().slice(0, 200)})` : "    DOUBLE TAP: only the second tap makes this red; tapped once, the new app does what today's does");
    };
    const agreed = job.expected, beyond = agreed ? [...diff.filter((d) => !agreed.differences?.test(d)), ...more.filter(([k]) => !(agreed.reads || []).includes(k)).map(([k]) => `EXTRA READ ${k}`)] : [];
    if (agreed && !a.stopped && !b.stopped) {
      const nothing = !a.writes.length && !b.writes.length && !job.quiet;   // an agreed difference does not excuse a job that does nothing
      const gone = !diff.length && !more.length, good = !gone && !beyond.length && !nothing; if (!good) bad++;
      console.log(`${good ? "EXPECTED " : "DIFFERENT"} ${job.id}  (${a.writes.length} writes old, ${b.writes.length} new, ${more.length} extra reads)`);
      console.log(`    agreed difference: ${agreed.why}`); if (gone) console.log("    the agreed difference is no longer there: take `expected` away"); if (nothing) console.log("    NOTHING WRITTEN by either app: this proves nothing"); for (const x of beyond) console.log(`    BEYOND WHAT WAS AGREED ${x}`);
      if (!good) await tapWhy(); keysOf(); continue;
    }
    for (const [k] of more) extra.set(k, [...(extra.get(k) || []), job.id]);
    if (byHome.length) say.push(`note: ${byHome.length} reads that today's home screen makes for this same person (a job started past the home there): ${byHome.map(([k]) => k).join(", ").slice(0, 400)}`);
    const empty = !a.writes.length && !b.writes.length && !job.quiet;
    let ok;
    if (job.expect === "different") { // A screen that only reads has no write to differ in: its planted job names the one read that must show (plantedRead). Any other extra read does not count.
      const seen = diff.length ? diff : job.quiet && job.plantedRead ? more.filter(([k]) => k === job.plantedRead).map(([k]) => `EXTRA READ ${k}`) : [];
      ok = !a.stopped && !b.stopped && seen.length > 0; say.push(ok ? `caught, as it must be: ${seen.slice(0, 3).join(" | ").replace(/\s+/g, " ").slice(0, 300)}` : "SELF-CHECK FAILED: a planted difference was not caught"); }
    else { ok = !a.stopped && !b.stopped && !diff.length && !more.length && !empty; say.push(...(a.stopped || b.stopped ? [] : diff)); if (empty) say.push("NOTHING WRITTEN by either app: this proves nothing"); }
    if (!ok || job.expect !== "different") { for (const [k, n] of more) say.push(`EXTRA READ ${k}${n > 1 ? ` (${n} times)` : ""}`); for (const [k, n] of often) say.push(`note: read more often, ${a.reads.get(k)} → ${n}: ${k}`); }
    for (const [who, r] of [["old", a], ["new", b]]) if (r.errors.length) say.push(`note: page errors in the ${who} app: ${r.errors.slice(0, 3).join(" / ")}`);
    if (!ok) bad++;
    console.log(`${ok ? "SAME     " : a.stopped || b.stopped ? "STOPPED  " : diff.length ? "DIFFERENT" : empty ? "EMPTY    " : job.expect ? "FAILED   " : "READS    "} ${job.id}  (${a.writes.length} writes old, ${b.writes.length} new)`.replace(/^SAME     /, job.expect === "different" ? "CAUGHT   " : "SAME     "));
    for (const s of say) console.log(`    ${s}`); if (!ok) await tapWhy(); keysOf();
    if (show) for (const [who, r] of [["old", a], ["new", b]]) { console.log(`    ── ${who} app`); for (const e of r.writes) console.log(`    ${nameOf(e)}  ${cut(e.value, 1500)}`); console.log(`    device ${cut(r.kept, 1500)}`); }
  }
  await B.close(); S.close(); if (O !== S) O.close();
  if (extra.size) { console.log("\nPaths only the new app reads:"); for (const [k, l] of extra) console.log(`  ${k}   in ${l.length} job${l.length > 1 ? "s" : ""}, first: ${l[0]}`); }
  console.log(`\ndouble taps sent in all: ${doubles}`); console.log(`\n${todo.length - bad} of ${todo.length} as they should be`); process.exit(bad ? 1 : 0);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(2); });
