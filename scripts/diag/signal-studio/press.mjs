// Press the same controls on two QA builds (live, new) and compare what happens.
//   node press.mjs <live build> <new build> --out <dir> [--phase press|rapid|offline|reduced|long] [--sizes iphone,desktop]
//        [--filter regex] [--jobs 4] [--budget seconds]
// Exit 3 = stopped on the time budget with work left (run again; finished parts are kept).
import fs from "node:fs";
import puppeteer from "puppeteer";
import { serve, SIZES } from "./drive.mjs";
import { boot, readers } from "./press-page.js";

const argv = process.argv.slice(2);
const [LIVE, NEW] = argv;
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
const OUT = opt("out", "/tmp/press");
const PHASE = opt("phase", "press");
const SIZE_LIST = opt("sizes", "iphone").split(",");
const FILTER = new RegExp(opt("filter", ""));
const JOBS = +opt("jobs", 4);
const BUDGET = +opt("budget", 1e9) * 1000;
// one result folder belongs to one pair of builds
const tag = [LIVE, NEW].map((d) => { try { return `${d} ${fs.statSync(`${d}/index.html`).mtimeMs}`; } catch { throw new Error(`no build in ${d}`); } }).join("\n");
fs.mkdirSync(OUT, { recursive: true });
if (fs.existsSync(`${OUT}/builds.txt`) && fs.readFileSync(`${OUT}/builds.txt`, "utf8") !== tag) throw new Error(`${OUT} holds results of other builds: choose a new folder`);
fs.writeFileSync(`${OUT}/builds.txt`, tag);
const T0 = Date.parse("2026-12-23T08:00:00Z"); // 10:00 in South Africa
const started = performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SCREENS = JSON.parse(fs.readFileSync(new URL("./screens.json", import.meta.url))).filter((s) => FILTER.test(s.name));
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(f.replace(/\/[^/]*$/, ""), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); };

process.env.TZ = "Africa/Johannesburg";
const servers = { live: await serve(LIVE), new: await serve(NEW) };
let browser;
const launch = async () => (browser = await puppeteer.launch({
  headless: "shell", protocolTimeout: 60000,
  // no other host can be reached, whatever the page tries (popups included)
  args: ["--no-sandbox", "--disable-gpu", "--mute-audio", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"],
}));
await launch();

/* ── one page ── */
async function open(build, size, sc, { reduced = false, store = {}, clicks = true } = {}) {
  const base = servers[build].url; const [width, height] = SIZES[size]; const phone = size !== "desktop";
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
  page.phone = phone; page.build = build; page.done = () => ctx.close().catch(() => {});
  try {
    await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone });
    if (reduced) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    page.errors = []; page.dialogs = []; page.navs = 0; page.inflight = new Set();
    page.on("pageerror", (e) => page.errors.push(String(e.message || e).slice(0, 300)));
    page.on("console", (m) => m.type() === "error" && !/ERR_FAILED|404|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(m.text()) && page.errors.push("console: " + m.text().slice(0, 300)));
    page.on("dialog", (d) => { page.dialogs.push(`${d.type()}: ${d.message()}`); d.accept(d.type() === "prompt" ? "5" : undefined).catch(() => {}); });
    await page.setRequestInterception(true);
    page.on("request", (r) => { if (r.url().startsWith(base) || /^(data|blob):/.test(r.url())) { if (!/^data:/.test(r.url())) page.inflight.add(r); r.continue().catch(() => {}); } else r.abort().catch(() => {}); });
    const fin = (r) => page.inflight.delete(r); page.on("requestfinished", fin); page.on("requestfailed", fin);
    await page.evaluateOnNewDocument(boot, T0, sc.role || null, { ...(sc.store || {}), ...store });
    await page.goto(`${base}/?as=${sc.as || "super"}${sc.hash || ""}`, { waitUntil: "load", timeout: 30000 });
    page.on("framenavigated", (f) => { if (f === page.mainFrame()) page.navs++; });
    await page.evaluate(readers);
    await settle(page, { min: 400, max: 6000 });
    page.clickFail = null;
    if (clicks) for (const q of sc.tap || []) {
      const ok = await page.evaluate((x) => { const e = document.querySelector(x); if (e) e.click(); return !!e; }, q);
      if (!ok) { page.clickFail = `setup selector not found: ${q}`; break; }
      await settle(page, { min: 350 });
    }
    if (clicks && !page.clickFail) for (const c of sc.click || []) {
      const ok = await page.evaluate((t) => { const el = [...document.querySelectorAll("button,[role=button],[role=tab],a,div,span,label")].filter((e) => e.textContent.trim().startsWith(t) && e.getClientRects().length).sort((a, b) => a.textContent.length - b.textContent.length)[0]; if (!el) return false; el.click(); return true; }, c);
      if (!ok) { page.clickFail = `setup step not found: ${c}`; break; }
      await settle(page, { min: 350 });
    }
  } catch (e) { await page.done(); throw e; }
  return page;
}
/** Waits until fake work, requests, DOM changes and finite animations have stopped. */
async function settle(page, { min = 150, max = 4000, quiet = 280 } = {}) {
  const t = performance.now(); let logLen = -1, since = t;
  await sleep(min);
  while (performance.now() - t < max) {
    const s = await page.evaluate(() => ({
      p: window.__pending || 0, age: performance.now() - (window.__mut || 0), n: (window.__log || []).length,
      a: document.getAnimations().filter((x) => x.playState === "running" && Number.isFinite(x.effect?.getComputedTiming().endTime)).length,
    })).catch(() => null);
    if (!s) { await sleep(200); continue; }
    if (s.n !== logLen) { logLen = s.n; since = performance.now(); }
    if (!s.p && !s.a && !page.inflight.size && s.age > quiet && performance.now() - since > quiet) return true;
    await sleep(60);
  }
  return false;
}

