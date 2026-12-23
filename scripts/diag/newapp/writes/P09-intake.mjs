// P09-intake: the intake pop-up (C106-C111) and Introduce Products (C064, C112).
// The pop-up opens by itself, so the same taps are made in both apps; it keeps the old data-* names.
// NOTE: the new side only proves something on a build where src/next/App.jsx shows IntakeSheet
// (P09-intake-sheet.jsx) instead of the old IntakeRefillSheet: the lead's swap. On a build without it,
// both sides run the old pop-up.
// Made-up records only, put into the fake database after the page opened (window.__qa.set writes nothing).
const T0 = Date.parse("2026-12-23T08:00:00Z"), MIN = 60000;
const ROOT = "settings/autosolve/intake";
const by = { uid: "qa-super" };
const SHOE = "Velo Airstride 90 Sail Orange", TEE = "Marathon Club Essential Tee White";

const REC = {
  // C108: "Marathon or Trophy?" for a sneaker of the division flow
  ask: { kind: "sneaker", flow: "division", status: "ask", name: SHOE, by, at: T0 - 5 * MIN },
  // C109: shop steps done, Hub 1 or Hub 2 still to choose
  hub: { kind: "sneaker", flow: "division", status: "pending", name: SHOE, by, at: T0 - 5 * MIN, reason: "New stock",
    steps: { s1: { loc: "marathon-pe", lines: { 8: { size: "8", qty: 1 } } } }, done: { "marathon-pe": { 8: { qty: 1, at: T0 - 4 * MIN } } } },
  // C110: one step, two sizes to take
  take: { kind: "sneaker", status: "pending", name: SHOE, by, at: T0 - 5 * MIN, reason: "New stock",
    steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 }, 9: { size: "9", qty: 1 } } }, s2: { loc: "hub3", lines: { 10: { size: "10", qty: 1 } } } } },
  // C110: a Marathon PE clothing step, every size taken, raised in one write by Finish
  finish: { kind: "clothing", status: "pending", name: TEE, by, at: T0 - 5 * MIN, reason: "New stock",
    steps: { s1: { loc: "marathon-pe", lines: { M: { size: "M", qty: 1 } } } }, done: { "marathon-pe": { M: { qty: 1, at: T0 - 4 * MIN } } } },
  // C106: only 1 of 2 moved ten minutes ago
  nothing: { kind: "clothing", status: "nothing", notice: "No number for this category at Trophy.", name: TEE, by, at: T0 - 5 * MIN,
    steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 } } } } },
  // (built from the page's own clock in give(): the notice shows only for 6 h after the tap, PUT_BACK_WINDOW)
  putBack: (now) => ({ kind: "sneaker", status: "done", name: SHOE, by, at: now - 30 * MIN,
    steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 } } } }, done: { hub1: { 8: { qty: 1, at: now - 10 * MIN } } } }),
};
const PID = `p${T0 - 5 * MIN}`;
const give = (rec) => async (p) => { const v = typeof rec === "function" ? rec(await p.evaluate(() => Date.now())) : rec; await p.evaluate((path, x) => window.__qa.set(path, x), `${ROOT}/${PID}`, v); await p.settle(); };
const both = (rec, f) => ({ old: async (p) => { await give(rec)(p); await f(p, "old"); }, new: async (p) => { await give(rec)(p); await f(p, "new"); } });
const owner = { as: "super", size: "iphone" };

// Introduce Products: the screen waits for /stock_targets to answer with something, as today (IntroduceExisting.jsx line 30).
const targets = (p) => p.evaluate(() => window.__qa.set("stock_targets/hub1/qa-none/M", { target: 1, minQty: 1 }));
const openOld = async (p) => { await targets(p); await p.settle(); await p.say("Introduce Existing"); };
const openNew = async (p) => { await targets(p); await p.settle(); await p.tap(".nx-tab[data-tab=stock]"); await p.type('input[aria-label="Search stock and jobs"]', "Introduce"); await p.tap("[data-to='stock.introduce']"); };

