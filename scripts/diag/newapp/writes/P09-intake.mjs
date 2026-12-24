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
  // C107: nothing to move now (a notice), a step still open
  nothing: { kind: "clothing", status: "nothing", notice: "No number for this category at Trophy.", name: TEE, by, at: T0 - 5 * MIN,
    steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 } } } } },
  // C106: only 1 of 2 moved ten minutes ago (built from the page's own clock in give(): the notice shows only for 6 h after the tap, PUT_BACK_WINDOW)
  putBack: (now) => ({ kind: "sneaker", status: "done", name: SHOE, by, at: now - 30 * MIN,
    steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 } } } }, done: { hub1: { 8: { qty: 1, at: now - 10 * MIN } } } }),
};
const PID = `p${T0 - 5 * MIN}`;
const give = (rec) => async (p) => { const v = typeof rec === "function" ? rec(await p.evaluate(() => Date.now())) : rec; await p.evaluate((path, x) => window.__qa.set(path, x), `${ROOT}/${PID}`, v); await p.settle(); };
// The new side must be P09's pop-up (data-intake-next, which today's does not carry): without the App.jsx swap in the
// build, both sides would draw today's pop-up and SAME would prove nothing, so the job stops instead.
const noOld = async (p) => { const n = await p.evaluate(() => document.querySelectorAll("[data-intake-sheet]:not([data-intake-next])").length); if (n) throw new Error(`today's IntakeRefillSheet is drawn (${n}): a half-done or missing App.jsx swap`); };
const ours = async (p) => { await noOld(p); if (!(await p.$("[data-intake-next]"))) throw new Error("not P09's pop-up: this build still draws today's IntakeRefillSheet (src/next/App.jsx swap missing)"); };
// where P09's pop-up must draw nothing: it must still be the one mounted (its hidden mark), and today's must be absent
const oursEmpty = async (p) => { await noOld(p); if (!(await p.$("[data-intake-next-mounted]"))) throw new Error("P09's pop-up is not mounted: this build still has today's IntakeRefillSheet (src/next/App.jsx swap missing)"); };
const giveNew = (rec) => async (p) => { await give(rec)(p); await ours(p); };
const both = (rec, f) => ({ old: async (p) => { await give(rec)(p); await f(p, "old"); }, new: async (p) => { await giveNew(rec)(p); await f(p, "new"); } });
const bothNone = (rec, f) => ({ old: async (p) => { await give(rec)(p); await f(p, "old"); }, new: async (p) => { await give(rec)(p); await oursEmpty(p); await f(p, "new"); } });   // where no pop-up may show
const owner = { as: "super", size: "iphone" };

// Introduce Products: the screen waits for /stock_targets to answer with something, as today (IntroduceExisting.jsx line 30).
const targets = (p) => p.evaluate(() => window.__qa.set("stock_targets/hub1/qa-none/M", { target: 1, minQty: 1 }));
const openOld = async (p) => { await targets(p); await p.settle(); await p.say("Introduce Existing"); };
const openNew = async (p) => { await targets(p); await p.settle(); await p.tap(".nx-tab[data-tab=stock]"); await p.type('input[aria-label="Search stock and jobs"]', "Introduce"); await p.tap("[data-to='stock.introduce']"); };

