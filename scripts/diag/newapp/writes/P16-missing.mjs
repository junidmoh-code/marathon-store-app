// P16-missing: Missing Products and Send to Shops. One job per action, the same taps in each app's own words.
// Both apps open on the job itself: role "missing_products" is today's Missing Products screen, and the new app opens
// stock.missing for it (links.js screenForRole).
// The first LIVE card of the list is the one acted on in both apps: the list is built by the same lifted code, in the
// same frozen order, so card 0 is the same product in both.
//
// Old screens read for the steps: MissingProductsScreen.jsx (header: exit, HoldSpot, History, Refresh; kind and division
// buttons; the toast's Undo), MissingRow.jsx (dest chips, Solve, Hide, the two-tap division mark, the card's Undo),
// HiddenProducts.jsx (reached ONLY by press-and-hold on the unlabelled HoldSpot, 600 ms; Unhide, reason filter, sort),
// NotListed.jsx (the "Not listed: n" line, Unhide / Unmark / Engine Policy per row), AutoSolveHistory.jsx (Undo of an
// auto-solve, "Show older"). MissingFootwear.jsx and NetworkTransfer.jsx are no longer opened by the app (nothing
// imports them but the engine's shared helpers), so they have no job of their own: today's Send to Shops IS the card.
//
// Made-up data. The seed holds one hidden product (settings/missingProductsHidden, P(44)) and no solve history. The
// history jobs put rows into the fake database with window.__qa.set BEFORE the job's taps; that is not a write by
// either app (it is not logged) and it is the same in both runs.
const job = { as: "super", role: "missing_products", size: "iphone", store: { "qa.more": "missing-policy" } };
const AGAIN = { "qa.more": "missing-policy,missing-restock" };
const LIVE = "[data-slot-state=live]";

// Both apps: press and hold the unlabelled HoldSpot (HiddenProducts.jsx, 600 ms). Old: between the title and History;
// new: the empty strip above the large title ([data-hold], the same HoldSpot).
const hold = (sel) => async (p) => {
  await p.waitForSelector(sel, { visible: true });
  const r = await p.$eval(sel, (e) => { const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  await p.mouse.move(r.x, r.y); await p.mouse.down(); await p.wait(900); await p.mouse.up(); await p.wait(400);
};

// Solve history rows (solvedLog.js normalizeSolvedEntry): 26 auto-solves, one more than a page (SOLVED_PAGE 25), so
// "Show older" is offered; the newest carries the Undo the job taps. Its Undo writes the pattern block and the undone
// mark (AutoSolveHistory.engine.jsx undoAutoSolveRow); requestIds stay empty, so no request is touched.
const seedHistory = (p) => p.evaluate(() => {
  const prods = window.__qa.get("products") || {};
  const pid = Object.keys(prods)[0] || "p1";
  const rows = {};
  for (let i = 0; i < 26; i++) {
    const at = Date.parse("2026-12-22T08:00:00Z") + i * 60000;
    rows[`k${String(at).padStart(14, "0")}qa${String(i).padStart(4, "0")}`] = {
      kind: "autosolve", pid, name: prods[pid]?.name || "Made-up shoe", at, byName: "Auto-solve", reason: "made-up", msg: `Auto-solved ${i + 1}`,
      requestIds: [], seedPaths: [], blockPath: `settings/autosolve/blocked/sneakers/${pid}`,
    };
  }
  window.__qa.set("settings/missingProductsSolved", rows);
});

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
  search: (p, t) => p.type("[data-search-input]", t),
  hidden: hold("[data-title] + div"),
  unhide: (p) => p.say("Unhide"),
  sortHidden: (p) => p.say("Newest first"),
  nlUnhide: (p) => p.tap("[data-action=not-listed-unhide]"),
  nlUnmark: (p) => p.tap("[data-action=not-listed-unmark]"),
  histUndo: (p) => p.tap("[data-undo]"),
  older: (p) => p.say("Show older"),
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
  search: (p, t) => p.type(".nx-search input", t),
  hidden: hold("[data-hold] > div"),
  unhide: (p) => p.tap("[data-act=unhide]"),
  sortHidden: (p) => p.tap("[data-act=sort]"),
  nlUnhide: (p) => p.tap("[data-act=not-listed-unhide]"),
  nlUnmark: (p) => p.tap("[data-act=not-listed-unmark]"),
  histUndo: (p) => p.tap("[data-undo]"),
  older: (p) => p.tap("[data-act=older]"),
};
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });

