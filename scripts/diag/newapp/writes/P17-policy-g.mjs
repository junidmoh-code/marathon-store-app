// P17-policy, the missing same-writes jobs (S145T-TEST 3e, 24 Dec). Cover list: ~/brain/workers/S145T-TEST/cover/P17.tsv.
// Every job here is on made-up data only (seed.js + scripts/diag/signal-studio/policy.js). P17's writes change refill policy and stay
// switched off in the new app until the owner says yes; these jobs are evidence, nothing more.
//   C037  Engine Policy for someone without the grant (no policy read), and for the grant holder (Gate B).
//   C047  Old Rows: one row of Boots changed and saved (the fake's rows are the first Boots product's, at Hub 1).
//   C048  History: the Concrete-division entry reverted (found by its own line in both apps, not by data-history).
//   C146  stock.product actions: deactivate and zero, with the new app opening Shop first, as the old route opens Store Assistant.
//   C149  Targets editor reached from stock.product (its "Where It Sits" row), saved; and Clear override on a row of ours.
//   C151  Re-seat on a row this card switched off (made up in the job: the fake's callable writes no /stock_targets).
// Rows the job puts in are put in the same way in both apps, before the screen that reads them opens.

const SHOE = { name: "Velo Airstride 90 Sail Orange", id: "p1700000041906", q: "Airstride 90 Sail" };   // stock at Marathon PE, Trophy, hubs
const CENTRAL_ONLY = { name: "Kairo Dune Low Sand Olive", id: "p1700000040084", q: "Dune Low Sand" };   // only Central holds it
const BOTH = { name: "Northpeak Court Classic White", id: "p1700000043728", q: "Court Classic White" };
const policy = { as: "super", size: "iphone", role: "engine_policy" };

// ── helpers (the same steps as P17-policy.mjs; copied, that file is not mine to change) ──
const seen = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length && !e.closest("[inert]")), sel);
async function oldChange(p, label) {
  for (let i = 0; i < 20; i++) {
    const ok = await p.evaluate((label) => {
      const b = [...document.querySelectorAll("button")].find((x) => /^(Change|Close)$/.test(x.textContent.trim()) && x.parentElement?.firstElementChild?.textContent.trim() === label);
      if (b) b.setAttribute("data-qa-change", label); return !!b;
    }, label);
    if (ok) break; await p.wait(250);
  }
  await p.tap(`[data-qa-change="${label}"]`);
}
async function newEngine(p) {
  if (await seen(p, "[data-to='stock.settings.engine']")) return p.tap("[data-to='stock.settings.engine']");
  if (await seen(p, "[data-to='stock.settings.seating']")) return;   // already on Engine Policy
  await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
  await p.tap("[data-to='stock.settings']");
  await p.tap("[data-to='stock.settings.engine']");
}
/** Both apps: the Revert button of the ONE history entry whose own row holds `text`. The nearest ancestor holding exactly one
 *  Revert is that entry's row, so a text elsewhere in the list can never pick another entry's button. Stops if none or several. */
