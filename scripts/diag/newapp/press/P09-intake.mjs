// P09-intake: Introduce Products, and the intake pop-up (on a build where src/next/App.jsx shows IntakeSheet).
// The pop-up's records are made up and put into the fake database once the page is open.
const T0 = Date.parse("2026-12-23T08:00:00Z"), MIN = 60000, by = { uid: "qa-super" };
const NAME = "Velo Airstride 90 Sail Orange";
const give = (rec) => async (p) => { await p.evaluate((v) => window.__qa.set(`settings/autosolve/intake/p${Date.parse("2026-12-23T07:55:00Z")}`, v), rec); await new Promise((r) => setTimeout(r, 700)); };
const ASK = { kind: "sneaker", flow: "division", status: "ask", name: NAME, by, at: T0 - 5 * MIN };
const TAKE = { kind: "sneaker", status: "pending", name: NAME, by, at: T0 - 5 * MIN, reason: "New stock",
  steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 }, 9: { size: "9", qty: 1 }, 10: { size: "10", qty: 1 } } }, s2: { loc: "hub3", lines: { 10: { size: "10", qty: 1 } } } } };
const targets = (p) => p.evaluate(() => window.__qa.set("stock_targets/hub1/qa-none/M", { target: 1, minQty: 1 }));
const introduce = async (p) => { await targets(p); await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.type('input[aria-label="Search stock and jobs"]', "Introduce"); await p.tap("[data-to='stock.introduce']"); };

export const screens = [
  { name: "introduce", as: "super", go: introduce },
  { name: "introduce-not-admin", as: "warehouse", go: introduce },
  { name: "intake-ask", as: "super", go: give(ASK), steps: [
    { name: "a store tapped once", do: (p) => p.tap("[data-shop=trophy]") },
  ] },
  { name: "intake-take", as: "super", go: give(TAKE), steps: [
    { name: "a size taken", do: (p) => p.tap('[data-confirm="8"]') },
    { name: "cancel asks first", do: (p) => p.tap("[data-cancel-x]") },
  ] },
];
