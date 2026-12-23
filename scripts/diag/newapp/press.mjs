// Does anything jump? Presses, selects, opens and types on every screen of the new app, on made-up data, and fails with
// the screen, the element and the numbers.
//
//   node scripts/diag/newapp/press.mjs <build dir> [size] [filter] [--only=press,select] [--self]
//
//   size     small (320), android (360), iphone (390, the usual one), iphoneMax (440), tablet, desktop
//   filter   part of a screen's name, or several with | between them: "queue|hub". About a minute for 3 or 4 screens.
//   --only   just these checks (names below).   --self   only the self-check.
//   Ends with 0 = nothing wrong, 1 = something failed, 2 = the test itself is broken or no screen has that name.
//
// WHAT IS CHECKED (the word in front of each failure)
//   press     hold every control with a real finger (a mouse on desktop), let go without triggering it: no box on the
//             screen may move or change size, at any frame. Long lists: 6 of each kind of control.
//   select    tap segments, sizes and switches: they and everything around them stay where they are.
//   shift     opening the screen, scrolling, typing in search, a new order arriving, and the screen's own `steps`: nothing
//             that was there jumps. Boxes before and after, plus the browser's own layout-shift entries.
//   wide      nothing makes the screen scroll sideways.         cut      no words cut inside a control.
//   target    every control answers over at least 44 x 44 px, counting ::after (not on desktop).
//   answer    a tap shows something within 100 ms. The best of three tries, from the page getting the tap to the new
//             picture being ready to draw, plus one 60 Hz frame (this machine's own slow drawing without a screen is left out). One of each kind of control per run.
//   trapped   nothing that floats sits inside something with transform, filter, backdrop-filter or will-change.
//   lands     what a step makes appear (its `lands`) is in its final place, and takes a tap there, on its first frame.
//   keyboard  with the phone's keyboard up the field you type in stays in sight, and the tab bar, cart and Message step aside.
//             The bar with the screen's own button (.nx-foot: Save, Send) stays, right above the keyboard: not gone, no part of it under the
//             keyboard, not over the field, and at least 100 px of the page in sight above it.
//
// ADD YOUR SCREENS: make scripts/diag/newapp/press/<your package>.mjs. It is picked up by itself; touch nothing else.
//   export const screens = [{
//     name: "locator-product",               // what you filter on and what a failure is called
//     as: "super",                           // who is signed in: super, assistant, warehouse, or null for nobody
//     role: "warehouse", store: { warehouseHub: "hub1" },   // optional: what this phone remembered
//     go: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.say(".nx-row", "Stock Locator"); },
//     // all optional:
//     steps: [{ name: "filter sheet opens", do: async (p) => { await p.tap("[data-testid=filter]"); }, may: ".nx-prow" }],
//     may: "[data-list-row]",                // rows that are meant to make room when an order arrives
//     found: "[data-found-row]",             // rows a search finds, if they are not .nx-prow, .nx-item or [data-glide]: they may change place
//                                           // only within half a second of a key press in the search field, never by themselves or under a finger
//     allow: [{ check: "cut", el: "nx-alt", why: "product names are cut at two lines on purpose" }],   // `el`: part of the printed element
//                                           // `when`: part of the printed line under it, to allow it for one press or step only: when: "filter-button"
//     skip: ["answer"],                      // checks that make no sense here
//   }];
//   p.tap(selector, n)   real tap on the n-th one in sight     p.say(selector, words)   the same, by the words on it
//   p.type(selector, text)   tap a field and type              p.wait(ms), p.fake(path, value)   change the made-up data
//   A step starts on the screen as `go` left it (freshly opened), and `may` names what is meant to move in it.
//   lands: "[data-testid=cart-bar]" in a step also checks that this thing does not slide in under a waiting finger.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
import { launch, open, serve, SIZES } from "../signal-studio/drive.mjs";
import { inPage } from "./press-in-page.js";

