// node fields.mjs <build dir> <size> : every text box or list in every test screen that is taller than 54px, or shorter than 32px
import fs from "node:fs"; import { serve, launch, open } from "./drive.mjs";
const [dir, size = "iphone"] = process.argv.slice(2); const s = await serve(dir), b = await launch(); const list = JSON.parse(fs.readFileSync(new URL("./screens.json", import.meta.url))); const seen = new Set(); let n = 0;
const work = async () => { for (let sc; (sc = list.shift()); ) { const p = await open(b, s.url, { ...sc, size, wait: 700 });
  for (const c of sc.click || []) await p.evaluate(async (t) => { [...document.querySelectorAll("button,[role=button],[role=tab],a,div,span,label")].filter((e) => e.textContent.trim().startsWith(t) && e.getClientRects().length).sort((x, y) => x.textContent.length - y.textContent.length)[0]?.click(); await new Promise((r) => setTimeout(r, 500)); }, c).catch(() => {});
  const r = await p.evaluate(() => [...document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]),select")].filter((e) => e.getClientRects().length).map((e) => ({ k: `${e.tagName} ${e.getAttribute("aria-label") || e.placeholder || e.className}`.slice(0, 50), h: Math.round(e.getBoundingClientRect().height) })));
  n += r.length; for (const x of r) if ((x.h > 54 || x.h < 32) && !seen.has(x.k + x.h)) { seen.add(x.k + x.h); console.log(sc.name, x.h, x.k); } await p.done(); } };
await Promise.all([work(), work(), work()]); console.log(n, "boxes measured"); await b.close(); s.close();