export const jobs = [
  { ...owner, name: "intake: choose Marathon, two taps", ...both(REC.ask, async (p) => { await p.tap("[data-shop=marathon-pe]"); await p.tap("[data-shop=marathon-pe]"); }) },
  { ...owner, name: "intake: choose Trophy, two taps", ...both(REC.ask, async (p) => { await p.tap("[data-shop=trophy]"); await p.tap("[data-shop=trophy]"); }) },
  { ...owner, name: "intake: one tap on a shop saves nothing", quiet: true, ...both(REC.ask, async (p) => { await p.tap("[data-shop=trophy]"); }) },
  { ...owner, name: "intake: choose Hub 2, two taps", ...both(REC.hub, async (p) => { await p.tap("[data-hub=hub2]"); await p.tap("[data-hub=hub2]"); }) },
  { ...owner, name: "intake: size taken", ...both(REC.take, async (p) => { await p.tap('[data-confirm="8"]'); }) },
  { ...owner, name: "intake: two sizes taken", ...both(REC.take, async (p) => { await p.tap('[data-confirm="8"]'); await p.tap('[data-confirm="9"]'); }) },
  { ...owner, name: "intake: cancel a step, yes",
    ...both(REC.take, async (p, side) => { await p.tap("[data-cancel-x]"); if (side === "old") await p.tap("[data-cancel-yes]"); else await p.say("Yes, Cancel Hub 1"); }) },
  { ...owner, name: "intake: cancel a step, back", quiet: true,
    ...both(REC.take, async (p, side) => { await p.tap("[data-cancel-x]"); if (side === "old") await p.tap("[data-cancel-back]"); else await p.say("Back"); }) },
  { ...owner, name: "intake: finish a shop step", ...both(REC.finish, async (p) => { await p.tap("[data-finish]"); }) },
  { ...owner, name: "intake: put-back notice OK", ...both(REC.putBack, async (p) => { await p.tap("[data-put-back-ok]"); }) },
  // The check must catch a different shop.
  { ...owner, name: "intake: self-check, another shop", expect: "different",
    old: async (p) => { await give(REC.ask)(p); await p.tap("[data-shop=marathon-pe]"); await p.tap("[data-shop=marathon-pe]"); },
    new: async (p) => { await give(REC.ask)(p); await p.tap("[data-shop=trophy]"); await p.tap("[data-shop=trophy]"); } },

  { ...owner, role: "health", name: "introduce: open the list", quiet: true, old: openOld, new: openNew },
  { ...owner, role: "health", name: "introduce: apply the standard targets",
    old: async (p) => { await openOld(p); await p.say("Introduce "); await p.sees("products introduced"); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=introduce]"); await p.sees("products introduced"); } },
  // The check must catch a migration that was not made.
  { ...owner, role: "health", name: "introduce: self-check, not applied", expect: "different",
    old: async (p) => { await openOld(p); await p.say("Introduce "); await p.sees("products introduced"); },
    new: openNew },

  // Hub staff: the pop-up is per device and person, not per role.
  { as: "warehouse", size: "iphone", role: "warehouse", store: { warehouseHub: "hub1" }, name: "intake, hub staff: size taken",
    ...both({ ...REC.take, by: { uid: "qa-warehouse" } }, async (p) => { await p.tap('[data-confirm="8"]'); }) },
  { as: "warehouse", size: "iphone", role: "warehouse", store: { warehouseHub: "hub1" }, name: "intake, hub staff: someone else's record is not shown", quiet: true,
    ...both(REC.take, async (p) => { if (await p.$("[data-confirm]")) throw new Error("another person's pop-up is shown"); }) },
  // C107: "Nothing to Move" (a step still open, so today's sheet shows it: line 201 returns null otherwise). OK writes noticeAck.
  { ...owner, name: "intake: nothing-to-move notice OK", ...both(REC.nothing, async (p, side) => { if (side === "old") await p.say("OK"); else await p.tap("[data-notice-ok]"); }) },
  { ...owner, name: "intake: self-check, nothing-to-move notice not acknowledged", expect: "different",
    old: async (p) => { await give(REC.nothing)(p); await p.say("OK"); }, new: async (p) => { await give(REC.nothing)(p); await p.sees("No number for this category"); } },
  // The notice shows to whoever made the record (by.uid), so each account below is the maker of its own.
  { as: "warehouse", size: "iphone", role: "warehouse", store: { warehouseHub: "hub1" }, name: "intake, warehouse: nothing-to-move notice OK",
    ...both({ ...REC.nothing, by: { uid: "qa-warehouse" } }, async (p, side) => { if (side === "old") await p.say("OK"); else await p.tap("[data-notice-ok]"); }) },
  { as: "hubstaff", size: "iphone", store: { warehouseHub: "hub1" }, name: "intake, hub staff: nothing-to-move notice OK",
    ...both({ ...REC.nothing, by: { uid: "qa-hubstaff" } }, async (p, side) => { if (side === "old") await p.say("OK"); else await p.tap("[data-notice-ok]"); }) },
  // "Can't finish, leave it for the owner" needs a refusal from the server; the fake callables always say yes,
  // so it is proved in src/next/screens/P09-intake-sheet.test.jsx ("leaving a product the server refuses").
];
