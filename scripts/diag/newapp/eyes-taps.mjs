// eyes-taps.mjs <build dir> <new pictures dir> [size,size] : made-up data only. Pictures and taps for four screens:
//   Display Refills: what every size tag says. Restock: every list, how many lines the name takes, where the waiting time is.
//   Inventory Health: one fresh page for each row; the row is tapped, and what opened is written down and pictured.
//   An order: a shoe whose size is taken away first (the made-up data has none), a display pair, a normal one; the send button is tapped.
import fs from "node:fs"; import path from "node:path";
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [dir, out, sizes = "small,iphone,desktop", only = ""] = process.argv.slice(2);
if (!dir || !out || fs.existsSync(out)) { console.error("eyes-taps.mjs <build dir> <NEW pictures dir> [small,iphone,desktop]"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const go = (key) => { const n = document.querySelector(".nx-stage"); const k = n && Object.keys(n).find((x) => x.startsWith("__reactFiber$")); for (let f = n?.[k]; f; f = f.return) { const v = f.memoizedProps?.value; if (v?.open && v?.stacks) { v.open(key); return true; } } return false; };
const TOP = ".nx-tabpane[data-on] .nx-screen[data-pos=top]";
const S = await serve(dir), B = await launch(); let bad = 0;

const calm = (p) => p.waitForFunction(() => !document.querySelector(".nx-tabpane[data-on] .nx-skel,.nx-tabpane[data-on] .nx-spin") && !(window.__pending > 0) && document.querySelector(".nx-app"), { timeout: 8000 }).then(() => "", () => " STILL LOADING after 8 s;");
const page = async (size, key, who = {}) => {
  const p = await open(B, S.url, { size, as: "super", store: { warehouseHub: "hub1" }, path: "/new.html", ...who });
  await calm(p); if (key && !(await p.evaluate(go, key))) throw new Error("no nav found"); await wait(600); await calm(p); await wait(700); return p;
};
/** Brings the n-th match to the middle, says what lies on its centre, and taps there. */
const tap = async (p, size, sel, n = 0) => {
  const at = await p.evaluate(async (sel, n) => { const e = [...document.querySelectorAll(sel)].filter((x) => x.getClientRects().length)[n]; if (!e) return null; e.scrollIntoView({ block: "center" }); await new Promise((r) => setTimeout(r, 250)); const r = e.getBoundingClientRect(), card = e.matches(".nx-item__tap"), x = r.x + (card ? 44 : r.width / 2), y = r.y + (card ? 34 : r.height / 2), t = document.elementFromPoint(x, y); return { x, y, off: !!e.disabled, free: !!t && (e.contains(t) || t.contains(e)) }; }, sel, n);
  if (!at) return "NOT ON THE PAGE"; if (size === "desktop") await p.mouse.click(at.x, at.y); else await p.touchscreen.tap(at.x, at.y);
  return `${at.off ? "SWITCHED OFF" : "on"}, ${at.free ? "free" : "COVERED"}`;
};
const title = (p) => p.evaluate((TOP) => { const t = document.querySelector(TOP); return (t?.querySelector(".nx-large h1") || t?.querySelector(".nx-nav__title"))?.textContent.trim() || ""; }, TOP).catch(() => "?");
const errs = (p) => (p.errors.length ? ` PAGE ERRORS: ${[...new Set(p.errors)].slice(0, 2).join(" | ").slice(0, 300)}` : "");
const wide = (p) => p.evaluate(() => (document.documentElement.scrollWidth > innerWidth + 1 ? " SCROLLS SIDEWAYS;" : "")).catch(() => "");

for (const size of sizes.split(",")) {
  const say = (n, t) => console.log(`${size} ${n}: ${typeof t === "string" ? t : JSON.stringify(t)}`);
  const shot = (p, n) => p.screenshot({ path: path.join(out, `${size}-${n.replace(/[^a-z0-9]+/gi, "_")}.png`) });
  const run = async (name, fn) => { if (!new RegExp(only).test(name)) return; const held = { p: null }; try { await fn(held); } catch (e) { bad++; say(name, `STOPPED ${e.message.split("\n")[0]}`); if (held.p) await shot(held.p, `${name}-stopped`).catch(() => {}); } if (held.p) await held.p.done().catch(() => {}); };

  await run("display", async (h) => {
    const p = (h.p = await page(size, "orders.display", { as: "warehouse", role: "warehouse" })); await shot(p, "display");
    say("display tags", (await p.evaluate((TOP) => [...document.querySelectorAll(`${TOP} [data-testid=display-size]`)].map((e) => `"${e.innerText.replace(/\u00a0/g, " ")}" ${Math.round(e.getBoundingClientRect().height)}px`).join(", "), TOP)) + (await wide(p)) + errs(p));
  });

  await run("restock", async (h) => {
    const p = (h.p = await page(size, "stock.restock")); const n = await p.evaluate(() => document.querySelectorAll("[aria-label=List] button").length); say("restock lists", String(n));
    for (let i = 0; i < Math.max(1, n); i++) {
      if (n) { await tap(p, size, "[aria-label=List] button", i); await wait(700); await calm(p); await wait(500); }
      const r = await p.evaluate((TOP) => {
        const t = document.querySelector(TOP), box = (e) => e.getBoundingClientRect(); const s = t.querySelector(".nx-scroll"); if (s) s.scrollTop = 0;
        const cards = [...t.querySelectorAll(".nx-row__t > .nx-clip2")].map((e) => { const c = getComputedStyle(e), sub = e.nextElementSibling; return { name: e.textContent, lines: Math.round(box(e).height / parseFloat(c.lineHeight)), cut: e.scrollHeight > e.clientHeight + 2, sub: sub?.textContent || "", under: sub ? box(sub).top >= box(e).bottom - 1 : null, subLines: sub ? Math.round(box(sub).height / parseFloat(getComputedStyle(sub).lineHeight)) : 0 }; });
        return { on: document.querySelector("[aria-label=List] [aria-pressed=true]")?.innerText.replace(/\s+/g, " "), chips: [...document.querySelectorAll("[aria-label=List] button")].map((b) => `${b.innerText.replace(/\s+/g, " ")} ${Math.round(box(b).width)}x${Math.round(box(b).height)}${b.scrollWidth > b.clientWidth + 1 ? " CUT" : ""}`), cards: cards.length, cut: cards.filter((c) => c.cut), wrong: cards.filter((c) => c.under === false || c.subLines > 1), first: cards.slice(0, 3) };
      }, TOP);
      say(`restock ${i}`, JSON.stringify(r) + (await wide(p)) + errs(p)); await shot(p, `restock-${i}`); await p.evaluate((TOP) => { const s = document.querySelector(`${TOP} .nx-scroll`); if (s) s.scrollTop = 420; }, TOP); await wait(400); await shot(p, `restock-${i}-down`);
    }
  });

  await run("order", async (h) => {
    const who = { as: "warehouse", role: "warehouse", store: { warehouseHub: "hub1", "tabState:warehouse": "queue" } };
    for (const [name, no] of [["nosize", "001"], ["pair", "090"], ["normal", "001"]]) {
      const p = (h.p = await page(size, "orders.queue", who));
      if (name === "nosize") { await p.evaluate((no) => window.__qa.set(`orders/${no}/size`, null), no); await wait(700); await shot(p, "order-nosize-0-queue"); }
      const how = await tap(p, size, `[data-order-card^="${no}"] .nx-item__tap`); await wait(1000); await calm(p); await shot(p, `order-${name}-1`);
      const feet = await p.evaluate((TOP) => [...document.querySelectorAll(`${TOP} .nx-foot button`)].map((b) => { const r = b.getBoundingClientRect(); return `${b.innerText.trim()}${b.disabled ? " (off)" : ""} ${Math.round(r.width)}x${Math.round(r.height)} to ${Math.round(r.bottom)}/${innerHeight}${b.scrollWidth > b.clientWidth + 1 ? " CUT" : ""}`; }).join(" | "), TOP);
      say(`order ${name}`, `row ${how}; title "${await title(p)}"; ${feet};${await wide(p)}${errs(p)}`);
      if (name !== "normal") {
        const s = await tap(p, size, `${TOP} .nx-foot [data-act=sent]`); await wait(1000); await shot(p, `order-${name}-2-sizes`);
        const z = await tap(p, size, ".nx-hold[data-open] .nx-sz, .nx-sheet .nx-sz", 1); await wait(800); await shot(p, `order-${name}-3-chosen`);
        const c = await tap(p, size, "[data-testid=confirm-send]"); await wait(1300); await shot(p, `order-${name}-4-sent`);
        say(`order ${name} sending`, `send ${s}; size ${z}; confirm ${c}; then title "${await title(p)}"; ${await p.evaluate((no) => { const o = window.__qa.get(`orders/${no}`); return `${o.status}, size sent ${o.sentSize}`; }, no)}${errs(p)}`);
      }
      await p.done(); h.p = null;
    }
  });

  await run("health", async (h) => {
    const p = (h.p = await page(size, "stock.health")); await shot(p, "health");
    const rows = await p.evaluate((TOP) => [...document.querySelectorAll(`${TOP} .nx-row`)].map((e) => ({ t: (e.querySelector(".nx-row__t > span")?.textContent || e.textContent).slice(0, 40), all: e.innerText.replace(/\s+/g, " ").slice(0, 110), arrow: !!e.querySelector(".nx-row__c"), button: e.tagName === "BUTTON" || e.tagName === "A", off: !!e.disabled })), TOP);
    await p.evaluate((TOP) => { const s = document.querySelector(`${TOP} .nx-scroll`); if (s) s.scrollTop = s.scrollHeight; }, TOP); await wait(400); await shot(p, "health-end"); await p.done(); h.p = null;
    say("health rows", `${rows.length}, with an arrow ${rows.filter((r) => r.arrow).length}; arrow but no button: ${rows.filter((r) => r.arrow && !r.button).map((r) => r.t).join(", ") || "none"}; button but no arrow: ${rows.filter((r) => !r.arrow && r.button).map((r) => r.t).join(", ") || "none"}; plain: ${rows.filter((r) => !r.arrow && !r.button).map((r) => r.t).join(", ")}`);
    let next = 0; await Promise.all([0, 1, 2].map(async () => { while (next < rows.length) { const i = next++, r = rows[i]; if (!r.arrow && !r.button) continue; await run(`health row ${i} ${r.t}`, async (g) => {
      const q = (g.p = await page(size, "stock.health")); const from = q.url(); const how = await tap(q, size, `${TOP} .nx-row`, i); await wait(1300); const slow = await calm(q).catch(() => ""); await wait(500);
      const now = await title(q), left = q.url() !== from ? ` LEFT for ${q.url().replace(S.url, "")};` : ""; const body = await q.evaluate((TOP) => (document.querySelector(TOP) || document.body).innerText.replace(/\s+/g, " ").slice(0, 170), TOP).catch(() => "?");
      say(`health row ${i}`, `[${r.all}] ${how};${slow}${left} ${now === "Inventory Health" && !left ? "NOTHING OPENED" : `opened "${now}"`}; ${body}${await wide(q)}${errs(q)}`); await shot(q, `health-${String(i).padStart(2, "0")}-${r.t}`);
    }); } }));
  });
}
await B.close(); S.close(); process.exit(bad ? 1 : 0);
