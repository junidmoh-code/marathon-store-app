// eyes.mjs <build dir> <new pictures dir> [size,size] [filter] : opens every screen of the new app on made-up data and takes
// its picture as a person sees it when it opens, and again at its end when it is longer than the glass. Made for LOOKING:
// sheet-<size>-NN.png in the same folder hold several screens each, with their names.
// Prints for each: the title, page errors, sideways scrolling, writes made on the way, small or faint words, cut words,
// photos cut by their frame, "undefined"/"NaN", and what the made-up data did not have. The numbers are hints, the pictures are the check.
//   Screens of registry.js are opened by the app's own nav.open; screens that need a product or an order are opened by the
//   taps written in ./press/*.mjs (USE below). One browser, three pages at a time, each closed after its picture.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
import { launch, open, serve, SIZES } from "../signal-studio/drive.mjs";
import { inPage } from "./press-in-page.js";
const [dir, out, sizes = "small,desktop", filter = ""] = process.argv.slice(2);
if (!dir || !out || fs.existsSync(out)) { console.error("eyes.mjs <build dir> <NEW pictures dir> [small,desktop] [filter]"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ── which screens ──
const src = fs.readFileSync(new URL("../../../src/next/registry.js", import.meta.url), "utf8");
const TITLE = Object.fromEntries([...src.matchAll(/^ {2}"([a-z.]+)": s\("([^"]+)"/gm)].map((m) => [m[1], m[2]]));
const WH = { as: "warehouse", role: "warehouse", store: { warehouseHub: "hub1" } }, H3 = { ...WH, store: { warehouseHub: "hub3" } }, OWN = { as: "super", store: { warehouseHub: "hub1" } };
const jobs = Object.keys(TITLE).map((key) => ({ name: key, key, ...(key === "orders.pulls" ? { ...OWN, store: { warehouseHub: "hub3" } } : OWN) }));
for (const k of ["orders.home", "orders.hub", "orders.queue", "orders.refills", "orders.display", "orders.layby", "orders.concrete"]) jobs.push({ name: `${k} (warehouse)`, key: k, ...WH });
jobs.push({ name: "orders.pulls (warehouse, Hub 3)", key: "orders.pulls", ...H3 }, { name: "orders.queue (warehouse, Hub 3)", key: "orders.queue", ...H3 }, { name: "shop.browse (assistant)", key: "shop.browse", as: "assistant" });
// screens a package adds, that open without being told which product
const MORE = { "products.names": "Name Clean-up", "stock.introduce": "Introduce Products", "stock.cleanup": "Hub Clean-up", "stock.duplicates.review": "Possible Duplicates", "you.cards.terminals": "Card Terminals", "you.insights.audit": "Order Audit", "stock.displays.labels": "Display Labels", "stock.shelfchecks": "Shelf Checks", "stock.excess.central": "Excess to Central", "stock.settings.engine": "Engine Policy", "stock.settings.seating": "Seating and Arming", "you.social.settings": "Social Settings", "stock.settings.printers": "Printers", "shop.checks.settings": "Display Check Settings", "products.add.saving": "Still Saving", "products.settings.taxonomy": "Categories and Sizes", "stock.decisions": "Decisions", "products.concrete.all": "All Products", "products.settings.stylekit": "Style Kit", "products.settings.spend": "AI Spend" };
for (const [key, t] of Object.entries(MORE)) { TITLE[key] = t; jobs.push({ name: key, key, ...OWN }); }
// screens and sheets reached by the taps of the press test
const USE = ["order-detail", "substitute", "size-sheet", "checkout", "sign-in", "clothing-refills-detail", "display-size", "layby-scan", "track-detail", "locator-product", "transfer-lines", "adjust-filled", "setqty-sizes", "p10-transit-close", "hub-count-list", "stock-take-product", "merge products", "displays-record", "health-missing-sizes", "missing-solve", "engine-category", "stock-product", "barcodes-sizes", "catalogue-detail", "catalogue-detail-prices", "add-gate", "add-form-sneaker", "distribute-several", "p21-price-sheet", "p21-pricing-preview-sheet", "photo studio: the review cards", "publish-detail", "bf-viewer", "team-person", "insights-sales", "customer", "social-post", "cardslip-typed", "checks-sheet"];
const folder = new URL("./press/", import.meta.url), found = new Map();
for (const f of fs.readdirSync(folder).filter((f) => f.endsWith(".mjs")).sort()) for (const s of (await import(pathToFileURL(path.join(folder.pathname, f)))).screens || []) if (!found.has(s.name)) found.set(s.name, s);
for (const n of USE) { const s = found.get(n); if (s) jobs.push({ name: `press ${n}`, ...s, name: `press ${n}` }); else console.log("NO PRESS SCREEN CALLED", n); }
const want = jobs.filter((j) => new RegExp(filter, "i").test(j.name));

// ── the finger the press screens expect ──
async function equip(p, phone) {
  await p.evaluate(inPage); const cdp = await p.createCDPSession(); const touch = (type, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at.x, y: at.y }] : [] });
  p.down = async (at) => { if (phone) return touch("touchStart", at); await p.mouse.move(at.x, at.y); await wait(30); return p.mouse.down(); }; p.up = () => (phone ? touch("touchEnd") : p.mouse.up());
  p.wait = wait; p.fake = (at, v) => p.evaluate((at, v) => window.__qa.set(at, v), at, v); p.finger = async (at) => { await p.down(at); await wait(50); await p.up(); };
  const hit = async (sel, n, words) => {
    if (!phone) sel = sel.replace(/\.nx-tab\[data-tab=([a-z]+)\](?!,)/g, ".nx-side__i[data-tab=$1]");
    for (let i = 0; i < 16; i++) { const at = await p.evaluate(async (sel, n, words) => { const K = window.__k; K.els = [...document.querySelectorAll(sel)].filter((e) => K.shown(e) && (!words || e.textContent.includes(words) || e.getAttribute("aria-label")?.includes(words))); return K.els[n] ? K.aim(n) : null; }, sel, n, words); if (at) { await p.finger(at); await wait(650); return; } await wait(250); }
    throw new Error(`nothing to tap: ${sel} ${words || ""} ${n || ""}`);
  };
  p.tap = (sel, n = 0) => hit(sel, n, null); p.say = (sel, words) => hit(sel, 0, words); p.type = async (sel, text) => { await p.tap(sel); await p.keyboard.type(text, { delay: 40 }); await wait(500); };
}
/** The app's own nav object, found from the page. */
const go = (key) => { const n = document.querySelector(".nx-stage"); const k = n && Object.keys(n).find((x) => x.startsWith("__reactFiber$")); for (let f = n?.[k]; f; f = f.return) { const v = f.memoizedProps?.value; if (v?.open && v?.stacks) { v.open(key); return true; } } return false; };
/** What can be counted about the screen in front and anything lying over it. */
const read = (width) => {
  const K = window.__k, top = document.querySelector(".nx-tabpane[data-on] .nx-screen[data-pos=top]"), r = { title: "", small: [], faint: [], cut: [], photos: [], odd: [], wide: [] };
  r.title = (top?.querySelector(".nx-large h1") || top?.querySelector(".nx-nav__title"))?.textContent.trim() || ""; K.find(); r.cut = K.cut().map((x) => x.what).slice(0, 5); r.wide = K.wide(width).map((x) => `${x.el} ${x.what}`);
  const rgb = (c) => { const m = c.match(/[\d.]+/g)?.map(Number); return m ? [m[0], m[1], m[2], m[3] ?? 1] : [0, 0, 0, 0]; }, lum = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3]));
  const add = (l, t) => { if (l.length < 6 && !l.includes(t)) l.push(t); };
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t; (t = w.nextNode()); ) {
    const s = t.data.replace(/\s+/g, " ").trim(), e = t.parentElement; if (!s || !e || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(e.tagName) || !K.shown(e) || e.closest(".nx-sr")) continue; const c = getComputedStyle(e), px = parseFloat(c.fontSize);
    if (/\bundefined\b|\bNaN\b|\[object|Invalid Date|\bnull\b/.test(s)) add(r.odd, s.slice(0, 60)); if (px < 11) add(r.small, `${px}px "${s.slice(0, 24)}"`);
    let layers = [], pic = false; for (let n = e; n; n = n.parentElement) { const q = getComputedStyle(n); if (q.backgroundImage !== "none") { pic = true; break; } const b = rgb(q.backgroundColor); if (b[3] > 0) layers.push(b); if (b[3] === 1) break; }
    if (pic || e.closest("[disabled],[aria-disabled=true]")) continue; let bg = [255, 255, 255]; for (const b of layers.reverse()) bg = over(b, bg); const fg = over(rgb(c.color), bg), a = lum(fg), b = lum(bg), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (k < 3) add(r.faint, `${k.toFixed(1)}:1 "${s.slice(0, 24)}"`);
  }
  for (const i of document.images) { if (!K.shown(i)) continue; const b = i.getBoundingClientRect(), n = i.naturalWidth / i.naturalHeight, h = b.width / b.height; if (!i.naturalWidth) add(r.photos, `not loaded: ${i.alt || i.src.slice(0, 50)}`); else if (getComputedStyle(i).objectFit === "cover" && Math.max(n / h, h / n) > 1.2) add(r.photos, `cut by its frame (${n.toFixed(2)} in ${h.toFixed(2)}): ${i.alt || ""} ${Math.round(b.width)}x${Math.round(b.height)}`); }
  r.lacks = Object.entries(window.__reads || {}).filter(([, v]) => !v).map(([k]) => k).slice(0, 8); r.writes = (window.__writes || []).map((x) => x.path || JSON.stringify(x).slice(0, 80)); return r;
};

