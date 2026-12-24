// What press.mjs runs INSIDE the page: finds what can be pressed, measures boxes, watches them, reads the browser's
// own layout-shift entries, and says what each element is in words a person can search the code for. Needs no app code.
export function inPage() {
  if (window.__k) return; const K = (window.__k = {});
  const SEL = "button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=switch],[role=checkbox],[role=radio],[role=menuitem],[role=option]";
  const ACTS = ["onClick", "onPointerDown", "onMouseDown", "onTouchStart"];
  const round = (v) => Math.round(v * 10) / 10;
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const props = (el) => { for (const k in el) if (k.startsWith("__reactProps$")) return el[k]; return null; };
  K.frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  K.name = (el) => {
    if (!el || el.nodeType !== 1) return String(el?.nodeName || el);
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).map((c) => `.${c}`).join("") : "";
    const data = ["data-act", "data-to", "data-tab", "data-testid", "data-size"].filter((a) => el.hasAttribute(a)).map((a) => `[${a}=${el.getAttribute(a)}]`).join("");
    const text = clean(el.getAttribute("aria-label") || el.placeholder || el.textContent).slice(0, 44);
    const own = `${el.tagName.toLowerCase()}${cls}${data}${text ? ` "${text}"` : ""}`;
    return cls || data ? own : `${own} in ${K.name(el.parentElement).replace(/ ".*/, "")}`;
  };
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5 && !el.closest("[inert]") && getComputedStyle(el).visibility !== "hidden"; };
  K.shown = shown;
  const inside = (r) => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  const always = (el) => el.getAnimations().some((a) => a.effect?.getTiming().iterations === Infinity);   // spinners, loading shimmer
  const off = (el) => !!(el.disabled || el.closest("[aria-disabled=true]") || getComputedStyle(el).pointerEvents === "none");
  const clear = (el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (getComputedStyle(n).opacity === "0") return false; return true; };

  // ── what can be pressed ──
  /** Same shape = same part of the kit: thirty rows of one list are one shape. */
  K.shape = (el) => [el.tagName, (el.className || "").toString(), el.getAttribute("role"), el.getAttribute("data-act"), el.getAttribute("data-testid"), el.getAttribute("aria-haspopup"), /nx-ib/.test(el.className) ? el.getAttribute("aria-label") : ""].join("|");
  K.find = () => {
    K.els = [...document.body.querySelectorAll("*")].filter((el) => {
      if (/nx-scrim/.test(el.className)) return false;                       // the dark area behind a sheet: not a thing to press
      if (el instanceof SVGElement) return false;
      const p = props(el); const hit = el.matches(SEL) || (p && el.tagName !== "FORM" && ACTS.some((k) => p[k]));
      return hit && shown(el) && clear(el);
    });
    return K.els.map((el, i) => ({ i, name: K.name(el), shape: K.shape(el), off: !!el.disabled, field: /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName), drag: !el.matches(SEL),
      early: ACTS.slice(1).some((k) => props(el)?.[k]) && !props(el)?.onClick, on: el.getAttribute("aria-pressed") === "true" || el.hasAttribute("aria-current") || el.getAttribute("aria-selected") === "true",
      selects: el.matches("[aria-pressed],[role=switch],[role=tab],[role=radio],[role=checkbox],[aria-selected]") }));
  };
  const owns = (el, h) => { if (!h) return false; if (h === el) return true; const lab = h.closest("label"); if (lab && lab.contains(el) && !h.closest("button")) return true; if (!el.contains(h)) return false; const c = h.closest(SEL); return !c || c === el || !el.contains(c); };
  /** This test scrolls to reach a control, as a person would. Only the distance scrolled is taken off: it is read in the same breath, before any code of
      the app can run. What moves in the two frames after it is the app's and counts. One thing is known and taken off by its exact size: list rows the
      browser had not drawn yet (content-visibility) get their real height now. What came into sight is watched from here on. */
  const rect = (n) => { const r = n.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
  const scroller = (n) => { for (let p = n.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return null; };
  const ownScroll = (el, how) => {
    if (!base) { el.scrollIntoView(how); return () => {}; }
    const was = new Map([...base.keys()].filter((n) => n.isConnected).map((n) => [n, rect(n)]));
    el.scrollIntoView(how);
    for (const [n, a] of was) { const b = base.get(n); rect(n).forEach((v, i) => { b[i] += v - a[i]; }); }
    const undrawn = new Map(); for (const n of document.body.querySelectorAll("*")) if (n.firstElementChild && getComputedStyle(n).contentVisibility === "auto" && n.firstElementChild.checkVisibility && !n.firstElementChild.checkVisibility({ contentVisibilityAuto: true })) undrawn.set(n, rect(n)[3]);
    const waits = (n) => { for (let p = n; p; p = p.parentElement) if (undrawn.has(p)) return true; return false; };
    for (const [n, b] of boxes()) if (!base.has(n) && !waits(n)) base.set(n, b);
    const count = new Map([...base.keys()].map((n) => [n, n.getElementsByTagName("*").length])), tops = new Map(); for (const n of undrawn.keys()) { const s = scroller(n); if (s) tops.set(s, s.scrollTop); }
    return () => {
      const drawn = [...undrawn].filter(([n]) => n.isConnected).map(([n, h]) => ({ n, dh: rect(n)[3] - h, s: scroller(n) })).filter((x) => Math.abs(x.dh) > 0.05);
      const near = (v, o) => (Math.abs(v - o) < Math.abs(v) ? o : 0);         // for what need not follow: a box of fixed height, a bar that sticks
      const sticks = (n) => { for (let p = n; p; p = p.parentElement) if (/sticky|fixed/.test(getComputedStyle(p).position)) return true; return false; };
      // the browser scrolls along by the height of rows it drew above what you look at: only such a sum is its own doing
      const along = new Map(); for (const [s, top] of tops) { let sum = 0; const by = s.scrollTop - top; along.set(s, 0); for (const x of drawn) if (x.s === s) { sum += x.dh; if (Math.abs(sum - by) < 1) along.set(s, by); } }
      for (const [n, b] of base) {
        if (!n.isConnected) continue; const now = rect(n), s = drawn.length ? scroller(n) : null; let above = 0, within = 0;
        for (const x of drawn) { if (n.contains(x.n)) within += x.dh; else if (x.s === s && x.n.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING && !x.n.contains(n)) above += x.dh; }
        if (drawn.length) { const by = above - (along.get(s) || 0); b[1] += sticks(n) ? near(now[1] - b[1], by) : by; b[3] += near(now[3] - b[3], within); }
        if (count.has(n) && n.getElementsByTagName("*").length !== count.get(n)) b[3] = now[3];   // a long list added its next rows: it is longer, and whatever that pushed is still seen
      }
      for (const [n, b] of boxes()) if (!base.has(n)) base.set(n, b);
    };
  };
  /** Where a finger lands on control i. null = something covers it (a sheet is over it), so nobody can press it now. */
  K.aim = async (i) => {
    const el = K.els[i]; if (!el?.isConnected) return null;
    let r = el.getBoundingClientRect();
    const spot = () => { r = el.getBoundingClientRect(); for (const [fx, fy] of [[.5, .5], [.3, .5], [.7, .5], [.5, .25], [.5, .75], [.12, .5], [.88, .5], [.1, .12], [.9, .88]]) { const x = r.x + r.width * fx, y = r.y + r.height * fy; if (x > 0 && y > 0 && x < innerWidth && y < innerHeight && owns(el, document.elementFromPoint(x, y))) return { x, y }; } return null; };
    const out = r.width < innerWidth && (r.left < 0 || r.right > innerWidth); const away = out || r.top < 100 || r.bottom > innerHeight - 110;
    if (away || !spot()) { const done = ownScroll(el, { block: "center", inline: out ? "center" : "nearest", behavior: "instant" }); await K.frame(); await K.frame(); done(); }
    return spot();
  };

  const HIDDEN = ".nx-screen[inert],.nx-tabpane[inert]";                    // screens under the top one. The screen behind an open sheet is watched too.
  // ── boxes: take them, watch them, say which moved ──
  const boxes = () => { const m = new Map(); for (const el of document.body.querySelectorAll("*")) { if (el instanceof SVGElement && el.tagName !== "svg") continue; const r = el.getBoundingClientRect(); if (r.width < 0.5 || r.height < 0.5 || !inside(r)) continue; if (el.closest(HIDDEN) || getComputedStyle(el).visibility === "hidden" || always(el)) continue; m.set(el, [r.x, r.y, r.width, r.height, clean(el.textContent)]); } return m; };
  let base = null, worst = null, watching = 0;
  const see = () => { for (const [el, b] of base) { if (!el.isConnected) continue; const r = el.getBoundingClientRect(); if (!r.width && !r.height) continue; const d = [r.x - b[0], r.y - b[1], r.width - b[2], r.height - b[3]]; const size = Math.max(...d.map(Math.abs)); if (size > 0.5 && size > (worst.get(el)?.size || 0)) worst.set(el, { size, d, was: b, now: [r.x, r.y, r.width, r.height] }); } };
  K.take = () => { base = boxes(); worst = new Map(); return base.size; };
  K.watch = () => { K.take(); const id = ++watching; const go = () => { if (id !== watching) return; see(); requestAnimationFrame(go); }; requestAnimationFrame(go); };
  const say = ([el, w]) => { const [x, y, a, b] = w.d.map(round); const out = []; if (x || y) out.push(`moves ${x} across, ${y} down`); if (a || b) out.push(`size ${round(w.was[2])}x${round(w.was[3])} to ${round(w.now[2])}x${round(w.now[3])}`); return { el: K.name(el), what: out.join(", "), px: round(w.size) }; };
  /** may: selector of what is allowed to move (with everything in it). words: a box whose own words changed may change width.
      near: only look at the pressed control's own group; inner: px a control's inside may shift when its words turn bold. */
  K.moved = ({ may, words = false, inner = 0, last = false } = {}) => {
    watching++; if (last) worst = new Map(); see();
    const list = [...worst].filter(([el, w]) => {
      if (el.closest(".nx-seg__th")) return false;                            // the pill that slides under the chosen segment
      const still = Math.abs(w.d[0]) < 0.6 && Math.abs(w.d[1]) < 0.6; if (may && (el.closest(may) || (still && el.querySelector(may)))) return false;   // a list grows with its rows
      const sameWords = clean(el.textContent) === w.was[4]; if (words && !sameWords && Math.abs(w.d[0]) < 0.6 && Math.abs(w.d[1]) < 0.6 && Math.abs(w.d[3]) < 0.6) return false;
      if (inner && w.size <= inner) { const c = el.parentElement?.closest("[aria-pressed],[role=tab]"); if (c && !worst.has(c)) return false; }
      return true;
    });
    // say it once: a child that only went along with its parent is not news
    const has = new Map(list); const same = (a, b) => a.d.every((v, i) => (i > 1 ? true : Math.abs(v - b.d[i]) < 0.6));
    const own = list.filter(([el, w]) => { for (let n = el.parentElement; n; n = n.parentElement) { const p = has.get(n); if (p && same(p, w)) return false; } return true; });
    // a box that only grew because of what is in it is not news either, and things pushed the same way are one line
    const cause = own.filter(([el, w]) => !(Math.abs(w.d[0]) < 0.6 && Math.abs(w.d[1]) < 0.6 && own.some(([c]) => c !== el && el.contains(c)))); const lines = [];
    for (const x of cause) { const twin = lines.find((l) => Math.abs(l.w.d[0]) + Math.abs(l.w.d[1]) > 0.6 && [0, 1].every((i) => Math.abs(l.w.d[i] - x[1].d[i]) < 0.6)); if (twin && Math.abs(x[1].d[2]) < 0.6 && Math.abs(x[1].d[3]) < 0.6) twin.more++; else lines.push({ el: x[0], w: x[1], more: 0 }); }
    return lines.sort((a, b) => b.w.size - a.w.size).slice(0, 5).map((l) => { const s = say([l.el, l.w]); return l.more ? { ...s, what: `${s.what} (and ${l.more} more with it)` } : s; });
  };

  // ── the browser's own layout-shift entries ──
  const shifts = []; const take = (list) => { for (const e of list) shifts.push({ at: e.startTime, value: e.value, sources: (e.sources || []).map((s) => ({ n: s.node, a: s.previousRect, b: s.currentRect })) }); };
  let po = null; try { po = new PerformanceObserver((l) => take(l.getEntries())); po.observe({ type: "layout-shift", buffered: true }); } catch { /* not this browser */ }
  K.now = () => performance.now();
  // when a key changed a search field: only then may found rows change place
  const keys = []; document.addEventListener("input", (e) => { if (e.target.type === "search") keys.push(performance.now()); }, true);
  /** after: ms after a key press in search in which `may` counts; without it `may` always counts. */
  K.shifts = (since, may, after) => { if (po) take(po.takeRecords()); const out = []; for (const s of shifts) { if (s.at < since) continue; for (const { n, a, b } of s.sources) { const el = n?.nodeType === 1 ? n : n?.parentElement; if (!el || !el.isConnected || el.closest(HIDDEN) || (may && el.closest(may) && (!after || keys.some((t) => s.at >= t && s.at - t <= after)))) continue; const d = [b.x - a.x, b.y - a.y, b.width - a.width, b.height - a.height]; if (Math.max(Math.abs(d[0]), Math.abs(d[1])) < 1) continue; out.push({ el: K.name(el), what: `browser saw it jump ${round(d[0])} across, ${round(d[1])} down, ${Math.round(s.at)} ms after the page opened`, px: round(Math.max(...d.map(Math.abs))) }); } } return out.slice(0, 5); };

  // ── things that are wrong while nothing is pressed ──
  const scrollsX = (el) => { for (let n = el.parentElement; n; n = n.parentElement) if (/auto|scroll/.test(getComputedStyle(n).overflowX) && !/nx-scroll|nx-sheet__b/.test(n.className)) return true; return false; };
  K.wide = (width) => {
    const out = []; if (innerWidth > width + 1 || document.documentElement.scrollWidth > width + 1) out.push({ el: "the page", what: `is ${Math.max(innerWidth, document.documentElement.scrollWidth)} wide on a ${width} screen` });
    for (const el of document.querySelectorAll(".nx-scroll,.nx-sheet__b,.nx-sheet,.nx-menu,.nx-cover,.nx-app")) if (shown(el) && el.scrollWidth > el.clientWidth + 1) { const edge = el.getBoundingClientRect().right; const who = [...el.querySelectorAll("*")].filter((c) => shown(c) && c.getBoundingClientRect().right > edge + 1 && !scrollsX(c)).sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0]; out.push({ el: K.name(el), what: `content is ${el.scrollWidth} wide in ${el.clientWidth}${who ? `, pushed out by ${K.name(who)}` : ""}` }); }
    return out;
  };
  /** Words cut inside a control: an ellipsis, a line cut off, or words outside the control's own box. */
  K.cut = () => {
    const out = [];
    for (const el of K.els) {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !el.matches(SEL)) continue; const box = el.getBoundingClientRect();
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t; (t = w.nextNode()); ) {
        if (!clean(t.data)) continue; const p = t.parentElement; if (p.closest(".nx-sr") || getComputedStyle(p).visibility === "hidden") continue;
        const range = document.createRange(); range.selectNodeContents(t); const r = range.getBoundingClientRect(); if (!r.width) continue;
        let bad = null; if (r.right > box.right + 1 || r.left < box.left - 1) bad = `words are ${round(r.width)} wide, the button ${round(box.width)}`;
        for (let n = p; !bad && n && el.contains(n); n = n.parentElement) { const c = getComputedStyle(n); if (c.overflowX === "visible" || c.display === "inline") continue; if (n.scrollWidth > n.clientWidth + 1) bad = `words need ${n.scrollWidth}, there is room for ${n.clientWidth}`; else if (c.webkitLineClamp !== "none" && n.scrollHeight > n.clientHeight + 3) bad = `lines need ${n.scrollHeight}, there is room for ${n.clientHeight}`; }
        if (bad) { out.push({ el: K.name(el), what: `"${clean(t.data).slice(0, 50)}": ${bad}` }); break; }
      }
    }
    return out;
  };
  /** How big a target control i really is: walk out from the finger until something else answers. */
  K.reach = async (i) => {
    const el = K.els[i]; const p = await K.aim(i); if (!p) return null;
    const walk = (x, y, dx, dy) => { let n = 0; while (n < 48 && owns(el, document.elementFromPoint(x + dx * (n + 1), y + dy * (n + 1)))) n++; return n; };
    const w = walk(p.x, p.y, -1, 0) + walk(p.x, p.y, 1, 0) + 1, h = walk(p.x, p.y, 0, -1) + walk(p.x, p.y, 0, 1) + 1; const r = el.getBoundingClientRect();
    if ((w < 44 || h < 44) && r.width >= 44 && r.height >= 44) {              // every 4 px of the square has to answer for this control
      const all = (x, y) => { for (let a = 0; a <= 44; a += 4) for (let b = 0; b <= 44; b += 4) if (!owns(el, document.elementFromPoint(Math.min(x + a, x + 43.5), Math.min(y + b, y + 43.5)))) return false; return true; };
      for (let y = r.top + 0.5; y + 44 <= r.bottom; y += 4) for (let x = r.left + 0.5; x + 44 <= r.right; x += 4) if (all(x, y)) return { w: 44, h: 44, box: `${round(r.width)}x${round(r.height)}` };
    }
    return { w, h, box: `${round(r.width)}x${round(r.height)}` };
  };
  const FLOATS = ".nx-sheet,.nx-cover,.nx-as,.nx-al,.nx-menu,.nx-toast,.nx-cart,.nx-foot,.nx-tabbar,.nx-suggest,[data-floats]";
  K.trapped = () => {
    const out = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (!shown(el)) continue; const c = getComputedStyle(el); if (!(c.position === "fixed" || el.matches(FLOATS))) continue;
      for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) { const s = getComputedStyle(n); const why = s.transform !== "none" ? `transform: ${s.transform}` : s.translate !== "none" ? "translate" : s.scale !== "none" ? "scale" : s.filter !== "none" ? `filter: ${s.filter}` : (s.backdropFilter || "none") !== "none" ? `backdrop-filter: ${s.backdropFilter}` : /transform|filter|perspective/.test(s.willChange) ? `will-change: ${s.willChange}` : ""; if (why) { out.push({ el: K.name(el), what: `floats inside ${K.name(n)}, which has ${why}` }); break; } }
    }
    return out;
  };

  // ── how fast a tap answers: from the tap to the first change, laid out and ready to draw, plus one frame ──
  K.arm = () => {
    const T = (K.tap = { up: 0, seen: 0 }); const lift = () => { if (!T.up) T.up = performance.now(); };
    for (const n of ["touchend", "mouseup"]) window.addEventListener(n, lift, { capture: true, once: true });
    const mo = new MutationObserver((ms) => { if (T.seen || !T.up || !ms.some((m) => m.type !== "attributes" || !/^(data-solid)$/.test(m.attributeName))) return; mo.disconnect(); void document.body.offsetHeight; T.seen = performance.now() + 16; });
    mo.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  };
  K.answer = () => (K.tap.up && K.tap.seen > 0 ? Math.max(0, Math.round(K.tap.seen - K.tap.up)) : null);

  // ── something that appears must be in its final place, and take a tap there, on its very first frame ──
  K.lands = (sel) => {
    const L = (K.land = { sel, first: null, hit: null });
    const look = () => { if (L.first) return; const el = [...document.querySelectorAll(sel)].find(shown); if (!el) return; const r = el.getBoundingClientRect(); L.first = [r.x, r.y, r.width, r.height]; const x = r.x + r.width / 2, y = r.y + r.height / 2, h = document.elementFromPoint(x, y); L.hit = owns(el, h) ? null : h ? K.name(h) : `nothing: its middle is at ${round(y)}, off the glass`; mo.disconnect(); };
    const mo = new MutationObserver(look); mo.observe(document, { subtree: true, childList: true, attributes: true });
    if ([...document.querySelectorAll(sel)].some(shown)) L.early = true;
  };
  K.landed = () => {
    const L = K.land, el = [...document.querySelectorAll(L.sel)].find(shown); if (L.early) return [{ el: L.sel, what: "was there before the step, so this proves nothing" }]; if (!el || !L.first) return [{ el: L.sel, what: "never appeared" }];
    const r = el.getBoundingClientRect(), d = [r.x, r.y, r.width, r.height].map((v, i) => round(L.first[i] - v)), out = [];
    if (d.some((v) => Math.abs(v) > 0.5)) out.push({ el: K.name(el), what: `on its first frame it is ${d[0]} across, ${d[1]} down from its final place, size ${round(L.first[2])}x${round(L.first[3])} (final ${round(r.width)}x${round(r.height)})` });
    if (L.hit) out.push({ el: K.name(el), what: `on its first frame a tap on it reaches ${L.hit}` });
    return out;
  };

  // ── the phone's keyboard: the glass gets shorter, the page does not ──
  K.keyboard = (up) => { const v = window.visualViewport; if (up) Object.defineProperty(v, "height", { configurable: true, get: () => innerHeight - up }); else delete v.height; v.dispatchEvent(new Event("resize")); };
  const FEET = () => [...document.querySelectorAll(".nx-foot")].filter((b) => shown(b) && clear(b) && inside(b.getBoundingClientRect()));
  let feet = []; K.feet = () => { feet = FEET(); };                         // the bars that stand there before the field is tapped
  K.typing = (up) => {
    const out = [], a = document.activeElement, glass = innerHeight - up; if (!a || !a.matches("input,textarea")) return [{ el: "the field", what: "lost the cursor when the keyboard came up" }];
    const r = a.getBoundingClientRect(); if (r.top < -1 || r.bottom > glass + 1) out.push({ el: K.name(a), what: `is at ${round(r.top)} to ${round(r.bottom)}, the glass above the keyboard ends at ${glass}` });
    else { const h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); if (h && h !== a && !a.contains(h) && !h.closest("label")?.contains(a)) out.push({ el: K.name(a), what: `is covered by ${K.name(h)}` }); }
    // The bar with the screen's own button (Save, Send) stays, right above the keyboard: hiding it would cost a tap. It may not lie under the keyboard,
    // may not cover the field, and has to leave 100 px of the page in sight between the screen's top bar and itself. Only .nx-foot: everything else steps aside.
    // A bar of the screen behind the open sheet you type in is not the bar of what you are doing: left out.
    const layer = a.closest(".nx-sheet,.nx-cover,.nx-as,.nx-al,.nx-menu"), behind = (b) => !!layer && !layer.contains(b), now = FEET();
    for (const b of feet) if (!behind(b) && !now.includes(b) && (b.isConnected || !now.length)) out.push({ el: K.name(b).replace(/ ".*/, ""), what: "disappears while you type: it has to stay, right above the keyboard" });
    for (const b of now) if (!behind(b)) {
      const q = b.getBoundingClientRect(), bar = K.name(b).replace(/ ".*/, "");
      if (q.bottom > glass + 1) out.push({ el: bar, what: `lies ${round(q.bottom - glass)} px below the top of the keyboard (${round(q.top)} to ${round(q.bottom)}, glass ends at ${glass})` });
      const x = Math.min(q.right, r.right) - Math.max(q.left, r.left), y = Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top); if (x > 1 && y > 1) out.push({ el: bar, what: `covers ${round(y)} px of the field you type in, ${K.name(a)}` });
      if (b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) out.push({ el: bar, what: `lies over the middle of the field you type in, ${K.name(a)}` });
      const nav = [...(b.closest(".nx-screen") || document).querySelectorAll(".nx-nav")].find(shown)?.getBoundingClientRect(), top = nav && nav.top <= 1 ? Math.max(0, nav.bottom) : 0;
      if (q.top - top < 100) out.push({ el: bar, what: `leaves ${round(Math.max(0, q.top - top))} px of the page in sight above it, 100 is the least` });
    }
    for (const b of document.querySelectorAll(".nx-tabbar,#nx-float > *")) if (!b.matches(".nx-foot") && shown(b) && clear(b)) { const q = b.getBoundingClientRect(); if (q.top < glass - 1 && q.bottom > 0) out.push({ el: K.name(b).replace(/ ".*/, ""), what: `stays up over the keyboard (${round(q.top)} to ${round(q.bottom)}, glass ends at ${glass})` }); }
    return out;
  };
}
