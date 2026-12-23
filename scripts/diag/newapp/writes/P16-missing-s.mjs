// P16-missing-s: Unhide inside Not Listed. Not Listed holds products only Central has; the hidden one of seed.js is not such
// a product, so one is hidden first with __qa.set, the same in both apps (no write of the app). NOT RUN by the writer.
const job = { as: "super", role: "missing_products", size: "iphone", store: { "qa.more": "missing-policy" } };
const hide = async (p, n = 0) => { const pid = await p.evaluate((n) => {
  const st = window.__qa.get("stock") || {}, units = (c) => Object.entries(c || {}).reduce((t, [k, v]) => t + (k === "_meta" ? 0 : Math.max(Number(v?.qty) || 0, 0)), 0);
  const only = Object.keys(st.central || {}).filter((pid) => units(st.central[pid]) > 0 && Object.keys(st).every((l) => l === "central" || !units(st[l]?.[pid]))).sort();
  const pid = only[n]; if (!pid) return null;
  window.__qa.set(`settings/missingProductsHidden/${pid}`, { at: "2026-12-23T07:00:00.000Z", by: "qa-super", reason: "made-up" }); return pid; }, n);
  if (!pid) throw new Error("no product that only Central holds"); await p.wait(800); return pid; };
const O = { open: async (p) => { await p.tap("[data-action=refresh]"); await p.tap("[data-not-listed-line]"); }, unhide: (p, pid) => p.tap(`[data-not-listed-row='${pid}'] [data-action=not-listed-unhide]`) };
const N = { open: async (p) => { await p.tap("[data-act=refresh]"); await p.tap("[data-act=not-listed]"); }, unhide: (p, pid) => p.tap(`[data-not-listed-row='${pid}'] [data-act=not-listed-unhide]`) };
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
export const jobs = [
  { ...job, name: "Not Listed: Unhide a product only Central holds", ...both(async (p, A) => { const pid = await hide(p); await A.open(p); await A.unhide(p, pid); await p.wait(1000); }) },
  { ...job, as: "warehouse", name: "Not Listed: a warehouse account unhides", ...both(async (p, A) => { const pid = await hide(p); await A.open(p); await A.unhide(p, pid); await p.wait(1000); }) },
  // Planted: the new side unhides another product.
  { ...job, name: "self-check: another product unhidden is caught", expect: "different",
    old: async (p) => { await hide(p, 1); const pid = await hide(p); await O.open(p); await O.unhide(p, pid); await p.wait(1000); },
    new: async (p) => { const pid = await hide(p, 1); await hide(p); await N.open(p); await N.unhide(p, pid); await p.wait(1000); } },
];
