// node outside.mjs <build dir> : opens three dialogs and taps the dimmed area at the very edge; each should close
import fs from "node:fs"; import { serve, launch, open } from "./drive.mjs";
const s = await serve(process.argv[2]), b = await launch(); const L = JSON.parse(fs.readFileSync(new URL("./screens.json", import.meta.url)));
const one = async (name, label, text, size) => { const sc = L.find((x) => x.name === name); const p = await open(b, s.url, { ...sc, size, wait: 1200 }); const click = (t) => p.evaluate((t) => { [...document.querySelectorAll("button,[role=button],[role=tab],a,div,span,label")].filter((e) => e.textContent.trim().startsWith(t) && e.getClientRects().length).sort((x, y) => x.textContent.length - y.textContent.length)[0]?.click(); }, t);
  for (const c of [...(sc.click || []), ...(label ? [label] : [])]) { await click(c); await new Promise((r) => setTimeout(r, 700)); }
  const up = () => p.evaluate((t) => document.body.innerText.toLowerCase().includes(t.toLowerCase()), text); const before = await up(); await p.mouse.click(4, 400); await new Promise((r) => setTimeout(r, 700)); console.log(size, name, "open:", before, "still open after tapping outside:", await up()); await p.done(); };
await Promise.all(["iphone", "desktop"].flatMap((z) => [one("warehouse-hub1-display-size", null, "Which size is going on the display", z), one("ai_studio", "↻ Regenerate", "What needs fixing", z), one("admin-users", "+ Add staff", "Lowercase, letters", z)]));
await b.close(); s.close();
