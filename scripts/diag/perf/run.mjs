// Perf harness runner. Serves a harness build (vite.config.mjs) and the seed,
// drives it in headless Chrome at a phone viewport with the CPU slowed 4× and
// the asset network throttled to Chrome's "Slow 4G", and prints the numbers.
// The DATA network is modelled inside the fake database (fakeDb.js NET), at
// the same Slow 4G figures, because the data never crosses a real socket here.
//   node scripts/diag/perf/run.mjs --dist <dir> --seed <seed.json> [--out result.json] [--shot dir]
import http from "node:http";
import { createReadStream, existsSync, statSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import puppeteer from "puppeteer";

const arg = (n, d = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const DIST = path.resolve(arg("dist")); const SEED = path.resolve(arg("seed"));
const OUT = arg("out"); const SHOT = arg("shot"); const ONLY = arg("only");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
// The app's own files are gzipped (as Firebase Hosting serves them) and held
// back to Slow 4G here in the server — latency, then the compressed bytes at
// 1.6 Mbit/s — so the seed, which is the harness's fixture and not app payload,
// is never throttled.
const SLOW = { latencyMs: 560, bytesPerMs: (1.6 * 1000 * 1000) / 8 / 1000 };
const gz = new Map();
let throttleOn = false;
const served = { bytes: 0, files: {} };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/__seed.json") { res.setHeader("content-type", "application/json"); createReadStream(SEED).pipe(res); return; }
  let file = path.join(DIST, url);
  if (!path.resolve(file).startsWith(path.resolve(DIST) + path.sep)) file = path.join(DIST, "index.html");   // never outside DIST
  if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  const ext = path.extname(file);
  res.setHeader("content-type", TYPES[ext] || "application/octet-stream");
  let body = readFileSync(file);
  if ([".js", ".css", ".html", ".json", ".svg"].includes(ext)) {
    if (!gz.has(file)) gz.set(file, gzipSync(body));
    body = gz.get(file); res.setHeader("content-encoding", "gzip");
  }
  served.bytes += body.length; served.files[path.basename(file)] = body.length;
  setTimeout(() => res.end(body), throttleOn ? SLOW.latencyMs + body.length / SLOW.bytesPerMs : 0);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"], protocolTimeout: 0 });
const results = {};
const shot = async (page, name) => { if (!SHOT) return; mkdirSync(SHOT, { recursive: true }); await page.screenshot({ path: path.join(SHOT, `${name}.png`) }); };

async function open({ throttleAssets = false, role = null } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const cdp = await page.createCDPSession();
  await cdp.send("Network.enable");
  // The seed is the harness's own fixture, not app payload: it is fetched before throttling starts.
  served.bytes = 0; served.files = {};
  const assets = { get bytes() { return served.bytes; }, get files() { return { ...served.files }; } };
  throttleOn = !!throttleAssets;
  page.on("pageerror", (e) => console.error("[pageerror]", String(e).slice(0, 300)));
  page.on("dialog", (d) => { if (process.env.PERF_CONSOLE) console.log("[dialog]", d.message().slice(0, 300)); d.accept().catch(() => {}); });
  if (process.env.PERF_CONSOLE) page.on("console", (m) => console.log("[console]", m.text().slice(0, 300)));
  await page.evaluateOnNewDocument((r, serverCreate) => {
    try { if (r) localStorage.setItem("marathon_role", r); } catch { /* */ }
    try { if (serverCreate) localStorage.setItem("mc.serverCreateProduct", "1"); } catch { /* */ }
    // the in-page stopwatch: time from an action to the first frame in which `ready()` holds
    // Rows read back out of the device's own storage (IndexedDB). CPU and
    // network throttling do not slow a desktop's disk, so the TIME a rebuild
    // takes here flatters a phone; the ROW COUNT does not depend on the device.
    window.__idb = { rows: 0, byStore: {} };
    try {
      const count = (name, n) => { window.__idb.rows += n; window.__idb.byStore[name] = (window.__idb.byStore[name] || 0) + n; };
      const nameOf = (src) => { try { return src.objectStore ? src.objectStore.name : src.name; } catch { return "?"; } };
      const cont = IDBCursor.prototype.continue;
      IDBCursor.prototype.continue = function (...a) { count(nameOf(this.source), 1); return cont.apply(this, a); };
      for (const proto of [IDBObjectStore.prototype, IDBIndex.prototype]) {
        const getAll = proto.getAll;
        proto.getAll = function (...a) { const req = getAll.apply(this, a); const nm = nameOf(this); req.addEventListener("success", () => count(nm, (req.result || []).length)); return req; };
      }
    } catch { /* no IndexedDB */ }
    // Time from an action until the screen has STOPPED changing: the moment of
    // the last DOM mutation, once nothing has changed for `quietMs`. This is
    // "the content is all there", which a first-row check cannot say (some
    // rows are handed down by the parent and paint before the list has loaded).
    // `firstMs` is the first frame painted after the action.
    window.__settle = (act, quietMs = 500, timeoutMs = 180000) => new Promise((resolve) => {
      const t0 = performance.now(); let last = t0; let first = null; let muts = 0;
      // "Stopped" also means the device's storage and the network have gone
      // quiet: a rebuild from IndexedDB changes nothing on screen until it lands.
      let io = -1;
      const ioNow = () => ((window.__idb || {}).rows || 0) + (((window.__perfNet || {}).reads || []).length);
      const ioTick = setInterval(() => { const n = ioNow(); if (n !== io) { io = n; busyUntil = performance.now(); } }, 25);
      let busyUntil = t0;
      const mo = new MutationObserver((list) => { last = performance.now(); muts += list.length; });
      mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "style", "aria-pressed"] });
      act();
      requestAnimationFrame(() => requestAnimationFrame(() => { first = performance.now() - t0; }));
      const t = setInterval(() => {
        const now = performance.now();
        if ((now - last > quietMs && now - busyUntil > quietMs) || now - t0 > timeoutMs) { clearInterval(t); clearInterval(ioTick); mo.disconnect(); resolve({ settledMs: Math.round(last - t0), firstMs: Math.round(first ?? 0), mutations: muts }); }
      }, 50);
    });
    window.__measure = (act, readySrc, timeoutMs = 120000) => new Promise((resolve) => {
      const ready = new Function(`return (${readySrc})`)();
      const t0 = performance.now();
      window.__blankFrames = 0;
      const tick = () => {
        let ok = false; try { ok = !!ready(); } catch { ok = false; }
        if (!ok) window.__blankFrames += 1;
        if (ok) { requestAnimationFrame(() => resolve(Math.round(performance.now() - t0))); return; }
        if (performance.now() - t0 > timeoutMs) { resolve(-1); return; }
        requestAnimationFrame(tick);
      };
      act(); tick();
    });
  }, role, !!process.env.PERF_SERVER_CREATE);
  return { ctx, page, cdp, assets, throttle: async () => { await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 }); } };
}
const net = (page) => page.evaluate(() => { const p = window.__perfNet || { total: 0, bytes: {}, opened: 0, open: 0 }; return { total: p.total, bytes: { ...p.bytes }, opened: p.opened, open: p.open, writes: p.writes || 0, uploaded: p.uploaded || 0, idbRows: (window.__idb || {}).rows || 0, blank: window.__blankFrames || 0 }; });
const diff = (a, b) => { const out = {}; for (const [k, v] of Object.entries(b.bytes)) { const d = v - (a.bytes[k] || 0); if (d > 0) out[k] = d; } return { total: b.total - a.total, opened: b.opened - a.opened, idbRows: b.idbRows - a.idbRows, byPath: out }; };
const clickText = (page, sel, text) => page.evaluate((s, t) => { const el = [...document.querySelectorAll(s)].find((e) => (e.textContent || "").trim().startsWith(t)); if (!el) throw new Error(`no ${s} starting "${t}"`); el.click(); }, sel, text);
// time from tapping a control to the first frame where `readySrc` holds
const tap = (page, sel, text, readySrc, timeout) => page.evaluate((s, t, r, to) => {
  const el = [...document.querySelectorAll(s)].find((e) => (e.textContent || "").trim().startsWith(t));
  if (!el) return -2;
  return window.__measure(() => el.click(), r, to);
}, sel, text, readySrc, timeout);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Sampled CPU profile of whatever `fn` does, as the functions with the most
// SELF time (the build keeps function names). Times are at the 4× slowdown.
async function profile(cdp, fn, topN = 14) {
  await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  const value = await fn();
  const { profile: p } = await cdp.send("Profiler.stop");
  const self = new Map(); const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const dt = p.timeDeltas || [];
  p.samples.forEach((id, i) => { const n = byId.get(id); if (!n) return; const f = n.callFrame; const name = f.functionName || "(anonymous)"; self.set(name, (self.get(name) || 0) + (dt[i] || 0) / 1000); });
  const skip = new Set(["(idle)", "(program)", "(root)"]);
  const total = [...self].filter(([k]) => !skip.has(k)).reduce((a, [, v]) => a + v, 0);
  const top = [...self].filter(([k]) => !skip.has(k)).sort((a, b) => b[1] - a[1]).slice(0, topN).map(([name, ms]) => `${Math.round(ms)} ms  ${name}`);
  return { value, scriptMs: Math.round(total), top };
}
export const H = { open, net, diff, clickText, tap, sleep, shot, results, ORIGIN, browser, profile };
const scenarios = await import("./scenarios.mjs");
for (const [name, fn] of Object.entries(scenarios)) {
  if (typeof fn !== "function" || (ONLY && !ONLY.split(",").includes(name))) continue;
  try { results[name] = await fn(H); } catch (e) { results[name] = { error: String(e && e.message || e).slice(0, 300), cause: String(e && e.cause && (e.cause.message || e.cause) || "").slice(0, 600) }; }
  console.log(`\n## ${name}\n${JSON.stringify(results[name], null, 1)}`);
}
if (OUT) writeFileSync(OUT, JSON.stringify(results, null, 1));
await browser.close(); server.close();
