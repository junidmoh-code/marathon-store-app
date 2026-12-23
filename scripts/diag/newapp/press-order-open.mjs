// Does the order list ever move under a finger while the shop opens? Made-up data only.
//   node scripts/diag/newapp/press-order-open.mjs <build dir> [times]
// Opens the order screen again and again, writes down the place of every shoe in sight after every painted frame, and
// holds one kind of the database's answers back at a time. `browser` lines are the browser's own layout-shift entries:
// the second witness. Shoes out of sight are not counted (their height is a guess until they are near).
// Ends with 1 when a shoe moved after the list was first drawn. With stock 3 s late the list must
// still show after about a second, and stay as it is when the stock lands.
// Then the test tests itself: it moves the list by hand after it was drawn (a line pushed in above it, or the third shoe
// put first), and both witnesses have to say so. A planted move that is missed ends the run with 1 as well.
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [dir, times = "8"] = process.argv.slice(2);

function hook(rule) {
  // The made-up database writes every read into window.__log just before it starts the timer that answers it.
  const log = []; let last = null; const push = log.push.bind(log); window.__log = log; window.__asked = [];
  log.push = (e) => { if (/^(listen|read|get)$/.test(e.k)) last = e.path; return push(e); };
  const real = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...a) => {
    if (last && (ms === 30 || ms === 40)) {
      const path = last, late = rule.ms && new RegExp(rule.late).test(path) ? rule.ms : 0; last = null;
      const asked = performance.now(); return real((...x) => { window.__asked.push([path, Math.round(asked), Math.round(performance.now())]); return fn(...x); }, ms + late, ...a);
    }
    return real(fn, ms, ...a);
  };
  const T = (window.__seen = { screen: 0, waiting: 0, drawn: 0, moves: [], browser: [] });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) { const rows = e.sources.filter((s) => (s.node?.nodeType === 1 ? s.node : s.node?.parentElement)?.closest(".nx-prow,[role=list]")); if (rows.length) T.browser.push([Math.round(e.startTime), `${rows.length} parts of the list jumped, up to ${Math.round(Math.max(...rows.map((s) => Math.abs(s.currentRect.y - s.previousRect.y))))} px`]); } }).observe({ type: "layout-shift", buffered: true });
  const painted = new MessageChannel(); painted.port1.onmessage = () => read(); let was = null;
  // Rows put in between a frame and its message have not been drawn yet: only a list that a whole frame has gone by for is read.
  let framed = ""; const ids = () => [...document.querySelectorAll(".nx-tabpane[data-on] .nx-prow")].map((r) => r.dataset.product).join();
  const look = () => { requestAnimationFrame(look); framed = ids(); painted.port2.postMessage(0); };
  const read = () => {
    const box = document.querySelector(".nx-tabpane[data-on] .nx-scroll"); if (!box) return; const now = Math.round(performance.now());
    T.screen ||= now; if (!T.waiting && box.querySelector(".nx-skel")) T.waiting = now;
    if (ids() !== framed) return; const rows = [...box.querySelectorAll(".nx-prow")]; if (!rows.length) { if (T.drawn) T.moves.push([now, "the list went away again"]); was = null; return; }
    T.drawn ||= now; const at = new Map(rows.map((r) => [r.dataset.product, [Math.round(r.getBoundingClientRect().top + box.scrollTop), r.querySelector(".nx-clip2")?.textContent]]));
    if (was) { const gone = []; for (const [id, [y, name]] of at) { const b = was.get(id); if (b && Math.abs(b[0] - y) > 1 && (b[0] < innerHeight - 50 || y < innerHeight - 50)) gone.push([name, y - b[0]]); } if (gone.length) T.moves.push([now, `${gone.length} shoes in sight moved, the furthest: ${gone.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2).map((g) => `${g[0]} ${g[1]} px`).join(", ")}`]); }
    was = at;
    if (rule.plant && !T.planted && now - T.drawn >= rule.after) { T.planted = now; setTimeout(() => { const now = [...document.querySelectorAll(".nx-tabpane[data-on] .nx-prow")]; if (rule.plant === "line") { const d = document.createElement("div"); d.style.height = "24px"; now[0].parentElement.before(d); } else now[0].before(now[2]); }, 0); }
  };
  requestAnimationFrame(look);
}

