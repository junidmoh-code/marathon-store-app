// oldscreens.mjs : today's app after a lift, screen by screen, on made-up data only. WIP: see "Limits".
// Each screen is opened in a build from before the lift and one from after it. Its words, buttons, fields, reads,
// writes and errors must be the same.
//
// HOW TO RUN (from anywhere, through tools/heavyL)
//   heavyL node <checkout>/scripts/diag/newapp/oldscreens.mjs <build before> <build after> [size] ["filter"]
//   size    iphone (default), small, tablet, desktop ... (SIZES in ../signal-studio/drive.mjs)
//   filter  a pattern on the names, over ALL screens: "^(stock|admin-cost)". Without it: the screens lifted in 88c10200.
//   "before" must be a build without the lift, from the same data (scripts/diag/signal-studio/seed.js).
//
// HOW TO ADD A SCREEN: one line in MORE below. (../signal-studio/screens.json has about 120 already; look there first.)
//   { name, role | hash, store, size, steps: ["Button text", { type: "0123", into: "placeholder start" }], lift: "P25" }
//   role: the workspace; hash: "#admin/users"; store: localStorage, such as "tabState:stock".
//   A step presses the smallest visible thing whose text starts with those words. Do not press what saves or sends.
//
// WHAT IT SAYS
//   same         nothing differs
//   DIFF         something does, listed below it
//   NOT REACHED  a step found nothing to press, or changed nothing on the page: NOT PROVEN, whatever the comparison says
// Limits: it compares what is there after opening; it does not press what writes. Same writes: writes.mjs.
import fs from "node:fs";
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [before, after, size = "iphone", filter = ""] = process.argv.slice(2);
const LIFTED = /^(admin(-(all-products|assign|categories|missing-prices|pricing|specials|taxonomy|add-product|product-detail|missing-prices-edit))?|ai[_-]studio.*|insights.*|customers?(_db|-list|-broadcast)?|broadcast_groups|source.*|marketing.*|house-styles|photo-replacement|concrete-products|warehouse-hub[23]-(clothing.*|cr-open))$/;
const MORE = [
  { name: "admin-add-open", role: "admin", steps: [{ press: "Add Product", tag: "button" }] },
  { name: "ai-studio-regenerate", role: "ai_studio", steps: [{ press: "Regenerate", tag: "button" }] },
  { name: "customers-one", role: "customers_db", store: { "tabState:customers": "insights" }, steps: [{ after: "Most orders" }] },
  { name: "customer-found", role: "customer", steps: [{ type: "090", into: "000" }, "Track order"] },
  { name: "customer-not-found", role: "customer", steps: [{ type: "987", into: "000" }, "Track order"] },
  { name: "insights-overview", role: "insights", store: { "tabState:insights": "overview" } },
];
const known = [...JSON.parse(fs.readFileSync(new URL("../signal-studio/screens.json", import.meta.url), "utf8")), ...MORE];
const list = known.filter((s) => (filter ? new RegExp(filter).test(s.name) : LIFTED.test(s.name) || MORE.includes(s)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const B = await launch(), S = [await serve(before), await serve(after)];
const page = (p) => p.evaluate(() => document.body.innerHTML.length + document.body.innerText + [...document.querySelectorAll("input,textarea")].map((e) => e.value));
const press = (p, step) => p.evaluate(({ press: t, tag, after }) => {
  const seen = (e) => e.getClientRects().length, all = (q) => [...document.querySelectorAll(q)].filter(seen), short = (a, b) => a.textContent.length - b.textContent.length;
  let el;
  if (after) { const head = all("div,span,h2,h3").filter((e) => e.textContent.trim().startsWith(after)).sort(short)[0]; el = head && all("button,[role=button],div").filter((e) => head.compareDocumentPosition(e) & 4 && !head.contains(e) && getComputedStyle(e).cursor === "pointer")[0]; }
  else el = all(tag || "button,[role=button],[role=tab],a,div,span,label").filter((e) => e.textContent.trim().startsWith(t)).sort(short)[0];
  el?.scrollIntoView({ block: "center" }); el?.click(); return !!el;
}, step);
async function see(url, sc) {
  const p = await open(B, url, { ...sc, size: sc.size || size, wait: 1800 }); let lost = "";
  for (const raw of sc.steps || sc.click || []) {
    const step = typeof raw === "string" ? { press: raw } : raw, name = step.type || step.press || `under ${step.after}`; const was = await page(p); let ok = true;
    if (step.type) { const h = (await p.evaluateHandle((ph) => [...document.querySelectorAll("input,textarea")].find((e) => e.getClientRects().length && e.placeholder.startsWith(ph)), step.into || "")).asElement(); if (h) await h.type(step.type); else ok = false; } else ok = await press(p, step);
    if (ok) await wait(800);
    if (!ok) { lost = `nothing to press: ${name}`; break; }
    if ((await page(p)) === was) { lost = `pressing changed nothing: ${name}`; break; }
  }
  const id = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;   // the made-up device gets a new id on every opening
  const s = await p.evaluate(() => ({ text: document.body.innerText.replace(/\d+\s*(s|sec|seconds?) ago/g, "now"), buttons: [...document.querySelectorAll("button")].map((e) => `${e.textContent.trim() || e.getAttribute("aria-label") || "?"}${e.disabled ? " (off)" : ""}`).join("\n"), fields: [...document.querySelectorAll("input,textarea,select")].map((e) => `${e.placeholder || e.type}=${e.value}`).join("\n"), reads: Object.keys(window.__reads || {}).sort().join("\n"), writes: (window.__writes || []).map((w) => w.path || "update").sort().join("\n") }));
  s.errors = [...new Set(p.errors)].join("\n"); for (const k of Object.keys(s)) s[k] = s[k].replace(id, "<device>"); await p.done(); return { ...s, lost };
}
let bad = 0, unseen = 0;
for (const sc of list) {
  let a, b; try { a = await see(S[0].url, sc); b = await see(S[1].url, sc); } catch (e) { unseen += 1; console.log("NOT REACHED", sc.name, String(e.message).slice(0, 200)); continue; }
  const crash = /hit an error/i.test(b.text), empty = b.text.trim().length < 40, diff = Object.keys(a).filter((k) => a[k] !== b[k]);
  const word = crash || diff.length ? "DIFF" : b.lost || empty ? "NOT REACHED" : "same"; if (word === "DIFF") bad += 1; if (word === "NOT REACHED") unseen += 1;
  console.log(word.padEnd(11), sc.name.padEnd(32), `${b.text.length} letters, ${b.buttons.split("\n").length} buttons, ${b.reads.split("\n").length} reads`, b.lost, crash ? "CRASHED" : "", b.errors ? `errors: ${b.errors.slice(0, 200)}` : "", b.text.length < 200 ? JSON.stringify(b.text) : "");
  for (const k of diff) { const x = String(a[k]).split("\n"), y = String(b[k]).split("\n"); console.log(`     ${k}: only before ${JSON.stringify(x.filter((l) => !y.includes(l)).slice(0, 6))}, only after ${JSON.stringify(y.filter((l) => !x.includes(l)).slice(0, 6))}`); }
}
await B.close(); S.forEach((s) => s.close());
console.log(`${list.length} screens: ${list.length - bad - unseen} same, ${bad} different, ${unseen} not reached (not proven)`); process.exit(bad || unseen ? 1 : 0);
