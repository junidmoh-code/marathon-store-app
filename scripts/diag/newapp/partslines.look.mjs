// partslines.look.mjs <made-up build dir> <new pictures dir> : the photo viewer with a studio photo (it loads, it does not
// load), the photo wall on a computer, and Restock's "N new" bar. Made-up data; photos of our storage are answered here.
import fs from "node:fs"; import path from "node:path";
import { launch, open, serve } from "../signal-studio/drive.mjs";
const [dir, out] = process.argv.slice(2);
if (!out || fs.existsSync(out)) { console.error("choose a new pictures folder"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const S = await serve(dir), B = await launch(); const wait = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0;
const is = (what, ok, more = "") => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", what, more); };
const PIC = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><ellipse cx="300" cy="330" rx="230" ry="90" fill="#3563a8"/><ellipse cx="300" cy="440" rx="220" ry="14" fill="#0002"/></svg>`);
const TILE = (id) => `https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/products%2F${id}%2Fstudio-wall.png?alt=media`;
const answer = async (p, base, broken = false) => { p.removeAllListeners("request"); p.on("request", (r) => { const u = r.url(); if (u.startsWith(base) || /^(data|blob):/.test(u)) return r.continue(); const h = { "access-control-allow-origin": "*" };
  if (/wall-manifest/.test(u)) return r.respond({ status: 200, contentType: "application/json", headers: h, body: JSON.stringify({ tiles: p.tiles || {} }) }); if (!broken && /studio-wall/.test(u)) return r.respond({ status: 200, contentType: "image/svg+xml", headers: h, body: PIC }); return r.abort(); }); };
const top = "document.querySelector('.nx-tabpane[data-on] .nx-screen[data-pos=top]')";
const click = async (p, sel, n = 0) => { const ok = await p.evaluate((sel, n) => { const e = [...document.querySelectorAll(sel)].filter((x) => x.getBoundingClientRect().width && !x.closest("[inert]"))[n]; e?.scrollIntoView({ block: "center" }); e?.click(); return !!e; }, sel, n); if (!ok) is(`found ${sel}`, false); await wait(700); };
const pic = async (p, n) => { await wait(300); await p.screenshot({ path: path.join(out, `${n}.png`) }); };
const title = (p) => p.evaluate(() => [...document.querySelectorAll("#nx-covers *")].filter((e) => !e.children.length).map((e) => e.textContent).find((t) => /^(\d+ of \d+|Photo)/.test(t)) || "");
const end = async (p, name) => { is(`${name}: no page errors`, !p.errors.length, [...new Set(p.errors)].slice(0, 3).join(" | ")); await p.done(); };

const first = (p) => p.evaluate(() => { const r = document.querySelector(".nx-prow[data-product], .nx-prow [data-product], [data-product]"); return r?.dataset.product || r?.closest("[data-product]")?.dataset.product || null; });
for (const [size, broken] of [["small", false], ["iphone", false], ["iphone", true]]) {
  const name = `viewer ${size}${broken ? ", studio photo does not load" : ""}`, p = await open(B, S.url, { size, as: "assistant", path: "/new.html", wait: 1800 }); await answer(p, S.url, broken);
  const id = await p.evaluate(() => Object.values(window.__qa.get("products") || {}).find((x) => x.photoUrl && (x.productType || "sneaker") === "sneaker" && document.body.textContent.includes(x.name))?.id || null);
  is(`${name}: a product on the screen`, !!id); await p.evaluate((id, u) => { const x = window.__qa.get(`products/${id}`); window.__qa.set(`products/${id}`, { ...x, studioPhotoUrl: u, gallery: Object.values(window.__qa.get("products")).filter((y) => y.photoUrl && y.photoUrl !== x.photoUrl).slice(0, 2).map((y) => y.photoUrl) }); }, id, TILE(id)); await wait(900);
  const nm = await p.evaluate((id) => window.__qa.get(`products/${id}`).name, id);
  await p.evaluate((nm) => { const row = [...document.querySelectorAll(".nx-prow")].find((e) => e.textContent.includes(nm)); row?.scrollIntoView({ block: "center" }); row?.querySelector('button[aria-label^="View"]')?.click(); }, nm); await wait(1100);
  const t = await title(p); is(`${name}: title`, broken ? t === "1 of 3" : t === "1 of 4 · Studio", t); await pic(p, `viewer-${size}${broken ? "-broken" : ""}`);
  if (!broken) { await click(p, '[aria-label="Next"]'); const t2 = await title(p); is(`${name}: next`, t2 === "2 of 4 · Original", t2); await click(p, '[aria-label="Previous"]'); await click(p, '[aria-label="Previous"]'); const t3 = await title(p); is(`${name}: round the end`, t3 === "4 of 4", t3); }
  await end(p, name);
}
{
  const p = await open(B, S.url, { size: "desktop", as: "assistant", path: "/new.html", wait: 1500 }); p.removeAllListeners("request"); p.tiles = {};
  const ids = await p.evaluate(() => Object.values(window.__qa.get("products") || {}).filter((x) => (x.productType || "sneaker") === "sneaker").slice(0, 400).map((x) => x.id)); ids.filter((_, k) => k % 2 === 0).forEach((id) => { p.tiles[id] = { v: 1 }; });
  await answer(p, S.url); await p.goto(`${S.url}/new.html?as=assistant&view=wall`, { waitUntil: "load" }); await wait(2500);
  const n = await p.evaluate(() => ({ wall: document.querySelectorAll(".nx-wall__b").length, tiles: document.querySelectorAll(".nx-wall__b .sw-gen img").length, seen: [...document.querySelectorAll(".nx-wall__b .sw-gen img")].filter((e) => e.complete && e.naturalWidth && getComputedStyle(e).opacity === "1").length }));
  is("wall: tiles drawn", n.wall > 0 && n.tiles > 0 && n.seen > 0, JSON.stringify(n)); await pic(p, "wall"); await end(p, "wall");
}
for (const size of ["small", "iphone"]) {
  const name = `restock ${size}`, p = await open(B, S.url, { size, as: "super", path: "/new.html", wait: 1800 });
  await click(p, ".nx-tab[data-tab=stock]"); await click(p, "[data-to='stock.restock']"); await wait(1200);
  const rows = () => p.evaluate((top) => [...eval(top).querySelectorAll("[data-row]")].map((e) => [e.dataset.row, Math.round(e.getBoundingClientRect().top)]), top); const was = await rows(); is(`${name}: rows on the list`, was.length > 0, String(was.length));
  // A copy of a request on the list, for another product. It keeps the time it was raised (a newer one waits for the release at
  // 06:00 or 14:00), and a size the hub already holds is no work, so products are tried until one is.
  const tries = await p.evaluate((k) => { const all = window.__qa.get("refill_requests") || {}, id = Object.keys(all).find((x) => k.includes(`req:${x}`)); if (!id) return []; const r = all[id], P = Object.values(window.__qa.get("products")), type = P.find((x) => x.id === r.productId)?.productType;
    const has = new Set(Object.values(all).filter((x) => x.status === "open" && x.requestingLocation === r.requestingLocation).map((x) => x.productId)); return P.filter((x) => !has.has(x.id) && x.productType === type && x.photoUrl && (x.sizes || []).length).slice(0, 8).flatMap((x) => x.sizes.slice(0, 3).map((size) => ({ name: `${x.name}, size ${size}`, r: { ...r, productId: x.id, size } }))); }, was.map((x) => x[0]));
  is(`${name}: something to add`, tries.length > 0, String(tries.length)); let seen = false, made = "";
  for (const t of tries) { await p.evaluate((r) => window.__qa.set("refill_requests/qa-new-row", r), t.r); seen = await p.waitForSelector("[data-act=show-new]", { timeout: 1500 }).then(() => true, () => false); if (seen) { made = t.name; break; } }
  is(`${name}: the bar comes`, seen, made);
  if (seen) { await p.evaluate(() => document.querySelector("[data-act=show-new]").click()); is(`${name}: a tap at once does nothing`, await p.evaluate(() => !!document.querySelector("[data-act=show-new]")));
    const now = await rows(); is(`${name}: no row moved`, JSON.stringify(now.slice(0, was.length)) === JSON.stringify(was)); await pic(p, `restock-${size}`); await wait(700); await click(p, "[data-act=show-new]"); is(`${name}: a later tap shows them`, await p.evaluate(() => !document.querySelector("[data-act=show-new]"))); await pic(p, `restock-${size}-after`); }
  await end(p, name);
}
console.log(bad ? `${bad} FAILED` : "all ok"); await B.close(); S.close();
