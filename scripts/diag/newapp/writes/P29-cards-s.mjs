// P29-cards-s: the jobs that needed more made-up data (signal-studio/more.js): a batch that is already in, and one SimplyBLU
// machine nobody has assigned. Add, Edit, Moved and Replace TID use the shops and tills of seed.js. Made-up numbers only. NOT RUN by the writer.
import { PHOTO, give } from "./P27-customers-t.mjs";
const CAM = "67000002", TYPED = "67000005";
const set = (p, at, v) => p.evaluate((a, x) => window.__qa.set(a, x), at, v);
const labels = async (p) => { await set(p, `config/cardTerminals/${CAM}/label`, "QA Camera Till"); await set(p, `config/cardTerminals/${TYPED}/label`, "QA Typed Till"); await p.wait(600); };
const open = async (p) => { await labels(p); if (!(await p.$("[data-tid]"))) { await p.tap(".nx-tab[data-tab=you]"); await p.tap("[data-to='you.cards']"); } };
const owner = { as: "super", role: "card_recon", size: "iphone" };
const again = { ...owner, store: { "qa.more": "card-again" } };
const CAMERA = "input[type=file][capture]";
const settings = { old: async (p) => { await labels(p); await p.say("Terminal settings"); await p.wait(900); }, new: async (p) => { await open(p); await p.tap("[data-act=settings]"); await p.wait(900); } };
/** Today's form: a field emptied, then typed. */
const retype = async (p, css, text) => { const h = await p.$(css); if (!h) throw new Error(`no ${css} on the screen`); await h.click({ clickCount: 3 }); await p.keyboard.type(text); await p.settle(); };
/** The new form: a row that opens its choices in a sheet. */
const pick = async (p, row, choice) => { await p.say(row, { in: "form" }); await p.say(choice, { in: "#nx-sheets" }); await p.wait(500); };

const total = {
  old: async (p, sum) => { await labels(p); await p.say("QA Camera Till"); await p.say("Type the total"); await give(p, CAMERA, PHOTO); await p.sees("Photo attached"); await p.type("input[inputmode=decimal]", sum); await p.say("Submit"); await p.sees("already captured"); },
  new: async (p, sum) => { await open(p); await p.tap(`[data-tid='${CAM}']`); await p.tap("[data-act=type-total]"); await give(p, CAMERA, PHOTO); await p.sees("Photo attached"); await p.type("[data-act=typed-text]", sum); await p.tap("[data-act=typed-submit]"); await p.sees("already captured"); },
};
const typed = {
  old: async (p, sum) => { await labels(p); await p.say("QA Typed Till"); await p.type("input[inputmode=decimal]", sum); await p.say("Submit"); await p.sees("already been typed in today"); },
  new: async (p, sum) => { await open(p); await p.tap(`[data-tid='${TYPED}']`); await p.type("[data-act=typed-text]", sum); await p.tap("[data-act=typed-submit]"); await p.sees("already been typed in today"); },
};

export const jobs = [
  { ...again, name: "card machines: already captured, Replace the Earlier Capture",
    old: async (p) => { await total.old(p, "1234.50"); await p.say("Replace the earlier capture"); await p.wait(1500); },
    new: async (p) => { await total.new(p, "1234.50"); await p.tap("[data-act=replace-capture]"); await p.wait(1500); } },
  { ...again, name: "card machines: already typed in today, Replace Today's Typed Total",
    old: async (p) => { await typed.old(p, "2250"); await p.say("Replace today's typed total"); await p.wait(1500); },
    new: async (p) => { await typed.new(p, "2250"); await p.tap("[data-act=replace-typed]"); await p.wait(1500); } },

  { ...owner, name: "card terminals: add a machine",
    old: async (p) => { await settings.old(p); await p.say("Add a terminal"); await p.type("#ts-tid", "QA000008"); await p.select("#ts-store", "trophy"); await p.wait(300); await p.select("#ts-till", "till-1"); await p.type("#ts-label", "QA Trophy One"); await p.say("Add terminal", { in: "form" }); await p.sees("QA000008 added"); },
    new: async (p) => { await settings.new(p); await p.tap("[data-act=add-terminal]"); await p.type("[data-act=ts-tid]", "QA000008"); await pick(p, "Store", "Trophy"); await pick(p, "Till", "Till 1"); await p.type("[data-act=ts-label]", "QA Trophy One"); await p.tap("[data-act=ts-submit]"); await p.sees("QA000008 added"); } },
  // The first machine by label is QA Camera Till (67000002), in both apps.
  { ...owner, name: "card terminals: edit, another label",
    old: async (p) => { await settings.old(p); await p.say("Edit"); await retype(p, "#ts-label", "QA New Label"); await p.say("Save", { in: "form" }); await p.sees(`${CAM} saved`); },
    new: async (p) => { await settings.new(p); await p.tap("[data-act=ts-edit]"); await retype(p, "[data-act=ts-label]", "QA New Label"); await p.tap("[data-act=ts-submit]"); await p.sees(`${CAM} saved`); } },
  { ...owner, name: "card terminals: Replace TID",
    old: async (p) => { await settings.old(p); await p.say("Replace TID"); await p.type("#ts-tid", "QA000007"); await p.say("Replace TID", { in: "form" }); await p.sees("QA000007 now takes its till"); },
    new: async (p) => { await settings.new(p); await p.tap("[data-act=ts-replace]"); await p.type("[data-act=ts-tid]", "QA000007"); await p.tap("[data-act=ts-submit]"); await p.sees("QA000007 now takes its till"); } },
  { ...owner, name: "card terminals: Moved to another shop's till",
    old: async (p) => { await settings.old(p); await p.say("Moved"); await p.select("#tm-store", "trophy"); await p.wait(300); await p.select("#tm-till", "till-2"); await p.wait(300); await p.say("Save the move"); await p.wait(1200); },
    new: async (p) => { await settings.new(p); await p.tap("[data-act=ts-moved]"); await pick(p, "Now in store", "Trophy"); await pick(p, "Now on till", "Till 2"); await p.tap("[data-act=ts-submit]"); await p.wait(1200); } },
  { ...owner, store: { "qa.more": "card-unassigned" }, name: "card terminals: assign a SimplyBLU machine",
    old: async (p) => { await settings.old(p); await p.sees("QA000009"); await p.say("Assign"); await p.select("#ts-store", "marathon-pe"); await p.wait(300); await p.select("#ts-till", "till-3"); await p.type("#ts-label", "QA Assigned"); await p.say("Add terminal", { in: "form" }); await p.sees("QA000009 added"); },
    new: async (p) => { await settings.new(p); await p.sees("QA000009"); await p.tap("[data-act=assign]"); await pick(p, "Store", "Marathon PE"); await pick(p, "Till", "Till 3"); await p.type("[data-act=ts-label]", "QA Assigned"); await p.tap("[data-act=ts-submit]"); await p.sees("QA000009 added"); } },

  // Planted: the new side stops at the refusal and replaces nothing.
  { ...again, name: "self-check: a replacement left out is caught", expect: "different",
    old: async (p) => { await typed.old(p, "2250"); await p.say("Replace today's typed total"); await p.wait(1500); }, new: (p) => typed.new(p, "2250") },
];
