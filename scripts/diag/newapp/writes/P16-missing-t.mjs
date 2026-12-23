// P16-missing, second file (S145T-TEST): what writes/P16-missing.mjs leaves out. Undo of a clothing solve, Hidden and
// Unhide, Unmark from Not Listed, the Concrete division, search, and the photo.
// seed.js holds one hidden product (settings/missingProductsHidden). It holds no solve history and no restock, so the
// Undo of an auto-solved row and the Unhide inside Not Listed cannot be done on it (see map/P16.tsv).
const job = { as: "super", role: "missing_products", size: "iphone", store: { "qa.more": "missing-policy" } };
const LIVE = "[data-slot-state=live]";
/** The way in to Hidden, in both apps: hold the blank spot for longer than 600 ms. Today it is beside the title, in the new app above it ([data-hold]). */
const hold = (sel) => async (p) => {
  await p.waitForSelector(sel, { visible: true, timeout: 5000 });
  const at = await p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
  await p.mouse.move(...at); await p.mouse.down(); await p.wait(900); await p.mouse.up(); await p.settle();
};
const O = {
  pick: (p) => p.tap(`${LIVE} [data-dest]`), solve: (p) => p.tap(`${LIVE} [data-action=solve]`),
  clothing: (p) => p.tap("[data-kind=clothing]"), division: (p) => p.tap(`${LIVE} [data-action=division]`),
  undoToast: (p) => p.tap("[data-action=undo]"), undoCard: (p) => p.tap("[data-action=card-undo]"),
  refresh: (p) => p.tap("[data-action=refresh]"), notListed: (p) => p.tap("[data-not-listed-line]"), unmark: (p) => p.tap("[data-action=not-listed-unmark]"),
  concrete: (p) => p.tap("[data-division='1']"), search: (p, t) => p.type("[data-search-input]", t),
  hidden: hold("[data-title] + div"), sort: (p) => p.say("Newest first"), unhide: (p) => p.say("Unhide"),
  photo: async (p) => { await p.tap(`${LIVE} [aria-label='Look at the photo']`); await p.waitForSelector("[aria-label='Product photo'] img", { timeout: 3000 }); },
};
const N = {
  pick: (p) => p.tap(`${LIVE} [data-dest]`), solve: (p) => p.tap(`${LIVE} [data-act=solve]`),
  clothing: (p) => p.say("Clothing", { in: ".nx-seg" }), division: (p) => p.tap(`${LIVE} [data-act=division]`),
  undoToast: (p) => p.tap(".nx-toast__a"), undoCard: (p) => p.tap("[data-act=card-undo]"),
  refresh: (p) => p.tap("[data-act=refresh]"), notListed: (p) => p.tap("[data-act=not-listed]"), unmark: (p) => p.tap("[data-act=not-listed-unmark]"),
  concrete: (p) => p.tap("[aria-label=Division] .nx-seg__b", 1), search: (p, t) => p.type(".nx-search input", t),
  hidden: hold("[data-hold] > div"), sort: (p) => p.tap("[data-act=sort]"), unhide: (p) => p.tap("[data-act=unhide]"),
  photo: async (p) => { await p.tap(`${LIVE} [aria-label='Look at the photo']`); await p.waitForSelector("#nx-covers img", { timeout: 3000 }); },
};
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
/** Marked for Concrete, the message gone (7 s), the list refreshed: the product is then under Not Listed. */
const markThenNotListed = async (p, A) => { await A.clothing(p); await A.division(p); await A.division(p); await p.wait(8000); await A.refresh(p); await A.notListed(p); };

export const jobs = [
  { ...job, name: "solve a clothing card, then Undo on the card", ...both(async (p, A) => { await A.clothing(p); await A.pick(p); await A.solve(p); await p.wait(800); await A.undoCard(p); await p.wait(1200); }) },
  { ...job, name: "solve a clothing card, then Undo from the message", ...both(async (p, A) => { await A.clothing(p); await A.pick(p); await A.solve(p); await p.wait(800); await A.undoToast(p); await p.wait(1200); }) },
  { ...job, name: "search for a clothing product and solve it", ...both(async (p, A) => { await A.clothing(p); await A.search(p, "Box Logo"); await A.pick(p); await A.solve(p); await p.wait(1200); }) },
  { ...job, name: "the Concrete division: solve its first clothing card", ...both(async (p, A) => { await A.concrete(p); await A.clothing(p); await A.pick(p); await A.solve(p); await p.wait(1200); }) },
  { ...job, name: "Hidden: oldest first, then Unhide", ...both(async (p, A) => { await A.hidden(p); await A.sort(p); await A.unhide(p); await p.wait(800); }) },
  { ...job, as: "warehouse", name: "Hidden: a warehouse account unhides", ...both(async (p, A) => { await A.hidden(p); await A.unhide(p); await p.wait(800); }) },
  { ...job, name: "Not Listed: Unmark a product marked for the other division", ...both(async (p, A) => { await markThenNotListed(p, A); await A.unmark(p); await p.wait(1200); }) },
  { ...job, name: "Not Listed: Unmark, then Undo from the message", ...both(async (p, A) => { await markThenNotListed(p, A); await A.unmark(p); await p.wait(600); await A.undoToast(p); await p.wait(1200); }) },
  { ...job, name: "look at a photo", quiet: true, ...both(async (p, A) => { await A.clothing(p); await A.photo(p); }) },
  // Self-check: the new side also takes the solve back. It must be caught.
  { ...job, name: "self-check: an Undo the old side did not do is caught", expect: "different",
    old: async (p) => { await O.clothing(p); await O.pick(p); await O.solve(p); await p.wait(2000); },
    new: async (p) => { await N.clothing(p); await N.pick(p); await N.solve(p); await p.wait(800); await N.undoCard(p); await p.wait(1200); } },
];
