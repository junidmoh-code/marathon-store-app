// look.mjs <build dir> <new pictures dir> <size> [steps...] : opens the new app on made-up data and takes small
// phone pictures after each named step below. Prints page errors, screens that scroll sideways, and writes made.
import fs from "node:fs"; import path from "node:path";
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [dir, out, size = "iphone", ...only] = process.argv.slice(2);
if (fs.existsSync(out)) { console.error("choose a new pictures folder"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const S = await serve(dir), B = await launch(); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const live = "document.querySelector('.nx-tabpane[data-on] .nx-screen[data-pos=top]')";
const tap = async (p, sel, n = 0) => { const ok = await p.evaluate((sel, n) => { const v = [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > 0 && r.left < innerWidth && !e.closest("[inert]"); }); const e = v[n]; if (!e) return false; const r = e.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight - 90) e.scrollIntoView({ block: "center" }); e.click(); return true; }, sel, n); if (!ok) console.log("   NOT FOUND", sel); await wait(650); };
const say = (p, sel, text) => p.evaluate((sel, text) => { const e = [...document.querySelectorAll(sel)].find((x) => x.textContent.includes(text) && !x.closest("[inert]")); e?.click(); return !!e; }, sel, text).then(async (ok) => { if (!ok) console.log("   NOT FOUND", text); await wait(650); });
const steps = {
  shop: { as: "assistant", run: async (p, pic) => {
    await pic("shop-browse"); await tap(p, ".nx-prow .nx-item__tap", 1); await pic("shop-size");
    await tap(p, ".nx-sz:not([data-out])", 1); await pic("shop-size-picked"); await tap(p, "[data-testid=add-to-cart]"); await pic("shop-cart");
    await tap(p, "[data-testid=cart-bar]"); await pic("shop-checkout"); await p.type("[data-testid=customer-name]", "Le"); await wait(300); await pic("shop-checkout-typing"); } },
  settings: { as: "assistant", run: async (p, pic) => { await tap(p, "[aria-haspopup=menu]"); await pic("shop-menu"); await say(p, ".nx-mi", "Shop Settings"); await pic("shop-settings"); await tap(p, "[data-to='shop.pick']"); await pic("shop-pick"); } },
  hub: { as: "warehouse", store: { warehouseHub: "hub1" }, role: "warehouse", run: async (p, pic) => {
    await pic("queue"); await tap(p, ".nx-order .nx-item__tap", 2); await pic("order"); await tap(p, ".nx-back"); await tap(p, "[data-act=sub]"); await pic("substitute"); await tap(p, ".nx-x"); await tap(p, ".nx-seg__b", 1); await pic("queue-ready"); await tap(p, ".nx-back"); await pic("hub"); } },
  states: { as: "assistant", run: async (p, pic) => { await tap(p, "[data-testid=filter-button]"); await pic("shop-filter"); await tap(p, "[data-testid=filter-button]"); await tap(p, ".nx-prow .nx-item__tap", 1); await tap(p, ".nx-sz[data-out]"); await pic("shop-size-out"); } },
  signin: { as: "none", run: async (p, pic) => { await pic("signin"); await p.evaluate(() => { window.location.hash = "#admin"; }); await wait(600); await pic("signin-owner"); } },
  find: { as: "super", run: async (p, pic) => {
    for (const [tab, text] of [["orders", "00"], ["stock", "tra"], ["products", "velo"]]) { await tap(p, `.nx-tab[data-tab=${tab}]`); await p.evaluate(() => { const i = [...document.querySelectorAll(".nx-tabpane[data-on] .nx-search input")].at(-1); i?.focus(); }); await p.keyboard.type(text); await wait(500); await pic(`find-${tab}`); }
    await tap(p, ".nx-tabpane[data-on] .nx-item .nx-item__tap"); await pic("find-product"); } },
  owner: { as: "super", run: async (p, pic) => { for (const a of ["orders", "stock", "products", "you", "shop"]) { await tap(p, `.nx-tab[data-tab=${a}]`); await wait(400); await pic(`home-${a}`); } await tap(p, ".nx-tab[data-tab=stock]"); await tap(p, "[data-to='stock.locator']"); await pic("not-built"); } },
};
for (const [name, s] of Object.entries(steps)) {
  if (only.length && !only.includes(name)) continue;
  const p = await open(B, S.url, { size, as: s.as, role: s.role || null, store: s.store || {}, path: "/new.html", wait: 1800 });
  const pic = async (n) => { await wait(250); await p.screenshot({ path: path.join(out, `${size}-${n}.png`) }); const wide = await p.evaluate((q) => { const e = eval(q); const b = e?.querySelector(".nx-scroll"); return b ? b.scrollWidth - b.clientWidth : -1; }, live); if (wide > 1) console.log("   SCROLLS SIDEWAYS", n, wide); console.log(name, n); };
  try { await s.run(p, pic); } catch (e) { console.log("   STOPPED", name, e.message); }
  console.log("   writes", JSON.stringify(await p.evaluate(() => (window.__writes || []).slice(0, 8))).slice(0, 700));
  if (p.errors.length) console.log("   ERRORS", [...new Set(p.errors)].slice(0, 6).join("\n     "));
  await p.done();
}
await B.close(); S.close();
