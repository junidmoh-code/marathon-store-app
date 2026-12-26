// node shots.mjs <build dir> <out dir> <size,size> [name filter] : one screenshot per screen in screens.json
import fs from "node:fs"; import { SUPER_ADMIN_EMAILS } from "../../../src/config/superAdmins.js"; import { serve, launch, open } from "./drive.mjs";
const [dir, out, sizes = "iphone", filter = "", skin = "day"] = process.argv.slice(2);
const OWNERS = SUPER_ADMIN_EMAILS.map((e) => e.split("@")[0]);
const list = JSON.parse(fs.readFileSync(new URL("./screens.json", import.meta.url))).filter((s) => new RegExp(filter).test(s.name));
fs.mkdirSync(out, { recursive: true }); const s = await serve(dir); const b = await launch(); const rep = [];
const jobs = sizes.split(",").flatMap((size) => list.map((sc) => ({ size, sc })));
const work = async () => { for (let j; (j = jobs.shift()); ) await one(j.size, j.sc); };
async function one(size, sc) {
  const p = await open(b, s.url, { ...sc, size, store: { marathon_skin: skin, ...(sc.store || {}) } });
  try {
    for (const c of sc.tap || []) { await p.evaluate((q) => { const e = document.querySelector(q); if (!e) throw new Error("no " + q); e.click(); }, c); await new Promise((r) => setTimeout(r, 600)); }
    for (const c of sc.click || []) { await p.evaluate((t) => { const el = [...document.querySelectorAll("button,[role=button],[role=tab],a,div,span,label")].filter((e) => e.textContent.trim().startsWith(t) && e.getClientRects().length).sort((a, b) => a.textContent.length - b.textContent.length || (b.tagName === "BUTTON") - (a.tagName === "BUTTON"))[0]; if (!el) throw new Error("not found: " + t); el.click(); }, c); await new Promise((r) => setTimeout(r, 600)); }
  } catch (e) { p.errors.push(String(e.message)); }
  const m = await p.evaluate(() => ({ overflowX: document.documentElement.scrollWidth - innerWidth, text: document.body.innerText.length, missing: Object.entries(window.__reads || {}).filter(([, v]) => !v).map(([k]) => k), writes: (window.__writes || []).length }));
  // pictures get shared: the signed-in account's own name is swapped for "owner"
  await p.evaluate((names) => { const re = new RegExp(`(${names.join("|")})(@[\\w.-]+)?`, "gi"); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let t; (t = w.nextNode()); ) if (re.test(t.data)) t.data = t.data.replace(re, "owner"); document.querySelectorAll("input,textarea").forEach((i) => { if (re.test(i.value)) i.value = "owner"; }); }, OWNERS);
  await p.evaluate(() => document.activeElement?.blur?.());   // a script's click shows a focus ring that a finger does not
  await p.screenshot({ path: `${out}/${sc.name}.${size}.${skin}.png` }); rep.push({ name: sc.name, size, ...m, errors: p.errors }); await p.done();
}
await Promise.all([work(), work(), work(), work()]);
await b.close(); s.close(); fs.writeFileSync(`${out}/report.${skin}.${sizes.replace(/,/g, "-")}.json`, JSON.stringify(rep, null, 1));
for (const r of rep.sort((x, y) => x.name.localeCompare(y.name)).filter((r) => r.overflowX > 0 || r.errors.length)) console.log(r.name, r.size, "overflow", r.overflowX, "text", r.text, "errors", r.errors.length ? r.errors.slice(0, 2).join(" | ").slice(0, 260) : 0);
console.log(`${rep.length} screenshots, ${rep.filter((r) => r.errors.length).length} with errors, ${rep.filter((r) => r.overflowX > 0).length} with sideways overflow`);
