// look.join1.mjs <build dir> <new pictures dir> [steps...] : phone pictures (390) of the screens P01 to P06 add, on made-up data.
// "off" steps take window.__qa away after the made-up data is set: that is how the packages tell live data from a test build,
// so these pictures show the buttons as the preview has them. Every visible button with a data-act is then pressed, and any
// write or sending call is printed. The other steps are the test build, where the buttons work.
import fs from "node:fs"; import path from "node:path";
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [dir, out, ...only] = process.argv.slice(2); const size = "iphone";
if (fs.existsSync(out)) { console.error("choose a new pictures folder"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const S = await serve(dir), B = await launch(); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let missing = 0, wrote = 0;
const miss = (x) => { missing++; console.log("   NOT FOUND", x); };
const tap = async (p, sel, n = 0) => { const ok = await p.evaluate((sel, n) => { const e = [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > 0 && r.left < innerWidth && !e.closest("[inert]"); })[n]; if (!e) return false; e.scrollIntoView({ block: "center" }); e.click(); return true; }, sel, n); if (!ok) miss(sel); await wait(700); };
const say = async (p, sel, text) => { const ok = await p.evaluate((sel, text) => { const e = [...document.querySelectorAll(sel)].find((x) => x.textContent.includes(text) && x.getBoundingClientRect().width && !x.closest("[inert]")); e?.click(); return !!e; }, sel, text); if (!ok) miss(`${sel} "${text}"`); await wait(700); };
const type = async (p, sel, text) => { const h = await p.$$(sel); for (const e of h) if (await e.evaluate((x) => x.getBoundingClientRect().width && !x.closest("[inert]"))) { await e.focus(); await p.keyboard.type(text); await wait(700); return; } miss(sel); };
const setData = (p, at, v) => p.evaluate((at, v) => window.__qa.set(at, v), at, v).then(() => wait(500));
const live = (p) => p.evaluate(() => { delete window.__qa; return typeof window.__qa; });
const web = (p, k, x = {}) => p.evaluate((k, x) => window.__qa.set(`displayChecks_active/marathon-pe/${k}`, { checkId: k, dedupeKey: k, kind: "online_pick", status: "open", productId: "qa-web-p", productName: "Made Up Tee", size: "M", qty: 1, orderNumber: 1768, ref: "#1768", createdAt: Date.now() - 720000, store: "marathon-pe", ...x }), k, x).then(() => wait(500));
const asks = (p) => p.evaluate((at) => { const m = window.__qa.get(at) || {}; for (const k of Object.keys(m)) m[k] = { ...m[k], dest: m[k].from }; window.__qa.set(at, m); }, "refill_engine/hub3Pull/open").then(() => wait(600));
const counts = (p) => p.evaluate(() => ({ w: (window.__writes || []).length, c: (window.__calls || []).length }));
// Presses every visible button and switch that has a data-act and says which are off. Nothing may be written or called.
const pressAll = async (p, name) => {
  const a = await counts(p);
  const seen = await p.evaluate(() => [...document.querySelectorAll("[data-act], [role=switch]")].filter((e) => e.getBoundingClientRect().width && !e.closest("[inert]")).map((e) => { const off = !!e.disabled || e.getAttribute("aria-disabled") === "true"; if (off) e.click(); return `${e.dataset.act || e.getAttribute("aria-label")}${off ? "=off" : "=ON"}`; }));
  await wait(700); const b = await counts(p); const note = await p.evaluate(() => [...document.querySelectorAll("*")].filter((e) => !e.children.length && /Not tested yet/.test(e.textContent) && e.getBoundingClientRect().width && !e.closest("[inert]")).length);
  console.log(`   BUTTONS ${name}: ${[...new Set(seen)].join(" ") || "none"} | "Not tested yet" shown ${note} times | writes ${b.w - a.w}, calls ${b.c - a.c}`); wrote += b.w - a.w;
};
const at = (hub, tab) => ({ as: "warehouse", role: "warehouse", store: { warehouseHub: hub, "tabState:warehouse": tab } });
const checks = { as: "super", role: "display_checks" };
const finder = async (p) => tap(p, '.nx-nav [aria-label="Find by the tongue label"]');
const steps = {
  label: { as: "assistant", role: "assistant", run: async (p, pic) => { await finder(p); await pic("label"); await type(p, 'input[placeholder^="…or type the style number"]', "QA1000-100"); await say(p, "button", "Set"); await wait(900); await pic("label-typed"); } },
  labelname: { as: "assistant", role: "assistant", run: async (p, pic) => { await finder(p); await type(p, "[data-testid=label-name-search]", "Velo"); await pic("label-name"); await tap(p, ".nx-back"); await pic("label-back"); } },
  retag: { as: "assistant", hash: "#bf-sale-list/marathon-pe", run: async (p, pic) => { await wait(600); await pic("retag"); } },
  retagyou: { as: "warehouse", hash: "#bf-sale-list", run: async (p, pic) => { await wait(600); await pic("retag-all"); } },
  checks: { ...checks, run: async (p, pic) => { await web(p, "qa-web-1"); await web(p, "qa-web-3", { kind: "online_return" }); await live(p); await say(p, ".nx-seg__b", "Availability"); await pic("checks-availability"); await type(p, "[data-testid=dc-search]", "tee"); await pic("checks-search"); await tap(p, "button.nx-row[data-product]"); await wait(600); await pic("checks-stock"); await say(p, ".nx-seg__b", "Analytics"); await pic("checks-analytics"); await say(p, ".nx-seg__b", "Today"); await pic("checks-today-off"); await pressAll(p, "checks today"); } },
  checksheet: { ...checks, run: async (p, pic) => { await live(p); await tap(p, "[data-check] .nx-item__tap"); await pic("checks-sheet-off"); await tap(p, "[data-act=add-style-code]"); await pic("checks-stylecode-off"); await pressAll(p, "check sheet"); } },
  checkset: { ...checks, run: async (p, pic) => { await live(p); await tap(p, "[data-to='shop.checks.settings']"); await wait(700); await pic("checks-settings-off"); await pressAll(p, "check settings"); await tap(p, "[data-act=save-config]"); await pic("checks-settings-off-2"); await tap(p, "[data-act=save-roster]"); await pic("checks-settings-off-3"); } },
  slip: { as: "grants", role: "card_slip", run: async (p, pic) => { await live(p); await wait(700); await pic("slip-off"); await pressAll(p, "card slip"); } },
  sliptyped: { as: "grants", role: "card_slip", run: async (p, pic) => { await setData(p, "users/qa-grants/cardSlipTills", { trophy: { "till-2": true } }); await wait(700); await pic("slip-typed"); } },
  refills: { ...at("hub2", "clothing"), run: async (p, pic) => { await live(p); await pic("refills"); await tap(p, "[data-act=open-refill]"); await pic("refills-card-off"); await pressAll(p, "refill card"); await tap(p, ".nx-back"); await say(p, ".nx-seg__b", "History"); await pic("refills-history-off"); await pressAll(p, "refill history"); } },
  display: { ...at("hub1", "refills"), run: async (p, pic) => { await live(p); await tap(p, "[data-act=show-completed]"); await pic("display-off"); await pressAll(p, "display refills"); } },
  displaysize: { ...at("hub1", "refills"), run: async (p, pic) => { await tap(p, "[data-act=refilled]"); await pic("display-size-testbuild"); } },
  layby: { ...at("hub1", "layby"), run: async (p, pic) => { await live(p); await say(p, ".nx-seg__b", "Exceptions"); await pic("layby-exceptions"); await say(p, ".nx-seg__b", "Receiving"); await pic("layby-off"); await type(p, "[data-testid=layby-manual]", "L-00045"); await p.keyboard.press("Enter"); await wait(600); await pressAll(p, "layby"); } },
  laybyscan: { ...at("hub1", "layby"), run: async (p, pic) => { await tap(p, "[data-act=scan]"); await wait(900); await pic("layby-scan-testbuild"); } },
  laybyrow: { ...at("hub1", "incoming"), run: async (p, pic) => { const ok = await p.evaluate(() => { const b = document.querySelector("[data-act=layby-sent]"); const row = b?.closest(".nx-order, .nx-item"); const t = row?.querySelector(".nx-item__tap"); t?.scrollIntoView({ block: "center" }); t?.click(); return !!t; }); if (!ok) miss("a layby row in the queue"); await wait(1500); await p.evaluate(() => document.querySelector("[data-testid=layby-item]")?.scrollIntoView({ block: "center" })); await pic("queue-layby-photos"); if (!(await p.$("[data-testid=layby-item]"))) miss("layby-item"); } },
  concrete: { ...at("hub1", "concrete"), run: async (p, pic) => { await live(p); await pic("concrete"); await tap(p, "[data-act=open-card]"); await pic("concrete-card-off"); await pressAll(p, "concrete sheet"); } },
  pulls: { ...at("hub3", "marathon"), run: async (p, pic) => { await asks(p); await live(p); await pic("pulls"); await tap(p, "[data-act=open-card]"); await pic("pulls-card-off"); await pressAll(p, "pulls sheet"); } },
  track: { as: "super", run: async (p, pic) => { await tap(p, ".nx-tab[data-tab=orders]"); await tap(p, "[data-to='orders.track']"); await pic("track"); await type(p, ".nx-tabpane[data-on] .nx-screen[data-pos=top] input", "091"); await p.keyboard.press("Enter"); await wait(900); await pic("track-found"); } },
  trackmany: { as: "super", run: async (p, pic) => { await tap(p, ".nx-tab[data-tab=orders]"); await tap(p, "[data-to='orders.track']"); await type(p, ".nx-tabpane[data-on] .nx-screen[data-pos=top] input", "999"); await p.keyboard.press("Enter"); await wait(900); await pic("track-none"); } },
};
for (const [name, s] of Object.entries(steps)) {
  if (only.length && !only.includes(name)) continue;
  const p = await open(B, S.url, { size, as: s.as, role: s.role || null, store: s.store || {}, hash: s.hash || "", path: "/new.html", wait: 2200 });
  const pic = async (n) => { await wait(300); await p.screenshot({ path: path.join(out, `${size}-${n}.png`) }); const wide = await p.evaluate(() => { const b = document.querySelector(".nx-tabpane[data-on] .nx-screen[data-pos=top] .nx-scroll"); return b ? b.scrollWidth - b.clientWidth : -1; }); if (wide > 1) console.log("   SCROLLS SIDEWAYS", n, wide); console.log(name, n); };
  try { await s.run(p, pic); } catch (e) { missing++; console.log("   STOPPED", name, e.message); }
  const c = await p.evaluate(() => ({ w: window.__writes || [], c: (window.__calls || []).map((x) => `${x.name}${x.data?.action ? `:${x.data.action}` : ""}`) }));
  console.log("   whole visit: writes", JSON.stringify(c.w).slice(0, 500), "calls", c.c.join(", ") || "none");
  if (p.errors.length) console.log("   ERRORS", [...new Set(p.errors)].slice(0, 6).join("\n     "));
  await p.done();
}
console.log(`done: ${missing} not found or stopped, ${wrote} writes from switched-off buttons`);
await B.close(); S.close();
