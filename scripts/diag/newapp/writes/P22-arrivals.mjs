// P22 New Arrivals, same writes (S145-REDESIGN): one job per key of products.arrivals (src/next/screens/P22-photos-arrivals.jsx,
// keyreview P22.tsv). Today: #new-arrivals (src/components/newArrivals/NewArrivalsScreen.jsx over NewArrivalsScreen.engine.jsx);
// the new screen draws the same engine. Every write either app makes goes through newArrivalsApi: the callables (each
// call, its data and its order, compared) and, for prices, saveProductPrices' database writes. WRITTEN, NOT YET RUN.
//
// MADE-UP DATA: store { "qa.more": "arrivals-cards" } (scripts/diag/signal-studio/more.js arrivalItems): five made-up
// tees, qa-arrival-1..5, on New (Clothing) and Approved, with photos to pick and love, one with no stock price, and
// answers in the real callables' shapes. "newArrivals.group": "clothing" opens both apps on the Clothing group (the
// engine's remembered group), where the tees are.
//
// arrivals.open: opening asks newArrivalsList, which on the REAL server may repair index entries
// (functions/newArrivals/newArrivals.js indexRepair). Here the server is a fake: what is compared is the CALL (name, data,
// how many, in what order). Same call, same data = the same server work; the repair itself is not run in a browser job.
//
// NEVER PRESSED, in either app: Generate / Regenerate (newArrivalsStudio, paid; a fetch the test browser aborts anyway),
// "Post all approved" (dryRun false; the fake refuses it, and the test browser accepts every confirm, so the question is
// no guard), Find box / Upload box. "Preview posts" is pressed: it only asks for the plan (dryRun true).
const ARRIVALS = { "qa.more": "arrivals-cards", "newArrivals.group": "clothing" };
const owner = { as: "super", size: "iphone", wait: 2500, store: ARRIVALS };
const card = (n) => `[data-pid=qa-arrival-${n}]`;

// ── the same steps, in each app's own words ──
// Today's card (NewArrivalsScreen.jsx). p.say looks inside its scope; today's tabs are bare [role=tab] buttons ("Approved 2").
export const O = {
  open: async (p) => { await p.evaluate(() => { window.location.hash = "#new-arrivals"; }); await p.wait(1500); await p.sees("Made Up Arrival Tee 1"); },
  tab: (p, label) => p.say(label, { in: "[role=tablist]" }),
  refresh: (p) => p.tap("[data-testid=refresh]"),
  approve: (p, n) => p.say("Approve", { in: `${card(n)} [data-testid=actions]` }),
  useCurrent: (p, n) => p.tap(`${card(n)} [data-testid=use-current]`),
  skip: (p, n) => p.say("Skip", { in: `${card(n)} [data-testid=actions]` }),
  undo: (p) => p.say("Undo", { in: "[data-testid=undo-toast]" }),
  undoOne: (p) => p.tap("[data-testid=stable-row-undo]"),
  pick: (p, n) => p.say("Use this one", { in: `${card(n)} [data-testid=earlier-generations]` }),
  loveMain: (p, n) => p.tap(`${card(n)} [data-testid=main-meta] [data-testid=love]`),
  loveEarlier: (p, n) => p.tap(`${card(n)} [data-testid=earlier-generations] [data-testid=love]`),
  method: (p, n, label) => p.say(label, { in: `${card(n)} [data-testid=method]` }),
  reject: async (p, n, why) => { await p.tap(`${card(n)} [data-testid=feedback-toggle]`); await p.say(why, { in: `${card(n)} [data-testid=reject-chips]` }); },
  stockPrice: async (p, n, v) => { await p.type(`${card(n)} input[aria-label="Stock price (R)"]`, v); await p.say("Save", { in: `${card(n)} [data-testid=price-fields]` }); },
  unapprove: (p, n) => p.tap(`${card(n)} [data-testid=unapprove]`),
  pause: (p, which) => p.tap(`[data-testid=pause-${which}] [role=switch]`),
  preview: (p) => p.tap("[data-testid=post-preview]"),
};
// The new screen (P22-photos-arrivals.jsx): its data-act values; the tabs are the kit Segmented (role=group "Which list").
export const N = {
  open: async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.arrivals']"); await p.sees("Made Up Arrival Tee 1"); },
  tab: (p, label) => p.say(label, { in: '.nx-seg[role=group][aria-label="Which list"]' }),
  refresh: (p) => p.tap("[data-act=refresh]"),
  approve: (p, n) => p.tap(`${card(n)} [data-act=approve]`),
  useCurrent: (p, n) => p.tap(`${card(n)} [data-act=use-current]`),
  skip: (p, n) => p.tap(`${card(n)} [data-act=skip]`),
  undo: (p) => p.say("Undo", { in: ".nx-toast" }),
  undoOne: (p) => p.tap("[data-act=undo-one]"),
  pick: (p, n) => p.tap(`${card(n)} [data-act=use-this-one]`),
  // The main photo's ❤ is on its row in the first group; the earlier photos' ❤ come after it, under "Earlier Photos".
  loveMain: (p, n) => p.tap(`${card(n)} [data-act=love]`, 0),
  loveEarlier: (p, n) => p.tap(`${card(n)} [data-act=love]`, 1),
  method: (p, n, label) => p.say(label, { in: `${card(n)} [data-act=method]` }),
  reject: async (p, n, why) => { await p.tap(`${card(n)} [data-act=not-right]`); await p.say(why, { in: `${card(n)} [data-act=reject]` }); },
  stockPrice: async (p, n, v) => { await p.type(`${card(n)} input[data-testid=stock-price]`, v); await p.tap(`${card(n)} [data-act=save-prices]`); },
  unapprove: (p, n) => p.tap(`${card(n)} [data-act=unapprove]`),
  pause: (p, which) => p.tap(`[data-act=pause-${which}]`),
  preview: (p) => p.tap("[data-act=post-preview]"),
};

