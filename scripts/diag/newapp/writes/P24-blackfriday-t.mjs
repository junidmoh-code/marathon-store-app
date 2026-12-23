// P24-blackfriday, the rest (S145T-TEST): only what the package's own file (P24-blackfriday.mjs) leaves out: the opened
// photo, the quick actions, the row's own Undo, Clear, Refresh, Show under 13, and the other ways to Extend and remove a
// candidate. The buttons the new screens keep off even on made-up data (KEEP_OFF in P24-blackfriday-parts.jsx: Generate,
// Find online, Repost, Done approving, the schedule, a sale price, Replace photo) have no job: they cannot be pressed.
const owner = { as: "super", size: "iphone" };
const open = async (p, key) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
const SEG = { newArrivals: 0, review: 1, approved: 2, posted: 3 };
const bf = {
  old: async (p, tab = "review") => { await p.say("Black Friday"); await p.tap(`[data-testid=tab-${tab}]`); await p.wait(600); },
  new: async (p, tab = "review") => { await open(p, "products.bf"); await p.tap(".nx-seg__b", SEG[tab]); await p.wait(600); },
};
// 1.2 seconds after a list opens, both apps look ahead at the other two lists. Both wait past that, or a choice made
// faster in one app changes which lists it asks for, and in which order (S145E: P24-blackfriday-calls.test.jsx).
const cand = {
  old: async (p) => { await p.say("BF Candidates"); await p.wait(2000); },
  new: async (p) => { await open(p, "products.bf.candidates"); await p.wait(2000); },
};
const HEIGHTS = { why: "today's card keeps its measured row heights as a first guess for the next time (EST_ROW and a new measurement stand in when there are none); the new list measures anew and keeps none",
  differences: /^DEVICE +bf\.card\.ui › heights: old "<some>" +new "<none>"$/ };
const id = (x) => `[data-testid=${x}]`;
/** Both screens carry the old card's test ids: the same steps after the screen is open. */
const both = (name, steps, tab) => ({ ...owner, name, old: async (p) => { await bf.old(p, tab); await steps(p, "old"); }, new: async (p) => { await bf.new(p, tab); await steps(p, "new"); } });
/** A finger that stays down on a row's price line (never on a button) until the quick actions open. */
const hold = async (p) => {
  const h = await p.$("[data-testid^=total-]"); if (!h) throw new Error("no row to hold");
  await h.evaluate((e) => e.scrollIntoView({ block: "center" })); await p.wait(400);
  const b = await h.boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down(); await p.wait(800); await p.mouse.up(); await p.wait(600);
};
const pickRow = { old: "[data-testid^=row-]", new: "[data-testid^=sel-]" };
const tick = { old: "input[aria-label^='Select ']", new: "[role=checkbox][aria-label^='Select ']" };
const select = { old: (p) => p.say("Select"), new: (p) => p.tap(id("cand-select")) };
const later = async (p) => { await p.wait(600); await p.say("Extend", { in: "[role=dialog]" }); await p.wait(1200); };

