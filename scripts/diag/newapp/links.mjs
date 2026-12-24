// ─── EVERY ADDRESS, ALERT LINK AND SAVED ROLE, AND SIGNING IN (S145-REDESIGN) ─
// links.mjs <build dir> [links|roles|signin ...]      made-up data only; exits 1 on any FAIL
// Opens the new app the way an email, an alert or a phone that was left on a screen does, looks which
// screen comes up, presses "Open in the Current App" where it is not built, and checks today's app
// shows what the same link shows there. The list of addresses is engine/root.jsx, push/deepLink.js,
// cardrecon/portalAssign.js, utils/missingProductsRoute.js and functions/bfCandidates/alerts.cjs.
import fs from "node:fs";
import { launch, open, serve } from "../signal-studio/drive.mjs";
import { SCREENS } from "../../../src/next/registry.js";
const [dir, ...only] = process.argv.slice(2); if (!dir || !fs.existsSync(dir)) { console.error("links.mjs <build dir> [links|roles|signin]"); process.exit(2); }
const want = (n) => !only.length || only.includes(n);
const S = await serve(dir), B = await launch(); let bad = 0, n = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 6000) => { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch { v = null; } if (v || Date.now() > end) return v; await wait(120); } };
const text = (p) => p.evaluate(() => document.body.innerText);
const plain = (t) => t.replace(/[\d:.,]+/g, "").replace(/\s+/g, " ").trim();
const settled = async (p) => { let a = ""; for (let i = 0; i < 12; i++) { const b = plain(await text(p)); if (b && b === a) return b; a = b; await wait(300); } return a; };
const say = (ok, name, how) => { n += 1; if (!ok) bad += 1; console.log(ok ? "ok  " : "FAIL", name, "|", how); };
const top = (p) => p.evaluate(() => { const t = document.querySelector(".nx-tabpane[data-on] .nx-screen[data-pos=top]"); if (!t) return null; return { title: (t.querySelector("h1")?.innerText || t.innerText.split("\n")[0] || "").trim(), notBuilt: !!t.querySelector("[data-testid=not-built]"), text: t.innerText.slice(0, 160) }; });
const isOld = (p) => p.evaluate(() => !/new\.html$/.test(location.pathname) && document.body.innerText.length > 40);

// Three pages of the one browser side by side.
const jobs = []; const link = (...a) => { jobs.push(a); };
const run = async () => { const w = async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await tryLink(...j); }; await Promise.all([w(), w(), w()]); };
const START = 60;   // how much of the two screens is compared: further down, pictures and counts may still be loading
/** key: the screen it must open, or null when this person may not have it. */
async function tryLink(name, { as, hash = "", role = null, store = {}, key, live = false }) {
  const o = await open(B, S.url, { as, role, store, hash, wait: 300 }); await until(async () => (await text(o)).length > 40); await until(async () => !/Loading…/.test(await text(o)), 4000); const old = await settled(o); await o.done();
  const p = await open(B, S.url, { as, role: live ? null : role, store: live ? {} : store, hash: live ? "" : hash, path: "/new.html", wait: 300 });
  try {
    await until(() => top(p)); if (live) { await wait(600); await p.evaluate((h) => { location.hash = h; }, hash); }
    await wait(900); const t = await top(p); if (!t) return say(!key, name, `no screen: ${JSON.stringify((await text(p)).slice(0, 80))}`);
    if (!key) return say(true, name, `stays on "${t.title}"; today's app shows ${JSON.stringify(old.slice(0, 60))}`);
    const title = SCREENS[key]?.title; if (t.title !== title) return say(false, name, `opens "${t.title}", should open "${title}" (${key}); today's app shows ${JSON.stringify(old.slice(0, 60))}`);
    if (!t.notBuilt) return say(true, name, `opens "${title}", drawn by the new app`);
    await p.evaluate(() => document.querySelector(".nx-tabpane[data-on] .nx-screen[data-pos=top] [data-testid=not-built] button").click());
    if (!(await until(() => isOld(p), 9000))) return say(false, name, "its button did not open today's app");
    let got = await settled(p); const alike = () => got.slice(0, START) === old.slice(0, START);
    for (let i = 0; i < 12 && !alike(); i++) { await wait(400); got = plain(await text(p)); }   // one of the two was still loading
    const same = alike(); return say(same, name, same ? `opens "${title}"; its button shows the same as this link in today's app` : `opens "${title}", but its button shows ${JSON.stringify(got.slice(0, 70))}, this link in today's app shows ${JSON.stringify(old.slice(0, 70))}`);
  } catch (e) { say(false, name, `stopped: ${e.message.slice(0, 120)}`); } finally { await p.done(); }
}