const flags = process.argv.slice(2).filter((a) => a.startsWith("--")), [dir, size = "iphone", filter = ""] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const only = flags.find((f) => f.startsWith("--only="))?.slice(7).split(",");
if (!dir || !SIZES[size]) { console.error(`press.mjs <build dir> [${Object.keys(SIZES).join("|")}] [filter]`); process.exit(2); }
const phone = size !== "desktop", [WIDTH, HEIGHT] = SIZES[size];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PER_SHAPE = 6, HOLD = 170, SLOW = 100;
const FOUND = ".nx-prow,.nx-item,[data-glide]", KEY = 500;               // what a search finds may change place for this long after a key press
const LEAVES = /Sign Out|Current App|Google|Change shop/i;               // these leave the new app or sign out: held, never tapped
const ROWS = "[data-glide],.nx-prow,.nx-split";                          // list rows make room for a new one, and a bar chart follows its numbers

/** Gives a page the finger, the small helpers of `go`, and the in-page half. */
async function equip(p) {
  await p.evaluate(inPage); const cdp = await p.createCDPSession(); const touch = (type, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at.x, y: at.y }] : [] });
  p.down = async (at) => { if (phone) return touch("touchStart", at); await p.mouse.move(at.x, at.y); await wait(30); return p.mouse.down(); };
  p.up = () => (phone ? touch("touchEnd") : p.mouse.up());
  /** Hold, then let go so that nothing is triggered. A finger first (the screens' own touch code runs), then a mouse button on
      the same spot: headless Chrome only paints :active for a mouse. It is let go outside the glass. */
  p.hold = async (at, mouse) => { if (phone) { await touch("touchStart", at); await wait(70); await touch("touchCancel"); } if (!mouse) return; await p.mouse.move(at.x, at.y); await wait(20); await p.mouse.down(); await wait(HOLD); };
  p.letGo = async () => { await p.mouse.move(WIDTH / 2, -20); await p.mouse.up(); };
  p.wait = wait; p.fake = (at, v) => p.evaluate((at, v) => window.__qa.set(at, v), at, v);
  p.finger = async (at) => { await p.down(at); await wait(50); await p.up(); };
  const hit = async (sel, n, words) => {
    for (let i = 0; i < 12; i++) {                                        // screens load on first use: look for up to 3 seconds
      const at = await p.evaluate(async (sel, n, words) => { const K = window.__k; K.els = [...document.querySelectorAll(sel)].filter((e) => K.shown(e) && (!words || e.textContent.includes(words) || e.getAttribute("aria-label")?.includes(words))); return K.els[n] ? K.aim(n) : null; }, sel, n, words);
      if (at) { await p.finger(at); await wait(650); return; }
      await wait(250);
    }
    throw new Error(`nothing to tap: ${sel}${words ? ` "${words}"` : ""}${n ? ` number ${n + 1}` : ""}`);
  };
  p.tap = (sel, n = 0) => hit(sel, n, null); p.say = (sel, words) => hit(sel, 0, words);
  p.type = async (sel, text) => { await p.tap(sel); await p.keyboard.type(text, { delay: 40 }); await wait(500); };
  return p;
}

