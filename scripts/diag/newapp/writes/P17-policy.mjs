// P17-policy: same writes for every write of Engine Policy, one category, Seating and Arming, and stock.product.
// Old app: role engine_policy opens <EnginePolicyCard> (App.jsx ROLES.ENGINE_POLICY); its Seating and Arming tabs
// mount SeatingTab / ArmingTab, whose rows open SeatingActions and ProductTargetEditor. ProductActions (the "⋯" sheet)
// lives on the Store Assistant product cards (App.jsx AssistantView, ProductActionsButton).
// New app: stock.settings.engine (+ .category), stock.settings.seating (Seating and Arming segments), stock.product.
//
// SELECTORS TO CONFIRM (marked "confirm" below):
//   - the way into stock.settings.engine: the lead's stock.settings rows ([data-to='stock.settings.engine']); the
//     helper also takes the screen if role engine_policy opens it directly.
//   - Arming: which list (Both hubs / Hub 1 / Hub 2 / Nowhere) a product falls in depends on the made-up policy, so
//     both apps look through the four lists in the same order until the product is there.
// KNOWN BLOCKER (not in my files): scripts/diag/signal-studio/seed.js answers setCategoryPolicy's dry run with
//   { preview: { create, close, rows } } and no `after`, so the old card's PreviewPanel throws on `m.totalRequests`
//   and the old app cannot reach "Save policy". The four "policy:" jobs stop in the old app until the fake answers a
//   dry run with { preview: { before, after: { totalRequests, totalUnits, centralOnHand, legs: [] } }, changes: [] }.
// Not covered, because the made-up data has none: groups (Arm This Group, add/take out a member), Pine follows Trophy,
// central-fed clothing, history revert (the seeded entry records no after-state), Old Rows save (the fake has no rows).

const SHOE = { name: "Velo Airstride 90 Sail Orange", id: "p1700000041906", q: "Airstride 90 Sail" };   // stock at Marathon PE, Trophy, hubs
const CENTRAL_ONLY = { name: "Kairo Dune Low Sand Olive", id: "p1700000040084", q: "Dune Low Sand" };   // only Central holds it
const BOTH = { name: "Northpeak Court Classic White", id: "p1700000043728", q: "Court Classic White" };
const policy = { as: "super", size: "iphone", role: "engine_policy" };

// ── helpers ──
const seen = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length && !e.closest("[inert]")), sel);
/** Old app: the "Change" button of one location's SeatRow (SeatingTab.jsx SeatRow: the label is the row's first child). */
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
/** New app: Engine Policy. confirm: the lead's stock.settings row; role engine_policy may open it straight away. */
async function newEngine(p) {
  if (await seen(p, "[data-to='stock.settings.engine']")) return p.tap("[data-to='stock.settings.engine']");
  if (await seen(p, "[data-to='stock.settings.seating']")) return;   // already on Engine Policy
  await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
  await p.tap("[data-to='stock.settings']");
  await p.tap("[data-to='stock.settings.engine']");
}

