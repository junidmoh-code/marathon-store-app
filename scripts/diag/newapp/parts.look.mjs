// parts.look.mjs <build dir> <new pictures dir> <sizes, e.g. small,iphone,iphoneMax,tablet> [steps...]
// Pictures of the shared parts, and checks of what a picture cannot show. Made-up data only.
import fs from "node:fs"; import path from "node:path"; import puppeteer from "puppeteer";
import { open, serve } from "../signal-studio/drive.mjs";
const [dir, out, sizes = "iphone", ...only] = process.argv.slice(2);
if (fs.existsSync(out)) { console.error("choose a new pictures folder"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
// With --disable-gpu a <video> gets no frames from the made-up camera, not even without any app code: so run "camera" on its own.
const S = await serve(dir), B = await puppeteer.launch({ headless: "shell", args: [...(only.join() === "camera" ? [] : ["--disable-gpu"]), "--no-sandbox","--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0;
const TOP = ".nx-tabpane[data-on] .nx-screen[data-pos=top]";
const ok = (name, yes, more = "") => { if (!yes) bad++; console.log(yes ? "   ok  " : "   FAIL", name, more); };
const tap = async (p, sel, n = 0, ms = 650) => { const at = await p.evaluate((sel, n) => { const v = [...document.querySelectorAll(sel)].filter((e) => !e.closest("[inert]") && e.getBoundingClientRect().width); const e = v[n]; if (!e) return null; const q = e.getBoundingClientRect(); if (e.closest(".nx-scroll") && (q.top < 60 || q.bottom > innerHeight - 60)) e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [(Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, r.top + r.height / 2]; }, sel, n); if (!at) { ok(`find ${sel}`, false); return; } await p.touchscreen.tap(...at); await wait(ms); };
const text = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => !e.closest("[inert]")).map((e) => e.textContent).join("|"), sel);
const push = async (p, key, params = {}) => { await p.evaluate((k, x) => window.__nav.push(k, x), key, params); await wait(700); };
const alertOpen = (p) => p.evaluate(() => !!document.querySelector("#nx-alerts .nx-hold[data-open]"));
const answer = async (p, word) => { await p.evaluate((w) => [...document.querySelectorAll("#nx-alerts button")].find((b) => b.textContent === w)?.click(), word); await wait(600); };
const depth = (p) => p.evaluate(() => window.__nav.stacks[window.__nav.tab].length);

const steps = {
  home: async (p, pic) => { await pic("home"); },
  list: async (p, pic) => {
    await push(p, "parts.list", { title: "Long List" }); await pic("list");
    const box = `${TOP} .nx-scroll`; const rows = () => p.evaluate(() => document.querySelectorAll(".nx-ll__row").length);
    ok("few rows are drawn", (await rows()) < 60, await rows());
    // Every row on the glass must follow the finger exactly: sample two rows over many small scrolls.
    const jump = (step, n) => p.evaluate(async (q, step, n) => { const s = document.querySelector(q); let worst = 0, blank = 0; const at = () => new Map([...s.querySelectorAll(".nx-ll__row")].map((r) => [r.dataset.key, r.getBoundingClientRect().top]).filter(([, t]) => t > 100 && t < s.clientHeight)); for (let i = 0; i < n; i++) { const a = at(), y = s.scrollTop; s.scrollTop = y + step; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const b = at(); let seen = 0; for (const [k, t] of a) if (b.has(k)) { seen++; worst = Math.max(worst, Math.abs(b.get(k) - t + step)); } if (!seen) blank++; } return { worst: +worst.toFixed(2), blank }; }, box, step, n);
    const d = await jump(180, 40); ok("no jump going down", d.worst <= 1.1 && !d.blank, JSON.stringify(d));
    await p.evaluate(() => window.__list.show("p3003")); await wait(500); const r = await p.evaluate(() => { const e = document.querySelector('[data-key="p3003"]')?.getBoundingClientRect(); return e && [e.top, innerHeight]; }); ok("scrolls to a key", r && r[0] > 100 && r[0] < r[1] * 0.6, JSON.stringify(r)); await pic("list-middle");
    const u = await jump(-180, 40); ok("no jump going up through rows never measured", u.worst <= 1.1 && !u.blank, JSON.stringify(u));
    await wait(400); const still = await p.evaluate(async () => { const q = () => [...document.querySelectorAll(".nx-ll__row")].find((r) => r.getBoundingClientRect().top > 260); const a = q(), t = a.getBoundingClientRect().top, k = a.dataset.key; window.__list.add(); await new Promise((r) => setTimeout(r, 300)); return document.querySelector(`[data-key="${k}"]`).getBoundingClientRect().top - t; }); ok("a row added above moves nothing", Math.abs(still) <= 1.1, still);
    await push(p, "parts.fields", {}); const y0 = await p.evaluate(() => document.querySelector(".nx-screen[data-pos=under] .nx-ll").closest(".nx-scroll").scrollTop); await p.evaluate(() => window.__nav.pop()); await wait(700); ok("keeps its place when coming back", Math.abs((await p.evaluate((q) => document.querySelector(q).scrollTop, box)) - y0) < 1);
    const n0 = await p.evaluate(() => window.__draws); await p.evaluate(() => window.__nav.push("other.home")); await wait(300); await p.evaluate(() => window.__nav.pop()); await wait(600); ok("rows are not drawn again for nothing", (await p.evaluate(() => window.__draws)) - n0 === 0, (await p.evaluate(() => window.__draws)) - n0);
    await tap(p, `${TOP} .nx-seg__b`, 2); ok("a new look starts at the top", (await p.evaluate((q) => document.querySelector(q).scrollTop, box)) < 80); await pic("list-block");
  },
  fields: async (p, pic) => {
    await push(p, "parts.fields", { title: "Form Fields" }); await pic("fields");
    const inp = (n) => `${TOP} .nx-fld input`; const val = (n) => p.evaluate((q, n) => document.querySelectorAll(q)[n].value, inp(), n);
    await tap(p, inp(), 1); await p.keyboard.type("ab12"); ok("cleaned as typed", (await val(1)) === "AB12", await val(1)); await pic("fields-error");
    await p.evaluate((q) => document.querySelectorAll(q)[1].setSelectionRange(1, 1), inp()); await p.keyboard.type("x"); await p.evaluate(() => window.__again()); await p.keyboard.type("y"); ok("the caret stays in the middle", (await val(1)) === "AXYB12", await val(1));
    const same = await p.evaluate((q) => { const e = document.activeElement; window.__again(); return new Promise((r) => setTimeout(() => r(document.activeElement === e && e === document.querySelectorAll(q)[1]), 100)); }, inp()); ok("the focus stays when the parent draws again", same);
    await tap(p, inp(), 4); await p.keyboard.type("1.5"); ok("a point in a whole number is refused", (await val(4)) === "15", await val(4)); await p.keyboard.press("Backspace"); await p.keyboard.press("Backspace"); ok("empty is null", (await p.evaluate(() => window.__form.qty)) === null); await p.keyboard.type("45"); await pic("fields-number");
    await tap(p, inp(), 5); await p.keyboard.type("1234,567"); ok("money keeps two decimals", (await val(5)) === "1234.56" && (await p.evaluate(() => window.__form.price)) === 1234.56, await val(5));
    await tap(p, `${TOP} .nx-row[aria-haspopup=dialog]`, 0); await pic("picker-one"); await tap(p, "#nx-sheets [role=radio]", 2); ok("one choice closes", (await p.evaluate(() => window.__form.shop)) === "Gateway");
    await tap(p, `${TOP} .nx-row[aria-haspopup=dialog]`, 1); await tap(p, "#nx-sheets [role=checkbox]", 1); await tap(p, "#nx-sheets [role=checkbox]", 3); await pic("picker-many"); await tap(p, "#nx-sheets input"); await p.keyboard.type("velo 2"); await wait(300); await pic("picker-search"); await tap(p, "#nx-sheets .nx-btn");
    await p.evaluate((q) => { const s = document.querySelector(q); s.scrollTop = s.scrollHeight; }, `${TOP} .nx-scroll`); await wait(300); await tap(p, `${TOP} textarea`); await p.keyboard.type("The left shoe has a mark on the heel. It came like this from the hub, and the box was open when it arrived here at the shop. Ask the hub."); await wait(200); await pic("fields-bottom");
  },
  leave: async (p, pic) => {
    await push(p, "parts.fields", { title: "Form Fields" }); await tap(p, `${TOP} .nx-back`); ok("clean: back goes", (await depth(p)) === 1);
    await push(p, "parts.fields"); await tap(p, `${TOP} .nx-fld input`); await p.keyboard.type("Shoe"); await tap(p, `${TOP} .nx-back`); ok("back button asks", (await alertOpen(p)) && (await depth(p)) === 2); await pic("leave"); await answer(p, "Keep Editing"); ok("what was typed is still there", (await p.evaluate(() => window.__form.name)) === "Shoe" && !(await alertOpen(p)));
    const w = (await p.viewport()).width; const x0 = 6 + (await p.evaluate((q) => document.querySelector(q).getBoundingClientRect().left, TOP)); const t = await p.touchscreen.touchStart(x0, 400); for (let x = x0; x < x0 + (w - x0) * 0.7; x += 20) await t.move(x, 402); await t.end(); await wait(600); ok("edge swipe asks", (await alertOpen(p)) && (await depth(p)) === 2); await answer(p, "Keep Editing");
    await p.evaluate(() => window.history.back()); await wait(600); ok("Android back asks", await alertOpen(p)); await p.evaluate(() => window.history.back()); await wait(700); ok("Android back again is Keep Editing", !(await alertOpen(p)) && (await depth(p)) === 2);
    await tap(p, "[data-tab=other]:not(.nx-side__i), .nx-side__i[data-tab=other]"); ok("a tab change asks", (await alertOpen(p)) && (await p.evaluate(() => window.__nav.tab)) === "parts"); await answer(p, "Discard"); ok("Discard goes to the tab, and the form is closed", await p.evaluate(() => window.__nav.tab === "other" && window.__nav.stacks.parts.length === 1));
    await p.evaluate(() => window.__nav.setTab("parts")); await wait(400); await push(p, "parts.fields"); await tap(p, "[data-act=sheet]"); await tap(p, "#nx-sheets textarea"); await p.keyboard.type("Hi"); await tap(p, "#nx-sheets .nx-x"); ok("closing the sheet asks", await alertOpen(p)); await answer(p, "Discard"); ok("then it closes", !(await p.evaluate(() => document.querySelector("#nx-sheets .nx-hold[data-open]"))));
    await tap(p, `${TOP} .nx-fld input`); await p.keyboard.type("A"); await tap(p, `${TOP} .nx-nav__trail button`); ok("after saving it goes without asking", (await depth(p)) === 1 && !(await alertOpen(p)));
  },
  calm: async (p) => { const n = await p.evaluate(async () => { let c = 0; const m = new MutationObserver(() => {}); void m; const a = Element.prototype.addEventListener; EventTarget.prototype.addEventListener = function (t, ...x) { if (t === "touchstart") c++; return a.call(this, t, ...x); }; window.__nav.push("parts.fields"); await new Promise((r) => setTimeout(r, 1500)); return c; }); ok("the app is still when nothing happens", n < 12, n); },
  table: async (p, pic) => {
    await push(p, "parts.table", { title: "Table" }); await pic("table"); const q = `${TOP} .nx-tb__b`; const r = await p.evaluate((q) => { const b = document.querySelector(q); b.scrollLeft = 150; return new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => { const t = b.closest(".nx-tb"), h = [...t.querySelectorAll(".nx-tb__h .nx-tb__r > *")], c = [...b.querySelector(".nx-tb__r").children]; ok(h.map((x, i) => Math.abs(x.getBoundingClientRect().right - c[i].getBoundingClientRect().right)).reduce((a, z) => Math.max(a, z), 0)); }))); }, q); ok("header and columns are in line after a sideways scroll", r <= 1, r);
    await p.evaluate((q) => { document.querySelector(q).scrollTop = 140; }, `${TOP} .nx-scroll`); await pic("table-moved"); await tap(p, `${TOP} .nx-tb__r[data-tap]`, 6); ok("a tap on a row", !!(await p.evaluate(() => window.__row)));
  },
  chart: async (p, pic) => {
    await push(p, "parts.chart", { title: "Bars" }); await pic("chart"); const top = () => p.evaluate((q) => document.querySelector(q + " .nx-group").getBoundingClientRect().top, TOP), a = await top();
    const cut = await p.evaluate((q) => [...document.querySelectorAll(q + " .nx-seg__b, " + q + " .nx-period__m > span")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent), TOP); ok("no word of the period is cut", !cut.length, cut.join("|"));
    await tap(p, `${TOP} [data-act=period-back]`); ok("a step back", (await p.evaluate(() => window.__period.n)) === -1);
    await tap(p, `${TOP} .nx-seg__b`, 4); ok("All Time moves nothing below it", (await top()) === a && (await p.evaluate(() => window.__period.mode)) === "all"); await pic("chart-all"); await tap(p, `${TOP} .nx-seg__b`, 0); ok("Day moves nothing below it", (await top()) === a); await pic("chart-day");
    const w = await p.evaluate((q) => [...document.querySelectorAll(q + " .nx-group:first-of-type .nx-bar > span")].map((e) => e.getBoundingClientRect().width), TOP); ok("0 has no bar, 1 of 420 can be seen", w[6] === 0 && w[7] >= 2, w.map(Math.round).join(",")); await tap(p, `${TOP} button.nx-barrow`, 1); ok("a tap on a bar row", !!(await p.evaluate(() => window.__bar)));
  },
  chips: async (p, pic) => {
    if (!(await p.evaluate(() => document.body.textContent.includes("Chips")))) { console.log("        not in this build"); return; }
    await push(p, "parts.chips", { title: "Chips" }); await pic("chips"); const m = () => p.evaluate((q) => { const o = document.querySelector(q + " .nx-chips").getBoundingClientRect(), b = [...document.querySelectorAll(q + " .nx-chip")].map((e) => { const r = e.getBoundingClientRect(); return [r.left - o.left, r.top - o.top, r.width, r.height].map((x) => +x.toFixed(1)); }); return JSON.stringify(b); }, TOP), a = await m();
    for (let i = 0; i < 11; i++) { await tap(p, `${TOP} .nx-chip`, i, 120); } await tap(p, `${TOP} [data-chip=fb]`, 0, 200); ok("no chip moves or grows when a choice changes", (await m()) === a); await pic("chips-chosen"); ok("one, and several", (await p.evaluate(() => JSON.stringify(window.__chips))) === '{"c":"Kids","t":"sale","m":["ig","fb"]}', await p.evaluate(() => JSON.stringify(window.__chips)));
    const small = await p.evaluate((q) => { const l = [...document.querySelectorAll(q + " .nx-chip")].filter((e) => !e.disabled); return l.filter((e) => { e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getBoundingClientRect(), x = r.left + r.width / 2; return [r.top + r.height / 2 - 22, r.top + r.height / 2 + 21].some((y) => document.elementFromPoint(x, y) !== e); }).map((e) => e.textContent); }, TOP); ok("each has 44px to tap", !small.length, small.join("|"));
    await push(p, "parts.fields"); await tap(p, `${TOP} .nx-fld input`); await p.keyboard.type("Shoe"); await tap(p, `${TOP} .nx-back`); ok("the question is open", await alertOpen(p)); await p.keyboard.press("Escape"); await wait(400); ok("Escape keeps editing", !(await alertOpen(p)) && (await p.evaluate(() => window.__form.name)) === "Shoe");
  },
  progress: async (p, pic) => {
    await push(p, "parts.progress", { title: "Progress" }); await pic("progress"); await p.evaluate(() => window.__job.start()); await wait(600); await pic("progress-pill");
    const over = await p.evaluate(() => { const j = document.querySelector(".nx-job").getBoundingClientRect(); return [...document.querySelectorAll(".nx-foot, .nx-tabbar")].filter((e) => !e.closest("[inert]") && e.offsetHeight).some((e) => { const r = e.getBoundingClientRect(); return r.top < j.bottom && r.bottom > j.top; }); }); ok("the pill covers no button bar", !over);
    await p.evaluate(() => { window.__nav.pop(); window.__job.step(31); }); await wait(700); await pic("pill-elsewhere"); await p.evaluate(() => window.__job.fail()); await wait(300); await pic("pill-failed");
  },
  split: async (p, pic, size) => {
    const wide = size === "desktop"; await push(p, "parts.split", { title: "Products" }); await tap(p, `${TOP} .nx-ll__row button`, 2); await pic("split"); const d = await depth(p); ok(wide ? "the detail is beside the list" : "the detail slides over", d === (wide ? 2 : 3), d);
    if (wide) { await tap(p, "[data-act=deeper]"); ok("a second one has a way back", await p.evaluate(() => !!document.querySelector(".nx-pane:last-child .nx-back"))); await p.evaluate(() => window.history.back()); await wait(500); ok("back stays inside the right side", (await p.evaluate(() => document.querySelectorAll(".nx-pane").length)) === 1 && (await depth(p)) === 2); await tap(p, ".nx-pane input"); await p.keyboard.type("x"); await tap(p, ".nx-sv__l .nx-ll__row button", 4); ok("another row asks when something is typed", await alertOpen(p)); await pic("split-ask"); await answer(p, "Discard"); }
  },
  beside: async (p, pic, size) => {
    if (size !== "desktop") return; await push(p, "parts.split", { title: "Products" }); await p.evaluate(() => window.__nav.pop()); await wait(500); await push(p, "parts.progress"); await p.evaluate(() => { window.__job.start(); window.__nav.pop(); }); await wait(600); await push(p, "parts.split", { title: "Products" });
    const bottom = () => p.evaluate(() => Math.round(innerHeight - document.querySelector(".nx-job").getBoundingClientRect().bottom)), low = await bottom(); await tap(p, `${TOP} .nx-ll__row button`, 2);
    // The catalogue's detail has no fixed buttons, so a bar of them is put in, as a Page's footer would be.
    await p.evaluate(() => { const f = document.createElement("div"); f.className = "nx-foot"; f.innerHTML = '<button type="button" class="nx-btn nx-btn--fill">Save</button>'; document.querySelector(".nx-pane").append(f); }); await wait(500);
    const gap = await p.evaluate(() => { const f = document.querySelector(".nx-pane .nx-foot").getBoundingClientRect(), j = document.querySelector(".nx-job").getBoundingClientRect(); return Math.round(f.top - j.bottom); }); ok("the pill stays above the buttons of a detail beside its list", gap >= 0, gap); await pic("beside");
    await tap(p, ".nx-sv__l .nx-ll__row button", 4); ok("and comes down again when they go", (await bottom()) === low, `${await bottom()} ${low}`);
  },
  rows: async (p, pic) => {
    await push(p, "parts.rows", { title: "Rows" }); const at = (n) => p.evaluate((q, n) => { const r = document.querySelectorAll(q)[n].getBoundingClientRect(); return [r.left + r.width * 0.7, r.top + r.height / 2]; }, `${TOP} .nx-swipe`, n), x = (n) => p.evaluate((q, n) => document.querySelectorAll(q)[n].style.transform, `${TOP} .nx-swipe__c`, n);
    const drag = async (n, dx, dy, k = 12) => { await p.evaluate((q, n) => { const e = document.querySelectorAll(q)[n], r = e.getBoundingClientRect(); if (r.top < 110 || r.bottom > innerHeight - 70) e.scrollIntoView({ block: "center" }); }, `${TOP} .nx-swipe`, n); await wait(200); const [a, b] = await at(n); const t = await p.touchscreen.touchStart(a, b); for (let i = 1; i <= k; i++) { await t.move(a + (dx * i) / k, b + (dy * i) / k); await wait(12); } await t.end(); await wait(450); };
    await drag(1, -170, 6); ok("a swipe left opens it", /-1\d\d/.test(await x(1)), await x(1)); await pic("swipe"); await drag(3, -30, -160); ok("a slanted scroll does not open one, and closes the open one", !(await x(3)) && !(await x(1)), `${await x(3)}|${await x(1)}`);
    await drag(3, -160, 0); await tap(p, `${TOP} .nx-swipe__b[data-red]`, 0); ok("the action behind it works", (await p.evaluate(() => window.__left)) === 13);
    const burst = async (s) => { for (const c of s) await p.keyboard.press(c); await p.keyboard.press("Enter"); await wait(200); }; await p.evaluate(() => document.activeElement?.blur()); await burst("6001234567890"); ok("a scan with no field in focus", (await p.evaluate(() => window.__got.at(-1))) === "6001234567890");
    await tap(p, `${TOP} .nx-search input`); await p.keyboard.type("velo", { delay: 130 }); await wait(200); await burst("6009999999999"); ok("a scan into the field leaves the typed text", (await p.evaluate(() => window.__got.at(-1))) === "6009999999999" && (await p.evaluate((q) => document.querySelector(q).value, `${TOP} .nx-search input`)) === "velo", await p.evaluate(() => JSON.stringify(window.__got))); await pic("scan");
  },
  camera: async (p, pic) => {
    await push(p, "parts.camera", { title: "Camera" }); const lives = () => p.evaluate(() => [...document.querySelectorAll("video")].some((v) => v.srcObject?.getTracks().some((t) => t.readyState === "live")));
    for (const k of ["code", "label", "own"]) { await tap(p, `[data-cam=${k}]`, 0, 2600); ok(`${k}: the camera runs`, await lives()); const see = await p.evaluate(() => { const v = [...document.querySelectorAll("video")].at(-1); if (!v) return "no video"; const r = v.getBoundingClientRect(), c = document.createElement("canvas"); c.width = c.height = 40; const g = c.getContext("2d"); g.drawImage(v, 0, 0, 40, 40); const d = g.getImageData(0, 0, 40, 40).data; let lit = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) lit++; const w = document.querySelector(".nx-cam__win")?.getBoundingClientRect(), b = document.querySelector(".nx-cam__pic").getBoundingClientRect(); return { box: [r.left, r.top, r.width, r.height].map(Math.round), pic: [b.top, b.height].map(Math.round), lit, video: [v.videoWidth, v.videoHeight], middle: w ? Math.round(w.top + w.height / 2 - r.top - r.height / 2) : null }; }); console.log("       ", JSON.stringify(see)); ok(`${k}: its picture is on the glass`, see.lit > 100 && see.box[2] > 200 && see.box[3] > 100, ""); if (see.middle != null) ok(`${k}: the frame is at the middle of the picture, where the reader reads`, Math.abs(see.middle) <= 2, see.middle); await pic(`camera-${k}`); await tap(p, "#nx-covers .nx-back", 0, 900); ok(`${k}: closing turns it off`, !(await lives())); }
  },
  keyboard: async (p, pic) => {
    await push(p, "parts.fields"); await tap(p, `${TOP} .nx-fld input`); ok("without the setting the device's keyboard is used", await p.evaluate(() => !document.querySelector(".nx-osk") && document.activeElement.tagName === "INPUT" && document.activeElement.inputMode !== "none")); await p.evaluate(() => { document.activeElement.blur(); window.__nav.pop(); }); await wait(600);
    await p.evaluate(() => localStorage.setItem("nx.osk", "1")); await push(p, "parts.fields"); await tap(p, `${TOP} .nx-fld input`); await pic("osk");
    const key = (l) => p.evaluate((l) => { const b = document.querySelector(`.nx-osk button[aria-label="${l}"]`); b.click(); }, l); for (const k of ["a", "b", "Space", "c", "Backspace", "d"]) await key(k); await wait(200); ok("the app's own keyboard types, with a space", (await p.evaluate(() => window.__form.name)) === "ab d", await p.evaluate(() => window.__form.name));
    await key("Done"); await wait(200); ok("Done closes it", !(await p.evaluate(() => document.querySelector(".nx-osk")))); await p.evaluate(() => localStorage.removeItem("nx.osk"));
  },
};
for (const size of sizes.split(",")) for (const [name, run] of Object.entries(steps)) {
  if (only.length && !only.includes(name)) continue; console.log(size, name);
  const p = await open(B, S.url, { size, path: "/scripts/diag/newapp/parts.html", wait: 700 });
  const pic = async (n) => { await wait(250); await p.screenshot({ path: path.join(out, `${size}-${n}.png`) }); const w = await p.evaluate(() => [...document.querySelectorAll(".nx-scroll, .nx-sheet__b")].filter((b) => !b.closest("[inert]")).map((b) => b.scrollWidth - b.clientWidth).find((x) => x > 1) || 0); if (w) ok(`${n} scrolls sideways`, false, w); };
  try { await run(p, pic, size); } catch (e) { ok(`${name} ran to its end`, false, e.message); }
  if (p.errors.length) ok("no page errors", false, [...new Set(p.errors)].slice(0, 4).join(" / ")); await p.done();
}
await B.close(); S.close(); console.log(bad ? `${bad} FAILED` : "all ok"); process.exit(bad ? 1 : 0);