async function check(s, fresh, seenShapes, tell) {
  const on = (c) => (!only || only.includes(c)) && !(s.skip || []).includes(c);
  const fail = (c, el, what) => tell({ check: c, el, what, ok: (s.allow || []).find((a) => a.check === c && el.includes(a.el) && (!a.when || what.includes(a.when)))?.why });
  const all = (c, list, before = "") => { for (const x of list) fail(c, x.el, before + x.what); };
  const did = {}; let p = await fresh(); const again = async () => { await p.done(); p = await fresh(); };
  const K = (fn, ...a) => p.evaluate(fn, ...a); const find = () => K(() => window.__k.find());
  const rows = [ROWS, s.may].filter(Boolean).join(","), found = [FOUND, s.found].filter(Boolean).join(",");
  try {
    if (on("shift")) all("shift", await K((t) => window.__k.shifts(t), p.landed), "opening the screen: ");
    let list = await find();
    if (on("wide")) all("wide", await K((w) => window.__k.wide(w), WIDTH));
    if (on("trapped")) all("trapped", await K(() => window.__k.trapped()));
    if (on("cut")) all("cut", await K(() => window.__k.cut()));

    if (on("press") || on("target")) {
      const per = {}; let held = 0, covered = 0;
      for (const c of list) {
        if ((per[c.shape] = (per[c.shape] || 0) + 1) > PER_SHAPE) continue;
        if (!(await K((i) => window.__k.els[i]?.isConnected, c.i)) && (await find()).length !== list.length) { await again(); await find(); }   // drawn anew since
        if (on("target") && phone && !c.drag) { const r = await K((i) => window.__k.reach(i), c.i); if (r && (r.w < 44 || r.h < 44)) fail("target", c.name, `answers over ${r.w}x${r.h} (its box is ${r.box})`); }
        if (!on("press") || c.off) continue;
        const at = await K((i) => window.__k.aim(i), c.i); if (!at) { covered++; continue; }
        if (!phone && c.early) continue;                                  // acts as soon as the mouse goes down
        await K(() => window.__k.watch()); const mouse = !c.early && !(phone && c.field); await p.hold(at, mouse);   // a mouse would put the cursor in a field, a held finger does not
        const m = await K(() => window.__k.moved({ words: true })); if (mouse) await p.letGo(); await wait(30); held++;
        for (const x of m) fail("press", c.name, x.el === c.name ? `itself ${x.what}` : `${x.el} ${x.what}`);
        if (await K((i) => !window.__k.els[i]?.isConnected, c.i)) { fail("press", c.name, "acted although it was let go without a tap"); await again(); list = await find(); }
      }
      if (on("press")) { did.press = held; if (covered) did["under something"] = covered; }
    }

    if (on("select")) {
      list = await find(); let n = 0; const per = {};
      for (const c of list.filter((x) => x.selects && !x.off)) {
        if ((per[c.shape] = (per[c.shape] || 0) + 1) > PER_SHAPE) continue;
        const at = await K((i) => { const e = window.__k.els[i]; return e.isConnected ? window.__k.aim(i) : null; }, c.i); if (!at) continue;
        const t = await K(() => { window.__k.take(); return window.__k.now(); });
        const back = await K((i) => { const e = window.__k.els[i], g = [...(e.parentElement?.children || [])].find((x) => x !== e && x.getAttribute("aria-pressed") === "true"); return window.__k.els.indexOf(g); }, c.i);
        await p.finger(at); await wait(420); n++;
        const gone = await K((i) => !window.__k.els[i]?.isConnected, c.i); if (gone) { await again(); list = await find(); continue; }
        const m = await K((may) => window.__k.moved({ last: true, words: true, inner: 4, may }), rows); all("select", m, `selecting ${c.name}: `);
        if (!m.length) all("select", await K((t, may) => window.__k.shifts(t, may), t, rows), `selecting ${c.name}: `);
        // put it back, so the next one starts from the same screen
        const undo = back >= 0 ? await K((i) => window.__k.aim(i), back) : c.on ? null : await K((i) => window.__k.aim(i), c.i); if (undo) { await p.finger(undo); await wait(420); }
        if (await K((n) => window.__k.els.filter((e) => e.isConnected).length < n * 0.7, list.length)) { await again(); await find(); }
      }
      did.select = n;
    }

    if (on("keyboard") && phone) {
      list = await find(); const up = Math.round(HEIGHT * 0.42); let n = 0;
      for (const c of list.filter((x) => x.field && !x.off)) {
        if (await K((i) => { const e = window.__k.els[i]; return e.inputMode === "none" || !/^(text|search|tel|number|password|email|url|textarea)$/.test(e.type); }, c.i)) continue;
        const at = await K((i) => window.__k.aim(i), c.i); if (!at) continue;
        await K(() => window.__k.feet()); await p.finger(at); await wait(150); await K((up) => window.__k.keyboard(up), up); await wait(400); all("keyboard", await K((up) => window.__k.typing(up), up)); n++;
        await K(() => window.__k.keyboard(0)); await wait(100);
      }
      await K(() => document.activeElement?.blur?.()); did.keyboard = n;
    }

    if (on("shift")) {
      await again(); let n = 1;
      const during = async (name, act, may, after) => {
        const t = await K(() => { window.__k.take(); return window.__k.now(); }); await act(); await wait(500); n++;
        const m = await K((may) => window.__k.moved({ last: true, words: true, inner: 4, may }), may); all("shift", m, `${name}: `);
        if (!m.length) all("shift", await K((t, may, after) => window.__k.shifts(t, may, after), t, may, after), `${name}: `);
        // what is open now has to be right as well
        await find(); if (on("wide")) all("wide", await K((w) => window.__k.wide(w), WIDTH), `after ${name}: `); if (on("trapped")) all("trapped", await K(() => window.__k.trapped()), `after ${name}: `); if (on("cut")) all("cut", await K(() => window.__k.cut()), `after ${name}: `);
      };
      // an order arrives: a copy of one that is waiting, placed now
      if (await K(() => { const o = window.__qa?.get("orders"); return !!o && !!document.querySelector(".nx-tabbar"); }) && s.as) {
        await during("an order arrives", async () => { await K(() => { const all = Object.entries(window.__qa.get("orders")); const hub = localStorage.getItem("warehouseHub"); const [id, o] = all.find(([, o]) => o.status === "incoming" && o.channel !== "online" && (!hub || o.hub === hub || o.placedAtHub === hub)) || all[0]; window.__arrived = `${id}9`; window.__qa.set(`orders/${id}9`, { ...o, id: `${o.id}9`, status: "incoming", createdAt: new Date().toISOString() }); }); await wait(600); }, rows);
        if (await K(() => !window.__qa.get(`orders/${window.__arrived}`))) fail("shift", "the made-up order", "did not arrive, so this proves nothing");
      }
      const search = await K(() => { const e = [...document.querySelectorAll("input[type=search]")].find((x) => window.__k.shown(x)); return !!e; });
      if (search) await during("typing in search", async () => { await p.type("input[type=search]", "ni"); }, found, KEY);
      if (search) {
        // The found rows may only answer a key. No key now, so nothing at all may move: first by itself, then under a finger.
        await K(() => window.__k.watch()); await wait(1500); all("shift", await K(() => window.__k.moved({ words: true })), "after the search, no key pressed: ");
        const at = await K((found) => { const K = window.__k; K.els = [...document.querySelectorAll(found)].filter(K.shown).slice(0, 1).map((r) => r.querySelector("button") || r); return K.els.length ? K.aim(0) : null; }, FOUND);
        if (at) { await K(() => window.__k.watch()); await p.hold(at, true); await wait(400); const m = await K(() => window.__k.moved({ words: true })); await p.letGo(); all("shift", m, "a finger held on a found row: "); }
      }
      const scrolls = await K(() => [...document.querySelectorAll(".nx-scroll")].some((e) => window.__k.shown(e) && e.scrollHeight > e.clientHeight + 200));
      if (scrolls) { await again(); const t = await K(() => window.__k.now()); await K(async () => { const b = [...document.querySelectorAll(".nx-scroll")].find((e) => window.__k.shown(e)); for (const way of [1, -1]) for (let i = 0; i < 14; i++) { b.scrollTop += way * 170; await new Promise(requestAnimationFrame); } }); await wait(200); n++; all("shift", await K((t) => window.__k.shifts(t), t), "scrolling down and up: "); }
      for (const st of s.steps || []) { await again(); if (st.from) await st.from(p); if (st.lands) await K((sel) => window.__k.lands(sel), st.lands); await during(st.name, () => st.do(p), st.may); if (st.lands) all("lands", await K(() => window.__k.landed()), `${st.name}: `); }
      did.shift = n;
    }

    if (on("answer")) {
      await again(); list = await find(); let slowest = 0, n = 0;
      for (const c of list) {
        if (c.off || c.field || c.drag || c.on || seenShapes.has(c.shape)) continue; if (LEAVES.test(c.name)) continue;
        let best = Infinity, tried = 0;
        for (; tried < 3 && best > SLOW; tried++) {
          const i = tried ? (await find()).find((x) => x.name === c.name)?.i ?? -1 : c.i; const at = i < 0 ? null : await K((i) => window.__k.aim(i), i); if (!at) break;
          await K(() => window.__k.arm()); await p.finger(at); await wait(450);
          const ms = await K(() => window.__k.answer()).catch(() => 0); best = Math.min(best, ms ?? Infinity); await again(); 
        }
        if (!tried) continue; seenShapes.add(c.shape); n++; if (best > SLOW) fail("answer", c.name, best === Infinity ? "shows nothing within 450 ms of the finger lifting" : `first change after ${best} ms`); else slowest = Math.max(slowest, best);
        list = list.length ? await find().then((now) => list.map((x) => ({ ...x, i: now.find((y) => y.name === x.name)?.i ?? -1 }))) : list; for (const x of list) if (x.i < 0) x.off = true;
      }
      did.answer = n ? `${n} (slowest ${slowest} ms)` : 0;
    }
    const errors = [...new Set(p.errors || [])]; if (errors.length) fail("error", "the page", errors.slice(0, 2).join(" / "));
  } finally { await p.done().catch(() => {}); }
  return did;
}