async function revertBy(p, text) {
  let found = 0;
  for (let i = 0; i < 20 && found !== 1; i++) {
    found = await p.evaluate((text) => {
      document.querySelectorAll("[data-qa-revert]").forEach((e) => e.removeAttribute("data-qa-revert"));
      const hits = [...document.querySelectorAll("button")].filter((x) => x.textContent.trim() === "Revert").filter((x) => {
        let e = x.parentElement; while (e && [...e.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Revert").length === 1) { if (e.textContent.includes(text)) return true; e = e.parentElement; }
        return false;
      });
      if (hits.length === 1) hits[0].setAttribute("data-qa-revert", "1"); return hits.length;
    }, text);
    if (found !== 1) await p.wait(250);
  }
  if (found !== 1) throw new Error(`${found} history entries hold "${text}"`);
  await p.tap("[data-qa-revert]");
}
/** A /stock_targets row this card wrote (source policy_target, targetOverride.js OVERRIDE_SOURCE), put in before the screen reads it. */
const ourRows = (p, loc, pid, rows) => p.evaluate((loc, pid, rows) => {
  for (const [k, r] of Object.entries(rows)) window.__qa.set(`stock_targets/${loc}/${pid}/${k}`, { source: "policy_target", by: "qa-super", at: Date.parse("2026-12-20T08:00:00Z"), ...r });
}, loc, pid, rows);
/** Every size key of a made-up product, as the database writes them ("8.5" -> "8_5"). */
const sizeKeys = (p, pid) => p.evaluate((pid) => (window.__qa.get(`products/${pid}`)?.sizes || []).map((s) => String(s).replace(/\./g, "_")), pid);
const switchedOff = async (p, loc, pid) => { const keys = await sizeKeys(p, pid); if (!keys.length) throw new Error(`${pid} has no sizes`); await ourRows(p, loc, pid, Object.fromEntries(keys.map((k) => [k, { target: 0, minQty: 0, prevAbsent: true }]))); };
/** The first Boots product: the fake's six Old Rows are its sizes at Hub 1 (policy.js oldRows). */
const bootsName = (p) => p.evaluate(() => Object.values(window.__qa.get("products")).find((x) => x.categoryKey === "boots")?.name);

const O = {   // today's app
  seating: (p) => p.say("Seating"),
  arming: (p) => p.say("Arming"),
  product: async (p, P) => { await p.type('input[aria-label="Search a product"]', P.q); await p.say(P.name); },
  seat: (p, label) => oldChange(p, label),
  keep: (p, label, size, n) => p.type(`input[aria-label="${label} ${size} keep"]`, n),
  previewTargets: (p) => p.say("Preview"),
  saveTargets: (p) => p.say("Save targets"),
  clearTargets: (p) => p.say("Clear override"),
  armingFind: async (p, P) => {
    await p.type('input[aria-label="Search armed products"]', P.q);
    for (const t of ["Both hubs", "Hub 1", "Hub 2", "Nowhere"]) {
      await p.say(t);
      if (await p.evaluate((n) => [...document.querySelectorAll("button[aria-expanded]")].some((b) => b.textContent.includes(n)), P.name)) return p.say(P.name);
    }
    throw new Error(`${P.name} is in none of the four Arming lists`);
  },
  category: (p, label) => p.tap(`button[aria-label="Open ${label}"]`),
  // The "⋯" sheet lives on Store Assistant's product cards; the product is read on Seating first, as stock.product's way in does.
  actions: async (p, P) => { await O.seating(p); await O.product(p, P); await p.say("Back"); await p.say("Store Assistant"); await p.tap(`[aria-label="Actions for ${P.name}"]`); },
};
const N = {   // the new app
  seating: async (p) => { await newEngine(p); await p.tap("[data-to='stock.settings.seating']"); },
  arming: async (p) => { await N.seating(p); await p.say("Arming", { in: "[aria-label=Tab]" }); },
  product: async (p, P) => { await p.type('input[aria-label="Search a product"]', P.q); await p.tap(`[data-pick="${P.id}"]`); },
  stockProduct: async (p, P) => { await N.seating(p); await N.product(p, P); await p.tap("[data-to='stock.product']"); },
  // stock.product holds no seats: its "Where It Sits" row opens Seating with this product chosen (P17-policy-product.jsx).
  whereItSits: async (p, P) => { await N.stockProduct(p, P); await p.tap("[data-to='stock.settings.seating']"); },
  seat: (p, loc) => p.tap(`[data-seat="${loc}"]`),
  keep: (p, label, size, n) => p.type(`input[aria-label="${label} ${size} keep"]`, n),
  previewTargets: (p) => p.tap("[data-act=targets-preview]"),
  saveTargets: (p) => p.tap("[data-act=targets-save]"),
  clearTargets: (p) => p.tap("[data-act=targets-clear]"),
  armingFind: async (p, P) => {
    await p.type('input[aria-label="Search armed products"]', P.q);
    for (let i = 0; i < 4; i++) {
      await p.tap("[aria-label=List] .nx-seg__b", i);
      if (await seen(p, `[data-arm="${P.id}"]`)) return p.tap(`[data-arm="${P.id}"] .nx-item__tap`);
    }
    throw new Error(`${P.name} is in none of the four Arming lists`);
  },
  category: async (p, label) => { await newEngine(p); await p.tap(`[aria-label="Open ${label}"]`); },
  // The old route opens Store Assistant (the Order screen), whose display-slot repair writes; the new Shop tab is that screen.
  actions: async (p, P) => { await p.tap(".nx-tab[data-tab=shop],.nx-side__i[data-tab=shop]"); await N.stockProduct(p, P); await p.tap("[data-act=product-actions]"); },
};

export const jobs = [
  // ── C037: who may read the policy. Quiet: the proof is the reads and the calls (no setCategoryPolicy census for a refused person). ──
  { as: "checksonly", size: "iphone", role: "engine_policy", quiet: true, name: "refused: Engine Policy for someone without the grant reads nothing of the policy",
    old: (p) => p.settle(), new: (p) => p.settle() },
  { as: "grants", size: "iphone", role: "engine_policy", quiet: true, name: "grant holder: Engine Policy list opens on the grant alone",
    old: (p) => p.settle(), new: (p) => newEngine(p) },

  // ── C047: Old Rows, one number changed and saved ──
  { ...policy, name: "policy-rows-save: one Boots old row changed at Hub 1",
    old: async (p) => { const n = await bootsName(p); await O.category(p, "Boots"); await p.say("6 old rows"); await p.type(`input[aria-label="${n} Hub 1 Keep"]`, "4"); await p.say("Save 1 row"); },
    new: async (p) => { const n = await bootsName(p); await N.category(p, "Boots"); await p.tap("[data-act=old-rows]"); await p.type(`input[aria-label="${n} Hub 1 Keep"]`, "4"); await p.tap("[data-act=save-rows]"); } },

  // ── C048: the Concrete-division entry (policy.js h-d: shop keep 1/2 -> 2/3) reverted ──
  { ...policy, name: "policy-revert + policy-division: the Concrete-division entry, found by its line",
    old: (p) => revertBy(p, "shop keep 1/2 -> 2/3"),
    new: async (p) => { await newEngine(p); await revertBy(p, "shop keep 1/2 -> 2/3"); } },

  // ── C146: the product actions sheet ──
  { ...policy, name: "product actions: deactivate (Shop opened first in the new app)",
    old: async (p) => { await O.actions(p, SHOE); await p.say("Deactivate — retire this finished line"); },
    new: async (p) => { await N.actions(p, SHOE); await p.tap("[data-act=deactivate]"); } },
  { ...policy, name: "product actions: zero its remaining units (Shop opened first in the new app)",
    old: async (p) => { await O.actions(p, SHOE); await p.say("Zero its"); await p.say("Yes, zero them"); },
    new: async (p) => { await N.actions(p, SHOE); await p.tap("[data-act=zero]"); await p.say("Yes, Zero Them", { in: "#nx-alerts" }); } },

  // ── C149: the targets editor, reached from stock.product ──
  { ...policy, name: "product: target of one size saved, through Where It Sits",
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); await O.seat(p, "Marathon PE"); await O.keep(p, "Marathon PE", "8", "4"); await O.previewTargets(p); await O.saveTargets(p); },
    new: async (p) => { await N.whereItSits(p, SHOE); await N.seat(p, "marathon-pe"); await N.keep(p, "Marathon PE", "8", "4"); await N.previewTargets(p); await N.saveTargets(p); } },
  { ...policy, name: "product: Clear override on a row of ours (size 8 kept at 4)",
    old: async (p) => { await ourRows(p, "marathon-pe", SHOE.id, { 8: { target: 4, minQty: 2, prevAbsent: true } }); await O.seating(p); await O.product(p, SHOE); await O.seat(p, "Marathon PE"); await O.clearTargets(p); },
    new: async (p) => { await ourRows(p, "marathon-pe", SHOE.id, { 8: { target: 4, minQty: 2, prevAbsent: true } }); await N.whereItSits(p, SHOE); await N.seat(p, "marathon-pe"); await N.clearTargets(p); } },

  // ── C151: Re-seat a shop this card switched off ──
  { ...policy, name: "seating: re-seat Trophy, switched off by this card",
    old: async (p) => { await switchedOff(p, "trophy", CENTRAL_ONLY.id); await O.seating(p); await O.product(p, CENTRAL_ONLY); await O.seat(p, "Trophy"); await p.say("Re-seat"); },
    new: async (p) => { await switchedOff(p, "trophy", CENTRAL_ONLY.id); await N.seating(p); await N.product(p, CENTRAL_ONLY); await N.seat(p, "trophy"); await p.tap("[data-act=reseat]"); } },
  { ...policy, name: "arming: re-seat Trophy, switched off by this card",
    old: async (p) => { await switchedOff(p, "trophy", BOTH.id); await O.arming(p); await O.armingFind(p, BOTH); await O.seat(p, "Trophy"); await p.say("Re-seat"); },
    new: async (p) => { await switchedOff(p, "trophy", BOTH.id); await N.arming(p); await N.armingFind(p, BOTH); await N.seat(p, "trophy"); await p.tap("[data-act=reseat]"); } },

  // ── self-checks: planted differences that must be CAUGHT ──
  { ...policy, name: "self-check: another target saved through Arming", expect: "different",
    old: async (p) => { await O.arming(p); await O.armingFind(p, BOTH); await O.seat(p, "Trophy"); await O.keep(p, "Trophy", "8", "4"); await O.previewTargets(p); await O.saveTargets(p); },
    new: async (p) => { await N.arming(p); await N.armingFind(p, BOTH); await N.seat(p, "trophy"); await N.keep(p, "Trophy", "8", "5"); await N.previewTargets(p); await N.saveTargets(p); } },
  { ...policy, name: "self-check: re-seat a different shop's row", expect: "different",
    old: async (p) => { await switchedOff(p, "trophy", CENTRAL_ONLY.id); await O.seating(p); await O.product(p, CENTRAL_ONLY); await O.seat(p, "Trophy"); await p.say("Re-seat"); },
    new: async (p) => { await ourRows(p, "trophy", CENTRAL_ONLY.id, Object.fromEntries((await sizeKeys(p, CENTRAL_ONLY.id)).map((k) => [k, { target: 0, minQty: 0, prevRow: { target: 1, minQty: 1 } }]))); await N.seating(p); await N.product(p, CENTRAL_ONLY); await N.seat(p, "trophy"); await p.tap("[data-act=reseat]"); } },
];
