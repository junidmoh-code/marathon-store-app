// Someone away from their own shop, switches off, at 390 and 320:  node lead-frame.live.look.mjs <build of lead-frame.live.vite.mjs> <new pictures dir>
// Also says in words what lies where. The alert and the clock warning are put in by hand (no messages, no wrong clock here);
// their place is then worked out by the app itself, after a nudge that the glass changed size.
import fs from "node:fs"; import path from "node:path";
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [dir, out] = process.argv.slice(2);
if (!dir || !out || fs.existsSync(out)) { console.error("lead-frame.live.look.mjs <build dir> <new pictures folder>"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const S = await serve(dir), B = await launch(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const press = async (p, sel, text) => { const ok = await p.evaluate((sel, text) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().width && !x.closest("[inert]") && (!text || x.textContent.includes(text))); e?.click(); return !!e; }, sel, text); if (!ok) console.log("   NOT FOUND", sel, text || ""); await wait(800); };
// A real tap at the middle of the button, on whatever lies on top there; says whether that was the button and whether it answered.
const tap = async (p, sel) => { const at = await p.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().width && !x.closest("[inert]")); if (!e) return null; const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, h = document.elementFromPoint(x, y); window.__tapped = false; e.addEventListener("click", () => { window.__tapped = true; }, { once: true, capture: true }); return { x, y, size: `${Math.round(r.width)}x${Math.round(r.height)}`, free: !!h && e.contains(h) }; }, sel); if (!at) { console.log("   NOT FOUND", sel); return; } await p.mouse.click(at.x, at.y); await wait(800); console.log(`   real tap on ${sel} (${at.size}): ${at.free ? "nothing on top" : "COVERED"}, ${await p.evaluate(() => window.__tapped) ? "it answered" : "NO ANSWER"}`); };
const add = async (p, where, html) => { await p.evaluate((w, h) => { document.querySelector(w).insertAdjacentHTML("beforeend", h); window.visualViewport.dispatchEvent(new Event("resize")); }, where, html); await wait(600); };
const PUSH = '<div class="nx-push"><button type="button" class="nx-push__b"><span class="nx-push__t"><b class="nx-clip">New order at Hub 1</b><span class="nx-t-sub nx-clip2">Testing shoe, size 8, for Trophy</span><small class="nx-l2">Tap to open</small></span></button></div>';
const CLOCK = `<div class="nx-clock" data-nx-clock=""><span><b>This device's date/time is wrong — set it to automatic. It is about 24 hours behind.</b> <span class="nx-l2">Today is Wednesday, 23 December 2026.</span></span></div>`;
const where = (p) => p.evaluate(() => { const y = (q) => { const r = [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).find((r) => r.height); return r ? `${Math.round(r.top)}-${Math.round(r.bottom)}` : "none"; }; const n = document.querySelector(".nx-tabpane[data-on] .nx-nav")?.getBoundingClientRect(), hit = n && document.elementFromPoint(n.right - 30, n.top + 22); return `banner ${y('[data-testid="store-away-banner"]')} | clock ${y(".nx-clock")} | app ${y(".nx-app")} | top bar ${y(".nx-tabpane[data-on] .nx-nav")} | alert ${y(".nx-push")} | sheet ${y(".nx-sheet")} | under a finger on the top bar: ${hit?.closest(".nx-app") ? "the app" : hit?.closest("[data-testid]")?.dataset.testid || hit?.className}`; });
for (const size of ["iphone", "small"]) {
  const p = await open(B, S.url, { size, path: "/new.html", wait: 1900, as: "assistant" });
  const pic = async (n) => { await p.screenshot({ path: path.join(out, `${size}-${n}.png`) }); console.log(size, n, "|", await where(p)); };
  try {
    await pic("1-home"); await press(p, "button.nx-context"); await press(p, ".nx-as__i,.nx-row", "Trophy"); await pic("2-todays-question"); await press(p, "[data-testid=store-switch-confirm]"); await pic("3-away");
    await press(p, ".nx-tab[data-tab=you]"); await press(p, "[data-to='you.device']"); await pic("4-away-back-button"); await tap(p, ".nx-back"); await press(p, ".nx-tab[data-tab=shop]");
    await add(p, ".nx-app", PUSH); await pic("5-away-alert"); await add(p, "body", CLOCK); await pic("6-away-alert-clock");
    // The keyboard: headless Chrome has none, so its 253 px are taken off the visible glass and drawn as a grey block.
    await p.evaluate(() => document.querySelector(".nx-push").remove());
    const kb = (on) => p.evaluate((on) => { const vv = window.visualViewport; if (on) { document.querySelector(".nx-tabpane[data-on] input").focus(); Object.defineProperty(vv, "height", { configurable: true, get: () => window.innerHeight - 253 }); document.body.insertAdjacentHTML("beforeend", '<div id="kb" style="position:fixed;left:0;right:0;bottom:0;height:253px;background:#555"></div>'); } else { document.activeElement.blur(); delete vv.height; document.querySelector("#kb").remove(); } vv.dispatchEvent(new Event("resize")); }, on);
    const clockTall = await p.evaluate(() => document.querySelector(".nx-clock").offsetHeight);
    await kb(true); await wait(500); await pic("7-away-clock-keyboard");
    console.log("   ", await p.evaluate((tall) => { const app = document.querySelector(".nx-app").offsetHeight, c = document.querySelector(".nx-clock").offsetHeight; const i = document.activeElement.getBoundingClientRect(), a = document.querySelector(".nx-app").getBoundingClientRect(); return `left for the app ${app} px with the clock on one line (${c} px); ${app + c - tall} px with all of it (${tall} px). Field ${Math.round(i.top)}-${Math.round(i.bottom)}, app ${Math.round(a.top)}-${Math.round(a.bottom)}`; }, clockTall));
    await kb(false); await wait(600); await press(p, ".nx-prow .nx-item__tap"); await pic("8-away-clock-sheet");
    await p.reload({ waitUntil: "load" }); await wait(1900); await pic("9-away-after-reload"); await tap(p, "[data-testid=store-back-home]"); await pic("10-home-again");
  } catch (e) { console.log("   STOPPED", e.message); }
  if (p.errors.length) console.log("   ERRORS", [...new Set(p.errors)].slice(0, 5).join("\n     "));
  await p.done();
}
await B.close(); S.close();