/* ── normalising: ids and times that depend on when a press landed ── */
const P36 = T0.toString(36).slice(0, 4);
const normStr = (s) => String(s)
  .replace(/(\d{4}-\d\d-\d\dT\d\d_\d\d_\d\d)_\d{3}Z/g, "$1Z") // record ids made from a seeded time: the seed differs by milliseconds between two page loads
  .replace(/(?<!\d)\d{13}(?!\d)/g, (m) => (+m >= T0 && +m < T0 + 36e5 ? "<now>" : m))
  .replace(/2026-12-23T(\d\d):(\d\d):\d\d(\.\d+)?Z/g, (m) => (Date.parse(m) >= T0 ? "<now>" : m))
  .replace(new RegExp(`\\b${P36}[0-9a-z]{4}(?![0-9])`, "g"), "<t36>")
  .replace(/(\d{4}-\d\d-\d\dT\d\d:\d\d):\d\d\.\d{3}Z/g, "$1Z") // "seven days ago" carries the page's own milliseconds
  .replace(/-P[\w-]{4,8}qa(?=\d{6,})/g, "-P<t>qa") // made-up push ids start with the time
  .replace(/\b\d{1,2}(s| sec)( ago)?\b/g, "<sec>")
  .replace(/blob:[^\s"')]+/g, "blob:<x>")
  .replace(/http:\/\/127\.0\.0\.1:\d+/g, "<host>")
  .replace(/\/assets\/[\w.-]+/g, "/assets/<file>");
const norm = (v, key = "") => {
  if (Array.isArray(v)) return v.map((x) => norm(x));
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [normStr(k), norm(v[k], k)]));
  if (typeof v === "number") { if (v >= T0 && v < T0 + 36e5) return "<now>"; if (/(ms|Ms|duration|elapsed|latency|seconds|Secs)$/.test(key) && v >= 0 && v < 120000) return "<dur>"; return v; }
  return typeof v === "string" ? normStr(v) : v;
};
const J = (v) => JSON.stringify(v);
const bag = (list) => { const m = new Map(); for (const x of list) m.set(x, (m.get(x) || 0) + 1); return m; };
const bagDiff = (a, b) => { const x = bag(a), y = bag(b); const only = (p, q) => [...p].flatMap(([k, n]) => (n > (q.get(k) || 0) ? [n - (q.get(k) || 0) > 1 ? `${k} ×${n - (q.get(k) || 0)}` : k] : [])); return { live: only(x, y), new: only(y, x) }; };
const squash = (s) => String(s).replace(/\s+/g, "");