const all = [
  // ── Black Friday ──
  both("black friday: open the first photo, Approve there", async (p) => { await p.tap("[data-testid^=thumb-]", 0); await p.wait(700); await p.tap(id("viewer-approve")); await p.wait(1500); }),
  both("black friday: open the first photo, next product, Approve there", async (p) => { await p.tap("[data-testid^=thumb-]", 0); await p.wait(700); await p.tap(id("viewer-next-product")); await p.wait(1200); await p.tap(id("viewer-approve")); await p.wait(1500); }),
  { ...owner, name: "black friday: open the first photo and zoom it: nothing is saved",
    old: async (p) => { await bf.old(p); await p.tap("[data-testid^=thumb-]", 0); await p.wait(700); await p.tap(id("viewer-strip")); await p.tap(id("zoom-close")); },
    new: async (p) => { await bf.new(p); await p.tap("[data-testid^=thumb-]", 0); await p.wait(700); await p.tap("[aria-label=Zoom]"); await p.wait(600); if (!(await p.$(id("zoom-box")))) throw new Error("the photo did not open large"); } },
  { ...owner, name: "black friday: hold a row, Approve in the quick actions",
    old: async (p) => { await bf.old(p); await hold(p); await p.tap(id("quick-approve")); await p.wait(1500); },
    new: async (p) => { await bf.new(p); await hold(p); await p.say("Approve", { in: "[role=dialog]" }); await p.wait(1500); } },
  both("black friday: reject the first, then Undo on its row", async (p) => { await p.tap("[data-testid^=strip-] [data-testid^=reject-]", 0); await p.wait(1200); await p.tap("[data-testid^=settled-undo-]"); await p.wait(1200); }),
  both("black friday: tick two, Clear, Done: only the ticks are kept", async (p, side) => { await p.tap(id("select-toggle")); await p.tap(pickRow[side], 0); await p.tap(pickRow[side], 1); await p.tap(id("bulk-clear")); await p.tap(id("select-toggle")); await p.wait(1500); }),
  { ...owner, name: "black friday: Show under 13 asks for the other list",
    old: async (p) => { await bf.old(p); await p.tap(id("show-under")); await p.wait(900); },
    new: async (p) => { await bf.new(p); await p.tap("[role=switch][aria-label^='Show under 13']"); await p.wait(900); } },
  both("black friday: Refresh asks again", async (p) => { await p.tap(id("refresh")); await p.wait(1200); }),
  both("black friday: the Posted list opens", async (p) => { await p.sees("Already posted to the groups"); }, "posted"),
  both("black friday: Scheduling opens and closes: nothing is posted", async (p) => { await p.tap(id("scheduling-open")); await p.wait(700); await p.tap(id("scheduling-close")); await p.wait(500); }, "approved"),

  // ── BF Candidates ──
  { ...owner, name: "bf candidates: tick two, Not for sale",
    old: async (p) => { await cand.old(p); await select.old(p); await p.tap(tick.old, 3); await p.tap(tick.old, 4); await p.say("Not for sale"); await p.wait(1200); },
    new: async (p) => { await cand.new(p); await select.new(p); await p.tap(tick.new, 3); await p.tap(tick.new, 4); await p.tap("[data-testid=cand-select-bar] [data-act=notForSale]"); await p.wait(1200); } },
  { ...owner, name: "bf candidates: tick one on sale and one not, Extend",
    old: async (p) => { await cand.old(p); await select.old(p); await p.tap(tick.old, 0); await p.tap(tick.old, 3); await p.say("Extend", { n: 1 }); await later(p); },
    new: async (p) => { await cand.new(p); await select.new(p); await p.tap(tick.new, 0); await p.tap(tick.new, 3); await p.tap("[data-testid=cand-select-bar] [data-act=extend]"); await later(p); } },
  { ...owner, name: "bf candidates: Extend every sale",
    old: async (p) => { await cand.old(p); await p.say("Extend", { n: 0 }); await later(p); },
    new: async (p) => { await cand.new(p); await p.tap("[data-act=extend]", 0); await later(p); } },
  { ...owner, name: "bf candidates: in store since May asks for that list",
    old: async (p) => { await cand.old(p); await (await p.$("select[aria-label='In store since']")).select("may"); await p.wait(2500); },
    new: async (p) => { await cand.new(p); await p.say("In store since"); await p.say("May", { in: ".nx-choice" }); await p.wait(2500); } },
  { ...owner, name: "bf candidates: Refresh asks again",
    old: async (p) => { await cand.old(p); await p.say("Refresh"); await p.wait(1500); },
    new: async (p) => { await cand.new(p); await p.tap("[aria-label=Refresh]"); await p.wait(1500); } },
  { ...owner, name: "bf candidates: the On sale list, Remove from sale on its first row",
    old: async (p) => { await cand.old(p); await p.say("On sale ("); await p.wait(900); await p.say("Remove from sale", { n: 0 }); await p.wait(1200); },
    new: async (p) => { await cand.new(p); await p.tap(".nx-seg__b", 2); await p.wait(900); await p.tap("[data-act=endSale]", 0); await p.wait(1200); } },

  // Self-check: one row in the old card, two in the new one. This must be caught.
  { ...owner, name: "self-check: one ticked against two", expect: "different",
    old: async (p) => { await cand.old(p); await select.old(p); await p.tap(tick.old, 3); await p.say("Not for sale"); await p.wait(1200); },
    new: async (p) => { await cand.new(p); await select.new(p); await p.tap(tick.new, 3); await p.tap(tick.new, 4); await p.tap("[data-testid=cand-select-bar] [data-act=notForSale]"); await p.wait(1200); } },
];
export const jobs = all.map((j) => (j.name.startsWith("black friday:") ? { ...j, expected: HEIGHTS } : j));