/** One job: the same steps in both apps, each opened its own way (today's by its address, the new one from Products). */
export const J = (name, steps, extra = {}) => ({ ...owner, ...extra, name,
  old: async (p) => { await O.open(p); await steps(p, O); await p.wait(1200); },
  new: async (p) => { await N.open(p); await steps(p, N); await p.wait(1200); },
});

export const jobs = [
  // arrivals.open
  J("arrivals.open: open New Arrivals and wait (the list call)", async (p) => { await p.wait(3000); }),
  J("arrivals.open: open, Approved, Done, back to New, Refresh (each list call)", async (p, A) => { await A.tab(p, "Approved"); await A.tab(p, "Done"); await A.tab(p, "New"); await A.refresh(p); }),
  // arrivals.pick
  J("arrivals.pick: use the earlier photo of tee 1", (p, A) => A.pick(p, 1)),
  // arrivals.love
  J("arrivals.love: love the photo shown on tee 1", (p, A) => A.loveMain(p, 1)),
  J("arrivals.love: love tee 1's earlier photo", (p, A) => A.loveEarlier(p, 1)),
  // arrivals.method
  J("arrivals.method: Split (Gemini) for tee 1's next photo", (p, A) => A.method(p, 1, "Split (Gemini)")),
  J("arrivals.method: Full OpenAI for tee 2's next photo (the item with no photo)", (p, A) => A.method(p, 2, "Full OpenAI")),
  // arrivals.reject
  J("arrivals.reject: not right, colour off, on tee 1", (p, A) => A.reject(p, 1, "colour off")),
  // arrivals.skip
  J("arrivals.skip: skip tee 3", (p, A) => A.skip(p, 3)),
  // arrivals.undo
  J("arrivals.undo: skip tee 3, then Undo on the bar", async (p, A) => { await A.skip(p, 3); await A.undo(p); }),
  J("arrivals.undo: skip tee 3, then the card's own Undo", async (p, A) => { await A.skip(p, 3); await A.undoOne(p); }),
  // arrivals.approve
  J("arrivals.approve: approve tee 1 (its shown photo, qa-gen-1b)", (p, A) => A.approve(p, 1)),
  J("arrivals.approve: use the earlier photo, then approve (qa-gen-1a)", async (p, A) => { await A.pick(p, 1); await A.approve(p, 1); }),
  // arrivals.usecurrent
  J("arrivals.usecurrent: approve tee 3 with its current photo", (p, A) => A.useCurrent(p, 3)),
  // arrivals.unapprove
  J("arrivals.unapprove: tee 4 from Approved back to New", async (p, A) => { await A.tab(p, "Approved"); await A.unapprove(p, 4); }),
  // arrivals.preview: on the Approved tab only, in both apps. Plan only, nothing posted.
  J("arrivals.preview: preview the posts (dryRun, nothing sent)", async (p, A) => { await A.tab(p, "Approved"); await A.preview(p); }),
  // arrivals.pause (owner only: the made-up list says canPause)
  J("arrivals.pause: pause New Arrivals generation", (p, A) => A.pause(p, "generation")),
  J("arrivals.pause: pause WhatsApp posting, then switch it on again", async (p, A) => { await A.pause(p, "posting"); await A.pause(p, "posting"); }),
  // arrivals.prices: saveProductPrices on the FAKE database (every firebase entry point is a fake in this build, and the
  // test browser aborts every request off its own server, so no website price can be reached). Tee 2 has no stock
  // price, so its field starts empty; 150 is below its retail (299), so no "retail below stock" question.
  J("arrivals.prices: a stock price of 150 on tee 2", (p, A) => A.stockPrice(p, 2, "150")),
];