/* ── comparing two control lists ── */
const keyOf = (c) => `${c.role}|${squash(c.name)}`;
function align(a, b) {
  const A = a.map(keyOf), B = b.map(keyOf); const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const map = new Map(); for (let i = 0, j = 0; i < n && j < m; ) { if (A[i] === B[j]) map.set(i++, j++); else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  return map;
}
function compareControls(a, b) {
  const map = align(a, b); const usedB = new Set(map.values()); const out = [];
  let la = a.map((_, i) => i).filter((i) => !map.has(i)); let lb = b.map((_, j) => j).filter((j) => !usedB.has(j));
  const take = (pred, type) => { for (const i of [...la]) { const j = lb.find((j) => pred(a[i], b[j])); if (j === undefined) continue; la = la.filter((x) => x !== i); lb = lb.filter((x) => x !== j); map.set(i, j); type(i, j); } };
  take((x, y) => keyOf(x) === keyOf(y), (i) => out.push({ cat: "order differs", what: `${a[i].role} "${a[i].name}"` }));
  take((x, y) => squash(x.name) === squash(y.name) && x.name, (i, j) => out.push({ cat: "role differs", what: `"${a[i].name}": ${a[i].role} → ${b[j].role}` }));
  take((x, y) => x.role === y.role && x.path.split("<").slice(0, 3).join() === y.path.split("<").slice(0, 3).join(), (i, j) => out.push({ cat: "text differs", what: `control name: ${a[i].role} "${a[i].name}" → "${b[j].name}"` }));
  for (const i of la) out.push({ cat: "control missing", what: `${a[i].role} "${a[i].name}"` });
  for (const j of lb) out.push({ cat: "control added", what: `${b[j].role} "${b[j].name}"` });
  for (const [i, j] of map) {
    if (a[i].off !== b[j].off) out.push({ cat: "enabled state differs", what: `${a[i].role} "${a[i].name}": live ${a[i].off ? "off" : "on"}, new ${b[j].off ? "off" : "on"}` });
    const x = normStr(a[i].state), y = normStr(b[j].state);
    if (x !== y) out.push({ cat: "control state differs", what: `${a[i].role} "${a[i].name}": live [${x.slice(0, 200)}] new [${y.slice(0, 200)}]` });
  }
  return { map, diffs: out };
}
function compareText(a, b, cat = "text differs") {
  const d = bagDiff(a.map(normStr), b.map(normStr));
  if (!d.live.length && !d.new.length) return [];
  if (squash(a.map(normStr).join("")) === squash(b.map(normStr).join(""))) return []; // same words, split into different nodes
  if (squash(d.live.join("")) === squash(d.new.join(""))) return [];
  return [{ cat, what: `live only: ${J(d.live.slice(0, 8))} new only: ${J(d.new.slice(0, 8))}` }];
}

/* ── what a page did ── */
const WRITE = /^(write|tx|tx-queued|call|upload|auth|onDisconnect|deleteObject|goOffline|goOnline)$/;
const READ = /^(get|read|listen|unlisten|rest|downloadURL)$/;
async function snapshot(page) {
  return page.evaluate(() => ({
    controls: window.__q.controls(), text: window.__q.text(), url: location.pathname + location.search + location.hash,
    ls: { ...localStorage }, ss: { ...sessionStorage }, log: window.__log || [], focus: window.__q.focus(), shown: window.__shown || [],
  }));
}
const storageDiff = (a, b) => { const out = []; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k] && !k.startsWith("qa.")) out.push(`${normStr(k)}=${b[k] === undefined ? "<removed>" : normStr(b[k]).replace(/\d{13}/g, "<n>").slice(0, 300)}`); return out.sort(); };
function effects(before, after, page, errFrom, dlgFrom, navFrom) {
  const log = (page.navs > navFrom ? after.log : after.log.slice(before.log.length)).map((e) => norm(e));
  return {
    writes: log.filter((e) => WRITE.test(e.k)).map(J),
    reads: log.filter((e) => READ.test(e.k)).map(J).sort(),
    ext: [...log.filter((e) => !WRITE.test(e.k) && !READ.test(e.k)).map(J), ...page.dialogs.slice(dlgFrom).map(normStr)],
    url: normStr(after.url), reload: page.navs > navFrom,
    storage: [...storageDiff(before.ls, after.ls).map((x) => "local " + x), ...storageDiff(before.ss, after.ss).map((x) => "session " + x)],
    errors: page.errors.slice(errFrom).map(normStr),
    newText: bagDiff(before.text, after.text).new, goneText: bagDiff(before.text, after.text).live,
  };
}
function compareEffects(a, b) {
  const out = [];
  const same = (x, y) => J(x) === J(y);
  if (!same(a.writes, b.writes)) {
    const d = bagDiff(a.writes, b.writes);
    out.push({ cat: "writes differ", what: d.live.length || d.new.length ? `live only: ${d.live.join(" ; ").slice(0, 700)} || new only: ${d.new.join(" ; ").slice(0, 700)}` : `same writes, different order: ${a.writes.join(" ; ").slice(0, 500)}` });
  }
  if (!same(a.reads, b.reads)) { const d = bagDiff(a.reads, b.reads); out.push({ cat: "reads or listeners differ", what: `live only: ${d.live.join(" ").slice(0, 500)} || new only: ${d.new.join(" ").slice(0, 500)}` }); }
  if (!same(a.ext, b.ext)) { const d = bagDiff(a.ext, b.ext); out.push({ cat: "outside actions differ (print, open, download, dialog)", what: `live only: ${d.live.join(" ").slice(0, 500)} || new only: ${d.new.join(" ").slice(0, 500)}` }); }
  if (a.url !== b.url || a.reload !== b.reload) out.push({ cat: "address differs", what: `live ${a.url}${a.reload ? " (reload)" : ""} new ${b.url}${b.reload ? " (reload)" : ""}` });
  if (!same(a.storage, b.storage)) { const d = bagDiff(a.storage, b.storage); out.push({ cat: "storage differs", what: `live only: ${d.live.join(" ").slice(0, 400)} || new only: ${d.new.join(" ").slice(0, 400)}` }); }
  const e = bagDiff(a.errors, b.errors); if (e.live.length || e.new.length) out.push({ cat: "errors differ", what: `live only: ${e.live.join(" | ").slice(0, 300)} || new only: ${e.new.join(" | ").slice(0, 300)}` });
  return out;
}

