// ─── IS EVERY TAB OF TODAY'S APP REACHABLE IN THE NEW ONE? (S145-REDESIGN) ────
// tabs.mjs <build dir> [--only "Owner,Admin preset"] [--area orders,stock] [--tab "Card Slip"] [--out <file>] [--say]
// Run before every preview refresh. For each line of the live tab list it signs in as that kind of
// (made-up) person, presses its way to the tab in the new app, and on a "not built yet" page presses
// "Open in the Current App" and looks whether today's app really shows that tab. It presses; it does
// not read code. Writes docs/newapp/tab-check.tsv (with --only / --area the other lines are kept).
// Exits 1 when any line in the file is "no". "not on live" = in the list, but no one can see it today.
import fs from "node:fs"; import { fileURLToPath } from "node:url";
import { launch, open, serve } from "../signal-studio/drive.mjs";
import { SCREENS } from "../../../src/next/registry.js";
import { PLACE, liveLines } from "./live-tabs.mjs";
const args = process.argv.slice(2), dir = args[0]; const opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const only = opt("--only")?.split(","), tabs = opt("--tab")?.split(","), areas = opt("--area")?.split(","), say = args.includes("--say");
const OUT = opt("--out") || fileURLToPath(new URL("../../../docs/newapp/tab-check.tsv", import.meta.url));
if (!dir || !fs.existsSync(dir)) { console.error("tabs.mjs <build dir> [--only roles] [--area areas] [--out file]"); process.exit(2); }

// Which made-up account stands for a line. Conditions the plain preset does not meet are met by its "-plus" twin.
const NEEDS_MORE = /only if|delegate|stockRole admin/;
const accountFor = (l) => { const twin = (a) => (NEEDS_MORE.test(l.when) ? `${a}-plus` : a);
  if (/^Owner/.test(l.role)) return "super"; if (/^Admin/.test(l.role)) return twin("admin"); if (/^Warehouse/.test(l.role)) return twin("hubstaff"); if (/^Store/.test(l.role)) return twin("shopstaff"); return "grants"; };
// The tab this device "had open last" in today's app: never the one being asked for, so a button that only opens the screen is caught.
const LAST = { stock: ["duplicates", "transfer"], source: ["loc:concrete", "hub1refill"], warehouse: ["layby", "queue"], admin: ["specials", "taxonomy"] };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 6000) => { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch { v = null; } if (v || Date.now() > end) return v; await wait(120); } };
const inTop = (p, sel, press) => p.evaluate((sel, press) => { const t = document.querySelector(".nx-tabpane[data-on] .nx-screen[data-pos=top]"); const e = t && t.querySelector(sel); if (e && press) e.click(); return !!e; }, sel, press);
const tapNew = (p, sel) => until(() => inTop(p, sel, true), 5000);
const text = (p) => p.evaluate(() => document.body.innerText);
/** The smallest visible thing in today's app whose words begin with `label` (a count or a badge may follow). */
const old = (p, label, press) => p.evaluate((label, press) => {
  const words = (e) => (e.innerText || e.textContent || "").replace(/\s+/g, " ").trim(); const open = label.endsWith("*"), L = label.replace("*", "").toLowerCase();
  const fits = (t) => { t = t.toLowerCase(); if (!t.startsWith(L)) return false; const rest = t.slice(L.length); return open || /[(]$/.test(L) || /^\s*[·(▾▸]?\s*[\d,]*\s*[)]?$/.test(rest); };
  const all = [...document.querySelectorAll("button,[role=tab],[role=button],a,div,span")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && fits(words(e)) && (e.closest("button,[role=tab],[role=button],a") || getComputedStyle(e).cursor === "pointer"); });
  const e = all.map((x) => x.closest("button,[role=tab],[role=button],a") || x).filter((x) => fits(words(x)))[0]; if (e && press) e.click(); return !!e; }, label, press);
/** The screen's words without numbers and clocks, once they stop changing. */
const settled = async (p) => { let a = ""; for (let i = 0; i < 12; i++) { const b = (await text(p)).replace(/[\d:.,]+/g, ""); if (b === a) return b; a = b; await wait(300); } return a; };
const crashed = (t) => /hit an error|something went wrong|Quota/i.test(t);

const S = await serve(dir), B = await launch(); const start = Date.now(); const oldHome = {};
const freshOld = async (as) => { const p = await open(B, S.url, { as, wait: 300 }); await until(async () => (await text(p)).length > 60); const t = await settled(p); await p.done(); return t; };

