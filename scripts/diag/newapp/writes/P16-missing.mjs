// P16-missing: Missing Products and Send to Shops. One job per action, the same taps in each app's own words.
// Both apps open on the job itself: role "missing_products" is today's Missing Products screen, and the new app opens
// stock.missing for it (links.js screenForRole).
// The first LIVE card of the list is the one acted on in both apps: the list is built by the same lifted code, in the
// same frozen order, so card 0 is the same product in both.
const job = { as: "super", role: "missing_products", size: "iphone" };
const LIVE = "[data-slot-state=live]";

// the same steps, in each app's own words
const O = {
  pick: (p, n = 0) => p.tap(`${LIVE} [data-dest]`, n),
  solve: (p, n = 0) => p.tap(`${LIVE} [data-action=solve]`, n),
  undoToast: (p) => p.tap("[data-action=undo]"),
  undoCard: (p) => p.tap("[data-action=card-undo]"),
  clothing: (p) => p.tap("[data-kind=clothing]"),
  division: (p) => p.tap(`${LIVE} [data-action=division]`),
  history: (p) => p.tap("[data-action=history]"),
  notListed: (p) => p.tap("[data-not-listed-line]"),
  refresh: (p) => p.tap("[data-action=refresh]"),
  hide: (p) => p.tap(`${LIVE} [data-action=hide]`),
};
const N = {
  pick: (p, n = 0) => p.tap(`${LIVE} [data-dest]`, n),
  solve: (p, n = 0) => p.tap(`${LIVE} [data-act=solve]`, n),
  undoToast: (p) => p.tap(".nx-toast__a"),
  undoCard: (p) => p.tap("[data-act=card-undo]"),
  clothing: (p) => p.say("Clothing", { in: ".nx-seg" }),
  division: (p) => p.tap(`${LIVE} [data-act=division]`),
  history: (p) => p.tap("[data-act=history]"),
  notListed: (p) => p.tap("[data-act=not-listed]"),
  refresh: (p) => p.tap("[data-act=refresh]"),
  hide: (p) => p.tap(`${LIVE} [data-act=hide]`),
};
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });

export const jobs = [
  // Solve: the claim (settings/missingSolveClaims/<pid>) is taken, the live reads made, the hook writes, the claim given back.
  { ...job, name: "solve a sneaker to its first hub", ...both(async (p, A) => { await A.pick(p); await A.solve(p); await p.wait(1200); }) },
  { ...job, name: "solve a sneaker, then Undo from the message", ...both(async (p, A) => { await A.pick(p); await A.solve(p); await p.wait(800); await A.undoToast(p); await p.wait(1200); }) },
  { ...job, name: "solve a sneaker, then Undo on the card", ...both(async (p, A) => { await A.pick(p); await A.solve(p); await p.wait(800); await A.undoCard(p); await p.wait(1200); }) },
  { ...job, name: "solve a clothing card to its first shop", ...both(async (p, A) => { await A.clothing(p); await A.pick(p); await A.solve(p); await p.wait(1200); }) },
  // Send to Shops: the same Solve, from the card's own page (one more tap to open it, and the choice is a row there).
  { ...job, name: "solve a sneaker from Send to Shops",
    old: async (p) => { await O.pick(p); await O.solve(p); await p.wait(1200); },
    new: async (p) => { await p.tap(`${LIVE}.nx-item .nx-item__tap`); await p.tap(".nx-group [data-dest]"); await p.tap(".nx-foot [data-act=solve]"); await p.wait(1200); } },
  // The division mark: two taps on the same button (the first only arms it).
  { ...job, name: "mark a clothing product for the other division", ...both(async (p, A) => { await A.clothing(p); await A.division(p); await A.division(p); await p.wait(1200); }) },
  { ...job, name: "mark for the other division, then Undo", ...both(async (p, A) => { await A.clothing(p); await A.division(p); await A.division(p); await p.wait(800); await A.undoToast(p); await p.wait(1200); }) },
  // Hide exists only on a card received again (a restock); the made-up data may have none, then this job says so.
  { ...job, name: "hide a restock until it is received again", ...both(async (p, A) => { await A.hide(p); await p.wait(1200); }) },
  // Only reads: the same listeners, nothing more.
  { ...job, name: "open the list", quiet: true, ...both(async (p) => { await p.wait(1500); }) },
  { ...job, name: "open History", quiet: true, ...both(async (p, A) => { await A.history(p); await p.wait(1500); }) },
  { ...job, name: "open Not Listed", quiet: true, ...both(async (p, A) => { await A.notListed(p); await p.wait(1500); }) },
  { ...job, name: "refresh the list", quiet: true, ...both(async (p, A) => { await A.refresh(p); await p.wait(800); }) },
  { ...job, as: "warehouse", name: "a warehouse account solves a sneaker", ...both(async (p, A) => { await A.pick(p); await A.solve(p); await p.wait(1200); }) },
  // Self-check: the new app sends the SECOND card where the old one sends the first. It must be caught.
  { ...job, name: "self-check: a different card is caught", expect: "different",
    old: async (p) => { await O.pick(p, 0); await O.solve(p, 0); await p.wait(1200); },
    new: async (p) => { await p.tap(`${LIVE} ~ ${LIVE} [data-dest]`); await p.tap(`${LIVE} ~ ${LIVE} [data-act=solve]`); await p.wait(1200); } },
];
