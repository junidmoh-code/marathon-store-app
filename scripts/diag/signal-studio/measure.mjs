// node measure.mjs <build dir> <hash> <size> <button label> : prints what moved, and by how much, when one button is pressed
import { serve, launch, open } from "./drive.mjs";
const [dir, hash, size, label] = process.argv.slice(2); const s = await serve(dir), b = await launch(); const p = await open(b, s.url, { hash, size });
const read = () => p.evaluate(() => ({ y: scrollY, h: document.documentElement.scrollHeight, els: [...document.querySelectorAll("form,[data-section],[data-loc],button,input")].slice(0, 14).map((e) => { const r = e.getBoundingClientRect(); return `${e.tagName} ${(e.getAttribute("aria-label") || e.dataset.loc || e.dataset.section || e.textContent).slice(0, 24)} y${r.top.toFixed(1)} h${r.height.toFixed(1)}`; }) }));
console.log(await read()); await p.click(`[aria-label="${label}"]`); await new Promise((r) => setTimeout(r, 600)); console.log(await read()); await b.close(); s.close();