export const jobs = [
  // ── Solve: the claim (settings/missingSolveClaims/<pid>) is taken, the live reads made, the hook writes, the claim given back.
  { ...job, name: "solve a sneaker to its first hub", ...both(async (p, A) => { await A.pick(p); await A.solve(p); await p.wait(1200); }) },
  { ...job, name: "solve a sneaker to two hubs", ...both(async (p, A) => { await A.pick(p, 0); await A.pick(p, 1); await A.solve(p); await p.wait(1200); }) },
  { ...job, name: "solve a sneaker, then Undo from the message", ...both(async (p, A) => { await A.pick(p); await A.solve(p); await p.wait(800); await A.undoToast(p); await p.wait(1200); }) },
  { ...job, name: "solve a sneaker, then Undo on the card", ...both(async (p, A) => { await A.pick(p); await A.solve(p); await p.wait(800); await A.undoCard(p); await p.wait(1200); }) },
  { ...job, name: "solve a clothing card to its first shop", ...both(async (p, A) => { await A.clothing(p); await A.pick(p); await A.solve(p); await p.wait(1200); }) },
  { ...job, name: "solve a found card (search first)", ...both(async (p, A) => { await A.search(p, "a"); await A.pick(p); await A.solve(p); await p.wait(1200); }) },
  // ── Send to Shops: the same Solve, from the card's own page (one more tap to open it, and the choice is a row there).
  { ...job, name: "solve a sneaker from Send to Shops",
    old: async (p) => { await O.pick(p); await O.solve(p); await p.wait(1200); },
    new: async (p) => { await p.tap(`${LIVE}.nx-item .nx-item__tap`); await p.tap(".nx-group [data-dest]"); await p.tap(".nx-foot [data-act=solve]"); await p.wait(1200); } },
  { ...job, name: "solve from Send to Shops, then Undo there",
    old: async (p) => { await O.pick(p); await O.solve(p); await p.wait(800); await O.undoCard(p); await p.wait(1200); },
    new: async (p) => { await p.tap(`${LIVE}.nx-item .nx-item__tap`); await p.tap(".nx-group [data-dest]"); await p.tap(".nx-foot [data-act=solve]"); await p.wait(800); await p.tap(".nx-foot [data-act=card-undo]"); await p.wait(1200); } },
  // ── The division mark: two taps on the same button (the first only arms it).
  { ...job, name: "mark a clothing product for the other division", ...both(async (p, A) => { await A.clothing(p); await A.division(p); await A.division(p); await p.wait(1200); }) },
  { ...job, name: "mark for the other division, then Undo", ...both(async (p, A) => { await A.clothing(p); await A.division(p); await A.division(p); await p.wait(800); await A.undoToast(p); await p.wait(1200); }) },
  { ...job, name: "mark from Send to Shops",
    old: async (p) => { await O.clothing(p); await O.division(p); await O.division(p); await p.wait(1200); },
    new: async (p) => { await N.clothing(p); await p.tap(`${LIVE}.nx-item .nx-item__tap`); await p.tap("[data-act=division]"); await p.tap("[data-act=division]"); await p.wait(1200); } },
  // ── Hide exists only on a card received again (a restock); if the made-up data has none, the job stops and says so.
  { ...job, store: AGAIN, name: "hide a restock until it is received again", ...both(async (p, A) => { await A.hide(p); await p.wait(1200); }) },
  { ...job, store: AGAIN, name: "hide a restock, then Undo", ...both(async (p, A) => { await A.hide(p); await p.wait(800); await A.undoToast(p); await p.wait(1200); }) },
  // ── Hidden: open it (old: press and hold), Unhide the one seeded entry; filter and sort only read.
  { ...job, name: "open Hidden", quiet: true, ...both(async (p, A) => { await A.hidden(p); await p.wait(1200); }) },
  { ...job, name: "unhide from Hidden", ...both(async (p, A) => { await A.hidden(p); await A.unhide(p); await p.wait(1200); }) },
  { ...job, name: "sort Hidden oldest first", quiet: true, ...both(async (p, A) => { await A.hidden(p); await A.sortHidden(p); await p.wait(800); }) },
  { ...job, as: "warehouse", name: "a warehouse account unhides", ...both(async (p, A) => { await A.hidden(p); await A.unhide(p); await p.wait(1200); }) },
  // ── Not Listed: Unhide (reason "hidden") and Unmark (reason marked*, made by marking first). Engine Policy only opens a screen.
  { ...job, name: "open Not Listed", quiet: true, ...both(async (p, A) => { await A.notListed(p); await p.wait(1500); }) },
  { ...job, name: "unhide from Not Listed", ...both(async (p, A) => { await A.notListed(p); await A.nlUnhide(p); await p.wait(1200); }) },
  { ...job, name: "mark for the other division, then Unmark from Not Listed", ...both(async (p, A) => { await A.clothing(p); await A.division(p); await A.division(p); await p.wait(800); await A.notListed(p); await A.nlUnmark(p); await p.wait(1200); }) },
  // ── History (AutoSolveHistory): reads, Show older, and the Undo of an auto-solve (rows seeded first, see seedHistory).
  { ...job, name: "open History", quiet: true, ...both(async (p, A) => { await A.history(p); await p.wait(1500); }) },
  { ...job, name: "open History with auto-solves, Show older", quiet: true, ...both(async (p, A) => { await seedHistory(p); await A.history(p); await A.older(p); await p.wait(1500); }) },
  { ...job, name: "undo an auto-solve from History", ...both(async (p, A) => { await seedHistory(p); await A.history(p); await A.histUndo(p); await p.wait(1500); }) },
  { ...job, name: "solve a sneaker, then open History", ...both(async (p, A) => { await A.pick(p); await A.solve(p); await p.wait(1000); await A.history(p); await p.wait(1500); }) },
  // ── Only reads: the same listeners, nothing more.
  { ...job, name: "open the list", quiet: true, ...both(async (p) => { await p.wait(1500); }) },
  { ...job, name: "refresh the list", quiet: true, ...both(async (p, A) => { await A.refresh(p); await p.wait(800); }) },
  { ...job, name: "search the list", quiet: true, ...both(async (p, A) => { await A.search(p, "air"); await p.wait(800); }) },
  { ...job, name: "switch to Clothing", quiet: true, ...both(async (p, A) => { await A.clothing(p); await p.wait(1000); }) },
  // ── The same people as today.
  { ...job, as: "warehouse", name: "a warehouse account solves a sneaker", ...both(async (p, A) => { await A.pick(p); await A.solve(p); await p.wait(1200); }) },
  { ...job, as: "warehouse", name: "a warehouse account opens the list", quiet: true, ...both(async (p) => { await p.wait(1500); }) },
  // ── Self-check: the new app sends the SECOND card where the old one sends the first. It must be caught.
  { ...job, name: "self-check: a different card is caught", expect: "different",
    old: async (p) => { await O.pick(p, 0); await O.solve(p, 0); await p.wait(1200); },
    new: async (p) => { await p.tap(`${LIVE} ~ ${LIVE} [data-dest]`); await p.tap(`${LIVE} ~ ${LIVE} [data-act=solve]`); await p.wait(1200); } },
];
