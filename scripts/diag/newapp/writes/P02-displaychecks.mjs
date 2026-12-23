// Display Checks (package P02-displaychecks): every action of the old module, done in both apps.
// A shop manager who is not the owner (seed.js "grants": display_checks and display_manager, home shop Marathon PE,
// where seed.js has today's checks) does every job but the owner's On/Off and scope. "grants" cannot open the Order
// screen, so the new app does not start the Shop tab's order engine (App.jsx ShopHost) and only this module's writes
// are compared. The owner (super) can always open it, so the owner's jobs also carry that engine's display-slot
// repair; that is not this package's (see the lead). Website order lines are not in
// seed.js, so the jobs that need one put it into the made-up data first, the same way in both apps (no write).
const dc = { as: "grants", role: "display_checks", size: "iphone" };
const web = (key, extra = {}) => async (p) => {
  await p.evaluate((k, x) => window.__qa.set(`displayChecks_active/marathon-pe/${k}`, {
    checkId: k, dedupeKey: k, kind: "online_pick", status: "open", productId: "qa-web-p", productName: "Made Up Tee", size: "M", qty: 1,
    orderNumber: 1768, ref: "#1768", createdAt: Date.now() - 12 * 60000, store: "marathon-pe", ...x,
  }), key, extra);
  await p.wait(600);
};
const N = {
  check: (p) => p.tap("[data-check] [data-act=check]"),
  settings: (p) => p.tap("[data-to='shop.checks.settings']"),
  availability: (p) => p.say("Availability", { in: ".nx-seg" }),
  analytics: (p) => p.say("Analytics", { in: ".nx-seg" }),
};

/** Empties the first matching number box with the keys and types the new value, the same in both apps.
 *  (Three clicks do not select a number box's text: the old box kept its "15" and became "155".) */
const refill = async (p, css, text) => {
  const h = (await p.$$(css))[0]; if (!h) throw new Error(`no ${css}`);
  await h.evaluate((e) => { e.scrollIntoView({ block: "center" }); e.focus(); }); await p.wait(300);
  for (let i = 0; i < 8; i += 1) { await p.keyboard.press("Backspace"); await p.keyboard.press("Delete"); }
  await p.keyboard.type(text); await p.wait(300);
  const v = await h.evaluate((e) => e.value); if (v !== text) throw new Error(`${css} holds "${v}", not "${text}"`);
};

// agreed by S145-REDESIGN: owner's ShopHost display-slot repair, see slice.mjs
// The owner can always open the Order screen, so the new app's Shop tab starts its engine (App.jsx ShopHost), which
// repairs display slots and reads what that needs. Only those added slot writes and these exact reads are excused,
// on the three owner jobs only; anything else still fails.
const OWNER_SHOP_REPAIR = {
  why: "agreed by S145-REDESIGN: owner's ShopHost display-slot repair, see slice.mjs",
  differences: /^ADDED +tx settings\/displaySlots\/marathon-pe\/p\d+ /,
  // The agreed set, exactly as slice.mjs names it (12 paths).
  reads: ["locations", "stock/hub1", "stock/hub2", "stock/__off__", "settings/displaySlots", "settings/displaySent", "customers", "config/assistantView",
    "settings/displayRows_meta/openRequests/marathon-pe", "settings/displayRows_meta/openRequests/division_2", "settings/displaySellDaily/2026-12-23", "insights_rollup/popularSneakers/items"],
};

