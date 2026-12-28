// node names.mjs <build dir> <regex> : test screens (phone) whose visible text matches, so they can be kept out of shared pictures
import fs from "node:fs"; import { serve, launch, open } from "./drive.mjs";
const [dir, rx] = process.argv.slice(2); const s = await serve(dir), b = await launch(); const list = JSON.parse(fs.readFileSync(new URL("./screens.json", import.meta.url))); const total = list.length;
const work = async () => { for (let sc; (sc = list.shift()); ) { const p = await open(b, s.url, { ...sc, wait: 700 });
  for (const c of sc.click || []) await p.evaluate(async (t) => { [...document.querySelectorAll("button,[role=button],[role=tab],a,div,span,label")].filter((e) => e.textContent.trim().startsWith(t) && e.getClientRects().length).sort((x, y) => x.textContent.length - y.textContent.length)[0]?.click(); await new Promise((r) => setTimeout(r, 500)); }, c).catch(() => {});
  const m = await p.evaluate((rx) => [...new Set((document.body.innerText + " " + [...document.querySelectorAll("input,textarea")].map((e) => e.value).join(" ")).match(new RegExp(`.{0,40}(${rx}).{0,20}`, "gi")) || [])].slice(0, 4), rx); if (m.length) console.log(sc.name, JSON.stringify(m)); await p.done(); } };
await Promise.all([work(), work(), work(), work()]); console.log(total, "screens read"); await b.close(); s.close();
