// P12-count: the hub count (stock.count), the stock take (stock.count.session) and counted stock (stock.count.review).
// NOT RUN YET (written before the slice was up): the old app's words and the hub labels are read from the code, not seen.
const SHOE = "Northpeak Court Classic White";          // seed.js: a sneaker with cells at hub1 and marathon-pe (stock take, counted)
// seed.js buildStock: product 1, its first size holds 3 at hub1 and nothing counted (product 0's first size is 0 there).
const HUB_SHOE = "Northpeak Court Classic Black Gum";
const NEW_SHOE = "Kairo Dune Low Sand Olive";          // seed.js: held only at central, so it is not on hub 1's list

// ── Hub count. Today: Hub Count card > "Hub count & displays" > the hub > Count > "Full list & variance". ──
const hubOld = (hub) => async (p) => { await p.say("Hub count & displays"); await p.say(hub); await p.say("Count"); await p.say("Full list & variance"); };
// Today the Count tab of Hub Clean-up opens (or resumes) the session before the full list does it again
// (HubCleanup.jsx 323-330, then HubSneakerCount). The new app takes the same road: Stock > Hub Clean-up (P13) > the hub >
// Count > Full List & Variance (stock.count), then the same hub on Hub Count.
const needsP13 = async (p) => { if (!(await p.evaluate(() => !!document.querySelector("[data-to='stock.cleanup']")))) throw new Error("needs P13 joined: no Hub Clean-up (stock.cleanup) row on Duplicates"); };
// S145T's route (their P12/P13 jobs): a device last in Hub Clean-up opens there by itself.
const toCleanup = async (p) => { if (p.at && (await p.at("Hub Clean-up"))) return; await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates']"); await p.wait(800); await needsP13(p); await p.tap("[data-to='stock.cleanup']"); };
// A hub counter (warehouse, stockRole "warehouse": no stock_admin, so no Duplicates). No stored key opens Hub Clean-up
// in the new app: role "hub_sneaker_count" opens its first screen without a tab, stock.count (links.js screenForRole),
// and stock.cleanup has no tab and no hash. Hub Count carries a "Hub Clean-up" row (P12-count.jsx, only when P13 is
// in and the person may open it): Hub Count > Hub Clean-up.
const has = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length), sel);
const toCleanupCounter = async (p) => {
  if (p.at && (await p.at("Hub Clean-up"))) return;
  await p.wait(800);
  if (!(await has(p, "[data-to='stock.cleanup']"))) throw new Error("needs P13 joined: no Hub Clean-up (stock.cleanup) row on Hub Count");
  await p.tap("[data-to='stock.cleanup']");
};
const hubNewCounter = (hub) => async (p) => { await toCleanupCounter(p); await p.say(hub); await p.say("Count"); await p.tap("[data-to='stock.count']"); await p.say(hub); };
const hubNew = (hub) => async (p) => { await toCleanup(p); await p.say(hub); await p.say("Count"); await p.tap("[data-to='stock.count']"); await p.say(hub); };
const count = { size: "iphone", role: "hub_sneaker_count" };
const NUM = "input[inputmode=numeric]";   // the first size of the open product, in both apps
const filter = (p) => p.type('input[placeholder^="Filter this hub"]', HUB_SHOE);
// Type into a box that may hold a number already: the same keys in both apps.
const retype = async (p, sel, text) => { await p.tap(sel); await p.keyboard.press("End"); for (let i = 0; i < 6; i++) await p.keyboard.press("Backspace"); await p.keyboard.type(text, { delay: 15 }); await p.settle(); };
const both = (old, neu) => ({ old, new: neu });
const hubJob = (as, hub, oldSteps, newSteps) => ({ ...count, as, ...both(async (p) => { await hubOld(hub)(p); await oldSteps(p); }, async (p) => { await (as === "warehouse" ? hubNewCounter : hubNew)(hub)(p); await newSteps(p); }) });

// ── Stock console tabs, admin only. ──
const console_ = (tab) => ({ as: "super", size: "iphone", role: "stock", store: { "tabState:stock": tab, countedLoc: "marathon-pe" } });
// role "stock" with tabState:stock "count" / "recount" opens these screens straight away in the new app (registry role and tab).
const reviewNew = async () => {};
const sessionNew = async () => {};
const search = 'input[placeholder^="Search product or barcode"]';

