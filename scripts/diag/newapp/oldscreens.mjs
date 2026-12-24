// oldscreens.mjs : today's app after a lift, screen by screen, on made-up data only. WIP: see "Limits".
// Each screen is opened in a build from before the lift and one from after it. Its words, buttons, fields, reads,
// writes, errors and HTML must be the same.
//
// HOW TO RUN (from anywhere, through tools/heavyL)
//   heavyL node <checkout>/scripts/diag/newapp/oldscreens.mjs <build before> <build after> [size] ["filter"]
//   size    iphone (default), small, tablet, desktop ... (SIZES in ../signal-studio/drive.mjs)
//   filter  a pattern on the names, over ALL screens: "^(stock|admin-cost)". Without it: the screens lifted in 88c10200.
//   "before" must be a build without the lift, from the same data (scripts/diag/signal-studio/seed.js).
//
//   QA_DROP=users/x,stock_targets : takes these made-up rows out of both, when one build was made with more of them.
//
// HOW TO ADD A SCREEN: one line in MORE below. (../signal-studio/screens.json has about 120 already; look there first.)
//   { name, role | hash, store, size, steps: ["Button text", { type: "0123", into: "placeholder start" }], lift: "P25" }
//   role: the workspace; hash: "#admin/users"; store: localStorage, such as "tabState:stock".
//   { label: "..." } presses a button by its aria-label or title. A step presses the smallest visible thing whose text starts with those words. Do not press what saves or sends.
//
// WHAT IT SAYS
//   same         nothing differs (a screen that differs is opened twice more in both, and must be the same both times)
//                Each line ends with the first words on the page: see that it is the right room. Exit 0 = all the same,
//                3 = the same, but read the last lines, 1 = a difference or something not reached, 2 = nothing compared
//   DIFF         something does, listed below it
//   (left out: clocks with seconds, "5 s ago", exact times inside the page and in writes, the place of a moving price strip)
//   NOT REACHED  the screen turned out to be Home, a step found nothing to press, or changed nothing on the page: NOT PROVEN, whatever the comparison says
// Compared: words, buttons, fields, reads (which, not how often), writes and server calls with their values (not their order), errors, and the whole page as HTML.
// Limits: it compares what is there after opening; it does not press what writes. Same writes: writes.mjs.
import fs from "node:fs";
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [before, after, size = "iphone", filter = ""] = process.argv.slice(2);
const LIFTED = /^(admin(-(all-products|assign|categories|missing-prices|pricing|specials|taxonomy|add-product|product-detail|missing-prices-edit))?|ai[_-]studio.*|insights.*|customers?(_db|-list|-broadcast)?|broadcast_groups|source.*|marketing.*|house-styles|photo-replacement|concrete-products|warehouse-hub[23]-(clothing.*|cr-open))$/;
// Made-up rows the seed does not have. data: { path: value } goes into the page's own fake database after opening;
// answers: { name: value } is what a fake server call gives back (set before the page loads).
const WEB = { key: "online__9__0", checkId: "C1", kind: "online_pick", productId: "p9", productName: "Northpeak Golf Shirt", size: "XL", qty: 1, status: "open", ref: "KQZ", orderId: "9", lineIndex: 0, orderNumber: 2301, createdAt: Date.now() - 75 * 60e3 };
const BACK = { ...WEB, key: "online__9__0_r1__return", checkId: "R1", kind: "online_return", returnId: "0_1" };
const INTAKE = "settings/autosolve/intake/p1798000000000", MINE = { name: "Northpeak Trail", by: { uid: "qa-super" }, at: Date.now() };
const TAKE = { s1: { loc: "hub1", title: "Hub 1 refill required", lines: { 6: { size: "6", qty: 3 }, 10: { size: "10", qty: 2 } } } };
const SOLVED = { pid: "p1", name: "Northpeak Trail", msg: "2 pairs to Hub 1", byName: "Thandi M.", at: 1798000000000, status: "done" };
const PHOTO = { id: "m1", type: "photo", url: "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/shopify_publish%2Fqa%2Fone.jpg?alt=media", path: "shopify_publish/qa/one.jpg", source: "upload" };
// The seed's whole record of a product that is live, with a first photo at an address the store accepts (its own is a drawing, and adding is refused).
const LIVE = { state: "live", liveState: "live", cleanName: "Court Classic White", condition: "new", updatedAt: Date.now(), nominatedAt: Date.now(), media: [PHOTO] };
const MORE = [
  { name: "source-hub2-clothing-tab", role: "source", store: { "tabState:source": "clothing" } },
  { name: "display_checks-style-code", role: "display_checks", steps: ["Check Display", "+ ADD STYLE CODE"] },
  { name: "display_registration-labels", role: "display_registration", steps: [{ press: "Labels", tag: "button" }] },
  { name: "intake-steps", role: "stock", data: { [INTAKE]: { ...MINE, kind: "sneaker", status: "pending", steps: TAKE } } },
  { name: "intake-which-shop", role: "stock", data: { [INTAKE]: { ...MINE, kind: "sneaker", flow: "division", status: "ask" } } },
  { name: "intake-which-hub", role: "stock", data: { [INTAKE]: { ...MINE, kind: "sneaker", flow: "division", status: "pending", steps: {} } } },
  { name: "intake-nothing-to-move", role: "stock", data: { [INTAKE]: { ...MINE, kind: "clothing", status: "nothing", notice: "Trophy has no number for this category" } } },
  { name: "intake-put-back", role: "stock", data: { [INTAKE]: { ...MINE, kind: "sneaker", status: "done", steps: TAKE, done: { hub1: { 6: { qty: 1, at: Date.now() }, 10: { qty: 2, at: Date.now() } } } } } },
  { name: "website-strip-shop", role: "display_checks", data: { "displayChecks_active/marathon-pe/online__9__0": WEB, "displayChecks_active/marathon-pe/online__9__0_r1__return": BACK } },
  { name: "website-strip-central", role: "source", answers: { webShelfList: { ok: true, on: true, loc: "central", webRows: [WEB, BACK], checks: [], today: {} } }, must: "Website orders" },
  // Missing Products: hidden products do not change the list in front of them, so "quiet" (the hold step has to change the page instead).
  { name: "missing_products-hidden", role: "missing_products", quiet: true, data: { "settings/missingProductsHidden": { p1: { reason: "seasonal", at: 1798000000000 }, p9: { reason: null, at: 1797000000000 } } }, steps: [{ hold: "min-width: 44px" }] },
  { name: "missing_products-history-rows", role: "missing_products", quiet: true, data: { "settings/missingProductsSolved": { "1798000000000_a": { ...SOLVED, kind: "autosolve", requestIds: ["r1"], blockPath: "settings/autosolve/blocked/sneakers/x" }, "1798000000001_b": SOLVED, "1798000000002_c": { ...SOLVED, kind: "autosolve", status: "undone" } } }, steps: [{ press: "History", tag: "button" }] },
  // A product that is in publishing (another one refuses a new photo), its photo strip: a photo chosen, the AI card open, and what the strip hands to that card called as the card does.
  ...[["photo"], ["ai", {}], ["ai-replace", { call: "onReplace" }], ["ai-add", { call: "onAdd" }]].map(([n, c]) => ({ name: `shopify_publish-strip-${n}`, role: "shopify_publish", ...(c?.call === "onAdd" ? { quiet: true, data: { "shopify_publish/p1700000043728": LIVE } } : {}), steps: ["Live", "Northpeak Court Classic White", { label: "Photo 1" },
    ...(c ? [{ press: "✦ AI Studio", tag: "button" }] : []), ...(c?.call ? [{ call: c.call, card: "Close AI Studio" }] : [])] })),
  // Hub Clean-up opens inside Duplicates, from its second segment.
  { name: "stock-duplicates-hub", role: "hub_sneaker_count", steps: [{ press: "Hub count & displays", tag: "button" }] },
  { name: "admin-add-open", role: "admin", steps: [{ press: "Add Product", tag: "button" }] },
  { name: "ai-studio-regenerate", role: "ai_studio", steps: [{ label: "Open regenerate options" }] },
  { name: "customers-one", role: "customers_db", store: { "tabState:customers": "insights" }, steps: [{ after: "Most orders" }] },
  { name: "customer-found", role: "customer", steps: [{ type: "090", into: "000" }, { press: "Track", tag: "button" }] },
  { name: "customer-not-found", role: "customer", steps: [{ type: "987", into: "000" }, { press: "Track", tag: "button" }] },
  // newapp/join-2 (S145L-LIFT): the rooms behind the first page
  { name: "card_recon-terminals", role: "card_recon", steps: [{ label: "Terminal settings" }] },
  { name: "card_recon-terminal-add", role: "card_recon", steps: [{ label: "Terminal settings" }, { press: "Add a terminal", tag: "button" }] },
  { name: "card_slip-as-shop", role: "card_slip", as: "grants" },   // the slip screen needs a till of its own; the owner has none
  { name: "assistant-label-finder", role: "assistant", steps: [{ label: "Show the brand, size" }, { label: "Find by the tongue label" }] },
  { name: "stock-history-product", role: "stock", store: { "tabState:stock": "history" }, steps: [{ type: "Northpeak", into: "Search" }, "Northpeak Court Classic White"] },
  { name: "stock-setqty-product", role: "stock", store: { "tabState:stock": "setqty" }, steps: [{ type: "Northpeak", into: "Search" }, "Northpeak Court Classic White"] },
  { name: "stock-adjust-product", role: "stock", store: { "tabState:stock": "adjust" }, steps: [{ type: "Northpeak", into: "Search" }, "Northpeak Court Classic White"] },
  { name: "insights-overview", role: "insights", store: { "tabState:insights": "overview" } },
];
// Two folders with the same files inside would be "same" on everything.
const inside = (d) => fs.readdirSync(`${d}/assets`).sort().join() + fs.readFileSync(`${d}/index.html`, "utf8");
if (inside(before) === inside(after)) { console.log("STOP: the two builds are the same build, nothing would be compared"); process.exit(2); }
console.log(`before ${before}\nafter  ${after}`);
const known = [...JSON.parse(fs.readFileSync(new URL("../signal-studio/screens.json", import.meta.url), "utf8")), ...MORE];
const list = known.filter((s) => (filter ? new RegExp(filter).test(s.name) : LIFTED.test(s.name) || MORE.includes(s)));
if (!list.length) { console.log(`STOP: no screen has a name like ${filter}, nothing was compared`); process.exit(2); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const B = await launch(), S = [await serve(before), await serve(after)];
// Times go on while a page is open, and the price strip moves: none of that is a difference, or a press that did something.
const mask = (x) => x.replace(/\b20\d\d-\d\d-\d\dT[\d:.]+Z/g, "<time>").replace(/\b1[78]\d{11}\b/g, "<ms>").replace(/"m[a-z0-9]{8}[a-z0-9]{4,6}"/g, '"<new photo>"').replace(/(will-change: transform; transform: translateX\()[-\d.]+px/g, "$1<moving>")
  .replace(/\b\d\d:\d\d:\d\d(\.\d+)?\b/g, "<clock>").replace(/\d+\s*(s|sec|seconds?) ago/g, "now").replace(/blob:[^"')]+/g, "blob:");
const page = async (p) => mask(await p.evaluate(() => document.body.innerHTML + [...document.querySelectorAll("input,textarea")].map((e) => `${e.value}${e.checked}`)));
const busy = (p) => p.evaluate(() => window.__pending > 0 || /\b(Loading|Checking|Opening|Reading|Working)\b[^\n]*(…|\.\.\.)/i.test(document.body.innerText));
const settle = async (p) => { for (let i = 0; i < 8 && (await busy(p)); i += 1) await wait(500); };
const press = (p, step) => p.evaluate(({ press: t, tag, after, label }) => {
  const seen = (e) => e.getClientRects().length, all = (q) => [...document.querySelectorAll(q)].filter(seen), short = (a, b) => a.textContent.length - b.textContent.length;
  let el;
  if (after) { const head = all("div,span,h2,h3").filter((e) => e.textContent.trim().startsWith(after)).sort(short)[0]; el = head && all("button,[role=button],div").filter((e) => head.compareDocumentPosition(e) & 4 && !head.contains(e) && getComputedStyle(e).cursor === "pointer")[0]; }
  else if (label) el = all("button,[role=button]").find((e) => (e.getAttribute("aria-label") || e.title || "").startsWith(label));
  else el = all(tag || "button,[role=button],[role=tab],a,div,span,label").filter((e) => e.textContent.trim().startsWith(t)).sort(short)[0];
  el?.scrollIntoView({ block: "center" }); el?.click(); return !!el;
}, step);
async function see(url, sc) {
  const p = await open(B, url, { ...sc, size: sc.size || size, wait: 1800 }); let lost = "";
  if (sc.answers) {
    await p.evaluateOnNewDocument((a) => { for (const [k, v] of Object.entries(a)) Object.defineProperty(Object.prototype, k, { get: () => JSON.parse(JSON.stringify(v)), set(x) { Object.defineProperty(this, k, { value: x, writable: true, enumerable: true, configurable: true }); }, configurable: true }); }, sc.answers);
    await p.reload({ waitUntil: "load" }); await wait(1800);
  }
  if (process.env.QA_DROP) { await p.evaluate((l) => l.forEach((k) => window.__qa.set(k, null)), process.env.QA_DROP.split(",")); await wait(1200); }
  if (sc.data) {
    const was = await page(p); await p.evaluate((d) => { for (const [k, v] of Object.entries(d)) window.__qa.set(k, v); }, sc.data); await wait(1200);
    if (!sc.quiet && (await page(p)) === was) lost = "the made-up rows changed nothing on the page";
  }
  await settle(p);
  if (sc.must && !(await p.evaluate(() => document.body.innerText)).toLowerCase().includes(sc.must.toLowerCase())) lost = `not on the page: ${sc.must}`;
  for (const raw of sc.steps || sc.click || []) {
    const step = typeof raw === "string" ? { press: raw } : raw, name = step.type || step.press || (step.hold && "hold") || step.call || step.label || `under ${step.after}`; const was = await page(p); let ok = true;
    if (step.type) { const h = (await p.evaluateHandle((ph) => [...document.querySelectorAll("input,textarea")].find((e) => e.getClientRects().length && e.placeholder.startsWith(ph)), step.into || "")).asElement(); if (h) await h.type(step.type); else ok = false; } else if (step.call) ok = await p.evaluate(async ({ call, card }) => {   // the function a card was given, called with a made-up new photo
      const e = document.querySelector(`[aria-label="${card}"]`); let f = e && e[Object.keys(e).find((k) => k.startsWith("__reactFiber$"))]; while (f && typeof f.memoizedProps?.[call] !== "function") f = f.return; if (!f) return false;
      const url = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/shopify_publish%2Fqa%2Fgen_1.jpg?alt=media", more = { sha256: "a".repeat(64) }, src = f.memoizedProps.sourceUrl;
      const r = await Promise.race([call === "onAdd" ? f.memoizedProps[call](url, more) : f.memoizedProps[call](url, src, more), new Promise((x) => setTimeout(() => x("no answer"), 6000))]);
      (window.__log ||= []).push({ k: "call", name: `answer of ${call}`, value: String(r) }); return r !== "no answer";
    }, step); else if (step.hold) ok = await p.evaluate(async (st) => {   // a spot without words, opened by holding it
      const e = [...document.querySelectorAll("div")].find((x) => (x.getAttribute("style") || "").includes(st) && x.getClientRects().length && !x.innerText.trim() && x.style.touchAction === "pan-y"); if (!e) return false;
      e.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await new Promise((r) => setTimeout(r, 900)); e.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); return true;
    }, step.hold); else ok = await press(p, step);
    if (ok) await wait(800);
    if (!ok) { lost = `nothing to press: ${name}`; break; }
    if ((await page(p)) === was) { lost = `pressing changed nothing: ${name}`; break; }
  }
  await settle(p);
  const id = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;   // the made-up device gets a new id on every opening
  const s = await p.evaluate(() => ({ text: document.body.innerText.replace(/\d+\s*(s|sec|seconds?) ago/g, "now").replace(/\b\d\d:\d\d:\d\d\b/g, "<clock>"), buttons: [...document.querySelectorAll("button")].map((e) => `${e.textContent.trim() || e.getAttribute("aria-label") || "?"}${e.disabled ? " (off)" : ""}`).join("\n"), fields: [...document.querySelectorAll("input,textarea,select")].map((e) => `${e.placeholder || e.type}=${e.value}`).join("\n"), reads: Object.keys(window.__reads || {}).sort().join("\n"), writes: (window.__writes || []).map((w) => JSON.stringify(w)).sort().join("\n"),
    calls: (window.__log || []).filter((e) => /^(call|upload|auth|onDisconnect|rest|tx|tx-queued|deleteObject)$/.test(e.k)).map((e) => JSON.stringify(e)).sort().join("\n"),
    page: document.body.innerHTML.replace(/></g, ">\n<") + "\nticked " + [...document.querySelectorAll("input")].map((e) => e.checked).join() }));
  // times go on while a page is open
  for (const k of ["writes", "calls", "page"]) s[k] = mask(s[k]);
  // React writes a style again in another order when it changes one part of it after the first drawing: same parts, same look.
  s.page = s.page.replace(/ style="([^"]*)"/g, (all, t) => /(margin|padding|inset|border)-(inline|block|start|end)/.test(t) ? all : ` style="${t.replace(/&quot;.*?&quot;/g, (q) => q.replaceAll(";", "\u0001")).split(/;\s*/).filter(Boolean).sort().join("; ")}"`);
  if (!lost && (await p.evaluate(() => window.__pending > 0))) lost = "still busy after 4 seconds";
  if (!lost && (await busy(p))) lost = "still loading, or a word that says so";
  s.errors = [...new Set(p.errors)].join("\n"); for (const k of Object.keys(s)) s[k] = s[k].replace(id, "<device>"); await p.done(); return { ...s, lost };
}
// A room this person may not open shows Home instead: that is not the screen asked for.
const pair = (sc) => Promise.all([see(S[0].url, sc), see(S[1].url, sc)]);   // side by side: the same minute, and half the time
// Compared without its numbers ("12m ago"), for the same person and size, on EVERY opening.
const bare = (x) => `${x.text}\n${x.buttons}`.replace(/\d+/g, "#");
const homes = {}, home = (sc) => (homes[`${sc.as}|${sc.size}`] ||= pair({ as: sc.as, size: sc.size }).then((h) => h.map(bare)));
// An uncaught error only the new build has counts as a crash, even once. Blocked sound is the browser's.
const newError = (a, b) => b.errors.split("\n").some((e) => e && !a.errors.split("\n").includes(e) && !/NotAllowedError|play\(\)/.test(e));
const crashed = (x) => /hit an error|something went wrong/i.test(x.text);
async function both(sc) {
  const r = await pair(sc); if (/^(home|login)/.test(sc.name)) return r;
  const h = await home(sc); r.forEach((x, i) => { if (bare(x) === h[i]) x.lost ||= "this is Home, the screen did not open"; }); return r;
}
let bad = 0, unseen = 0; const twice = [], twins = [], seenPages = new Map();
for (const sc of list) {
  let a, b, again = "", crash = false;
  const differs = () => Object.keys(a).filter((k) => a[k] !== b[k]);
  try {
    [a, b] = await both(sc); crash = crashed(b) || crashed(a) || newError(a, b);
    // A minute can pass between the two ("12m ago"), and the browser may block sound once and not twice. So a screen that differs
    // is opened twice more, and must be the same BOTH times; it is named in the last line. A crash in any opening is a DIFF.
    if (!crash && differs().length) {
      const first = differs().join(", "), one = [a, b]; let clean = 0;
      for (let i = 0; i < 2; i += 1) { [a, b] = await both(sc); crash ||= crashed(b) || crashed(a) || newError(a, b); if (crash || differs().length) break; clean += 1; }
      if (clean === 2) { again = `(first opening differed in ${first}; the next two did not)`; twice.push(sc.name); } else if (!differs().length) [a, b] = one;
    }
  } catch (e) { unseen += 1; console.log("NOT REACHED", sc.name, String(e.message).slice(0, 200)); continue; }
  if (process.env.QA_SHOW) for (const [n, x] of [["before", a], ["after", b]]) console.log(`     ${n} writes ${x.writes || "none"}\n     ${n} calls ${x.calls || "none"}\n     ${n} ends with ${x.text.trim().split("\n").slice(-4).join(" / ")}`);
  const empty = b.text.trim().length < 40, diff = differs(), heading = b.text.split("\n").map((l) => l.trim()).filter((l) => l.length > 2 && !/^[←‹✕]/.test(l)).slice(0, 3).join(" / ").slice(0, 90);
  const twin = seenPages.get(bare(b)); if (twin) twins.push(`${sc.name} = ${twin}`); else seenPages.set(bare(b), sc.name);
  const word = crash || diff.length ? "DIFF" : a.lost || b.lost || empty ? "NOT REACHED" : "same"; if (word === "DIFF") bad += 1; if (word === "NOT REACHED") unseen += 1;
  console.log(word.padEnd(11), sc.name.padEnd(32), `${b.text.length} letters, ${b.buttons.split("\n").length} buttons, ${b.reads.split("\n").length} reads, ${b.calls ? b.calls.split("\n").length : 0} calls`, /"k":"(tx|tx-queued|deleteObject)"/.test(a.calls + b.calls) ? "TX" : "", again, a.lost || b.lost, `[${heading}]`, crash ? "CRASHED" : "", b.errors ? `errors: ${b.errors.slice(0, 200)}` : "", b.text.length < 200 ? JSON.stringify(b.text) : "");
  for (const k of diff) {
    const x = String(a[k]).split("\n"), y = String(b[k]).split("\n"); console.log(`     ${k}: only before ${JSON.stringify(x.filter((l) => !y.includes(l)).slice(0, 6))}, only after ${JSON.stringify(y.filter((l) => !x.includes(l)).slice(0, 6))}`);
    const at = x.findIndex((l, i) => l !== y[i]); console.log(`       first at line ${at}: before ${JSON.stringify(x.slice(at - 2, at + 3))}, after ${JSON.stringify(y.slice(at - 2, at + 3))}`); }
}
await B.close(); S.forEach((s) => s.close());
console.log(`${list.length} screens: ${list.length - bad - unseen} same, ${bad} different, ${unseen} not reached (not proven)`); if (twice.length) console.log(`differed once, then the same twice: ${twice.join(", ")}`)
// Two names, one page: right for some (the pickup display and the TV), but it can also mean a room did not open. Look at them.
if (twins.length) console.log(`the same page under two names, LOOK: ${twins.join("; ")}`);
process.exit(bad || unseen ? 1 : twice.length || twins.length ? 3 : 0);
