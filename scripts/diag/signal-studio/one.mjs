// node one.mjs <build dir> <screen name> <button text> [ms to wait] : presses one button on made-up data and prints what it read, wrote and called
import fs from "node:fs"; import { serve, launch, open } from "./drive.mjs";
const [dir, name, label, ms = "6000"] = process.argv.slice(2); const sc = JSON.parse(fs.readFileSync(new URL("./screens.json", import.meta.url))).find((s) => s.name === name); const s = await serve(dir), b = await launch();
const p = await open(b, s.url, { ...sc, wait: 1500 }); const click = (t) => p.evaluate((t) => { const e = [...document.querySelectorAll("button,[role=button],[role=tab],a,div,span,label")].filter((e) => e.textContent.trim().startsWith(t) && e.getClientRects().length).sort((x, y) => x.textContent.length - y.textContent.length)[0]; e?.click(); return !!e; }, t);
for (const c of sc.click || []) { await click(c); await new Promise((r) => setTimeout(r, 800)); }
const log = () => p.evaluate(() => ({ writes: window.__writes || [], keys: Object.keys(window).filter((k) => /^__/.test(k)), log: (window.__qa?.log || []).length, reads: Object.keys(window.__reads || {}) }));
const a = await log(); const hit = await click(label); await new Promise((r) => setTimeout(r, +ms)); const z = await log();
const w = JSON.stringify(z.writes.slice(a.writes.length)).replace(/17\d{11}/g, "<ms>").replace(/T\d\d[_:]\d\d[_:]\d\d[._]\d{3}Z/g, "<t>"); const crypto = await import("node:crypto");
console.log(JSON.stringify({ hit, writes: z.writes.length - a.writes.length, writeHash: crypto.createHash("sha1").update(w).digest("hex").slice(0, 10), newReads: z.reads.filter((r) => !a.reads.includes(r)).sort() }));
await b.close(); s.close();
