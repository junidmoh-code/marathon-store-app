// node scripts/diag/return-visits.mjs <base build> <new build> [pictures folder]
// Opens a tab from Home, goes back, opens it again, on two made-up-data builds. For each visit: the reads it opened, what
// was on the page in the first two frames after the tap, how long the tap itself held the page, and whether the page was
// loaded again in between. Made-up data only (drive.mjs blocks every other host). Times are this Mac's: only compare them.
import { serve, launch, open } from "./signal-studio/drive.mjs";
const [, , A, B, PICS] = process.argv;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (k) => k.replace(/r20\d{15}|1[67]\d{11}|20\d\d-\d\d-\d\dT[\d:.]+Z/g, "T");
const TABS = [["tile", "assistant"], ["tile", "warehouse"], ["card", "source"], ["card", "stock"], ["card", "barcodes"], ["tile", "black_friday"], ["card", "admin"], ["card", "health"], ["card", "missing_products"], ["card", "insights"], ["card", "stock_audit"]];
const reads = (p) => p.evaluate(() => (window.__log || []).filter((x) => ["get", "listen"].includes(x.k)).map((x) => `${x.k} ${x.path}`));
const click = (p, q) => p.evaluate((q) => { const e = document.querySelector(q); e?.click(); return !!e; }, q);

/** Press a Home tile or an Admin card; report the tap's own time and what the next two frames show. */
async function press(p, [kind, name]) {
  if (kind === "card") { if (!(await click(p, '[data-testid="home-tile-admin"]'))) return { missing: "admin tile" }; await wait(700); }
  return p.evaluate(async (q) => {
    const el = document.querySelector(q); if (!el) return { missing: q };
    const t = performance.now(); el.click(); await Promise.resolve(); const tap = Math.round(performance.now() - t), frames = [];
    for (let i = 0; i < 2; i++) { await new Promise((r) => requestAnimationFrame(() => r())); frames.push(document.querySelector("[data-screen-frame]") ? "frame" : document.querySelector(q) ? "home" : "screen"); }
    return { tap, frames: frames.join(",") };
  }, `[data-testid="home-${kind}-${name}"]`);
}
const atHome = (p) => p.evaluate(() => !!document.querySelector('[data-testid="home-tile-assistant"]')?.getClientRects().length);
async function home(p) {
  for (let i = 0; i < 3; i++) { if (await atHome(p)) return true; await p.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="sky-back"],button')].find((e) => e.getClientRects().length && /^(back|home)/i.test(e.getAttribute("aria-label") || "")); b?.click(); }); await wait(900); }
  return atHome(p);
}

const servers = [["base", await serve(A)], ["new", await serve(B)]];
const browser = await launch();
for (const tab of TABS) {
  for (const [which, s] of servers) {
    const p = await open(browser, s.url, { wait: 3000 });
    await p.evaluate(() => { window.__mark = 1; });
    const n0 = (await reads(p)).length, t1 = await press(p, tab);
    if (t1.missing) { console.log(tab[1], which, "not found:", t1.missing); await p.done(); continue; }
    if (PICS && which === "new") await p.screenshot({ path: `${PICS}/${tab[1]}-tap.png` });
    await wait(3000);
    const n1 = (await reads(p)).length, back = await home(p); await wait(1000);
    const n2 = (await reads(p)).length, t2 = back ? await press(p, tab) : { frames: "could not get back" };
    await wait(2500);
    const again = (await reads(p)).slice(n2).map(clean), same = await p.evaluate(() => window.__mark === 1);
    if (PICS && which === "new") await p.screenshot({ path: `${PICS}/${tab[1]}-again.png` });
    const shut = await p.evaluate(() => (window.__log || []).filter((x) => x.k === "unlisten").map((x) => x.path));
    const lost = [...new Set((await reads(p)).slice(n2).filter((x) => x.startsWith("listen ")).map((x) => x.slice(7)))].filter((x) => shut.includes(x));
    if (lost.length) console.log(`   ${which}: let go, then read again: ${lost.slice(0, 8).join(", ")}`);
    console.log(`${tab[1].padEnd(17)}${which.padEnd(5)} first: ${t1.frames} tap ${t1.tap} ms, ${n1 - n0} reads | return: ${t2.frames} tap ${t2.tap} ms, ${again.length} reads${same ? "" : " PAGE WAS LOADED AGAIN"} | ${[...new Set(again)].slice(0, 9).join(", ")}${p.errors.length ? ` | ERRORS ${p.errors.slice(0, 2).join(" / ").slice(0, 300)}` : ""}`);
    await p.done();
  }
}
await browser.close();
for (const [, s] of servers) s.close();
