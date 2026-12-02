// ─── DEV-ONLY TIMING HARNESS ─────────────────────────────────────────────────
//
// Off for everyone, always, unless a developer turns it on for THEIR browser:
//
//     localStorage.setItem("mc.perf", "1")   // then reload; "0" or removeItem to stop
//
// (or run the dev server, where it is on). main.jsx imports this file only
// then, so with it off not one byte of it is fetched.
//
// What it records, for every tap or change on the page:
//   • firstMs    — tap → the next frame the browser painted
//   • settledMs  — tap → the last time the screen changed, once it has been
//                  still for 400 ms ("the content is all there")
// Rows land in window.__mcPerf.rows and in the console. window.__mcPerf.table()
// prints them. Nothing is sent anywhere and nothing is written to the database.
//
// The numbers in the PR body come from scripts/diag/perf (a production build
// against a fake database, in throttled headless Chrome); this is the same
// stopwatch for a person poking at the real app on a real phone.

const QUIET_MS = 400;
const MAX_MS = 60000;

function labelOf(el) {
  if (!el) return "?";
  const t = (el.getAttribute && (el.getAttribute("aria-label") || el.getAttribute("data-perf"))) || (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40) || el.tagName;
  return `${el.tagName ? el.tagName.toLowerCase() : "?"}: ${t}`;
}

export function installPerfMarks(win = window) {
  if (win.__mcPerf) return win.__mcPerf;
  const rows = [];
  const api = {
    rows,
    table() { console.table(rows.map(({ what, firstMs, settledMs }) => ({ what, firstMs, settledMs }))); },
    clear() { rows.length = 0; },
  };
  win.__mcPerf = api;
  let busy = false;
  const start = (event) => {
    if (busy) return;                       // one interaction at a time: the first tap owns the stopwatch
    busy = true;
    const t0 = performance.now();
    const what = `${event.type} ${labelOf(event.target)}`;
    let last = t0; let first = null;
    const mo = new MutationObserver(() => { last = performance.now(); });
    mo.observe(win.document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "style", "aria-pressed", "disabled"] });
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => { first = performance.now() - t0; }));
    const timer = win.setInterval(() => {
      const now = performance.now();
      if (now - last < QUIET_MS && now - t0 < MAX_MS) return;
      win.clearInterval(timer); mo.disconnect(); busy = false;
      const row = { what, firstMs: Math.round(first ?? 0), settledMs: Math.round(last - t0), at: new Date().toISOString() };
      rows.push(row); if (rows.length > 200) rows.shift();
      console.log(`[mc.perf] ${row.what} — first frame ${row.firstMs} ms, settled ${row.settledMs} ms`);
    }, 50);
  };
  win.document.addEventListener("click", start, true);
  win.document.addEventListener("change", start, true);
  console.log("[mc.perf] timing harness on — window.__mcPerf.table() for the list; localStorage mc.perf=0 to stop");
  return api;
}