// ── the self-check: a small page where every rule is broken once, and the same page where none is ──
const BAD = `<style>#b1:active{transform:scale(.94)} #b2:active{padding:0 40px} #b3[aria-pressed=true]{width:140px} #bar{animation:up .3s} @keyframes up{from{transform:translateY(90px)}}</style>`;
const demo = (bad) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px sans-serif}button{height:48px;min-width:90px;border:0;overflow:hidden;white-space:nowrap}button:active{opacity:.6}.r{display:flex;gap:8px;padding:8px}.nx-tabbar,#nx-float{position:absolute;left:0;width:150px;top:322px;height:30px}#nx-float{left:160px;display:flex}#nx-float>*{flex:1}.r button{flex:none}</style>${bad ? BAD : ""}
<div class="r"><button id="b1" class="d-scale" onclick="note()">Scales</button><button class="d-next" onclick="note()">Next to it</button></div><div class="r"><button id="b2" class="d-pads" onclick="note()">Pads</button><button class="d-pushed" onclick="note()">Pushed</button></div>
<div class="r"><button id="b3" class="d-sel" aria-pressed="false" onclick="this.setAttribute('aria-pressed',this.getAttribute('aria-pressed')!=='true')">Select</button><button class="d-sel" aria-pressed="false" onclick="this.setAttribute('aria-pressed',this.getAttribute('aria-pressed')!=='true')">Other</button></div>
<div class="r"><button class="d-small" onclick="note()" style="${bad ? "height:30px;min-width:30px;width:30px" : "min-width:48px"}">x</button><button class="d-cut" onclick="note()" style="${bad ? "width:90px" : "width:136px"}">Words that are long</button><button class="d-slow" onclick="${bad ? "setTimeout(note,220)" : "note()"}">Slow</button></div>
<div style="${bad ? "transform:translateY(0)" : ""}"><div style="position:fixed;right:4px;top:360px" class="d-fixed">floats</div></div><div class="nx-scroll" style="overflow-x:hidden"><div class="d-wide" style="height:10px;width:${bad ? WIDTH + 300 : 100}px"></div></div>
<div class="r"><button class="d-add" onclick="bar.style.display='block'">Add</button></div><button id="bar" class="d-bar" onclick="note()" style="display:none;position:fixed;left:150px;bottom:20px;width:200px">Cart</button><div id="late"></div><div class="d-late" style="height:60px">Under the late notice</div><input type="text" class="d-field" style="position:absolute;top:${bad ? "80%" : "274px"};left:110px;height:44px;width:96px"><input type="search" class="d-search" oninput="${bad ? "setTimeout(()=>{hit.style.top='430px'},1600)" : "hit.style.top='430px'"}" style="position:absolute;top:274px;left:212px;height:44px;width:100px"><div id="hit" class="nx-item d-hit" style="position:absolute;left:8px;top:400px;width:120px;height:24px">found</div><div id="bars" style="visibility:hidden"><div class="nx-tabbar">tabs</div><div id="nx-float"><div class="nx-cart">cart</div><div class="d-message">Message</div></div></div><p id="n" style="position:absolute;top:340px">0</p>
<script>const note=()=>{n.textContent=+n.textContent+1};${bad ? "bars.style.visibility='';setTimeout(()=>{late.style.height='40px'},500);" : "visualViewport.addEventListener('resize',()=>{});"}</script>`;
const MUST = [["press", "d-scale", "scale"], ["press", "d-pads", "size"], ["press", "d-pads", "d-pushed"], ["select", "d-sel", "size"], ["shift", "d-late", "jump"], ["shift", "d-hit", "no key pressed"], ["wide", "nx-scroll", `${WIDTH + 300} wide`], ["cut", "d-cut", ""], ["target", "d-small", ""], ["answer", "d-slow", ""], ["trapped", "d-fixed", "transform"], ["lands", "d-bar", "90"], ["keyboard", "d-field", "glass"], ["keyboard", "nx-tabbar", "stays"], ["keyboard", "nx-cart", "stays"], ["keyboard", "d-message", "stays"]];
// A second small page: an order row whose middle lies between two small buttons, and a list with one button in sight and one far down, which the
// test has to scroll to. Bad: the row has no 44 x 44 of its own left (a band of 40 px on top), the near button pushes the list 30 px down and the
// far one scrolls it by 60; and while the test scrolls to the deep one, the list drops 25 px in the same frames. Good: the band is 50 px, the list stays, and
// neither the test's own scrolling nor rows drawn late, 92 px high where 120 were kept free, are called a move.
const demo2 = (bad) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px sans-serif}button{border:0;padding:0}.nx-scroll{height:100vh;overflow:hidden auto}.q-list{position:relative}.q-row{position:relative;width:300px;height:104px}.q-row button{position:absolute}.q-tap{inset:0;width:100%}.q-size,.q-out{top:${bad ? 40 : 50}px;bottom:0}.q-size{left:40px;width:93px}.q-out{left:167px;width:100px}.q-lazy{content-visibility:auto;contain-intrinsic-size:auto 120px}.q-lazy>i{display:block;height:92px}.q-near,.q-far,.q-deep{display:block;width:120px;height:48px}.q-n{position:fixed;right:0;top:0;width:20px;height:20px;margin:0}</style>
<div class="nx-scroll" id="box"><div class="q-list" id="list"><div class="q-row"><button class="q-tap" onclick="note()"></button><button class="q-size" onclick="note()">6</button><button class="q-out" onclick="note()">Out</button></div><button class="q-near" onclick="${bad ? "list.style.top='30px'" : "note()"}">Near</button>${'<div class="q-lazy"><i>row</i></div>'.repeat(14)}<button class="q-far" onclick="${bad ? "box.scrollTop-=60" : "note()"}">Far</button><button class="q-deep" onclick="note()">Deep</button><div style="height:900px">more rows</div></div></div><p id="n" class="q-n">0</p><script>const note=()=>{n.textContent=+n.textContent+1};${bad ? "box.onscroll=()=>{if(window.jump)list.style.top='25px'};" : ""}</script>`;
const MUST2 = [["target", "q-tap", "34x"], ["shift", "q-list", "near button: moves 0 across, 30 down"], ["shift", "q-list", "far button: moves 0 across, 60 down"], ["shift", "q-list", "jump while the test scrolls: moves 0 across, 25 down"]];
const STEPS2 = [{ name: "near button", do: (p) => p.tap(".q-near") }, { name: "far button", do: (p) => p.tap(".q-far") }, { name: "jump while the test scrolls", do: async (p) => { await p.evaluate(() => { window.jump = true; }); await p.tap(".q-deep"); } }];
// A third page: a field, and the bar with the screen's own button, which goes to its place above the keyboard when that comes up. [field's top, bar's top, bar's height, lid].
// Bad: four wrong places, and a bar that goes away. Good: the right place, and a bar that lies behind the open sheet you type in. "over": the bar's box is below the field, but something in it hangs over the field.
const GLASS = HEIGHT - Math.round(HEIGHT * 0.42), FOOT = { good: [120, GLASS - 60, 60], under: [120, GLASS - 30, 60], edge: [GLASS - 110, GLASS - 76, 76], over: [GLASS - 130, GLASS - 60, 60, true], tight: [20, 90, GLASS - 90], gone: [120, GLASS - 60, 60, false, "gone"], sheet: [GLASS - 110, GLASS - 76, 76, false, "sheet"] };
const demo3 = ([field, top, high, lid, how]) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px sans-serif}.nx-foot{position:absolute;left:0;right:0;background:#ccc}.f-lid{position:absolute;left:0;right:0;top:-70px;height:64px;background:#999}</style>
${how === "sheet" ? '<div class="nx-sheet" style="position:absolute;inset:0;z-index:5;background:#fff">' : "<div>"}<input type="text" class="f-field" style="position:absolute;left:16px;top:${field}px;width:200px;height:44px"></div><div class="nx-foot" id="foot"><button style="height:44px;width:120px">Save</button>${lid ? '<div class="f-lid" id="lid">lid</div>' : ""}</div>
<script>const place=()=>{const up=visualViewport.height<innerHeight-120;foot.style.top=(up?${top}:innerHeight-60)+'px';foot.style.height=(up?${high}:60)+'px';${lid ? "lid.style.display=up?'':'none';" : ""}${how === "gone" ? "foot.style.visibility=up?'hidden':'';" : ""}};place();visualViewport.addEventListener('resize',place);</script>`;
const PART2 = { steps: STEPS2, skip: ["press", "select", "wide", "cut", "answer", "trapped", "keyboard"] }, PART3 = { skip: ["press", "select", "wide", "cut", "answer", "trapped", "target", "shift"] };
const STEPS = [{ name: "add", do: (p) => p.tap(".d-add"), lands: ".d-bar", may: ".d-late" }];
const PAGES = [   // without `must` it is a good page: nothing at all may be called wrong on it
  { html: demo(true), must: MUST, steps: STEPS }, { html: demo(false), steps: STEPS }, { html: demo2(true), must: MUST2, ...PART2 }, { html: demo2(false), ...PART2 }, { html: demo3(FOOT.good), ...PART3 }, { html: demo3(FOOT.sheet), ...PART3 },
  ...[["under", "30 px below the top of the keyboard"], ["edge", "covers 10 px of the field"], ["over", "over the middle of the field"], ["tight", "leaves 90 px of the page"], ["gone", "disappears while you type"]].map(([k, w]) => ({ html: demo3(FOOT[k]), must: [["keyboard", "nx-foot", w]], ...PART3 })),
];
async function selfCheck(B) {
  const problems = []; const saved = only;
  for (const { html, must, steps, skip } of PAGES) {
    const got = []; const fresh = async () => { const ctx = await B.createBrowserContext(), p = await ctx.newPage(); await p.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone }); await p.setContent(html); await equip(p); p.errors = []; p.landed = 0; p.done = () => ctx.close(); await wait(700); return p; };
    await check({ name: "self", as: null, steps, skip }, fresh, new Set(), (f) => got.push(f));
    if (!must) for (const f of got) problems.push(`the good page was called wrong: ${f.check} ${f.el} ${f.what}`);
    else for (const [c, el, w] of must) { if (saved && !saved.includes(c)) continue; if (!phone && /target|keyboard/.test(c)) continue; if (!got.some((f) => f.check === c && (f.el.includes(el) || f.what.includes(el)) && (w === "scale" ? /size|moves/.test(f.what) : (f.el + f.what).includes(w)))) problems.push(`did not catch: ${c} on ${el}${w ? ` (${w})` : ""}`); }
  }
  return problems;
}

const folder = new URL("./press/", import.meta.url), screens = [];
for (const f of fs.readdirSync(folder).filter((f) => f.endsWith(".mjs")).sort()) { const m = await import(pathToFileURL(path.join(folder.pathname, f))); if (!Array.isArray(m.screens)) { console.error(`press/${f} has no screens list`); process.exit(2); } for (const s of m.screens) screens.push({ ...s, file: f }); }
const want = screens.filter((s) => new RegExp(filter, "i").test(s.name)); const B = await launch(); let code = 0; const t0 = Date.now();
if (flags.includes("--self") || !flags.includes("--no-self")) { const bad = await selfCheck(B); if (bad.length) { console.log(`SELF-CHECK FAILED\n  ${bad.join("\n  ")}`); await B.close(); process.exit(2); } console.log("self-check: catches the moving button and every other broken rule, and passes the good page"); }
if (!flags.includes("--self")) {
  if (!want.length) { console.log(`no screen called "${filter}". There are: ${screens.map((s) => s.name).join(", ")}`); await B.close(); process.exit(2); }
  const S = await serve(dir), shapes = new Set(), found = new Map(); let allowed = 0;
  for (const s of want) {
    const fresh = async () => {
      const p = await open(B, S.url, { size, as: s.as || "none", role: s.role || null, store: s.store || {}, path: s.path || "/new.html", hash: s.hash || "", wait: 700 });
      const calm = () => p.waitForFunction(() => !document.querySelector(".nx-tabpane[data-on] .nx-skel") && !(window.__pending > 0) && document.querySelector(".nx-app"), { timeout: 6000 }).catch(() => {});
      await calm(); await wait(250); await equip(p); p.landed = s.go ? await p.evaluate(() => 0) : 0; try { if (s.go) await s.go(p); await calm(); await wait(200); } catch (e) { await p.done(); throw new Error(`could not open the screen: ${e.message}`); } return p;
    };
    const mine = new Map(); const t = Date.now(); let did = {}; const tell = (f) => { if (f.ok) { allowed++; return; } const k = `${f.check} | ${f.el} | ${f.what.replace(/\d+ ms after.*/, "").replace(/^after [^:]*: /, "")}`; if (!mine.has(k)) mine.set(k, f); };
    try { did = await check(s, fresh, shapes, tell); } catch (e) { tell({ check: "stopped", el: s.file, what: e.message.split("\n")[0] }); }
    console.log(`\n${mine.size ? "FAIL" : "ok  "} ${s.name}  ${size}  ${Object.entries(did).map(([k, v]) => `${k} ${v}`).join(", ")}  ${Math.round((Date.now() - t) / 1000)} s`);
    for (const f of mine.values()) { console.log(`   ${f.check.padEnd(8)} ${f.el}\n            ${f.what}`); const k = `${f.check}  ${f.el}`; if (!found.has(k)) found.set(k, new Set()); found.get(k).add(s.name); }
  }
  S.close(); if (found.size) code = 1;
  console.log(`\n${want.length} screens at ${size}, ${Math.round((Date.now() - t0) / 1000)} s. ${found.size ? `${found.size} things to fix:` : "Nothing moves."}${allowed ? ` (${allowed} allowed by the screens' own lists)` : ""}`);
  for (const [k, names] of [...found].sort()) console.log(`  ${k}   on ${[...names].join(", ")}`);
}
await B.close(); process.exit(code);