// AGREED READS (S145-REDESIGN ruling, 24 Dec; each path matched to today's code by the reviewer: read once on draw,
// no listener left open behind). They are made by the home a job comes through, not by P09's screens. Named path
// by path with its screen, never switched off: a path beyond these still fails, and so does a job where they are gone.
const STOCK_HOME_READS = {   // the Stock tab, passed through to reach stock.introduce
  "settings/stockHold/config": "Stock home: stock hold",
  "restock_log/2026-12-23": "Stock home: today's restock log",
  "shopify_publish.json?shallow=true&auth=qa": "Stock home: Shopify publish count",
  "config/shopifyReviewHidden.json?shallow=true&auth=qa": "Stock home: Shopify review count",
  ...Object.fromEntries(["marathon-pine", "concrete", "marathon-pe", "trophy"].flatMap((s) => ["enabled", "scope"].map((k) => [`displayChecks_settings/${s}/${k}`, "Stock home: display checks"]))),
};
const HUB_HOME_READS = {   // the hub staff account's home under the pop-up
  "orders orderByChild(hub) equalTo(hub1)": "hub home: the hub's orders",
  ...Object.fromEntries(["marathon-pine", "division_1", "concrete", "marathon-pe", "division_2", "trophy"].map((s) => [`settings/displayRows_meta/openRequests/${s}`, "hub home: open display requests"])),
  "refill_engine/pineDesigner/open": "hub home: Pine designer pulls",
  laybys: "hub home: lay-bys", laybyPulls: "hub home: lay-by pulls",
  "stock/__off__": "hub home",
  "stock/hub1/p1700000030063/10": "hub home: depleted-display revival check (warehouse.jsx:352, a get of the hub cell for a completed display task)",
  // hub.jsx useLaybyItem; today: PullCard / LaybyItemPhotos
  "pos/sales/qa-layby-5/lineItems": "hub queue: lay-by lines", "pos/sales/qa-layby-4/lineItems": "hub queue: lay-by lines",
};
const agreed = (map) => ({ why: `reads by the home the job comes through, agreed path by path: ${[...new Set(Object.values(map))].join("; ")}`, reads: Object.keys(map) });
const HUB_HOME = { expected: agreed(HUB_HOME_READS) };
// The Stock home reads (STOCK_HOME_READS) were agreed too, but writes.mjs now counts them as the home's own (cloud run
// 51460261361: "the agreed difference is no longer there"), so the Introduce jobs carry no `expected`.

// The people: the pop-up shows to whoever made the record (by.uid), so each account is the maker of its own.
const warehouse = { as: "warehouse", size: "iphone", role: "warehouse", store: { warehouseHub: "hub1" } };
const hubstaff = { as: "hubstaff", size: "iphone", store: { warehouseHub: "hub1" }, ...HUB_HOME };
const admin = { as: "admin", size: "iphone" };   // qa-admin: stockRole "admin", not the owner
const mine = (rec, uid) => (typeof rec === "function" ? (now) => ({ ...rec(now), by: { uid } }) : { ...rec, by: { uid } });
const okNotice = async (p, side) => { if (side === "old") await p.say("OK"); else await p.tap("[data-notice-ok]"); };
const chooseTrophy = async (p) => { await p.tap("[data-shop=trophy]"); await p.tap("[data-shop=trophy]"); };
const cancelYes = (place) => async (p, side) => { await p.tap("[data-cancel-x]"); if (side === "old") await p.tap("[data-cancel-yes]"); else await p.say(`Yes, Cancel ${place}`); };
// REC.take with its first step (Hub 1) cancelled, so the open step is the second one (Hub 3)
const takeSecond = { ...REC.take, done: { hub1: { 8: { qty: 0, cancelled: true, at: T0 - 4 * MIN }, 9: { qty: 0, cancelled: true, at: T0 - 4 * MIN } } } };

