// node scripts/diag/return-visits.mjs <base build> <new build> [pictures folder]
// Opens a tab from Home, goes back, opens it again, on two made-up-data builds. For each visit: the reads it opened, and
// what was on the page in the first frame after the tap. Made-up data only (drive.mjs blocks every other host).
import { serve, launch, open } from "./signal-studio/drive.mjs";
const [, , A, B, PICS] = process.argv;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (k) => k.replace(/r20\d{15}|1[67]\d{11}|20\d\d-\d\d-\d\dT[\d:.]+Z/g, "T");
const TABS = ["source", "warehouse", "assistant", "stock", "health", "display_checks", "missing_products", "insights", "admin", "stock_audit"];
const NAMES = { source: "Source", warehouse: "Warehouse", assistant: "Assistant", stock: "Stock", health: "Inventory Health", display_checks: "Display Checks", missing_products: "Missing Products", insights: "Internal Insights", admin: "Admin", stock_audit: "Stock Audit" };
const reads = (p) => p.evaluate(() => (window.__log || []).filter((x) => ["get", "listen"].includes(x.k)).map((x) => `${x.k} ${x.path}`));

/** Press the tile whose title is exactly `name`; report what the page shows in the next two frames. */
const press = (p, name) => p.evaluate(async (name) => {
  const el = [...document.querySelectorAll("button,[role=button],a")].filter((e) => e.getClientRects().length && [...e.querySelectorAll("*"), e].some((x) => !x.children.length && x.textContent.trim() === name))[0];
  if (!el) return { missing: true };
  el.click();
  const frames = [];
  for (let i = 0; i < 2; i++) { await new Promise((r) => requestAnimationFrame(() => r())); frames.push(document.querySelector("[data-screen-frame]") ? "frame" : "screen"); }
  return { frames: frames.join(",") };
}, name);
/** Back to Home by the header's title button (every screen but the Assistant's), else by the screen's own Back. */
const home = (p) => p.evaluate(() => { const b = document.querySelector("[data-testid=screen-pill]") || [...document.querySelectorAll("button")].find((e) => /^(home|back)/i.test(e.getAttribute("aria-label") || "")); if (b) { b.click(); return true; } return false; });

const servers = [["base", await serve(A)], ["new", await serve(B)]];
const browser = await launch();
for (const tab of TABS) {
  for (const [which, s] of servers) {
    const p = await open(browser, s.url, { wait: 3500 });
    const t1 = await press(p, NAMES[tab]);
    if (t1.missing) { console.log(tab, which, "tile not found"); await p.done(); continue; }
    if (PICS && which === "new") await p.screenshot({ path: `${PICS}/${tab}-tap.png` });
    await wait(4000);
    const n1 = (await reads(p)).length;
    const back = await home(p); await wait(1500);
    const n2 = (await reads(p)).length;
    const t2 = back ? await press(p, NAMES[tab]) : { frames: "no Home button" };
    await wait(3000);
    const again = (await reads(p)).slice(n2).map(clean);
    if (PICS && which === "new") await p.screenshot({ path: `${PICS}/${tab}-again.png` });
    console.log(`${tab.padEnd(17)} ${which.padEnd(4)} first tap: ${t1.frames} | second tap: ${t2.frames} | reads: ${n1} then ${again.length} on return ${again.slice(0, 9).join(", ")}${p.errors.length ? ` | ERRORS ${p.errors.slice(0, 2).join(" / ").slice(0, 300)}` : ""}`);
    await p.done();
  }
}
await browser.close();
for (const [, s] of servers) s.close();
