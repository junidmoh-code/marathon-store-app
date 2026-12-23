// Display Checks (package P02-displaychecks): every action of the old module, done in both apps.
// The owner opens the module on Marathon PE, where seed.js has today's checks. Website order lines are not in
// seed.js, so the jobs that need one put it into the made-up data first, the same way in both apps (no write).
const dc = { as: "super", role: "display_checks", size: "iphone" };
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
  // Not the owner: seed.js "grants" (display_checks and display_manager, home shop Marathon PE). seed.js has no plain display_checks profile in PROFILES.
  { ...dc, as: "grants", name: "a shop manager, not the owner, confirms a display",
    old: async (p) => { await p.say("Check Display"); await p.say("Display Confirmed"); },
    new: async (p) => { await N.check(p); await p.tap("[data-act=confirmed]"); } },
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
    old: async (p) => { await p.say("Settings"); await p.click("input[type=number]", { clickCount: 3 }); await p.keyboard.type("5"); await p.say("Save"); await p.sees("Saved."); },
    new: async (p) => { await N.settings(p); await p.click("[data-testid=dc-wake]", { clickCount: 3 }); await p.keyboard.type("5"); await p.tap("[data-act=save-config]"); await p.sees("Saved."); } },
  { ...dc, name: "settings: lock and save the roster",
    old: async (p) => { await p.say("Settings"); await p.say("DRAFT"); await p.say("Save roster"); await p.sees("Roster saved."); },
    new: async (p) => { await N.settings(p); await p.tap("[role=switch][aria-label=Locked]"); await p.tap("[data-act=save-roster]"); await p.sees("Roster saved."); } },
  { ...dc, name: "settings: owner switches the shop off",
    old: async (p) => { await p.say("Settings"); await p.say("Off", { in: "[data-testid=dc-switch]" }); await p.sees("Sales pick this up"); },
    new: async (p) => { await N.settings(p); await p.tap("[data-act=switch-off]"); await p.sees("Sales pick this up"); } },
  { ...dc, name: "settings: owner changes what goes on the check",
    old: async (p) => { await p.say("Settings"); await p.say("Everything except sneakers"); await p.sees("Sales pick this up"); },
    new: async (p) => { await N.settings(p); await p.tap("[data-act=scope-all_but_sneakers]"); await p.sees("Sales pick this up"); } },

  { ...dc, name: "settings: owner switches the shop on",
    old: async (p) => { await p.say("Settings"); await p.say("On", { in: "[data-testid=dc-switch]" }); await p.sees("Sales pick this up"); },
    new: async (p) => { await N.settings(p); await p.tap("[data-act=switch-on]"); await p.sees("Sales pick this up"); } },
  { ...dc, name: "settings: a person for Monday, roster saved",
    old: async (p) => { await p.say("Settings"); await p.select("select", "qa-grants"); await p.say("Save roster"); await p.sees("Roster saved."); },
    new: async (p) => { await N.settings(p); await p.say("Mon", { in: ".nx-row" }); await p.say("Extra Grants"); await p.tap("[data-act=save-roster]"); await p.sees("Roster saved."); } },
  // A manager who is not the owner (seed.js "grants": display_manager, home shop Marathon PE): no On/Off rows, the engine saves.
  { ...dc, as: "grants", name: "settings: a manager saves the check engine",
    old: async (p) => { await p.say("Settings"); await p.click("input[type=number]", { clickCount: 3 }); await p.keyboard.type("5"); await p.say("Save"); await p.sees("Saved."); },
    new: async (p) => { await N.settings(p); await p.click("[data-testid=dc-wake]", { clickCount: 3 }); await p.keyboard.type("5"); await p.tap("[data-act=save-config]"); await p.sees("Saved."); } },
  { ...dc, name: "self-check: another scope is caught", expect: "different",
    old: async (p) => { await p.say("Settings"); await p.say("Clothing and perfume"); await p.sees("Sales pick this up"); },
    new: async (p) => { await N.settings(p); await p.tap("[data-act=scope-all_but_sneakers]"); await p.sees("Sales pick this up"); } },

  { ...dc, name: "availability: find a product and the other stores", quiet: true,
    old: async (p) => { await p.say("Availability"); await p.type('input[placeholder^="Search a name"]', "tee"); await p.tap("button[style*='text-align: left']"); await p.say("▸ OTHER STORES"); await p.wait(800); },
    new: async (p) => { await N.availability(p); await p.type("[data-testid=dc-search]", "tee"); await p.tap("button.nx-row[data-product]"); await p.tap("[data-act=other-stores]"); await p.wait(800); } },
  { ...dc, name: "analytics: today's figures", quiet: true,
    old: async (p) => { await p.say("Analytics"); await p.sees("BY STAFF"); },
    new: async (p) => { await N.analytics(p); await p.sees("By Staff"); } },
];