export const jobs = [
  // ── choose (C108, C109) ──
  { ...owner, name: "intake: choose Marathon, two taps", ...both(REC.ask, async (p) => { await p.tap("[data-shop=marathon-pe]"); await p.tap("[data-shop=marathon-pe]"); }) },
  { ...owner, name: "intake: choose Trophy, two taps", ...both(REC.ask, chooseTrophy) },
  { ...owner, name: "intake: one tap on a shop saves nothing", quiet: true, ...both(REC.ask, async (p) => { await p.tap("[data-shop=trophy]"); }) },
  { ...owner, name: "intake: choose Hub 2, two taps", ...both(REC.hub, async (p) => { await p.tap("[data-hub=hub2]"); await p.tap("[data-hub=hub2]"); }) },
  { ...warehouse, name: "intake, warehouse: choose Trophy", ...both(mine(REC.ask, "qa-warehouse"), chooseTrophy) },
  { ...hubstaff, name: "intake, hub staff: choose Trophy", ...both(mine(REC.ask, "qa-hubstaff"), chooseTrophy) },
  { ...owner, name: "intake: self-check, another shop", expect: "different",
    old: async (p) => { await give(REC.ask)(p); await p.tap("[data-shop=marathon-pe]"); await p.tap("[data-shop=marathon-pe]"); },
    new: async (p) => { await giveNew(REC.ask)(p); await chooseTrophy(p); } },
  { ...owner, name: "intake: self-check, another hub", expect: "different",
    old: async (p) => { await give(REC.hub)(p); await p.tap("[data-hub=hub1]"); await p.tap("[data-hub=hub1]"); },
    new: async (p) => { await giveNew(REC.hub)(p); await p.tap("[data-hub=hub2]"); await p.tap("[data-hub=hub2]"); } },

  // ── confirm (C110): Taken and Finish ──
  { ...owner, name: "intake: size taken", ...both(REC.take, async (p) => { await p.tap('[data-confirm="8"]'); }) },
  { ...owner, name: "intake: two sizes taken", ...both(REC.take, async (p) => { await p.tap('[data-confirm="8"]'); await p.tap('[data-confirm="9"]'); }) },
  { ...owner, name: "intake: finish a shop step", ...both(REC.finish, async (p) => { await p.tap("[data-finish]"); }) },
  { ...warehouse, name: "intake, warehouse: size taken", ...both(mine(REC.take, "qa-warehouse"), async (p) => { await p.tap('[data-confirm="8"]'); }) },
  { ...warehouse, name: "intake, warehouse: finish a shop step", ...both(mine(REC.finish, "qa-warehouse"), async (p) => { await p.tap("[data-finish]"); }) },
  { ...hubstaff, name: "intake, hub staff: finish a shop step", ...both(mine(REC.finish, "qa-hubstaff"), async (p) => { await p.tap("[data-finish]"); }) },
  { ...owner, name: "intake: self-check, another size taken", expect: "different",
    old: async (p) => { await give(REC.take)(p); await p.tap('[data-confirm="8"]'); }, new: async (p) => { await giveNew(REC.take)(p); await p.tap('[data-confirm="9"]'); } },

  // ── cancel (C111) ──
  { ...owner, name: "intake: cancel a step, yes", ...both(REC.take, cancelYes("Hub 1")) },
  { ...owner, name: "intake: cancel a step, back", quiet: true,
    ...both(REC.take, async (p, side) => { await p.tap("[data-cancel-x]"); if (side === "old") await p.tap("[data-cancel-back]"); else await p.say("Back"); }) },
  { ...warehouse, name: "intake, warehouse: cancel a step, yes", ...both(mine(REC.take, "qa-warehouse"), cancelYes("Hub 1")) },
  { ...owner, name: "intake: self-check, the other step cancelled", expect: "different",
    old: async (p) => { await give(REC.take)(p); await cancelYes("Hub 1")(p, "old"); },
    new: async (p) => { await giveNew(takeSecond)(p); await cancelYes("Hub 3")(p, "new"); } },

  // ── putback-ok (C106) ──
  { ...owner, name: "intake: put-back notice OK", ...both(REC.putBack, async (p) => { await p.tap("[data-put-back-ok]"); }) },
  { ...warehouse, name: "intake, warehouse: put-back notice OK", ...both(mine(REC.putBack, "qa-warehouse"), async (p) => { await p.tap("[data-put-back-ok]"); }) },
  { ...hubstaff, name: "intake, hub staff: put-back notice OK", ...both(mine(REC.putBack, "qa-hubstaff"), async (p) => { await p.tap("[data-put-back-ok]"); }) },
  { ...owner, name: "intake: self-check, put-back notice not acknowledged", expect: "different",
    old: async (p) => { await give(REC.putBack)(p); await p.tap("[data-put-back-ok]"); }, new: async (p) => { await giveNew(REC.putBack)(p); await p.sees("back at Central"); } },

  // ── notice-ok (C107): "Nothing to Move" (a step still open, so today's sheet shows it: line 201 returns null otherwise) ──
  { ...owner, name: "intake: nothing-to-move notice OK", ...both(REC.nothing, okNotice) },
  { ...warehouse, name: "intake, warehouse: nothing-to-move notice OK", ...both(mine(REC.nothing, "qa-warehouse"), okNotice) },
  { ...hubstaff, name: "intake, hub staff: nothing-to-move notice OK", ...both(mine(REC.nothing, "qa-hubstaff"), okNotice) },
  { ...admin, name: "intake, stock admin: nothing-to-move notice OK", ...both(mine(REC.nothing, "qa-admin"), okNotice) },
  { ...owner, name: "intake: self-check, nothing-to-move notice not acknowledged", expect: "different",
    old: async (p) => { await give(REC.nothing)(p); await p.say("OK"); }, new: async (p) => { await giveNew(REC.nothing)(p); await p.sees("No number for this category"); } },

  // ── who sees whose pop-up ──
  { ...warehouse, name: "intake, warehouse: someone else's record is not shown", quiet: true,
    ...bothNone(REC.take, async (p) => { if (await p.$("[data-confirm]")) throw new Error("another person's pop-up is shown"); }) },

  // ── introduce (C064, C112) ──
  { ...owner, role: "health", name: "introduce: open the list", quiet: true, old: openOld, new: openNew },
  { ...owner, role: "health", name: "introduce: apply the standard targets",
    old: async (p) => { await openOld(p); await p.say("Introduce "); await p.sees("products introduced"); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=introduce]"); await p.sees("products introduced"); } },
  { ...admin, role: "health", name: "introduce, stock admin: apply the standard targets",
    old: async (p) => { await openOld(p); await p.say("Introduce "); await p.sees("products introduced"); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=introduce]"); await p.sees("products introduced"); } },
  { ...warehouse, role: "health", name: "introduce, warehouse: admin only, nothing sent", quiet: true,
    old: async (p) => { await openOld(p); await p.sees("Admin only"); }, new: async (p) => { await openNew(p); await p.sees("Admin only"); } },
  { ...owner, role: "health", name: "introduce: self-check, not applied", expect: "different",
    old: async (p) => { await openOld(p); await p.say("Introduce "); await p.sees("products introduced"); },
    new: openNew },

  // ── leave (C110): "Can't finish, leave it for the owner", offered when the server refuses outright. The refusal comes
  // from scripts/diag/signal-studio/more.js ANSWERS["intake-refuse"] (S145T-TEST's file: intakeAutoSolveConfirm throws
  // refuse("permission-denied")), asked for by store: { "qa.more": "intake-refuse" }. Until that entry exists these stop.
  { ...owner, store: { "qa.more": "intake-refuse" }, name: "intake: leave it for the owner, after a refusal",
    ...both(REC.take, async (p, side) => { await p.tap('[data-confirm="8"]'); if (side === "old") await p.say("Can't finish — leave it for"); else await p.say("Can't Finish, Leave It for the Owner"); }) },
  { ...owner, store: { "qa.more": "intake-refuse" }, name: "intake: self-check, refused and not left", expect: "different",
    old: async (p) => { await give(REC.take)(p); await p.tap('[data-confirm="8"]'); await p.say("Can't finish — leave it for"); },
    new: async (p) => { await giveNew(REC.take)(p); await p.tap('[data-confirm="8"]'); await p.sees("Leave It for the Owner"); } },
];