/** The menu in the corner of the screen in front. */
const inMenu = async (p, title) => { if (!(await inTop(p, "[aria-haspopup=menu]", true))) return false; return until(() => p.evaluate((t) => { const e = [...document.querySelectorAll(".nx-mi")].find((x) => x.innerText.trim() === t); e?.click(); return !!e; }, title), 2500); };
/** Goes to a screen of the new app the way a person does. Answers null, or why not. */
async function go(p, key, place) {
  const area = key.split(".")[0];
  if (!place.saved) {
    if (!(await until(() => p.evaluate((a) => { const e = document.querySelector(`.nx-tab[data-tab=${a}]`); e?.click(); return !!e; }, area)))) return `no ${area} tab for this person`;
    await wait(250);
    if (place.hub) { if (!(await tapNew(p, `[data-hub=${place.hub}]`))) return `no ${place.hub} on the Orders tab`; await wait(450); }
  }
  if (key === "shop.browse" || key === `${area}.home` || place.saved) return null;
  if (!(await until(() => inTop(p, `[data-to="${key}"]`, true), area === "shop" ? 1200 : 5000)) && !(await inMenu(p, SCREENS[key].title))) return "no row or menu line for it";
  await wait(450); return null;
}
/** Gives the made-up owner a till, on every page this tab opens: Card Slip is only for an account that has one. */
const withTill = async (p) => { await p.evaluateOnNewDocument(() => { let q; Object.defineProperty(window, "__qa", { configurable: true, get: () => q, set: (v) => { q = v; queueMicrotask(() => v.set("users/qa-super/cardSlipTills", { "marathon-pe": { "till-1": true } })); } }); }); await p.reload({ waitUntil: "load" }); await wait(300); };
/** One tab as one person. { ok, built, how } */
async function check(as, place, till) {
  const key = place.at; if (!key) return { ok: false, built: false, how: place.why };
  const labels = place.press || [], last = {};
  for (const [k, [a, b]] of Object.entries(LAST)) { const mine = { stock: { Transfer: "transfer", Duplicates: "duplicates" }, source: { Concrete: "loc:concrete" }, warehouse: { Layby: "layby" }, admin: { Specials: "specials" } }[k][labels[0]]; const v = mine === a ? b : a; last[k === "admin" ? "marathon_admin_section" : `tabState:${k}`] = v; }
  if (place.saved) last["tabState:warehouse"] = "queue";   // a phone left on the queue itself
  if (place.hub) last.warehouseHub = place.saved ? place.hub : "hub1";
  const p = await open(B, S.url, { as, role: place.saved ? "warehouse" : null, store: last, path: "/new.html", wait: 300 });
  try {
    if (till) await withTill(p);
    if (!(await until(() => p.evaluate(() => !!document.querySelector(".nx-screen[data-pos=top]"))))) return { ok: false, built: false, how: `the new app did not open: ${JSON.stringify((await text(p)).slice(0, 80))}` };
    const why = await go(p, key, place); if (why) return { ok: false, built: false, how: why };
    await until(() => p.evaluate(() => (document.querySelector(".nx-tabpane[data-on] .nx-screen[data-pos=top]")?.innerText || "").length > 5));
    if (!(await inTop(p, "[data-testid=not-built]"))) {
      // Drawn by the new app. A sub-tab must be there to press too.
      const top = await p.evaluate(() => document.querySelector(".nx-tabpane[data-on] .nx-screen[data-pos=top]").innerText);
      if (crashed(await text(p))) return { ok: false, built: false, how: "the new screen shows an error" };
      if (key === "stock.home" || key === "products.home") return { ok: true, built: false, how: "its jobs are rows here; each is its own line" };
      const sub = !place.own && labels.length ? labels[labels.length - 1] : null;
      if (sub && !new RegExp(sub, "i").test(top)) return { ok: false, built: false, how: `drawn, but no "${sub}" on it` };
      if (say) console.log("      new:", JSON.stringify(top.slice(0, 90)));
      return { ok: true, built: true, how: "drawn by the new app" };
    }
    await inTop(p, "[data-testid=not-built] button", true);
    if (!(await until(() => p.evaluate(() => !/new\.html$/.test(location.pathname) && document.body.innerText.length > 40), 9000))) return { ok: false, built: false, how: "its button did not open today's app" };
    const before = await settled(p);
    if (say) console.log("      old:", JSON.stringify(before.slice(0, 90)));
    if (crashed(before)) return { ok: false, built: false, how: "today's app shows an error there" };
    if (before === (await (oldHome[as] ||= freshOld(as)))) return { ok: false, built: false, how: "its button only opens today's home" };
    let now = before;
    for (const [i, label] of labels.entries()) {
      if (!(await old(p, label, false))) return place.counted && i === labels.length - 1 ? { ok: true, built: false, how: `opens today's Refill History; "${label}" shows there only when there is one (none in the made-up data)`, partly: true } : { ok: false, built: false, how: `not built; its button opens today's app, but "${label}" is not there` };
      await old(p, label, true); await wait(350); const after = await settled(p);
      if (place.own && i === 0 && after !== now) return { ok: false, built: false, how: `not built; its button opens the right screen of today's app on the tab used last, not on ${label}` };
      now = after;
    }
    return { ok: true, built: false, how: place.own ? "not built; its button opens today's app on this tab" : labels.length ? "not built; its button opens today's app, with this tab on the screen" : "not built; its button opens it in today's app" };
  } catch (e) { return { ok: false, built: false, how: `stopped: ${e.message.slice(0, 100)}` }; } finally { await p.done(); }
}