const O = {   // today's app
  seating: (p) => p.say("Seating"),
  arming: (p) => p.say("Arming"),
  product: async (p, P) => { await p.type('input[aria-label="Search a product"]', P.q); await p.say(P.name); },
  seat: (p, label) => oldChange(p, label),
  reopen: (p, label) => oldChange(p, label),
  switchOff: async (p) => { await p.say("Switch off"); await p.say("Confirm"); },
  reseat: (p) => p.say("Re-seat"),
  move: async (p, to, alsoOff) => { await p.say("Move and switch off"); await p.say(to); if (!alsoOff) await p.tap('input[aria-label="Switch off the source"]'); await p.say(alsoOff ? "Move and switch off" : "Move only"); },
  keep: (p, label, size, n) => p.type(`input[aria-label="${label} ${size} keep"]`, n),
  askAt: (p, label, n) => p.type(`input[aria-label="${label} ask at"]`, n),
  previewTargets: (p) => p.say("Preview"),
  saveTargets: (p) => p.say("Save targets"),
  clearTargets: (p) => p.say("Clear override"),
  // Arming: the four list chips, then the row's own toggle (ArmingTab.jsx ArmRow).
  armingFind: async (p, P) => {
    await p.type('input[aria-label="Search armed products"]', P.q);
    for (const t of ["Both hubs", "Hub 1", "Hub 2", "Nowhere"]) {
      await p.say(t);
      if (await p.evaluate((n) => [...document.querySelectorAll("button[aria-expanded]")].some((b) => b.textContent.includes(n)), P.name)) return p.say(P.name);
    }
    throw new Error(`${P.name} is in none of the four Arming lists`);
  },
  category: (p, label) => p.tap(`button[aria-label="Open ${label}"]`),
  previewPolicy: (p) => p.say("Preview"),
  savePolicy: (p) => p.say("Save policy"),
};
const N = {   // the new app
  seating: async (p) => { await newEngine(p); await p.tap("[data-to='stock.settings.seating']"); },
  arming: async (p) => { await N.seating(p); await p.say("Arming", { in: "[aria-label=Tab]" }); },
  product: async (p, P) => { await p.type('input[aria-label="Search a product"]', P.q); await p.tap(`[data-pick="${P.id}"]`); },
  stockProduct: async (p, P) => { await N.seating(p); await N.product(p, P); await p.tap("[data-to='stock.product']"); },
  seat: (p, label, loc) => p.tap(`[data-seat="${loc}"]`),
  reopen: (p, label, loc) => p.tap(`[data-seat="${loc}"]`),
  switchOff: async (p) => { await p.tap("[data-act=switch-off]"); await p.tap("[data-act=switch-off-confirm]"); },
  reseat: (p) => p.tap("[data-act=reseat]"),
  move: async (p, to, alsoOff, from) => { await p.tap("[data-act=move-open]"); await p.tap(`[data-dest="${to}"]`); if (!alsoOff) await p.tap(`[role=switch][aria-label="Switch off ${from}"]`); await p.tap("[data-act=move]"); },
  keep: (p, label, size, n) => p.type(`input[aria-label="${label} ${size} keep"]`, n),
  askAt: (p, label, n) => p.type(`input[aria-label="${label} ask at"]`, n),
  previewTargets: (p) => p.tap("[data-act=targets-preview]"),
  saveTargets: (p) => p.tap("[data-act=targets-save]"),
  clearTargets: (p) => p.tap("[data-act=targets-clear]"),
  armingFind: async (p, P) => {   // confirm: the List segment and the data-arm rows of P17-policy-seats.jsx
    await p.type('input[aria-label="Search armed products"]', P.q);
    for (let i = 0; i < 4; i++) {
      await p.tap("[aria-label=List] .nx-seg__b", i);
      if (await seen(p, `[data-arm="${P.id}"]`)) return p.tap(`[data-arm="${P.id}"] .nx-item__tap`);
    }
    throw new Error(`${P.name} is in none of the four Arming lists`);
  },
  category: async (p, label) => { await newEngine(p); await p.tap(`[aria-label="Open ${label}"]`); },
  previewPolicy: (p) => p.tap("[data-act=preview]"),
  savePolicy: (p) => p.tap("[data-act=save-policy]"),
};

