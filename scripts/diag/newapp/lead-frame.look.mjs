// Pictures of what newapp/lead-frame draws, on made-up data:  node lead-frame.look.mjs <build dir> <new pictures dir> [size]
// The alert and the till note cannot be made to happen in this build (no messages, no
// Bluetooth), so their markup is put in by hand here: those pictures show the look and the place, not that they appear.
import fs from "node:fs"; import path from "node:path";
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [dir, out, size = "iphone"] = process.argv.slice(2);
if (!dir || !out || fs.existsSync(out)) { console.error("lead-frame.look.mjs <build dir> <new pictures folder> [size]"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const S = await serve(dir), B = await launch(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const press = async (p, sel, text) => { const ok = await p.evaluate((sel, text) => { const e = [...document.querySelectorAll(sel)].find((x) => { const r = x.getBoundingClientRect(); return r.width && !x.closest("[inert]") && (!text || x.textContent.includes(text)); }); e?.click(); return !!e; }, sel, text); if (!ok) console.log("   NOT FOUND", sel, text || ""); await wait(750); };
const end = async (p) => { await p.evaluate(() => { const b = document.querySelector(".nx-tabpane[data-on] .nx-screen[data-pos=top] .nx-scroll"); if (b) b.scrollTop = b.scrollHeight; }); await wait(250); };
const update = async (p) => { await p.evaluate(() => { const real = window.fetch; window.fetch = (u, ...a) => (String(u).includes("version.json") ? Promise.resolve(new Response(JSON.stringify({ version: "a-newer-build" }), { status: 200 })) : real(u, ...a)); window.dispatchEvent(new Event("focus")); }); await wait(900); };
const icon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="color:var(--m-red)"><path d="M12 4 3 20h18z"/></svg>';
const byHand = (p, where, html) => p.evaluate((where, html) => document.querySelector(where).insertAdjacentHTML("beforeend", html), where, html).then(() => wait(450));
const TILL = `<div class="nx-fnote">${icon}<span>2 orders not yet on Till 1. Tap Connect and pick the till.</span><button type="button" class="nx-cap">Connect</button></div>`;
const PUSH = `<div class="nx-push"><button type="button" class="nx-push__b">${icon}<span class="nx-push__t"><b class="nx-clip">New order at Hub 1</b><span class="nx-t-sub nx-clip2">Testing shoe, size 8, for Trophy</span><small class="nx-l2">Tap to open</small></span></button><button type="button" class="nx-ib" style="color:var(--m-l2)">✕</button></div>`;
const cart = async (p) => { await press(p, ".nx-prow .nx-item__tap"); await press(p, ".nx-sz:not([data-out])"); await press(p, "[data-testid=add-to-cart]"); };
const hub = { as: "warehouse", role: "warehouse", store: { warehouseHub: "hub1" } };
const steps = {
  shop: [{ as: "assistant" }, async (p, pic) => {
    await press(p, "button.nx-context"); await press(p, ".nx-as__i,.nx-row", "Trophy"); await pic("switch-question"); await press(p, "[data-act=switch-yes]"); await pic("away");
    await cart(p); await update(p); await pic("away-cart-update"); await byHand(p, "#nx-float", TILL); await pic("away-cart-update-till"); await press(p, "[data-testid=cart-bar]"); await pic("checkout-over-notes"); }],
  hub: [hub, async (p, pic) => { await pic("queue"); await update(p); await byHand(p, ".nx-app", PUSH); await pic("queue-push-update"); await press(p, ".nx-order .nx-item__tap"); await pic("order-foot-update");await end(p); await pic("order-foot-end"); }],
  hub2: [{ ...hub, store: { warehouseHub: "hub2" } }, async (p, pic) => { await press(p, ".nx-back"); await pic("hub2-home"); await press(p, "[data-act=missing]"); await pic("hub2-missing"); }],
  hub1: [hub, async (p, pic) => { await press(p, ".nx-back"); await pic("hub1-home"); await press(p, "[data-act=missing]"); await pic("hub1-missing"); }],
  owner: [{ as: "super" }, async (p, pic) => { await press(p, ".nx-tab[data-tab=orders]"); await pic("orders"); await end(p); await pic("orders-end"); await press(p, ".nx-tab[data-tab=stock]"); await wait(500); await pic("stock"); await end(p); await pic("stock-end");
    await p.evaluate(() => { window.__pwaInstallPrompt = { prompt() {}, userChoice: Promise.resolve() }; window.dispatchEvent(new Event("pwa-install-available")); }); await press(p, ".nx-tab[data-tab=you]"); await end(p); await pic("you-end"); }],
  cart: [{ as: "super" }, async (p, pic) => { await cart(p); await press(p, ".nx-tab[data-tab=stock]"); await end(p); await p.evaluate(() => document.querySelector("[data-act=adjust]").scrollIntoView({ block: "center" })); await pic("cart-adjust"); await press(p, ".nx-tab[data-tab=you]"); await end(p); await pic("cart-you"); }],
  privacy: [{ as: "none", path: "/privacy" }, async (p, pic) => { await pic("privacy-old-build-page"); }],
};
for (const [name, [who, run]] of Object.entries(steps)) {
  const p = await open(B, S.url, { size, path: "/new.html", wait: 1900, ...who });
  const pic = async (n) => { await wait(250); await p.screenshot({ path: path.join(out, `${n}.png`) }); console.log(name, n); };
  try { await run(p, pic); } catch (e) { console.log("   STOPPED", name, e.message); }
  if (p.errors.length) console.log("   ERRORS", [...new Set(p.errors)].slice(0, 6).join("\n     "));
  await p.done();
}
await B.close(); S.close();