/* ── one press ── */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAk+Uzr4AAAAASUVORK5CYII=";
const giveFile = (page, i) => page.evaluate((i, b64) => {
  const el = i == null ? window.__fileAsk : window.__q.els[i]; if (!el) return false;
  const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "qa.png", { type: "image/png", lastModified: 1 }));
  el.files = dt.files; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); window.__fileAsk = null; return true;
}, i, PNG);
const tapAt = async (page, x, y, hold = 0) => {
  if (page.phone) { await page.touchscreen.touchStart(x, y); if (hold) await sleep(hold); await page.touchscreen.touchEnd(); }
  else { await page.mouse.move(x, y); await page.mouse.down(); if (hold) await sleep(hold); await page.mouse.up(); }
};
/** Does what a person would do with control i. Returns the record, or {skip}. */
async function act(page, i, { taps = 1 } = {}) {
  const c = await page.evaluate((i) => (window.__q.els[i] ? window.__q.describe(window.__q.els[i]) : null), i);
  if (!c) return { skip: "gone" };
  const errFrom = page.errors.length, dlgFrom = page.dialogs.length, navFrom = page.navs;
  const steps = []; let aim = null;
  if (!c.file) {
    aim = await page.evaluate((i) => window.__q.aim(i), i);
    if (aim.gone) return { skip: "gone" };
    if (aim.covered) return { covered: true };
    await settle(page, { min: 80, max: 1500, quiet: 150 }); // scrolling into view may load rows
    aim = await page.evaluate((i) => window.__q.aim(i), i);
    if (aim.gone || aim.covered) return aim.covered ? { covered: true } : { skip: "gone" };
  }
  await page.evaluate(() => { window.__shown = []; });
  const before = await snapshot(page);
  const rect0 = await page.evaluate(() => window.__q.rects());
  let held = null; let value = null;
  if (c.file) { await giveFile(page, i); steps.push("file"); }
  else if (c.role === "select") {
    value = await page.evaluate((i) => { const s = window.__q.els[i]; const o = [...s.options].filter((o) => !o.disabled && o.value !== s.value); return o.length ? o[o.length > 1 ? 1 : 0].value : null; }, i);
    await tapAt(page, aim.x, aim.y);
    if (value != null) { const h = (await page.evaluateHandle((i) => window.__q.els[i], i)).asElement(); await h.select(value); steps.push("select"); }
  } else if (/^input:(range|date|time|color|datetime-local|month)$/.test(c.role)) {
    await page.evaluate((i) => { const e = window.__q.els[i]; const v = { range: String((+e.min + +(e.max || 100)) / 4), date: "2026-12-01", time: "09:30", color: "#336699", "datetime-local": "2026-12-01T09:30", month: "2026-11" }[e.type]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, i);
    steps.push("set value");
  } else {
    if (taps === 1) {
      // hold the finger down: a control that moves or resizes under it shows here
      if (page.phone) { await page.touchscreen.touchStart(aim.x, aim.y); await sleep(90); held = await page.evaluate((i) => window.__q.rects()[i], i); await page.touchscreen.touchEnd(); }
      else { await page.mouse.move(aim.x, aim.y); await sleep(30); await page.mouse.down(); await sleep(90); held = await page.evaluate((i) => window.__q.rects()[i], i); await page.mouse.up(); }
    } else for (let n = 0; n < taps; n++) { await tapAt(page, aim.x, aim.y); await sleep(45); }
  }
  await settle(page);
  // a button that opened the file picker: pick a picture
  if (!c.file && (await page.evaluate(() => !!window.__fileAsk).catch(() => false))) { await giveFile(page, null); steps.push("picked a file"); await settle(page); }
  let typed = null;
  if (/^(input:(text|search|number|tel|email|password|url)|textarea)$/.test(c.role) && taps === 1) {
    const f0 = await page.evaluate(() => window.__q.focus());
    const num = /type=(number|tel)|inputmode=(numeric|decimal|tel)/.test(c.state);
    await page.keyboard.type(num ? "12" : "co", { delay: 40 });
    await settle(page);
    typed = await page.evaluate((i) => { const e = window.__q.els[i]; return { connected: !!e?.isConnected, value: e?.value, keptFocus: document.activeElement === e }; }, i).catch(() => null);
    if (typed) typed.focusAfterTap = f0; steps.push("typed");
  }
  if (page.navs > navFrom) { await page.evaluate(readers).catch(() => {}); await settle(page, { min: 400 }); }
  const rect1 = page.navs > navFrom ? [] : await page.evaluate(() => window.__q.rects()).catch(() => []);
  if (page.navs > navFrom) await page.evaluate(readers).catch(() => {});
  const after = await snapshot(page);
  const fx = effects(before, after, page, errFrom, dlgFrom, navFrom);
  fx.focus = after.focus.replace(/value=\S*/, ""); fx.typed = typed; fx.steps = steps;
  fx.transient = after.shown;
  return { control: c, before, after, fx, rect0, rect1, held };
}

/* ── layout shift: how far the pressed control and its neighbours moved ── */
const delta = (p, q) => (p && q ? Math.max(...p.map((v, k) => Math.abs(v - q[k]))) : null);
function shift(r, i) {
  const self = delta(r.rect0[i], r.rect1[i]); const down = delta(r.rect0[i], r.held);
  const others = r.rect0.map((p, k) => (k === i ? null : delta(p, r.rect1[k]))).filter((d) => d != null);
  return { self, down, moved: others.filter((d) => d > 4).length, max: others.length ? Math.max(...others) : 0 };
}
function compareShift(a, b) {
  const out = [];
  if ((b.down || 0) > 0.6 && (b.down || 0) > (a.down || 0) + 0.6) out.push(`pressed control changes size/position while held: ${b.down}px (live ${a.down || 0}px)`);
  if ((b.self || 0) > 1.5 && (b.self || 0) > (a.self || 0) + 4) out.push(`pressed control moves ${b.self}px after press (live ${a.self ?? "gone"}px)`);
  if (b.moved > 0 && a.moved === 0 && b.max > 4) out.push(`${b.moved} other controls move up to ${b.max}px after press (none on live)`);
  return out;
}

/* ── which of a long list's rows to press ── */
function choose(controls) {
  const groups = new Map(); controls.forEach((c, i) => { const k = `${c.role}|${c.path}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
  const pick = new Set();
  for (const g of groups.values()) {
    // tabs, chips and keyboard keys are all pressed; long rows of cards are sampled
    if (g.length <= 12 || (g.length <= 45 && g.every((i) => controls[i].name.length <= 3))) g.forEach((i) => pick.add(i));
    else {
      [0, 1, 2, g.length - 1].forEach((k) => pick.add(g[k]));
      const names = [...new Set(g.map((i) => controls[i].name))];
      if (names.length <= 16) for (const n of names) pick.add(g.find((i) => controls[i].name === n));
    }
  }
  // identical twins (same role, place and name): two are enough
  const seen = new Map();
  for (const i of [...pick].sort((x, y) => x - y)) { const k = `${controls[i].role}|${controls[i].path}|${controls[i].name}`; const n = (seen.get(k) || 0) + 1; seen.set(k, n); if (n > 2) pick.delete(i); }
  return pick;
}

/** Both pages, or neither: one that opened is closed again if the other failed. */
async function openBoth(size, sc, opts) {
  const r = await Promise.allSettled(["live", "new"].map((b) => open(b, size, sc, opts))); const bad = r.find((x) => x.status === "rejected");
  if (bad) { await Promise.all(r.filter((x) => x.value).map((x) => x.value.done())); throw bad.reason; }
  return r.map((x) => x.value);
}

/* ── press on both, compare ── */
async function pair(size, sc, path, opts = {}) {
  // path = [{live,new}] control indexes, one per level
  const pages = await openBoth(size, sc, opts);
  try {
    if (opts.offline) for (const p of pages) await goOffline(p);
    for (const p of pages) await p.evaluate(() => window.__q.controls());
    for (const step of path.slice(0, -1)) {
      const rs = await Promise.all(pages.map((p) => act(p, step[p.build])));
      if (rs.some((r) => r.skip || r.covered)) return { fail: "could not repeat the first press" };
      await Promise.all(pages.map((p) => p.evaluate(() => window.__q.controls())));
    }
    const last = path[path.length - 1];
    const [a, b] = await Promise.all(pages.map((p) => act(p, last[p.build], opts)));
    if (a.skip || b.skip) return { fail: `control not there on reload (live ${a.skip || "ok"}, new ${b.skip || "ok"})` };
    if (a.covered || b.covered) return a.covered && b.covered ? { covered: true } : { diffs: [{ cat: "enabled state differs", what: `"${(a.control || b.control).name}" can be tapped on ${a.covered ? "new" : "live"} but something covers it on ${a.covered ? "live" : "new"}` }] };
    const diffs = compareEffects(a.fx, b.fx);
    const cc = compareControls(a.after.controls, b.after.controls); diffs.push(...cc.diffs);
    diffs.push(...compareText(a.after.text, b.after.text));
    // messages that showed for a moment
    const t = bagDiff([...new Set([...a.fx.transient, ...a.after.text].map(normStr).map(squash))], [...new Set([...b.fx.transient, ...b.after.text].map(normStr).map(squash))]);
    const all = (s) => squash([...s.after.text, ...s.fx.transient].map(normStr).join(""));
    const lost = t.live.filter((x) => x.length > 3 && !all(b).includes(x)), gained = t.new.filter((x) => x.length > 3 && !all(a).includes(x));
    if ((lost.length || gained.length) && !diffs.some((d) => d.cat === "text differs")) diffs.push({ cat: "text differs", what: `shown for a moment: live only ${J(lost.slice(0, 5))} new only ${J(gained.slice(0, 5))}` });
    if (J(normStr(a.fx.focus)) !== J(normStr(b.fx.focus))) diffs.push({ cat: "focus or keyboard differs", what: `focus: live ${a.fx.focus} new ${b.fx.focus}` });
    if (J(a.fx.typed) !== J(b.fx.typed)) diffs.push({ cat: "focus or keyboard differs", what: `typing: live ${J(a.fx.typed)} new ${J(b.fx.typed)}` });
    const shifts = a.control.file || opts.taps > 1 ? [] : compareShift(shift(a, last.live), shift(b, last.new));
    // new controls that the press brought up (for the next level)
    const aa = align(a.before.controls, a.after.controls); const old = new Set(aa.values());
    const fresh = a.after.controls.map((c, j) => j).filter((j) => !old.has(j) && cc.map.has(j));
    const layers = await pages[0].evaluate(() => window.__q.layers().length);
    const comps = await pages[1].evaluate(() => window.__q.comps()).catch(() => []);
    const retained = a.before.controls.length ? aa.size / a.before.controls.length : 1;
    return {
      comps, diffs, shifts, control: a.control,
      wrote: a.fx.writes.length > 0, wroteNew: b.fx.writes.length > 0, writeSig: J(a.fx.writes),
      effect: a.fx.writes.length + a.fx.reads.length + a.fx.ext.length + a.fx.newText.length + a.fx.goneText.length + a.fx.storage.length > 0 || a.fx.url !== normStr(a.before.url),
      next: fresh.length && a.fx.url === normStr(a.before.url) && (layers > 0 || (retained >= 0.75 && fresh.length <= 30))
        ? { controls: fresh.map((j) => ({ live: j, new: cc.map.get(j), c: a.after.controls[j] })), all: a.after.controls } : null,
    };
  } finally { await Promise.all(pages.map((p) => p.done())); }
}
/** A difference counts only if it comes back on every repeat; one that does not is timing. */
async function confirmed(size, sc, path, opts) {
  const tries = [];
  let first;
  for (let n = 0; n < 3; n++) {
    let r; try { r = await pair(size, sc, path, opts); } catch (e) { r = { fail: "harness: " + String(e.message).slice(0, 200) }; if (!browser.connected) await launch(); }
    if (n === 0) first = r;
    tries.push(r);
    if (r.fail) { if (n === 2) break; continue; }
    if (!r.diffs?.length && !r.shifts?.length) { break; }
    if (tries.filter((t) => !t.fail).length >= 2) break;
  }
  const good = tries.filter((t) => !t.fail);
  if (!good.length) return first;
  const best = good[good.length - 1];
  if (good.length > 1 || best.diffs?.length) {
    const cats = (t) => new Set((t.diffs || []).map((d) => d.cat));
    const stable = (best.diffs || []).filter((d) => good.every((t) => cats(t).has(d.cat)));
    const flaky = good.flatMap((t) => t.diffs || []).filter((d) => !stable.some((s) => s.cat === d.cat));
    const sh = (best.shifts || []).length && good.every((t) => t.shifts?.length) ? best.shifts : [];
    return { ...best, diffs: stable, shifts: sh, timing: [...new Map(flaky.map((d) => [d.cat, d])).values()], tries: good.length };
  }
  return best;
}

async function goOffline(page) {
  await page.setOfflineMode(true);
  await page.evaluate(() => { window.__qa.online(false); window.dispatchEvent(new Event("offline")); });
  await settle(page, { min: 1200 });
}

/* ── a pool that runs tasks, a few presses at a time ── */
let active = 0; const queue = [];
const slot = (fn) => new Promise((res, rej) => { const run = async () => { active++; try { res(await fn()); } catch (e) { rej(e); } finally { active--; queue.shift()?.(); } }; active < JOBS ? run() : queue.push(run); });
const spent = () => performance.now() - started > BUDGET;

/** The screen as it opens, both builds side by side. */
async function screenState(size, sc, opts = {}) {
  const pages = await openBoth(size, sc, opts);
  try {
    if (opts.offline) for (const p of pages) await goOffline(p);
    const [a, b] = await Promise.all(pages.map(snapshot));
    const cc = compareControls(a.controls, b.controls);
    const diffs = [...cc.diffs, ...compareText(a.text, b.text)];
    const load = (s) => s.log.map((e) => norm(e));
    const d = bagDiff(load(a).filter((e) => READ.test(e.k)).map(J), load(b).filter((e) => READ.test(e.k)).map(J));
    if (d.live.length || d.new.length) diffs.push({ cat: "reads or listeners differ", what: `on load: live only: ${d.live.join(" ").slice(0, 500)} || new only: ${d.new.join(" ").slice(0, 500)}` });
    const w = bagDiff(load(a).filter((e) => WRITE.test(e.k)).map(J), load(b).filter((e) => WRITE.test(e.k)).map(J));
    if (w.live.length || w.new.length) diffs.push({ cat: "writes differ", what: `on load: live only: ${w.live.join(" ").slice(0, 500)} || new only: ${w.new.join(" ").slice(0, 500)}` });
    if (a.url !== b.url) diffs.push({ cat: "address differs", what: `on load: ${a.url} → ${b.url}` });
    const e = bagDiff(pages[0].errors.map(normStr), pages[1].errors.map(normStr));
    if (e.live.length || e.new.length) diffs.push({ cat: "errors differ", what: `on load: live only: ${e.live.join(" | ").slice(0, 300)} || new only: ${e.new.join(" | ").slice(0, 300)}` });
    const extra = opts.reduced ? await pages[1].evaluate(() => document.getAnimations().filter((x) => x.playState === "running" && x.effect?.getKeyframes().some((k) => "transform" in k)).map((x) => x.animationName || "anim")) : [];
    const sl = await Promise.all(pages.map((p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth)));
    const comps = await pages[1].evaluate(() => window.__q.comps()).catch(() => []);
    return { comps, a, b, cc, diffs, extra, overflow: sl, setup: pages.map((p) => p.clickFail), errors: pages.map((p) => p.errors.length) };
  } finally { await Promise.all(pages.map((p) => p.done())); }
}

/* ── phase: press every control on every screen, two levels ── */
const layerSeen = new Map();
// the same control (role, name, place) pressed on three screens already, with no difference, is not pressed a fourth time
const everywhere = new Map(); const gk = (c) => `${c.role}|${c.name}|${c.path}`;
async function pressScreen(size, sc, dir) {
  const t = performance.now();
  const rec = { screen: sc.name, size, presses: [], notPressed: [], setup: null };
  let s; try { s = await slot(() => screenState(size, sc)); } catch (e) { rec.error = String(e.message).slice(0, 300); return writeJson(`${dir}/${sc.name}.json`, rec); }
  rec.controls = s.a.controls.length; rec.controlsNew = s.b.controls.length; rec.textNodes = s.a.text.length; rec.load = s.diffs; rec.setup = s.setup.some(Boolean) ? s.setup : null; rec.loadErrors = s.errors; rec.comps = s.comps; const reached = new Set();
  const pick = choose(s.a.controls);
  const tasks = [];
  s.a.controls.forEach((c, i) => {
    const why = !s.cc.map.has(i) ? "no match in new build" : c.off && s.b.controls[s.cc.map.get(i)].off ? "disabled in both" : !pick.has(i) ? "repeat of the same row control" : (everywhere.get(gk(c)) || 0) >= 3 ? "same control already pressed on 3 other screens with no difference" : null;
    if (why) return rec.notPressed.push({ level: 1, role: c.role, name: c.name, why });
    tasks.push({ key: gk(c), path: [{ live: i, new: s.cc.map.get(i) }], label: [`${c.role} "${c.name}"`] });
  });
  const deeper = [];
  const run = async (task) => {
    const r = await slot(() => confirmed(size, sc, task.path));
    const p = { label: task.label, path: task.path };
    if (r.fail) return rec.notPressed.push({ level: task.path.length, name: task.label.join(" → "), why: r.fail });
    if (r.covered) return rec.notPressed.push({ level: task.path.length, name: task.label.join(" → "), why: "covered by something else in both builds" });
    Object.assign(p, { diffs: r.diffs, shifts: r.shifts, timing: r.timing, wrote: r.wrote || r.wroteNew, writeSig: r.writeSig, effect: r.effect, role: r.control?.role, opened: r.next ? r.next.controls.length : 0 });
    rec.presses.push(p); (r.comps || []).forEach((n) => reached.add(n));
    if (task.key && !r.diffs?.length && !r.shifts?.length && !r.next) { everywhere.set(task.key, (everywhere.get(task.key) || 0) + 1); p.key = task.key; }
    if (task.path.length === 1 && r.next) deeper.push({ task, next: r.next });
  };
  await Promise.all(tasks.map(run));
  const two = [];
  deeper.sort((a, b) => a.task.path[0].live - b.task.path[0].live);
  for (const { task, next } of deeper) {
    const sig = next.controls.map((x) => `${x.c.role}|${x.c.name}`).sort().join(";").replace(/\d+/g, "#");
    if (layerSeen.has(sig)) { for (const x of next.controls) rec.notPressed.push({ level: 2, name: `${task.label[0]} → ${x.c.role} "${x.c.name}"`, why: `same panel already pressed through (${layerSeen.get(sig)})` }); continue; }
    layerSeen.set(sig, `${sc.name}: ${task.label[0]}`); (rec.layerSigs = rec.layerSigs || []).push([sig, `${sc.name}: ${task.label[0]}`]);
    const sub = choose(next.controls.map((x) => x.c));
    next.controls.forEach((x, k) => {
      const why = x.c.off ? "disabled" : !sub.has(k) ? "repeat of the same row control" : null;
      if (why) return rec.notPressed.push({ level: 2, name: `${task.label[0]} → ${x.c.role} "${x.c.name}"`, why });
      two.push({ path: [task.path[0], { live: x.live, new: x.new }], label: [task.label[0], `${x.c.role} "${x.c.name}"`] });
    });
  }
  await Promise.all(two.map(run));
  rec.reached = [...reached];
  rec.seconds = Math.round((performance.now() - t) / 1000);
  writeJson(`${dir}/${sc.name}.json`, rec);
  console.log(`${size} ${sc.name}: ${rec.controls} controls, ${rec.presses.length} presses, ${rec.presses.filter((p) => p.diffs?.length).length} with differences, ${rec.notPressed.length} not pressed, ${rec.seconds}s`);
}

/* ── phase loops ── */
let left = 0;
async function perScreen(phaseDir, fn, width = 2) {
  for (const size of SIZE_LIST) {
    const dir = `${OUT}/${size}/${phaseDir}`; fs.mkdirSync(dir, { recursive: true });
    layerSeen.clear(); everywhere.clear();
    if (phaseDir === "press") for (const f of fs.readdirSync(dir)) { const r = readJson(`${dir}/${f}`, {}); for (const p of r.layerSigs || []) layerSeen.set(p[0], p[1]); for (const p of r.presses || []) if (p.key) everywhere.set(p.key, (everywhere.get(p.key) || 0) + 1); }
    const todo = SCREENS.filter((s) => readJson(`${dir}/${s.name}.json`, { error: 1 }).error);
    if (/^(rapid|offline|reduced)$/.test(phaseDir)) { const no = todo.filter((s) => !readJson(`${OUT}/${size}/press/${s.name}.json`, {}).presses); if (no.length) throw new Error(`run the press phase first: ${size} ${no.map((s) => s.name).join(" ")}`); }
    const worker = async () => { for (let sc; !spent() && (sc = todo.shift()); ) { try { await fn(size, sc, dir); } catch (e) { writeJson(`${dir}/${sc.name}.json`, { screen: sc.name, size, error: String(e.stack || e).slice(0, 600) }); console.log(size, sc.name, "ERROR", String(e.message).slice(0, 200)); } } };
    await Promise.all(Array.from({ length: width }, worker));
    left += todo.length;
  }
}
/** Presses found by the press phase that wrote something, one per distinct control and write. */
function writers(size) {
  const dir = `${OUT}/${size}/press`; const seen = new Set(); const out = new Map();
  for (const sc of SCREENS) for (const p of readJson(`${dir}/${sc.name}.json`, {}).presses || []) {
    if (!p.wrote || /^input:|^select|^textarea/.test(p.role || "")) continue;
    const k = `${p.label[p.label.length - 1]}|${String(p.writeSig).replace(/\d+|p1700\d+/g, "#")}`; if (seen.has(k)) continue; seen.add(k);
    if (!out.has(sc.name)) out.set(sc.name, []); out.get(sc.name).push(p);
  }
  return out;
}

if (PHASE === "press") await perScreen("press", pressScreen, 2);

if (PHASE === "rapid") await perScreen("rapid", async (size, sc, dir) => {
  const list = writers(size).get(sc.name) || [];
  const rows = await Promise.all(list.map((p) => slot(async () => {
    const r = await confirmed(size, sc, p.path, { taps: 5 });
    return { label: p.label, fail: r.fail, covered: r.covered, diffs: (r.diffs || []).filter((d) => /writes|errors|outside|address/.test(d.cat)), other: (r.diffs || []).filter((d) => !/writes|errors|outside|address/.test(d.cat)).map((d) => d.cat), writes: r.writeSig ? JSON.parse(r.writeSig).length : 0 };
  })));
  writeJson(`${dir}/${sc.name}.json`, { screen: sc.name, size, rows });
}, 2);

if (PHASE === "offline") await perScreen("offline", async (size, sc, dir) => {
  const s = await slot(() => screenState(size, sc, { offline: true }));
  const list = writers(size).get(sc.name) || [];
  const rows = await Promise.all(list.map((p) => slot(async () => {
    const r = await confirmed(size, sc, p.path, { offline: true });
    return { label: p.label, fail: r.fail, covered: r.covered, diffs: r.diffs || [], shifts: r.shifts || [] };
  })));
  writeJson(`${dir}/${sc.name}.json`, { screen: sc.name, size, load: s.diffs, errors: s.errors, rows });
}, 3);

if (PHASE === "reduced") await perScreen("reduced", async (size, sc, dir) => {
  const s = await slot(() => screenState(size, sc, { reduced: true }));
  // the presses that opened a panel, again with motion off
  const openers = (readJson(`${OUT}/${size}/press/${sc.name}.json`, {}).presses || []).filter((p) => p.path.length === 1 && p.opened).slice(0, 6);
  const rows = await Promise.all(openers.map((p) => slot(async () => {
    const r = await confirmed(size, sc, p.path, { reduced: true });
    return { label: p.label, fail: r.fail, covered: r.covered, diffs: r.diffs || [] };
  })));
  writeJson(`${dir}/${sc.name}.json`, { screen: sc.name, size, load: s.diffs, errors: s.errors, moving: s.extra, rows });
}, 4);

if (PHASE === "long") {
  const names = ["admin-all-products", "warehouse-hub1-queue-all", "warehouse-hub2-clothing", "source-hub1", "source-history", "stock-history", "stock-setqty", "assistant", "insights-search", "returns", "total_stock", "customers-list"];
  for (const size of SIZE_LIST) {
    const dir = `${OUT}/${size}/long`; fs.mkdirSync(dir, { recursive: true });
    for (const sc of SCREENS.filter((s) => names.includes(s.name))) {
      if (fs.existsSync(`${dir}/${sc.name}.json`)) continue;
      if (spent()) { left++; continue; }
      const res = { live: [], new: [] };
      for (let rep = 0; rep < 3; rep++) for (const b of rep % 2 ? ["new", "live"] : ["live", "new"]) {
        const t = performance.now();
        const page = await open(b, size, sc, { store: { "qa.long": "1" } });
        const openMs = performance.now() - t;
        const m = await page.evaluate(async () => {
          const boxes = [document.scrollingElement, ...[...document.querySelectorAll("*")].filter((e) => e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY))];
          const gaps = []; let last = performance.now(); const t0 = last;
          for (let step = 0; step < 60; step++) { for (const x of boxes) x.scrollTop += 700; await new Promise((r) => requestAnimationFrame(() => r())); const n = performance.now(); gaps.push(n - last); last = n; }
          return { scrollMs: performance.now() - t0, worstFrame: Math.max(...gaps), height: Math.max(...boxes.map((x) => x.scrollHeight)), nodes: document.querySelectorAll("*").length, controls: window.__q.elements().length };
        });
        await settle(page);
        res[b].push({ openMs, ...m, errors: page.errors.slice(0, 3), setup: page.clickFail });
        await page.done();
      }
      writeJson(`${dir}/${sc.name}.json`, { screen: sc.name, size, res });
      console.log(size, sc.name, "long list done");
    }
  }
}

await browser.close(); servers.live.close(); servers.new.close();
if (left) console.log(`stopped on the time budget with ${left} screens left`);
process.exit(left ? 3 : 0);