export const jobs = [
  // ── quiet: the screens that only read ──
  { ...policy, name: "read: Engine Policy list", quiet: true, old: (p) => p.settle(), new: (p) => newEngine(p) },
  { ...policy, name: "read: one category (T-Shirts)", quiet: true, old: (p) => O.category(p, "T-Shirts"), new: (p) => N.category(p, "T-Shirts") },
  { ...policy, name: "read: Seating, one product", quiet: true,
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); }, new: async (p) => { await N.seating(p); await N.product(p, SHOE); } },
  { ...policy, name: "read: Arming lists", quiet: true, old: (p) => O.arming(p), new: (p) => N.arming(p) },
  { ...policy, name: "read: Arming, one product opened", quiet: true,
    old: async (p) => { await O.arming(p); await O.armingFind(p, BOTH); }, new: async (p) => { await N.arming(p); await N.armingFind(p, BOTH); } },
  { ...policy, name: "read: stock.product (where it sits)", quiet: true,
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); }, new: (p) => N.stockProduct(p, SHOE) },

  // ── Seating tab: every action of SeatingActions ──
  { ...policy, name: "seating: switch off a shop that holds nothing",
    old: async (p) => { await O.seating(p); await O.product(p, CENTRAL_ONLY); await O.seat(p, "Trophy"); await O.switchOff(p); },
    new: async (p) => { await N.seating(p); await N.product(p, CENTRAL_ONLY); await N.seat(p, "Trophy", "trophy"); await N.switchOff(p); } },
  { ...policy, name: "seating: switch off, then re-seat",
    old: async (p) => { await O.seating(p); await O.product(p, CENTRAL_ONLY); await O.seat(p, "Trophy"); await O.switchOff(p); await O.reopen(p, "Trophy"); await O.reseat(p); },
    new: async (p) => { await N.seating(p); await N.product(p, CENTRAL_ONLY); await N.seat(p, "Trophy", "trophy"); await N.switchOff(p); await N.reopen(p, "Trophy", "trophy"); await N.reseat(p); } },
  { ...policy, name: "seating: move and switch off",
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); await O.seat(p, "Marathon PE"); await O.move(p, "Trophy", true); },
    new: async (p) => { await N.seating(p); await N.product(p, SHOE); await N.seat(p, "Marathon PE", "marathon-pe"); await N.move(p, "trophy", true, "Marathon PE"); } },
  { ...policy, name: "seating: move only",
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); await O.seat(p, "Marathon PE"); await O.move(p, "Trophy", false); },
    new: async (p) => { await N.seating(p); await N.product(p, SHOE); await N.seat(p, "Marathon PE", "marathon-pe"); await N.move(p, "trophy", false, "Marathon PE"); } },

  // ── Arming tab: the same actions, from one product of the list ──
  { ...policy, name: "arming: switch off a shop that holds nothing",
    old: async (p) => { await O.arming(p); await O.armingFind(p, CENTRAL_ONLY); await O.seat(p, "Trophy"); await O.switchOff(p); },
    new: async (p) => { await N.arming(p); await N.armingFind(p, CENTRAL_ONLY); await N.seat(p, "Trophy", "trophy"); await N.switchOff(p); } },
  { ...policy, name: "arming: switch off, then re-seat",
    old: async (p) => { await O.arming(p); await O.armingFind(p, CENTRAL_ONLY); await O.seat(p, "Trophy"); await O.switchOff(p); await O.reopen(p, "Trophy"); await O.reseat(p); },
    new: async (p) => { await N.arming(p); await N.armingFind(p, CENTRAL_ONLY); await N.seat(p, "Trophy", "trophy"); await N.switchOff(p); await N.reopen(p, "Trophy", "trophy"); await N.reseat(p); } },
  { ...policy, name: "arming: move and switch off",
    old: async (p) => { await O.arming(p); await O.armingFind(p, BOTH); await O.seat(p, "Trophy"); await O.move(p, "Marathon PE", true); },
    new: async (p) => { await N.arming(p); await N.armingFind(p, BOTH); await N.seat(p, "Trophy", "trophy"); await N.move(p, "marathon-pe", true, "Trophy"); } },
  { ...policy, name: "arming: move only",
    old: async (p) => { await O.arming(p); await O.armingFind(p, BOTH); await O.seat(p, "Trophy"); await O.move(p, "Marathon PE", false); },
    new: async (p) => { await N.arming(p); await N.armingFind(p, BOTH); await N.seat(p, "Trophy", "trophy"); await N.move(p, "marathon-pe", false, "Trophy"); } },
  { ...policy, name: "arming: targets of one size saved",
    old: async (p) => { await O.arming(p); await O.armingFind(p, BOTH); await O.seat(p, "Trophy"); await O.keep(p, "Trophy", "8", "4"); await O.previewTargets(p); await O.saveTargets(p); },
    new: async (p) => { await N.arming(p); await N.armingFind(p, BOTH); await N.seat(p, "Trophy", "trophy"); await N.keep(p, "Trophy", "8", "4"); await N.previewTargets(p); await N.saveTargets(p); } },

  // ── stock.product: ProductTargetEditor (old: Seating tab > a location > Change) ──
  { ...policy, name: "product: target of one size saved",
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); await O.seat(p, "Marathon PE"); await O.keep(p, "Marathon PE", "8", "4"); await O.previewTargets(p); await O.saveTargets(p); },
    new: async (p) => { await N.stockProduct(p, SHOE); await N.seat(p, "Marathon PE", "marathon-pe"); await N.keep(p, "Marathon PE", "8", "4"); await N.previewTargets(p); await N.saveTargets(p); } },
  { ...policy, name: "product: targets and ask-at saved",
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); await O.seat(p, "Marathon PE"); await O.keep(p, "Marathon PE", "6", "2"); await O.keep(p, "Marathon PE", "9", "0"); await O.askAt(p, "Marathon PE", "1"); await O.previewTargets(p); await O.saveTargets(p); },
    new: async (p) => { await N.stockProduct(p, SHOE); await N.seat(p, "Marathon PE", "marathon-pe"); await N.keep(p, "Marathon PE", "6", "2"); await N.keep(p, "Marathon PE", "9", "0"); await N.askAt(p, "Marathon PE", "1"); await N.previewTargets(p); await N.saveTargets(p); } },
  { ...policy, name: "product: override saved, then cleared",
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); await O.seat(p, "Marathon PE"); await O.keep(p, "Marathon PE", "8", "4"); await O.previewTargets(p); await O.saveTargets(p); await O.reopen(p, "Marathon PE"); await O.clearTargets(p); },
    new: async (p) => { await N.stockProduct(p, SHOE); await N.seat(p, "Marathon PE", "marathon-pe"); await N.keep(p, "Marathon PE", "8", "4"); await N.previewTargets(p); await N.saveTargets(p); await N.reopen(p, "Marathon PE", "marathon-pe"); await N.clearTargets(p); } },
  { ...policy, name: "product: switch off from stock.product",
    old: async (p) => { await O.seating(p); await O.product(p, CENTRAL_ONLY); await O.seat(p, "Trophy"); await O.switchOff(p); },
    new: async (p) => { await N.stockProduct(p, CENTRAL_ONLY); await N.seat(p, "Trophy", "trophy"); await N.switchOff(p); } },
  { ...policy, name: "product: move only from stock.product",
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); await O.seat(p, "Marathon PE"); await O.move(p, "Trophy", false); },
    new: async (p) => { await N.stockProduct(p, SHOE); await N.seat(p, "Marathon PE", "marathon-pe"); await N.move(p, "trophy", false, "Marathon PE"); } },

  // ── stock.product: ProductActions (old: the "⋯" on a Store Assistant product card). The old side reads the product
  //    on the Seating tab first, as the new stock.product does, so both open the same reads; then Back, Store Assistant.
  //    confirm: the old home tile "Store Assistant" and the card's aria-label "Actions for <name>".
  { ...policy, name: "product actions: deactivate",
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); await p.say("Back"); await p.say("Store Assistant"); await p.tap(`[aria-label="Actions for ${SHOE.name}"]`); await p.say("Deactivate — retire this finished line"); },
    new: async (p) => { await N.stockProduct(p, SHOE); await p.tap("[data-act=product-actions]"); await p.tap("[data-act=deactivate]"); } },
  { ...policy, name: "product actions: zero its remaining units",
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); await p.say("Back"); await p.say("Store Assistant"); await p.tap(`[aria-label="Actions for ${SHOE.name}"]`); await p.say("Zero its"); await p.say("Yes, zero them"); },
    new: async (p) => { await N.stockProduct(p, SHOE); await p.tap("[data-act=product-actions]"); await p.tap("[data-act=zero]"); await p.say("Yes, Zero Them", { in: "#nx-alerts" }); } },

  // ── Engine Policy > Category: setCategoryPolicy save (blocked by the fake's dry-run answer, see the top) ──
  { ...policy, name: "policy: one number changed and saved (T-Shirts)",
    old: async (p) => { await O.category(p, "T-Shirts"); await p.type('input[aria-label="Marathon PE Ask at"]', "1"); await O.previewPolicy(p); await O.savePolicy(p); },
    new: async (p) => { await N.category(p, "T-Shirts"); await p.type('input[aria-label="Marathon PE Ask at"]', "1"); await N.previewPolicy(p); await N.savePolicy(p); } },
  { ...policy, name: "policy: arm a store and save (T-Shirts at Hub 1)",
    old: async (p) => { await O.category(p, "T-Shirts"); await p.say("Arm this store"); await p.type('input[aria-label="Hub 1 Keep"]', "2"); await O.previewPolicy(p); await O.savePolicy(p); },
    new: async (p) => { await N.category(p, "T-Shirts"); await p.tap("[data-act=arm-store]"); await p.type('input[aria-label="Hub 1 Keep"]', "2"); await N.previewPolicy(p); await N.savePolicy(p); } },
  { ...policy, name: "policy: stop stocking a store and save (T-Shirts at Trophy)",
    old: async (p) => { await O.category(p, "T-Shirts"); await p.say("Stop stocking here", { n: 2 }); await O.previewPolicy(p); await O.savePolicy(p); },
    new: async (p) => { await N.category(p, "T-Shirts"); await p.tap("[data-act=drop-store]", 2); await N.previewPolicy(p); await N.savePolicy(p); } },
  { ...policy, name: "policy: arm a category that has none (Slides at Hub 2)",
    old: async (p) => { await O.category(p, "Slides"); await p.say("Arm this store"); await p.type('input[aria-label="Hub 2 Keep"]', "2"); await O.previewPolicy(p); await O.savePolicy(p); },
    new: async (p) => { await N.category(p, "Slides"); await p.tap("[data-act=arm-store]", 1); await p.type('input[aria-label="Hub 2 Keep"]', "2"); await N.previewPolicy(p); await N.savePolicy(p); } },

  // ── self-check: a planted difference must be caught (another number for size 8) ──
  { ...policy, name: "self-check: another target is saved", expect: "different",
    old: async (p) => { await O.seating(p); await O.product(p, SHOE); await O.seat(p, "Marathon PE"); await O.keep(p, "Marathon PE", "8", "4"); await O.previewTargets(p); await O.saveTargets(p); },
    new: async (p) => { await N.stockProduct(p, SHOE); await N.seat(p, "Marathon PE", "marathon-pe"); await N.keep(p, "Marathon PE", "8", "5"); await N.previewTargets(p); await N.saveTargets(p); } },
];