const S = await serve(dir), B = await launch(); let stopped = 0;
for (const size of sizes.split(",")) {
  const [W, H] = SIZES[size], phone = size !== "desktop", shots = new Array(want.length);
  const one = async (j, i) => {
    const file = `${size}-${String(i + 1).padStart(3, "0")}-${j.name.replace(/[^a-z0-9]+/gi, "_")}`, lines = []; let p;
    try {
      p = await open(B, S.url, { size, as: j.as || "none", role: j.role || null, store: j.store || {}, path: j.path || "/new.html", hash: j.hash || "", wait: 700 });
      const calm = () => p.waitForFunction(() => !document.querySelector(".nx-tabpane[data-on] .nx-skel,.nx-tabpane[data-on] .nx-spin") && !(window.__pending > 0) && document.querySelector(".nx-app"), { timeout: 7000 }).catch(() => lines.push("STILL LOADING after 7 s"));
      await calm(); await equip(p, phone);
      if (j.key) { if (!(await p.evaluate(go, j.key))) lines.push("NO NAV FOUND"); } else if (j.go) await j.go(p).catch((e) => lines.push(`STOPPED ${e.message.split("\n")[0]}`));
      await wait(600); await calm(); await wait(700);
      const r = await p.evaluate(read, W); await p.screenshot({ path: path.join(out, `${file}.png`) }); shots[i] = { name: j.name, pics: [`${file}.png`] };
      const more = await p.evaluate(() => { const b = [...document.querySelectorAll(".nx-sheet__b,.nx-cover .nx-scroll,.nx-tabpane[data-on] .nx-screen[data-pos=top] .nx-scroll")].filter((e) => window.__k.shown(e) && e.scrollHeight > e.clientHeight + 60)[0]; if (!b) return 0; b.scrollTop = b.scrollHeight; return b.scrollHeight / b.clientHeight; });
      if (more) { await wait(500); await p.screenshot({ path: path.join(out, `${file}-end.png`) }); shots[i].pics.push(`${file}-end.png`); lines.push(`length ${more.toFixed(1)} screens`); }
      if (j.key && r.title !== TITLE[j.key]) lines.push(`TITLE "${r.title}", registry "${TITLE[j.key]}"`); else if (!j.key) lines.push(`title "${r.title}"`);
      for (const [k, v] of Object.entries({ "SCROLLS SIDEWAYS": r.wide, WRITES: r.writes, ODD: r.odd, small: r.small, faint: r.faint, cut: r.cut, photos: r.photos, "no data for": r.lacks })) if (v.length) lines.push(`${k}: ${v.join(" | ")}`);
      if (p.errors.length) lines.push(`ERRORS ${[...new Set(p.errors)].slice(0, 3).join(" | ").slice(0, 600)}`);
    } catch (e) { stopped++; lines.push(`FAILED ${e.message.split("\n")[0]}`); }
    if (p) await p.done().catch(() => {});
    console.log(`\n${file}\n   ${lines.join("\n   ")}`);
  };
  let next = 0; await Promise.all([0, 1, 2].map(async () => { while (next < want.length) { const i = next++; await one(want[i], i); } }));
  // contact sheets: opening above, end below on a phone; side by side on a desktop
  const cell = phone ? 392 : 960, per = phone ? 5 : 2, list = shots.filter(Boolean), page = await B.newPage(); const img = (f) => `<img src="data:image/png;base64,${fs.readFileSync(path.join(out, f)).toString("base64")}" style="width:${cell}px;height:${Math.round((cell * H) / W)}px;display:block;border:1px solid #888;margin-bottom:4px">`;
  for (let i = 0, n = 1; i < list.length; i += per, n++) {
    const part = list.slice(i, i + per); await page.setViewport({ width: phone ? 2000 : 1944, height: 400, deviceScaleFactor: 1 });
    await page.setContent(`<body style="margin:4px;background:#446;font:bold 15px sans-serif;color:#fff"><div style="display:flex;gap:6px;flex-wrap:wrap">${part.map((s) => `<div style="${phone ? "" : "display:contents"}"><div style="width:${phone ? cell : 1920}px;overflow:hidden;white-space:nowrap">${s.name}</div>${s.pics.map(img).join("")}${!phone && s.pics.length < 2 ? `<div style="width:${cell}px"></div>` : ""}</div>`).join("")}</div></body>`);
    await page.screenshot({ path: path.join(out, `sheet-${size}-${String(n).padStart(2, "0")}.png`), fullPage: true });
  }
  await page.close(); console.log(`\n== ${size}: ${list.length} of ${want.length} screens pictured`);
}
await B.close(); S.close(); process.exit(stopped ? 1 : 0);
