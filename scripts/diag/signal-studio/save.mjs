// node save.mjs <build dir> <picture path> <photo> : adds a clothing product from start to finish on made-up data and prints what was saved
import crypto from "node:crypto";
import { serve, launch, open } from "./drive.mjs";
const [dir, picture, photo] = process.argv.slice(2);
const s = await serve(dir), b = await launch();
const p = await open(b, s.url, { role: "admin", size: "iphone", wait: 1500 });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const tap = async (text) => {
  const ok = await p.evaluate((t) => {
    const e = [...document.querySelectorAll("button")].find((x) => x.getClientRects().length && x.textContent.trim() === t);
    e?.scrollIntoView({ block: "center" }); e?.click(); return !!e && !e.disabled;
  }, text);
  console.log("tap", text, ok); await pause(700);
};
const pick = async (start) => {
  const ok = await p.evaluate((v) => {
    for (const e of document.querySelectorAll("select")) {
      const o = [...e.options].find((x) => x.textContent.trim().toLowerCase().startsWith(v.toLowerCase()));
      if (!o) continue;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, o.value);
      e.dispatchEvent(new Event("change", { bubbles: true })); return true;
    }
    return false;
  }, start);
  console.log("pick", start, ok); await pause(700);
};
const type = async (start, text) => {
  const h = (await p.evaluateHandle((t) => [...document.querySelectorAll("input")].find((e) => e.getClientRects().length && e.placeholder.startsWith(t)), start)).asElement();
  if (h) { await h.click(); await h.type(text); }
  console.log("type", start, !!h);
};
await tap("Add Product"); await pick("T-shirt"); await tap("Continue");
const files = await p.$$("input[type=file]");
if (files.length) await files.at(-1).uploadFile(photo);
console.log("photo", files.length); await pause(3000);
await type("e.g. Nike Air", "Test Tee Blue"); await tap("M"); await tap("L"); await tap("Hub 2"); await pick("Hub 2");
await type("Stock price", "100"); await type("Retail price", "199");
console.log("quantity boxes", await p.evaluate(() => {
  const l = [...document.querySelectorAll("input")].filter((e) => e.getClientRects().length && !e.value && /numeric/.test(e.inputMode));
  for (const e of l) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "2"); e.dispatchEvent(new Event("input", { bubbles: true })); }
  return l.length;
}));
await pause(500);
console.log("still needed:", await p.evaluate(() => (document.body.innerText.match(/Still needed[^\n]*/) || ["nothing"])[0]));
await p.screenshot({ path: picture });
await tap("Save Product"); await pause(3000);
const writes = await p.evaluate(() => window.__writes || []);
const text = JSON.stringify(writes).replace(/data:image[^"]*/g, "<img>").replace(/17\d{11}/g, "<ms>").replace(/\d{4}-\d\d-\d\dT[\d:_.]+Z/g, "<t>");
console.log("writes", writes.length, "hash", crypto.createHash("sha1").update(text).digest("hex").slice(0, 10));
console.log(text.slice(0, 2500));
if (p.errors.length) console.log("errors", p.errors.slice(0, 3));
await b.close(); s.close();
