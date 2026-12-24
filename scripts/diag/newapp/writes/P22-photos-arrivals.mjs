// Same writes for New Arrivals (S145-REDESIGN, P22: products.arrivals). Today: #new-arrivals (NewArrivalsScreen),
// the owner (or shopify_publish). Every write it makes goes through newArrivalsApi's callables, so each job compares
// those calls (and savePrices' database writes) between the two apps. WRITTEN, NOT YET RUN.
//
// NEVER PRESSED, in either app: Generate / Regenerate (newArrivalsStudio, a paid Gemini call), "Post all approved"
// (newArrivalsPostAll dryRun:false; the test browser accepts every confirm, so even its question is no guard),
// Find box / Upload box (boxFind). "Preview posts" is pressed: it only asks for the plan (dryRun:true).
// Love and "Use this one" need items with generations; the made-up list (seed.js newArrivalsList) has none, so they
// are not here: named for S145T as a seed to add.
const owner = { as: "super", size: "iphone", wait: 2500 };

// ── the same steps, in each app's own words ──
const O = {
  approve: (p) => p.say("Approve"),
  useCurrent: (p) => p.tap("[data-testid=use-current]"),
  skip: (p) => p.say("Skip"),
  undo: (p) => p.say("Undo", { in: "[data-testid=undo-toast]" }),
  reject: async (p, why) => { await p.tap("[data-testid=feedback-toggle]"); await p.say(why, { in: "[data-testid=reject-chips]" }); },
  method: (p, label) => p.say(label, { in: "[data-testid=method]" }),
  stockPrice: async (p, v) => { await p.type('input[aria-label="Stock price (R)"]', v); await p.say("Save", { in: "[data-testid=price-fields]" }); },
  // p.say looks INSIDE its scope, and today's tab is a bare [role=tab] button holding its text ("Approved 4"): so the scope is the list of tabs.
  tab: (p, label) => p.say(label, { in: "[role=tablist]" }),
  unapprove: (p) => p.tap("[data-testid=unapprove]"),
  pause: (p, which) => p.tap(`[data-testid=pause-${which}] [role=switch]`),
  preview: (p) => p.tap("[data-testid=post-preview]"),
  refresh: (p) => p.tap("[data-testid=refresh]"),
};
// New app: products.arrivals (src/next/screens/P22-photos-arrivals.jsx). Selectors are the screen's data-act values.
const N = {
  open: async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.arrivals']"); },
  approve: (p) => p.tap("[data-act=approve]"),
  useCurrent: (p) => p.tap("[data-act=use-current]"),
  skip: (p) => p.tap("[data-act=skip]"),
  undo: (p) => p.say("Undo", { in: ".nx-toast" }),   // the toast's Undo (onUndo), as the old undo-toast
  reject: async (p, why) => { await p.tap("[data-act=not-right]"); await p.say(why, { in: "[data-act=reject]" }); },
  method: (p, label) => p.say(label, { in: "[data-act=method]" }),
  stockPrice: async (p, v) => { await p.type("[data-act=stock-price] input", v); await p.tap("[data-act=save-prices]"); },
  tab: (p, label) => p.say(label, { in: '.nx-seg[role=group][aria-label="Which list"]' }),   // kit Segmented (role=group)
  unapprove: (p) => p.tap("[data-act=unapprove]"),
  pause: (p, which) => p.tap(`[data-act=pause-${which}]`),
  preview: (p) => p.tap("[data-act=post-preview]"),
  refresh: (p) => p.tap("[data-act=refresh]"),
};

// Each job opens the old app on #new-arrivals and the new one from the Products tab.
const J = (name, steps, extra = {}) => ({ ...owner, ...extra, name,
  old: async (p) => { await p.evaluate(() => { window.location.hash = "#new-arrivals"; }); await p.wait(1500); await steps(p, O); await p.wait(1200); },
  new: async (p) => { await N.open(p); await steps(p, N); await p.wait(1200); },
});

export const jobs = [
  J("approve the first ready item", (p, A) => A.approve(p)),
  J("use the current photo for an item", (p, A) => A.useCurrent(p)),
  J("not right: reject with a reason", (p, A) => A.reject(p, "colour off")),
  J("skip an item", (p, A) => A.skip(p)),
  J("skip, then undo it (restore)", async (p, A) => { await A.skip(p); await A.undo(p); }),
  J("choose the next photo's engine and method", (p, A) => A.method(p, "Split (Gemini)")),
  J("save a stock price on a new item", (p, A) => A.stockPrice(p, "450")),
  J("un-approve an approved item, back to New", async (p, A) => { await A.tab(p, "Approved"); await A.unapprove(p); }),
  J("pause New Arrivals generation", (p, A) => A.pause(p, "generation")),
  // "Preview posts" is on the Approved tab only, in both apps.
  J("preview the posts (plan only, nothing posted)", async (p, A) => { await A.tab(p, "Approved"); await A.preview(p); }),
  J("open, switch tabs and refresh: reads only", async (p, A) => { await A.tab(p, "Approved"); await A.tab(p, "Done"); await A.refresh(p); }, { quiet: true }),
  // Self-check: approve in the old app, skip in the new one. This must be caught.
  { ...J("self-check: approve against skip", (p, A) => A.approve(p)), expect: "different",
    new: async (p) => { await N.open(p); await N.skip(p); await p.wait(1200); } },
];
