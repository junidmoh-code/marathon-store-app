// eyes-float.mjs <build dir> <new pictures dir> [size,size] : BF Candidates in Select mode on made-up data, with the "N new" button and with the
// error. Is anything in the Select bar covered, and does every button in it still work? One fresh page for each button.
//   "N new": the list kept on the device lacks two products the fresh answer has (as on any second opening).
//   the error: Refresh is tapped while the fake server refuses the list (window.__calls.push throws for bfSaleList only).
import fs from "node:fs"; import path from "node:path";
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [dir, out, sizes = "small,iphone"] = process.argv.slice(2);
if (!dir || !out || fs.existsSync(out)) { console.error("eyes-float.mjs <build dir> <NEW pictures dir> [small,iphone]"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const go = (key) => { const n = document.querySelector(".nx-stage"); const k = n && Object.keys(n).find((x) => x.startsWith("__reactFiber$")); for (let f = n?.[k]; f; f = f.return) { const v = f.memoizedProps?.value; if (v?.open && v?.stacks) { v.open(key); return true; } } return false; };
const BAR = "[data-testid=cand-select-bar]", NEW = "[data-testid=new-rows-bar]", SELECT = "[data-testid=cand-select]";

const S = await serve(dir), B = await launch(); let bad = 0;
const fresh = async (size, store = {}) => {
  const p = await open(B, S.url, { size, as: "super", store: { warehouseHub: "hub1", ...store }, path: "/new.html" });
  if (!(await p.evaluate(go, "products.bf.candidates"))) throw new Error("no nav found"); await p.waitForSelector("[data-stable-key]", { timeout: 8000 }); await wait(1500); return p;
};
/** Taps the middle of the first thing that matches (words: what it says), as a finger does. Says what lay there. */
const tap = async (p, sel, words = "") => {
  const at = await p.evaluate((sel, words) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length && x.textContent.includes(words)); if (!e) return null; const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, t = document.elementFromPoint(x, y); return { x, y, off: !!e.disabled, hit: !!t && e.contains(t) }; }, sel, words);
  if (!at) return "NOT ON THE PAGE"; await p.touchscreen.tap(at.x, at.y); await wait(900); return `${at.off ? "SWITCHED OFF" : "on"}, ${at.hit ? "free" : "COVERED"}`;
};
const state = (p) => p.evaluate((BAR) => { const b = document.querySelector(BAR); return { bar: b?.innerText.replace(/\s+/g, " ").slice(0, 140) || "bar gone", sheet: [...document.querySelectorAll(".nx-hold[data-open]")].map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 80)).join(" / ") || "none", rows: document.querySelectorAll("[data-stable-key]").length, done: document.querySelectorAll("[data-stable-done]").length, sent: (window.__calls || []).filter((c) => c.name === "bfSaleSet").map((c) => `${c.data.action} ${c.data.pids?.length ?? ""}`), refused: window.__refused || 0 }; }, BAR);
/** Every button and field of the Select bar: where it is and how much of it can be touched. */
const parts = (p) => p.evaluate((BAR) => { const b = document.querySelector(BAR); if (!b) return "no bar"; const q = b.getBoundingClientRect(); return `bar ${Math.round(q.top)}-${Math.round(q.bottom)} of ${innerHeight}: ` + [...b.querySelectorAll("button,input")].map((e) => { const r = e.getBoundingClientRect(); let all = 0, seen = 0; for (let y = r.top + 3; y < r.bottom - 2; y += 4) for (let x = r.left + 12; x < r.right - 11; x += 6) { all++; const t = document.elementFromPoint(x, y); if (t && e.contains(t)) seen++; } return `${(e.innerText || e.getAttribute("aria-label")).trim()}${e.disabled ? " (off)" : ""} ${Math.round(r.width)}x${Math.round(r.height)} ${Math.round((100 * seen) / all)}%`; }).join(" | "); }, BAR);

for (const size of sizes.split(",")) {
  const say = (n, t) => console.log(`${size} ${n}: ${typeof t === "string" ? t : JSON.stringify(t)}`);
  let keep = {}, p = null;
  try {
    p = await fresh(size); keep = await p.evaluate(() => { const k = Object.keys(localStorage).find((k) => /^bfCandidates\.v2\..*\.clothing\.july$/.test(k)); if (!k) return {}; const v = JSON.parse(localStorage.getItem(k)); v.rows = v.rows.slice(2); return { [k]: JSON.stringify(v) }; }); await p.done(); p = null;
    for (const kind of ["new", "error"]) for (const act of ["first", "Select all", "Extend", "Put", "Not for sale"]) {
      p = await fresh(size, kind === "new" ? keep : {}); const name = `${kind}, ${act}`, shot = (n) => p.screenshot({ path: path.join(out, `${size}-${kind}-${act.replace(/ /g, "_")}-${n}.png`) });
      if (kind === "error") { await p.evaluate(() => { const c = (window.__calls = window.__calls || []), push = c.push.bind(c); c.push = (x) => { if (x.name === "bfSaleList") { window.__refused = (window.__refused || 0) + 1; throw new Error("The list could not be read (made up)"); } return push(x); }; }); await tap(p, "[aria-label=Refresh]"); }
      if (act === "first") await shot("1-before");
      await tap(p, SELECT); if (act !== "first") await tap(p, `${BAR} button`, "Select all");
      if (act === "first") {
        say(`${kind}, parts`, await parts(p)); await shot("2-select"); const was = await state(p);
        const how = kind === "new" ? await tap(p, NEW) : await tap(p, `${BAR} [role=alert] button`, "Try again"); const now = await state(p);
        say(`${kind}, its own button`, `${how}; rows ${was.rows} to ${now.rows}; asked again ${now.refused - was.refused}; bar now "${now.bar}"`); await shot("3-tapped");
      } else if (act === "Select all") { say(name, await state(p)); say(`${name}, parts`, await parts(p)); await shot("1"); } else {
        if (act === "Put") { await tap(p, `${BAR} input`); await p.keyboard.type("99", { delay: 40 }); await wait(400); await shot("0-typed"); }
        const how = await tap(p, `${BAR} button`, act); await wait(600); say(name, `${how}; ${JSON.stringify(await state(p))}`); await shot("1");
      }
      if (p.errors.length) say(`${name} page errors`, [...new Set(p.errors)].join(" | ").slice(0, 300)); await p.done(); p = null;
    }
  } catch (e) { bad++; say("STOPPED", e.message.split("\n")[0]); if (p) { await p.screenshot({ path: path.join(out, `${size}-stopped.png`) }).catch(() => {}); await p.done().catch(() => {}); } }
}
await B.close(); S.close(); process.exit(bad ? 1 : 0);
