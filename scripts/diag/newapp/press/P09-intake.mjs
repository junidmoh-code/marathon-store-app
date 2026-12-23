// P09-intake: Introduce Products (stock.introduce, with its policy preview), and the intake pop-up in each of its
// states (on a build where src/next/App.jsx shows IntakeSheet, the lead's swap).
// The pop-up's records are made up and put into the fake database once the page is open (window.__qa.set).
// The pop-up shows for the person who saved the product (by.uid), so every record here is the owner's.
const ROOT = "settings/autosolve/intake";
const T0 = Date.parse("2026-12-23T08:00:00Z"), MIN = 60000, by = { uid: "qa-super" };
const PID = `p${T0 - 5 * MIN}`;
const SHOE = "Velo Airstride 90 Sail Orange", TEE = "Marathon Club Essential Tee White";
const base = { name: SHOE, by, at: T0 - 5 * MIN };

export const REC = {
  // C108: "Marathon or Trophy?" for a sneaker of the division flow
  ask: { ...base, kind: "sneaker", flow: "division", status: "ask" },
  // C108: the other wording, a clothing product outside the division flow
  askStore: { ...base, name: TEE, kind: "clothing", status: "ask" },
  // C109: shop step done, Hub 1 or Hub 2 still to choose
  hub: { ...base, kind: "sneaker", flow: "division", status: "pending", reason: "New stock",
    steps: { s1: { loc: "marathon-pe", lines: { 8: { size: "8", qty: 1 } } } }, done: { "marathon-pe": { 8: { qty: 1, at: T0 - 4 * MIN } } } },
  // C110: two steps, four sizes to take at Hub 1
  take: { ...base, kind: "sneaker", status: "pending", reason: "New stock",
    steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 }, 9: { size: "9", qty: 1 }, 10: { size: "10", qty: 1 }, "10_5": { size: "10_5", qty: 3 } } }, s2: { loc: "hub3", lines: { 10: { size: "10", qty: 1 } } } } },
  // C110: one size already moved, one cancelled with a reason, one still to take, and the shop's notice
  takeDone: { ...base, kind: "sneaker", status: "pending", reason: "New stock", notice: "No number for this category at Trophy.",
    steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 }, 9: { size: "9", qty: 1 }, 10: { size: "10", qty: 1 } } } },
    done: { hub1: { 8: { qty: 2, at: T0 - 4 * MIN }, 9: { qty: 0, cancelled: true, none: "None left at Central.", at: T0 - 4 * MIN } } } },
  // C110: a Marathon PE clothing step, every size taken, raised in one write by Finish
  finish: { ...base, name: TEE, kind: "clothing", status: "pending", reason: "New stock",
    steps: { s1: { loc: "marathon-pe", lines: { M: { size: "M", qty: 1 }, L: { size: "L", qty: 2 } } } },
    done: { "marathon-pe": { M: { qty: 1, at: T0 - 4 * MIN }, L: { qty: 2, at: T0 - 4 * MIN } } } },
  // C107: clothing where nothing could be planned
  nothing: { ...base, name: TEE, kind: "clothing", status: "nothing", notice: "No number for this category at Trophy." },
};
// C106: only 1 of 2 moved, ten minutes ago by the page's own clock (the notice shows for 6 hours)
const putBack = (now) => ({ ...base, kind: "sneaker", status: "done", at: now - 30 * MIN,
  steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 } } } }, done: { hub1: { 8: { qty: 1, at: now - 10 * MIN } } } });

const settle = (ms = 900) => new Promise((r) => setTimeout(r, ms));
export const give = (rec) => async (p) => { await p.evaluate((path, v) => window.__qa.set(path, v), `${ROOT}/${PID}`, rec); await settle(); };
export const givePutBack = async (p) => {
  const now = await p.evaluate(() => Date.now());
  await p.evaluate((path, v) => window.__qa.set(path, v), `${ROOT}/${PID}`, putBack(now));
  await settle();
};

// Introduce Products waits for /stock_targets to answer with something, as today (IntroduceExisting.jsx line 30).
const targets = (p) => p.evaluate(() => window.__qa.set("stock_targets/hub1/qa-none/M", { target: 1, minQty: 1 }));
export const introduce = async (p) => {
  await targets(p);
  await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
  await p.type('input[aria-label="Search stock and jobs"]', "Introduce");
  await p.tap("[data-to='stock.introduce']");
};

const ROWS = "[data-size-row],[data-shop],[data-hub]";
// The pop-up covers the whole screen. Opened over the Orders home, the checks would measure the home under it (its
// search field, its split bars when an order arrives), so it is opened over the You tab, which has neither.
const over = (put) => async (p) => { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await put(p); };   // a row that is tapped changes its own words (Tap Again, Done)
export const screens = [
  { name: "introduce", as: "super", go: introduce },
  { name: "introduce-not-admin", as: "warehouse", go: introduce },

  { name: "intake-ask", as: "super", go: over(give(REC.ask)), steps: [
    { name: "a store tapped once", do: (p) => p.tap("[data-shop=trophy]"), may: ROWS },
  ] },
  { name: "intake-ask-store", as: "super", go: over(give(REC.askStore)), steps: [
    { name: "a store tapped once", do: (p) => p.tap("[data-shop=marathon-pe]"), may: ROWS },
  ] },
  { name: "intake-hub", as: "super", go: over(give(REC.hub)), steps: [
    { name: "a hub tapped once", do: (p) => p.tap("[data-hub=hub2]"), may: ROWS },
  ] },
  { name: "intake-take", as: "super", go: over(give(REC.take)), steps: [
    { name: "a size taken", do: (p) => p.tap('[data-confirm="8"]'), may: ROWS },
    { name: "cancel asks first", do: (p) => p.tap("[data-cancel-x]") },
  ] },
  { name: "intake-take-done", as: "super", go: over(give(REC.takeDone)) },
  { name: "intake-finish", as: "super", go: over(give(REC.finish)) },
  { name: "intake-nothing", as: "super", go: over(give(REC.nothing)) },
  { name: "intake-put-back", as: "super", go: over(givePutBack) },
];