const S = await serve(dir), B = await launch(); let bad = 0, told = false, still = 0, opened = 0; const caught = { mine: 0, browser: 0, planted: 0 };
const once = async (name, rule, slow) => {
  const browser = { createBrowserContext: async () => { const c = await B.createBrowserContext(), make = c.newPage.bind(c); c.newPage = async () => { const p = await make(); await p.evaluateOnNewDocument(hook, rule); return p; }; return c; } };
  const p = await open(browser, S.url, { as: "assistant", path: "/new.html", wait: slow ? 5500 : 2600 });
  const r = await p.evaluate(() => ({ ...window.__seen, asked: window.__asked })); await p.done();
  if (!told) { told = true; console.log(`the screen reads: ${[...new Set(r.asked.map((a) => a[0]))].join(", ")}`); }
  const stock = r.asked.filter((a) => /^stock\//.test(a[0])).map((a) => a[2]);
  if (rule.plant) { const mine = r.moves.some((m) => m[0] >= r.planted), seen = r.browser.some((m) => m[0] >= r.planted - 20); caught.planted++; if (r.planted && mine) caught.mine++; if (r.planted && seen) caught.browser++; console.log(`${name.padEnd(34)} planted ${r.planted - r.drawn} ms after the list: this script ${mine ? "caught it" : "MISSED IT"}, the browser's record ${seen ? "has it" : "HAS NOTHING"}`); return; }
  opened++; if (r.drawn && !r.moves.length && !r.browser.length) still++;
  console.log(`${name.padEnd(34)} list drawn ${r.drawn - r.screen} ms after the screen, last stock answer ${stock.length ? Math.max(...stock) - r.screen : "?"} ms${r.waiting ? "" : ", never showed placeholders"}${r.moves.length ? "" : "  still"}`);
  for (const [at, what] of r.moves) console.log(`      MOVED at ${at - r.screen} ms: ${what}`);
  for (const [at, what] of r.browser) console.log(`      browser at ${at - r.screen} ms: ${what}`);
  if (!r.drawn) { bad++; console.log("      the list was never drawn"); } else if (r.moves.length || r.browser.length) bad++;
  if (slow && r.drawn - r.screen > 1400) { bad++; console.log("      TOO LATE: the list should show after about 1 s"); }
};
for (let i = 1; i <= +times; i++) await once(`as it comes, ${i}`, {});
for (const ms of [120, 300, 600, 850]) await once(`stock ${ms} ms late`, { late: "^stock/", ms });
for (const [name, late] of [["popular shoes", "popularSneakers"], ["display slots", "displaySlots|displaySent|displayRows"], ["display pairs today", "displaySellDaily"], ["shops and hubs", "^(locations|network)"], ["orders", "^orders"], ["hub 1 only", "^stock/hub1"]]) await once(`${name} 700 ms late`, { late, ms: 700 });
for (let i = 1; i <= 3; i++) await once(`stock 3 s late, ${i}`, { late: "^stock/", ms: 3000 }, true);
for (const plant of ["line", "order"]) for (const after of [0, 40, 400, 1500]) await once(`planted: ${plant}, ${after} ms`, { plant, after });
await B.close(); S.close();
console.log(`openings still: ${still} of ${opened}. planted moves caught: ${caught.mine} of ${caught.planted} by this script, ${caught.browser} of ${caught.planted} in the browser's record.`);
process.exit(bad || caught.mine < caught.planted || caught.browser < caught.planted ? 1 : 0);
