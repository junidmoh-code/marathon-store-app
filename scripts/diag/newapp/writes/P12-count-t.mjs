// P12-count, the jobs its own file lacks: History, paging and the photo of the hub count, the switches back off, several
// sizes and Change in the stock take, and the filters, Cancel buttons, Enter and photo of counted stock.
const SHOE = "Northpeak Court Classic White", SHOE2 = "Northpeak Court Classic Black Gum", TEE = "Marathon Club Essential Tee White";   // seed.js
const NUM = "input[inputmode=numeric]";
const retype = async (p, sel, text, n = 0) => { await p.tap(sel, n); await p.keyboard.press("End"); for (let i = 0; i < 6; i++) await p.keyboard.press("Backspace"); await p.keyboard.type(text, { delay: 15 }); await p.settle(); };

// ── Hub count: today through Hub Count > "Hub count & displays" > the hub > Count > "Full list & variance" ──
/** A device last in Hub Count opens on Hub Clean-up by itself; if not, it is reached through Duplicates (the Stock home has no row for it yet). */
const cleanup = async (p) => { if (await p.at("Hub Clean-up")) return; await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates']"); await p.tap("[data-to='stock.cleanup']"); };
const hubJob = (hub, oldSteps, newSteps, more) => ({ as: "super", size: "iphone", role: "hub_sneaker_count", ...more,
  old: async (p) => { await p.say("Hub count & displays"); await p.say(hub); await p.say("Count"); await p.say("Full list & variance"); await oldSteps(p); },
  new: async (p) => { await cleanup(p); await p.say(hub); await p.say("Count"); await p.tap("[data-to='stock.count']"); await p.say(hub); await newSteps(p); } });   // the same road as today: the Count tab of Hub Clean-up opens the session (S145D, 0eb63659)
const filter = (p) => p.type('input[placeholder^="Filter this hub"]', SHOE2);
const OLD_PHOTO = 'img[style*="zoom-in"]', OLD_VIEWER = 'img[style*="max-height: 100%"]', NEW_CLOSE = "#nx-covers .nx-back";   // today a tap anywhere on the viewer closes it

// ── Stock console tabs, admins only ──
const console_ = (tab) => ({ as: "super", size: "iphone", role: "stock", store: { "tabState:stock": tab, countedLoc: "marathon-pe" } });
const search = 'input[placeholder^="Search product or barcode"]';
const OLD_EDIT = '[title="Tap to correct"], [title^="Not counted"]';
const find = (p) => p.type(search, "Court Classic White");

export const jobs = [
  // C099
  { name: "hub count: confirm a size, then look at History", ...hubJob("Hub 1",
    async (p) => { await filter(p); await p.say(SHOE2); await p.say("Confirm"); await p.say("History"); await p.sees("1 recorded"); },
    async (p) => { await filter(p); await p.say(SHOE2); await p.tap("[data-act=confirm]"); await p.say("History", { in: ".nx-seg" }); await p.sees("1 recorded"); }) },
  // C097: 50 products to a page
  { name: "hub count: next page, confirm there, previous page", ...hubJob("Hub 1",
    async (p) => { await p.say("Next →"); await p.sees("Page 2 of"); await p.say("on hand"); await p.say("Confirm"); await p.say("← Prev"); await p.sees("Page 1 of"); },
    async (p) => { await p.say("Next"); await p.sees("Page 2 of"); await p.tap("[data-act=row]"); await p.tap("[data-act=confirm]"); await p.say("Previous"); await p.sees("Page 1 of"); }, { store: { "qa.long": "1" } }) },
  // C100
  { name: "hub count: look at the photo, close it, confirm a size", ...hubJob("Hub 1",
    async (p) => { await filter(p); await p.tap(OLD_PHOTO); await p.tap(OLD_VIEWER); await p.say(SHOE2); await p.say("Confirm"); },
    async (p) => { await filter(p); await p.say(`Photo of ${SHOE2}`); await p.tap(NEW_CLOSE); await p.tap("[data-act=row]"); await p.tap("[data-act=confirm]"); }) },
  // C019, C036
  { name: "hub count: Hub 3 counting mode on, then off", ...hubJob("Hub 3",
    async (p) => { await p.tap("[data-testid=count-mode-toggle] button"); await p.tap("[data-testid=count-mode-toggle] button"); },
    async (p) => { await p.tap("[data-testid=count-mode-toggle] [role=switch]"); await p.tap("[data-testid=count-mode-toggle] [role=switch]"); }) },
  { name: "hub count: Pine shop engine pause, then on again", ...hubJob("Hub 1",
    async (p) => { await p.tap("[data-testid=engine-pause-toggle] button"); await p.tap("[data-testid=engine-pause-toggle] button"); },
    async (p) => { await p.tap("[data-testid=engine-pause-toggle] [role=switch]"); await p.tap("[data-testid=engine-pause-toggle] [role=switch]"); }) },

  // C020: hub 1 holds 0, 0 and 2 of the first three sizes: one count that matches, one more, one less
  { ...console_("count"), name: "stock take: count three sizes and commit",
    old: async (p) => { await p.select("select", "hub1"); await find(p); await p.say(SHOE); for (const [n, v] of ["0", "5", "1"].entries()) await retype(p, 'input[placeholder="count"]', v, n); await p.say("Commit counts → live"); },
    new: async (p) => { await p.say("Location"); await p.say("Hub 1"); await find(p); await p.say(SHOE); for (const [n, v] of ["0", "5", "1"].entries()) await retype(p, "input[data-size]", v, n); await p.tap("[data-act=commit]"); } },
  { ...console_("count"), name: "stock take: type a count, change the product, commit the other",
    old: async (p) => { await p.select("select", "hub1"); await find(p); await p.say(SHOE); await p.type('input[placeholder="count"]', "5"); await p.say("Change"); await p.type(search, "Court Classic Black"); await p.say(SHOE2); await p.type('input[placeholder="count"]', "4"); await p.say("Commit counts → live"); },
    new: async (p) => { await p.say("Location"); await p.say("Hub 1"); await find(p); await p.say(SHOE); await p.type("input[data-size]", "5"); await p.tap("[data-act=change]"); await p.type(search, "Court Classic Black"); await p.say(SHOE2); await p.type("input[data-size]", "4"); await p.tap("[data-act=commit]"); } },

  // C021: both choices are kept on the device
  { ...console_("recount"), name: "counted: choose Trophy and Clothing, correct a size there",
    old: async (p) => { await p.say("Trophy ("); await p.say("Clothing"); await p.type(search, "Essential Tee White"); await p.say(TEE); await p.tap(OLD_EDIT); await retype(p, "input[type=number]", "9"); await p.say("✓"); },
    new: async (p) => { await p.tap("[aria-label=Location]"); await p.say("Trophy (", { in: ".nx-menu" }); await p.tap("[aria-label=Category]"); await p.say("Clothing", { in: ".nx-menu" }); await p.type(search, "Essential Tee White"); await p.tap("[data-act=expand]"); await p.tap("[data-act=edit]"); await retype(p, "input[data-size]", "9"); await p.tap("[data-act=save]"); } },
  // C022
  { ...console_("recount"), name: "counted: correct one size with Enter",
    old: async (p) => { await find(p); await p.say(SHOE); await p.tap(OLD_EDIT); await retype(p, "input[type=number]", "9"); await p.keyboard.press("Enter"); await p.settle(); },
    new: async (p) => { await find(p); await p.tap("[data-act=expand]"); await p.tap("[data-act=edit]"); await retype(p, "input[data-size]", "9"); await p.keyboard.press("Enter"); await p.settle(); } },
  { ...console_("recount"), name: "counted: cancel a correction, then correct the next size",
    old: async (p) => { await find(p); await p.say(SHOE); await p.tap(OLD_EDIT); await retype(p, "input[type=number]", "9"); await p.say("✕"); await p.tap(OLD_EDIT, 1); await retype(p, "input[type=number]", "6"); await p.say("✓"); },
    new: async (p) => { await find(p); await p.tap("[data-act=expand]"); await p.tap("[data-act=edit]"); await retype(p, "input[data-size]", "9"); await p.tap("[data-act=cancel]"); await p.tap("[data-act=edit]", 1); await retype(p, "input[data-size]", "6"); await p.tap("[data-act=save]"); } },
  // C023, C024
  { ...console_("recount"), name: "counted: cancel a move and a clear, then clear",
    old: async (p) => { await find(p); await p.say("Move"); await p.say("Cancel"); await p.say("Clear"); await p.tap("[role=alertdialog] button"); await p.say("Clear"); await p.tap("[role=alertdialog] button", 1); },
    new: async (p) => { await find(p); await p.tap("[data-act=move]"); await p.tap(".nx-x"); await p.tap("[data-act=clear]"); await p.tap(".nx-alb"); await p.tap("[data-act=clear]"); await p.tap(".nx-alb", 1); } },
  // C025
  { ...console_("recount"), name: "counted: look at the photo, close it, correct one size",
    old: async (p) => { await find(p); await p.tap(OLD_PHOTO); await p.tap(OLD_VIEWER); await p.say(SHOE); await p.tap(OLD_EDIT); await retype(p, "input[type=number]", "9"); await p.say("✓"); },
    new: async (p) => { await find(p); await p.say(`Photo of ${SHOE}`); await p.tap(NEW_CLOSE); await p.tap("[data-act=expand]"); await p.tap("[data-act=edit]"); await retype(p, "input[data-size]", "9"); await p.tap("[data-act=save]"); } },

  // Planted: the new app counts one pair more.
  { ...console_("recount"), name: "self-check: another number is saved", expect: "different",
    old: async (p) => { await find(p); await p.say(SHOE); await p.tap(OLD_EDIT); await retype(p, "input[type=number]", "9"); await p.say("✓"); },
    new: async (p) => { await find(p); await p.tap("[data-act=expand]"); await p.tap("[data-act=edit]"); await retype(p, "input[data-size]", "8"); await p.tap("[data-act=save]"); } },
];