export const jobs = [
  { ...dc, name: "confirm a display",
    old: async (p) => { await p.say("Check Display"); await p.say("Display Confirmed"); },
    new: async (p) => { await N.check(p); await p.tap("[data-act=confirmed]"); } },
  { ...dc, name: "record no stock",
    old: async (p) => { await p.say("Check Display"); await p.say("No Stock Available"); },
    new: async (p) => { await N.check(p); await p.tap("[data-act=no-stock]"); } },
  { ...dc, name: "self-check: no stock instead of confirmed is caught", expect: "different",
    old: async (p) => { await p.say("Check Display"); await p.say("Display Confirmed"); },
    new: async (p) => { await N.check(p); await p.tap("[data-act=no-stock]"); } },
  { ...dc, name: "add a style code in the check sheet",
    old: async (p) => { await p.say("Check Display"); await p.say("+ ADD STYLE CODE"); await p.type('input[placeholder="CT8527-016"]', "CT8527-016"); await p.say("Save style code"); },
    new: async (p) => { await N.check(p); await p.tap("[data-act=add-style-code]"); await p.type("[data-testid=style-code]", "CT8527-016"); await p.tap("[data-act=save-style-code]"); } },

  { ...dc, name: "website line handed over",
    old: async (p) => { await web("qa-web-1")(p); await p.say("Handed over"); },
    new: async (p) => { await web("qa-web-1")(p); await p.tap("[data-act=handed]"); } },
  { ...dc, name: "website line not found, two taps",
    old: async (p) => { await web("qa-web-2")(p); await p.say("Not found"); await p.say("Tap again: not found"); },
    new: async (p) => { await web("qa-web-2")(p); await p.tap("[data-act=notfound]"); await p.tap("[data-act=notfound]"); } },
  { ...dc, name: "website return put back",
    old: async (p) => { await web("qa-web-3", { kind: "online_return" })(p); await p.say("Put back"); },
    new: async (p) => { await web("qa-web-3", { kind: "online_return" })(p); await p.tap("[data-act=put-back]"); } },

  { ...dc, name: "settings: save the check engine",
    // The wake delay is replaced by 5 in both (select all, then type), so both save the same number.
    old: async (p) => { await p.say("Settings"); await refill(p, "input[type=number]", "5"); await p.say("Save"); await p.sees("Saved."); },
    new: async (p) => { await N.settings(p); await refill(p, "input[data-testid=dc-wake], [data-testid=dc-wake] input", "5"); await p.tap("[data-act=save-config]"); await p.sees("Saved."); } },
  { ...dc, name: "settings: lock and save the roster",
    old: async (p) => { await p.say("Settings"); await p.say("DRAFT"); await p.say("Save roster"); await p.sees("Roster saved."); },
    new: async (p) => { await N.settings(p); await p.tap("[role=switch][aria-label=Locked]"); await p.tap("[data-act=save-roster]"); await p.sees("Roster saved."); } },
  { ...dc, as: "super", expected: OWNER_SHOP_REPAIR, name: "settings: owner switches the shop off",
    old: async (p) => { await p.say("Settings"); await p.say("Off", { in: "[data-testid=dc-switch]" }); await p.sees("Sales pick this up"); },
    new: async (p) => { await N.settings(p); await p.tap("[data-act=switch-off]"); await p.sees("Sales pick this up"); } },
  { ...dc, as: "super", expected: OWNER_SHOP_REPAIR, name: "settings: owner changes what goes on the check",
    old: async (p) => { await p.say("Settings"); await p.say("Everything except sneakers"); await p.sees("Sales pick this up"); },
    new: async (p) => { await N.settings(p); await p.tap("[data-act=scope-all_but_sneakers]"); await p.sees("Sales pick this up"); } },

  { ...dc, as: "super", expected: OWNER_SHOP_REPAIR, name: "settings: owner switches the shop on",
    old: async (p) => { await p.say("Settings"); await p.say("On", { in: "[data-testid=dc-switch]" }); await p.sees("Sales pick this up"); },
    new: async (p) => { await N.settings(p); await p.tap("[data-act=switch-on]"); await p.sees("Sales pick this up"); } },
  { ...dc, name: "settings: a person for Monday, roster saved",
    old: async (p) => { await p.say("Settings"); await p.select("select", "qa-grants"); await p.say("Save roster"); await p.sees("Roster saved."); },
    new: async (p) => { await N.settings(p); await p.say("Mon", { in: ".nx-row" }); await p.say("Extra Grants"); await p.tap("[data-act=save-roster]"); await p.sees("Roster saved."); } },
  { ...dc, as: "super", name: "self-check: another scope is caught", expect: "different",
    old: async (p) => { await p.say("Settings"); await p.say("Clothing and perfume"); await p.sees("Sales pick this up"); },
    new: async (p) => { await N.settings(p); await p.tap("[data-act=scope-all_but_sneakers]"); await p.sees("Sales pick this up"); } },

  { ...dc, name: "availability: find a product and the other stores", quiet: true,
    old: async (p) => { await p.say("Availability"); await p.type('input[placeholder^="Search a name"]', "Northpeak Box Logo Tee Forest"); await p.wait(800); await p.say("Northpeak Box Logo Tee Forest", { in: "button" }); await p.say("▸ OTHER STORES"); await p.wait(800); },
    new: async (p) => { await N.availability(p); await p.type("[data-testid=dc-search]", "Northpeak Box Logo Tee Forest"); await p.wait(800); await p.say("Northpeak Box Logo Tee Forest", { in: "button.nx-row[data-product]" }); await p.tap("[data-act=other-stores]"); await p.wait(800); } },
  { ...dc, name: "analytics: today's figures", quiet: true,
    old: async (p) => { await p.say("Analytics"); await p.sees("BY STAFF"); },
    new: async (p) => { await N.analytics(p); await p.sees("By Staff"); } },
];