const titleOf = (key) => { const a = { shop: "Shop", orders: "Orders", stock: "Stock", products: "Products", you: "You" }[key.split(".")[0]], t = SCREENS[key]?.title; return !t || /\.home$/.test(key) ? a : `${a} > ${t}`; };
const HEAD = ["role", "tab", "sub-tab", "where it is now", "reachable yes/no", "built yes/no"]; const id = (r) => r.slice(0, 3).join("\t");
const kept = new Map(fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").trim().split("\n").slice(1).map((l) => { const r = l.split("\t"); return [id(r), r]; }) : []);
const mine = (l) => { const area = PLACE[`${l.tab}|${l.sub}`]?.at?.split(".")[0] || "stock"; return !((only && !only.some((o) => l.role.startsWith(o))) || (areas && !areas.includes(area)) || (tabs && !tabs.some((t) => `${l.tab} > ${l.sub}`.startsWith(t)))); };
// Three pages of the one browser side by side; each tab once per account.
const seen = new Map(), rows = [], jobs = []; let checked = 0;
for (const l of liveLines().filter(mine)) { const place = PLACE[`${l.tab}|${l.sub}`], as = accountFor(l), k = `${as}|${l.tab}|${l.sub}`; if (!place || place.gone || seen.has(k)) continue; seen.set(k, null); jobs.push({ l, place, as, k }); }
const worker = async () => { for (let j = jobs.shift(); j; j = jobs.shift()) { const r = await check(j.as, j.place, j.as === "super" && /has a till/.test(j.l.when)); seen.set(j.k, r); console.log(r.ok ? (r.built ? "built" : "ok   ") : "NO   ", `${j.as}: ${j.l.tab}${j.l.sub === "-" ? "" : ` > ${j.l.sub}`}`, "|", r.how); } };
await Promise.all([worker(), worker(), worker()]);
for (const l of liveLines()) {
  const place = PLACE[`${l.tab}|${l.sub}`], me = [l.role, l.tab, l.sub]; 
  if (!mine(l)) { rows.push(kept.get(id(me)) || [...me, "not checked yet", "no", "no"]); continue; }
  checked += 1;
  if (!place) { rows.push([...me, "NOT IN live-tabs.mjs: a new tab, give it a place", "no", "no"]); continue; }
  const where = place.at ? `${titleOf(place.at)}${place.hub ? `, ${place.hub.replace("hub", "Hub ")}` : ""}` : "nowhere";
  if (place.gone) { rows.push([...me, `${where}. ${place.gone}`, "not on live", "no"]); continue; }
  const r = seen.get(`${accountFor(l)}|${l.tab}|${l.sub}`); rows.push([...me, `${where}: ${r.how}`, r.ok ? "yes" : "no", r.built ? "yes" : "no"]);
}
await B.close(); S.close();
fs.writeFileSync(OUT, `${[HEAD, ...rows].map((r) => r.join("\t")).join("\n")}\n`);
const n = (i, v) => rows.filter((r) => r[i] === v).length; const bad = n(4, "no");
console.log(`\n${checked} lines checked now in ${Math.round((Date.now() - start) / 1000)} s. In ${OUT}: ${rows.length} lines, ${n(4, "yes")} reachable, ${n(5, "yes")} built, ${n(4, "not on live")} not on live, ${bad} no.`);
process.exit(bad ? 1 : 0);
