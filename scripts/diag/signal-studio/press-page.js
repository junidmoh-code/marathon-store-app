// Code that runs inside the QA page for press.mjs: a fixed clock and seeded random,
// stand-ins for print/open/download/clipboard (recorded, never performed), and the
// readers for controls and visible text.
export function boot(T0, role, store) {
  // same clock: starts at T0 in every build, then runs at real speed
  const RealDate = Date; const start = RealDate.now(); const now = () => T0 + (RealDate.now() - start);
  class QADate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } }
  window.Date = QADate;
  // same random numbers
  let s = 0x2f6b1a9d; const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  Math.random = rnd;
  crypto.getRandomValues = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < u.length; i++) u[i] = Math.floor(rnd() * 256); return a; };
  crypto.randomUUID = () => "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.floor(rnd() * 16) >> (Number(c) / 4))).toString(16));

  const top = window.top; const LOG = () => (top.__log = top.__log || []);
  const log = (k, o = {}) => LOG().push({ k, ...o });
  const txt = () => (document.body ? document.body.textContent.replace(/\s+/g, " ").trim() : "");
  window.print = () => log("print", { value: window === top ? document.title : txt().slice(0, 4000) });
  window.open = (u) => { log("open", { value: String(u || "") }); const doc = document.implementation.createHTMLDocument("");
    return { closed: false, focus() {}, close() { log("popupText", { value: (doc.body?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 4000) }); }, print() { log("print", { value: (doc.body?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 4000) }); }, document: doc, location: { href: "", assign() {}, replace() {} }, addEventListener() {}, postMessage() {} }; };
  const clip = { writeText: async (t) => log("clipboard", { value: String(t) }), write: async () => log("clipboard", { value: "<items>" }), readText: async () => "" };
  try { Object.defineProperty(navigator, "clipboard", { value: clip, configurable: true }); } catch { /* fixed */ }
  try { Object.defineProperty(navigator, "share", { value: async (d) => log("share", { value: { title: d?.title, text: d?.text, url: d?.url, files: d?.files?.length || 0 } }), configurable: true }); Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true }); } catch { /* fixed */ }
  navigator.vibrate = (p) => (log("vibrate", { value: p }), true);
  const blobs = new Map(); const mk = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => { const u = mk(b); blobs.set(u, b); return u; };
  const anchor = (a) => {
    const href = a.getAttribute("href") || "";
    if (a.hasAttribute("download")) { const e = { k: "download", value: { name: a.getAttribute("download"), type: null } }; LOG().push(e); const b = blobs.get(a.href);
      if (b) { e.value.type = b.type; if (/text|csv|json/.test(b.type)) { top.__pending = (top.__pending || 0) + 1; b.text().then((t) => { e.value.body = t.slice(0, 20000); top.__pending--; }); } else e.value.size = b.size; } return true; }
    if (href && !href.startsWith("#") && (a.target === "_blank" || /^(https?:|tel:|mailto:|whatsapp:|sms:|intent:)/i.test(href))) { log("link", { value: href }); return true; }
    return false;
  };
  const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!anchor(this)) click.call(this); };
  window.addEventListener("click", (e) => { const a = e.target.closest?.("a[href]"); if (a && anchor(a)) e.preventDefault(); }, true);
  // a file picker cannot open here: remember which input asked, press.mjs hands it a file
  const fileClick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () { if (this.type === "file") { window.__fileAsk = this; log("filechooser", { value: { accept: this.accept, capture: this.getAttribute("capture"), multiple: this.multiple } }); return; } fileClick.call(this); };
  window.addEventListener("click", (e) => { if (e.target instanceof HTMLInputElement && e.target.type === "file") { e.preventDefault(); window.__fileAsk = e.target; log("filechooser", { value: { accept: e.target.accept, capture: e.target.getAttribute("capture"), multiple: e.target.multiple } }); } }, true);

  if (window !== top) return;
  if (!sessionStorage.getItem("qa.boot")) { sessionStorage.setItem("qa.boot", "1"); if (role) localStorage.setItem("marathon_role", role); for (const [k, v] of Object.entries(store || {})) localStorage.setItem(k, v); }
  window.__mut = performance.now(); window.__shown = [];
  new MutationObserver((ms) => {
    window.__mut = performance.now();
    for (const m of ms) {
      const add = m.type === "characterData" ? [m.target] : [...m.addedNodes];
      for (const n of add) { const t = (n.textContent || "").replace(/\s+/g, " ").trim(); if (t && t.length < 400 && window.__shown.length < 4000 && n.nodeName !== "STYLE" && n.nodeName !== "SCRIPT") window.__shown.push(t); }
    }
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
}

/* ── readers (installed once per page) ── */
export function readers() {
  const Q = (window.__q = {});
  const SEL = "button,a[href],input,select,textarea,summary,[role=button],[role=tab],[role=switch],[role=checkbox],[role=radio],[role=menuitem],[role=option],[role=link],[role=combobox],[role=slider],[contenteditable=true]";
  const clickProps = ["onClick", "onPointerDown", "onMouseDown", "onTouchStart", "onDoubleClick", "onContextMenu"];
  const reactProps = (el) => { for (const k in el) if (k.startsWith("__reactProps$")) return el[k]; return null; };
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  Q.shown = (el) => {
    if (!el.getClientRects().length) return false; const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    if (getComputedStyle(el).visibility === "hidden") return false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (getComputedStyle(n).opacity === "0" && !(el.type === "checkbox" || el.type === "radio" || el.type === "file")) return false;
    return true;
  };
  const textOf = (el) => { const out = []; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode()); ) { const p = n.parentElement; if (!p || p.closest("style,script") || !p.getClientRects().length || getComputedStyle(p).visibility === "hidden") continue; const t = clean(n.data); if (t) out.push(t); } return out.join(" "); };
  const roleOf = (el) => el.getAttribute("role") || (el.tagName === "A" ? "link" : el.tagName === "INPUT" ? `input:${el.type}` : el.tagName === "BUTTON" ? "button" : ["SELECT", "TEXTAREA", "SUMMARY"].includes(el.tagName) ? el.tagName.toLowerCase() : "clickable");
  const nameOf = (el) => {
    const by = el.getAttribute("aria-labelledby");
    let n = el.getAttribute("aria-label") || (by && by.split(" ").map((i) => document.getElementById(i)?.textContent || "").join(" "));
    if (!n && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) n = [...(el.labels || [])].map((l) => textOf(l)).join(" ") || el.placeholder || el.getAttribute("name") || el.title || (/button|submit/.test(el.type) ? el.value : "");
    if (!n) n = textOf(el) || el.title || [...el.querySelectorAll("img[alt]")].map((i) => i.alt).join(" ");
    return clean(n).slice(0, 90);
  };
  const pathOf = (el) => { const p = []; for (let n = el; n && n !== document.body && p.length < 7; n = n.parentElement) p.push(n.tagName); return p.join("<"); };
  Q.elements = () => {
    const out = [];
    for (const el of document.body.querySelectorAll("*")) {
      let hit = el.matches(SEL);
      if (!hit) { const p = reactProps(el); if (p && el.tagName !== "FORM") hit = clickProps.some((k) => p[k]); if (!hit && el.tagName === "LABEL" && el.querySelector("input")) hit = true; }
      if (!hit) continue;
      if (el.type === "hidden") continue;
      if (el.type !== "file" && !Q.shown(el)) continue;
      out.push(el);
    }
    return out;
  };
  Q.describe = (el) => {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const vw = innerWidth, vh = innerHeight;
    let role = roleOf(el);
    if (role === "clickable" && el.querySelector(SEL)) role = r.width >= vw - 2 && r.height >= vh - 2 ? "backdrop" : "area";
    const state = [];
    for (const a of ["aria-pressed", "aria-selected", "aria-checked", "aria-expanded", "aria-current", "inputmode", "maxlength", "min", "max", "step", "autocomplete", "accept", "capture", "type"]) if (el.hasAttribute(a)) state.push(`${a}=${el.getAttribute(a)}`);
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") { if (/checkbox|radio/.test(el.type)) state.push(`checked=${el.checked}`); else if (el.type !== "file") state.push(`value=${el.value}`); if (el.readOnly) state.push("readonly"); }
    if (el.tagName === "SELECT") state.push(`value=${el.value}`, `options=${[...el.options].map((o) => o.value + ":" + clean(o.textContent) + (o.disabled ? "(off)" : "")).join("|")}`);
    const off = !!(el.disabled || el.closest("[aria-disabled=true],fieldset:disabled") || cs.pointerEvents === "none");
    return { role, name: role === "backdrop" ? "" : nameOf(el), path: pathOf(el), off, state: state.join(" "), file: el.type === "file" };
  };
  Q.controls = () => { const els = Q.elements(); Q.els = els; return els.map(Q.describe); };
  Q.text = () => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode()); ) { const p = n.parentElement; if (!p || p.closest("style,script,option") || !p.getClientRects().length || getComputedStyle(p).visibility === "hidden") continue; const t = clean(n.data); if (t) out.push(t); } return out; };
  Q.layers = () => [...document.body.querySelectorAll("*")].filter((e) => { const cs = getComputedStyle(e); if (cs.position !== "fixed" && e.getAttribute("role") !== "dialog") return false; const r = e.getBoundingClientRect(); return r.width * r.height > innerWidth * innerHeight * 0.2 && +cs.zIndex !== -1 && cs.visibility !== "hidden" && cs.display !== "none"; });
  Q.rects = () => Q.els.map((e) => { if (!e.isConnected) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10); });
  // names of the React components on the page now (needs a build made with QA_NAMES=1)
  Q.comps = () => {
    const root = document.getElementById("root"); const k = root && Object.keys(root).find((x) => x.startsWith("__reactContainer$")); if (!k) return [];
    const out = new Set(); let top = root[k]; top = top?.stateNode?.current || top; const st = [top];
    while (st.length) { const f = st.pop(); if (!f) continue; const t = f.type; const n = typeof t === "function" ? t.displayName || t.name : t && typeof t === "object" ? t.type?.name || t.render?.name : null; if (n && /^[A-Z]/.test(n)) out.add(n); if (f.sibling) st.push(f.sibling); if (f.child) st.push(f.child); }
    return [...out];
  };
  Q.focus = () => { const a = document.activeElement; if (!a || a === document.body) return "none"; const d = Q.describe(a); return `${d.role} "${d.name}" ${d.state.replace(/value=\S*/, "")}`; };
  // where a finger would land for control i, and whether it would really get it
  Q.aim = (i) => {
    const el = Q.els[i]; if (!el || !el.isConnected) return { gone: true };
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const r = el.getBoundingClientRect(); const pts = [[r.x + r.width / 2, r.y + r.height / 2], [r.x + 6, r.y + 6], [r.right - 6, r.bottom - 6], [r.x + 6, r.bottom - 6], [r.right - 6, r.y + 6]];
    for (const [x, y] of pts) {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const h = document.elementFromPoint(x, y); if (!h) continue;
      // for a container, the finger must land on it and not on a control inside it
      const own = h === el || (el.contains(h) && (h.closest(SEL) === null || h.closest(SEL) === el || !el.contains(h.closest(SEL))));
      if (own) return { x, y };
    }
    return { covered: true };
  };
}
