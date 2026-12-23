// eyes-float.mjs <build dir> <new pictures dir> [size,size] : BF Candidates in Select mode, on made-up data. Does the "N new" bar, or the
// error with "Try again", lie behind the Select bar? Takes a picture of each, before and in Select mode, says which part of the bar can be
// seen, and then taps it.
//   "N new": the list kept on the device lacks two products the fresh answer has (as on any second opening).
//   the error: Refresh is tapped while the fake server refuses the list (window.__calls.push throws for bfSaleList only).
import fs from "node:fs"; import path from "node:path";
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [dir, out, sizes = "small,iphone"] = process.argv.slice(2);
if (!dir || !out || fs.existsSync(out)) { console.error("eyes-float.mjs <build dir> <NEW pictures dir> [small,iphone]"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const go = (key) => { const n = document.querySelector(".nx-stage"); const k = n && Object.keys(n).find((x) => x.startsWith("__reactFiber$")); for (let f = n?.[k]; f; f = f.return) { const v = f.memoizedProps?.value; if (v?.open && v?.stacks) { v.open(key); return true; } } return false; };
const NEW = "[data-testid=new-rows-bar]", ERR = ".nx-float [role=alert]", TRY = ".nx-float [role=alert] button", SELECT = "[data-testid=cand-select]";

const S = await serve(dir), B = await launch(); let bad = 0;
for (const size of sizes.split(",")) {
  const p = await open(B, S.url, { size, as: "super", store: { warehouseHub: "hub1" }, path: "/new.html" });
  const shot = (n) => p.screenshot({ path: path.join(out, `${size}-${n}.png`) });
  const cand = async () => { if (!(await p.evaluate(go, "products.bf.candidates"))) throw new Error("no nav found"); await p.waitForSelector("[data-stable-key]", { timeout: 8000 }); await wait(1500); };
  const tap = async (sel) => { const at = await p.evaluate((sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel); if (!at) throw new Error(`nothing to tap: ${sel}`); await p.touchscreen.tap(at.x, at.y); await wait(900); };
  /** Where the thing is, where the Select bar is, and how much of the thing is on top (a grid of points, 4 px apart). */
  const look = (sel) => p.evaluate((sel) => {
    const e = document.querySelector(sel), f = document.querySelector("[data-testid=cand-select-bar]"); if (!e) return "NOT ON THE PAGE";
    const box = (n) => { if (!n) return null; const r = n.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) }; };
    const r = e.getBoundingClientRect(); let all = 0, seen = 0; const over = {};
    for (let y = r.top + 2; y < r.bottom - 1; y += 4) for (let x = r.left + 8; x < r.right - 7; x += 4) { all++; const t = document.elementFromPoint(x, y); if (t && e.contains(t)) seen++; else { const n = t ? (t.closest("[data-testid]")?.dataset.testid || t.className || t.tagName) : "off the glass"; over[n] = (over[n] || 0) + 1; } }
    return JSON.stringify({ says: e.textContent, at: box(e), selectBar: box(f), canBeTouched: `${Math.round((100 * seen) / all)}%`, over });
  }, sel);
  const say = (n, t) => console.log(`${size} ${n}: ${t}`);
  try {
    await cand();
    // the list kept on the device: without its first two products
    const cut = await p.evaluate(() => { const k = Object.keys(localStorage).find((k) => /^bfCandidates\.v2\..*\.clothing\.july$/.test(k)); if (!k) return 0; const v = JSON.parse(localStorage.getItem(k)); v.rows = v.rows.slice(2); localStorage.setItem(k, JSON.stringify(v)); return v.rows.length; });
    say("kept list shortened to", cut);
    await p.reload({ waitUntil: "load" }); await wait(1500); await cand();
    say("new, not selecting", await look(NEW)); await shot("1-new");
    await tap(SELECT); say("new, Select mode", await look(NEW)); await shot("2-new-select");
    await tap(NEW); say("after a tap on it in Select mode", (await p.$(NEW)) ? "STILL THERE, the tap did not reach it" : "gone, the rows joined"); await shot("3-new-select-tapped");
    // the error, with rows on the glass
    await p.evaluate(() => { const c = (window.__calls = window.__calls || []), push = c.push.bind(c); window.__refuse = true; c.push = (x) => { if (window.__refuse && x.name === "bfSaleList") { window.__refused = (window.__refused || 0) + 1; throw new Error("The list could not be read (made up)"); } return push(x); }; });
    if (await p.evaluate(() => document.querySelector("[data-testid=cand-select]").getAttribute("aria-pressed") === "true")) await tap(SELECT);
    await tap("[aria-label=Refresh]"); say("error, not selecting", await look(ERR)); await shot("4-error");
    await tap(SELECT); say("error, Select mode", await look(ERR)); say("Try again, Select mode", await look(TRY)); await shot("5-error-select");
    const was = await p.evaluate(() => window.__refused); await tap(TRY);
    say("after a tap on Try again in Select mode", (await p.evaluate(() => window.__refused)) > was ? "it asked again" : "NOTHING ASKED, the tap did not reach it"); await shot("6-error-select-tapped");
    if (p.errors.length) say("page errors", [...new Set(p.errors)].join(" | ").slice(0, 400));
  } catch (e) { bad++; say("STOPPED", e.message.split("\n")[0]); await shot("stopped").catch(() => {}); }
  await p.done();
}
await B.close(); S.close(); process.exit(bad ? 1 : 0);