if (want("links")) {
  for (const [h, key] of [["#admin/users", "you.team"], ["#admin/users/qa-u4", "you.team"], ["#admin/notifications", "you.alerts"], ["#admin/cost", "you.cost"], ["#admin/cost/", "you.cost"], ["#admin/mirror", "you.mirror"], ["#admin/network", "you.network"], ["#admin/online-orders", "orders.online"], ["#admin/shipping", "you.shipping"], ["#admin/devices", "you.devices"],
    ["#new-arrivals", "products.arrivals"], ["#black-friday", "products.bf"], ["#bf-candidates", "products.bf.candidates"], ["#house-styles", "products.settings.styles"], ["#house-styles/concrete", "products.settings.styles"], ["#photo-replacement", "products.photos.replace"], ["#concrete-products", "products.concrete"], ["#bf-sale-list", "shop.retag"], ["#missing-products", "stock.missing"], ["#inventory-health/missing-products", "stock.missing"], ["#card-assign=0000NEW1", "you.cards"]]) link(`owner ${h}`, { as: "super", hash: h, key });
  link("grants #new-arrivals (the 09:30 email)", { as: "grants", hash: "#new-arrivals", key: "products.arrivals" });
  for (const [as, h] of [["shopstaff", "#bf-sale-list/marathon-pe"], ["hubstaff", "#bf-sale-list/hub2"], ["hubstaff", "#photo-replacement"]]) link(`${as} ${h}`, { as, hash: h, key: !h.startsWith("#bf") ? "products.photos.replace" : as === "shopstaff" ? "shop.retag" : "you.retag" });
  for (const h of ["#admin/cost", "#black-friday", "#admin/users"]) link(`hubstaff ${h} (not allowed)`, { as: "hubstaff", hash: h, key: null });
  link("owner #admin/cost while the app is open", { as: "super", hash: "#admin/cost", key: "you.cost", live: true });
  link("shopstaff #bf-sale-list/marathon-pe while the app is open", { as: "shopstaff", hash: "#bf-sale-list/marathon-pe", key: "shop.retag", live: true });
  for (const [hub, tab, key] of [["hub1", "queue", "orders.queue"], ["hub2", "queue", "orders.queue"], ["hub2", "clothing", "orders.refills"], ["hub2", "refills", "orders.display"], ["hub1", "layby", "orders.layby"], ["hub1", "concrete", "orders.concrete"], ["hub3", "marathon", "orders.pulls"]]) link(`alert: order, ${hub}, ${tab}`, { as: "hubstaff", hash: `&push=order&hub=${hub}&tab=${tab}`, key });
  for (const tab of ["hub1refill", "clothing", "loc:hub3", "refillhistory"]) link(`alert: refill, ${tab}`, { as: "hubstaff", hash: `&push=refill&tab=${encodeURIComponent(tab)}`, key: tab === "refillhistory" ? "stock.restock.history" : "stock.restock" });
}
if (want("links")) await run();
if (want("roles")) {
  // A phone that was left on this screen of today's app. The owner has no till. Returns has no card any more: it opens only from its saved role (src/next/screens/P06-returns-gate.js).
  const seen = new Set(); for (const [key, x] of Object.entries(SCREENS)) { if (!x.role || seen.has(x.role)) continue; seen.add(x.role);
    const first = { warehouse: "orders.queue", admin: "products.list", stock: "stock.transfer", card_slip: null }; const to = x.role in first ? first[x.role] : key; link(`owner, left on ${x.role}`, { as: "super", role: x.role, store: x.role === "warehouse" ? { warehouseHub: "hub1" } : {}, key: to }); }
}
if (want("roles")) await run();
if (want("signin")) {
  const click = (p, re) => p.evaluate((src) => { const e = [...document.querySelectorAll("button")].find((x) => new RegExp(src, "i").test(x.innerText.trim())); e?.click(); return !!e; }, re);
  const shows = (p, re, ms = 5000) => until(async () => re.test(await text(p)), ms);
  const type = async (p, i, words) => { const box = (await p.$$(".nx-signin input"))[i]; await box.click(); await box.type(words); };
  const asks = async (name, p, re) => say(!!(await shows(p, re)), name, JSON.stringify(plain(await text(p)).slice(0, 110)));
  { const p = await open(B, S.url, { as: "none", path: "/new.html" }); await asks("signed out: the sign-in screen", p, /Sign in with your username/);
    await type(p, 0, "thandi"); await type(p, 1, "2468"); await click(p, "^Sign In$"); say(!!(await until(() => top(p))), "username and PIN open the app", JSON.stringify((await top(p))?.title)); await p.done(); }
  { const p = await open(B, S.url, { as: "none", path: "/new.html" }); await until(() => p.$(".nx-signin")); await type(p, 0, "thandi"); await type(p, 1, "0000"); await click(p, "^Sign In$"); await asks("a wrong PIN (0000 in the made-up data) says so", p, /Wrong username or PIN/); await p.done(); }
  { const p = await open(B, S.url, { as: "none", hash: "#admin", path: "/new.html" }); await asks("signed out, #admin: the owner's sign-in", p, /Owner Sign In/); await click(p, "^Cancel$"); await asks("Cancel goes back to the sign-in screen", p, /Sign in with your username/);
    await click(p, "Owner: Sign In"); await asks("its own button opens the owner's sign-in", p, /Owner Sign In/); await click(p, "Sign In with Google"); say(!!(await until(() => top(p))), "Google sign-in opens the app", `${JSON.stringify((await top(p))?.title)}, address now ${JSON.stringify(await p.evaluate(() => location.hash))}`); await p.done(); }
  { const p = await open(B, S.url, { as: "hubstaff", hash: "#admin", path: "/new.html" }); await asks("staff signed in, #admin: the owner's sign-in", p, /Owner Sign In/); await click(p, "^Cancel$"); say(!!(await until(() => top(p))), "Cancel gives the staff member their app back", JSON.stringify((await top(p))?.title));
    await p.evaluate(() => { location.hash = "#admin"; }); await asks("the same while the app is open", p, /Owner Sign In/); await p.done(); }
  { const p = await open(B, S.url, { as: "super", hash: "#admin", path: "/new.html" }); say(!!(await until(() => top(p))), "owner signed in, #admin: just the app", JSON.stringify((await top(p))?.title)); await p.done(); }
}
await B.close(); S.close(); console.log(`\n${n} checked, ${bad} FAILED`); process.exit(bad ? 1 : 0);