export const jobs = [
  // C098: Confirm (matches), Adjust (admin, differs), Record (counter, differs), Recount.
  { name: "hub count: confirm a size", ...hubJob("super", "Hub 1",
    async (p) => { await filter(p); await p.say(HUB_SHOE); await p.say("Confirm"); },
    async (p) => { await filter(p); await p.say(HUB_SHOE); await p.tap("[data-act=confirm]"); }) },
  { name: "hub count: admin adjusts a size", ...hubJob("super", "Hub 1",
    async (p) => { await filter(p); await p.say(HUB_SHOE); await retype(p, NUM, "11"); await p.say("Adjust"); },
    async (p) => { await filter(p); await p.say(HUB_SHOE); await retype(p, NUM, "11"); await p.tap("[data-act=adjust]"); }) },
  { name: "hub count: counter records a difference", ...hubJob("warehouse", "Hub 1",
    async (p) => { await filter(p); await p.say(HUB_SHOE); await retype(p, NUM, "11"); await p.say("Record"); },
    async (p) => { await filter(p); await p.say(HUB_SHOE); await retype(p, NUM, "11"); await p.tap("[data-act=record]"); }) },
  { name: "hub count: confirm, recount, confirm again", ...hubJob("super", "Hub 1",
    async (p) => { await filter(p); await p.say(HUB_SHOE); await p.say("Confirm"); await p.say("Recount"); await p.say("Confirm"); },
    async (p) => { await filter(p); await p.say(HUB_SHOE); await p.tap("[data-act=confirm]"); await p.tap("[data-act=recount]"); await p.tap("[data-act=confirm]"); }) },
  // C097: a product on the shelf but not on the list, added from zero and counted.
  { name: "hub count: add a product from zero and count it", ...hubJob("super", "Hub 1",
    async (p) => { await p.type('input[placeholder^="Search any sneaker"]', "Dune Low Sand"); await p.say(NEW_SHOE); await p.type('input[placeholder^="Filter this hub"]', "Dune Low Sand"); await retype(p, NUM, "2"); await p.say("Adjust"); },
    async (p) => { await p.type("[data-testid=add-search]", "Dune Low Sand"); await p.tap("[data-act=add]"); await p.type('input[placeholder^="Filter this hub"]', "Dune Low Sand"); await retype(p, NUM, "2"); await p.tap("[data-act=adjust]"); }) },
  // C099: Refresh re-reads what every counter recorded (one-shot, no listener) and writes nothing of its own.
  { name: "hub count: refresh after a confirm", ...hubJob("super", "Hub 1",
    async (p) => { await filter(p); await p.say(HUB_SHOE); await p.say("Confirm"); await p.say("↻ Refresh"); },
    async (p) => { await filter(p); await p.say(HUB_SHOE); await p.tap("[data-act=confirm]"); await p.tap("[data-act=refresh]"); }) },
  // C099: Apply a flagged correction. Seed (S145M-MERGE seed.js buildHubCount): session qa-count-hub2 at Hub 2 with one
  // counted record, action "flag", actual = expected - 1. Admin only; the History list shows it with Apply.
  { name: "hub count: admin applies a flagged correction", ...hubJob("super", "Hub 2",
    async (p) => { await p.say("History"); await p.say("Apply"); },
    async (p) => { await p.say("History"); await p.tap("[data-act=apply]"); }) },
  // C019 / C036: the two switches, admins only.
  { name: "hub count: Hub 3 counting mode on", ...hubJob("super", "Hub 3",
    (p) => p.tap("[data-testid=count-mode-toggle] button"), (p) => p.tap("[data-testid=count-mode-toggle] [role=switch]")) },
  { name: "hub count: Pine shop engine pause", ...hubJob("super", "Hub 1",
    (p) => p.tap("[data-testid=engine-pause-toggle] button"), (p) => p.tap("[data-testid=engine-pause-toggle] [role=switch]")) },

  // C020: Stock take, one size counted and committed.
  { ...console_("count"), name: "stock take: count one size and commit",
    old: async (p) => { await p.select("select", "hub1"); await p.type(search, "Court Classic White"); await p.say(SHOE); await p.type('input[placeholder="count"]', "5"); await p.say("Commit counts → live"); },
    new: async (p) => { await sessionNew(p); await p.say("Location"); await p.say("Hub 1"); await p.type(search, "Court Classic White"); await p.say(SHOE); await p.type("input[data-size]", "5"); await p.tap("[data-act=commit]"); } },

  // C021-C024: Counted stock. The search narrows both lists to one product first (no write).
  { ...console_("recount"), name: "counted: correct one size",
    old: async (p) => { await p.type(search, "Court Classic White"); await p.say(SHOE); await p.tap('[title="Tap to correct"], [title^="Not counted"]'); await retype(p, "input[type=number]", "9"); await p.say("✓"); },
    new: async (p) => { await reviewNew(p); await p.type(search, "Court Classic White"); await p.tap("[data-act=expand]"); await p.tap("[data-act=edit]"); await retype(p, "input[data-size]", "9"); await p.tap("[data-act=save]"); } },
  { ...console_("recount"), name: "counted: clear a product",
    old: async (p) => { await p.type(search, "Court Classic White"); await p.say("Clear"); await p.tap("[role=alertdialog] button", 1); },
    new: async (p) => { await reviewNew(p); await p.type(search, "Court Classic White"); await p.tap("[data-act=clear]"); await p.tap(".nx-alb", 1); } },
  { ...console_("recount"), name: "counted: clear a product, then undo",
    old: async (p) => { await p.type(search, "Court Classic White"); await p.say("Clear"); await p.tap("[role=alertdialog] button", 1); await p.say("↩ Undo"); },
    new: async (p) => { await reviewNew(p); await p.type(search, "Court Classic White"); await p.tap("[data-act=clear]"); await p.tap(".nx-alb", 1); await p.tap(".nx-toast__a"); } },
  { ...console_("recount"), name: "counted: move a product to Hub 1",
    old: async (p) => { await p.type(search, "Court Classic White"); await p.say("Move"); await p.select("select", "hub1"); await p.say("Move", { n: 1 }); },
    new: async (p) => { await reviewNew(p); await p.type(search, "Court Classic White"); await p.tap("[data-act=move]"); await p.say("Hub 1"); await p.tap("[data-act=move-now]"); } },

  // Self-check: another size is confirmed. The comparison must catch it.
  { name: "self-check: another size is confirmed", expect: "different", ...hubJob("super", "Hub 1",
    async (p) => { await filter(p); await p.say(HUB_SHOE); await p.say("Confirm"); },
    async (p) => { await filter(p); await p.say(HUB_SHOE); await p.tap("[data-act=confirm]", 1); }) },
];
