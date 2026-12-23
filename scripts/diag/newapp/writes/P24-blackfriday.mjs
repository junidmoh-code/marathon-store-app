// P24-blackfriday same writes (S145-REDESIGN): Junid's Black Friday card and BF Candidates, done in today's cards and in
// the new Products screens, on the made-up data only (scripts/diag/signal-studio/seed.js: bfCampaignList, bfSaleList).
// Every new write button is off with "Not tested yet" until its job here has passed and been reviewed; the made-up-data
// build (scripts/diag/newapp/vite.qa.mjs, __MADE_UP_DATA__, src/next/writes.js) switches them on, so these jobs can press them.
// NEVER PRESSED, not even here, and switched off in the new screens even in the made-up-data build (KEEP_OFF in
// src/next/screens/P24-blackfriday-parts.jsx): Generate / Regenerate / Retry (paid photos), Find online (paid search),
// Repost, Done approving and the posting schedule (they post to WhatsApp), Put on sale / Edit price (queues the WhatsApp
// post), Replace photo (the phone's photo picker).
const owner = { as: "super", size: "iphone" };
// Agreed with S145T and the lead: the new list measures its rows anew and keeps no heights. Only that one difference.
const BFX = { why: "the new list measures its rows anew and keeps no heights", differences: /^DEVICE +bf\.card\.ui › heights: old "<some>" +new "<none>"$/ };
const open = async (p, key) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
// The Black Friday card: the To review tab (seed: 7 to review, the first 5 with 30+ on hand; 3 approved).
const oldBf = async (p, tab = "review") => { await p.say("Black Friday"); await p.tap(`[data-testid=tab-${tab}]`); await p.wait(600); };
const SEG = { newArrivals: 0, review: 1, approved: 2, posted: 3 };
const newBf = async (p, tab = "review") => { await open(p, "products.bf"); await p.tap(".nx-seg__b", SEG[tab]); await p.wait(600); };
// A row's own button, in either app (both carry the old card's test ids).
const rowBtn = (what) => `[data-testid^=strip-] [data-testid^=${what}-]`;
const oldCand = async (p) => { await p.say("BF Candidates"); await p.wait(2000); };   // past the engine's 1.2 s look-ahead of the other tabs
const newCand = async (p) => { await open(p, "products.bf.candidates"); await p.wait(2000); };

export const jobs = [
  // ── Opening alone (keys bf.open, bfc.open): both cards save things just by opening (the saved selection, Find-box
  // work, landed photos, the photo queue's clean-up). Open, look, leave: the same writes in both apps.
  { ...owner, expected: BFX, name: "black friday: open the card and wait (bf.open)",
    old: async (p) => { await p.say("Black Friday"); await p.wait(3000); },
    new: async (p) => { await open(p, "products.bf"); await p.wait(3000); } },
  { ...owner, name: "bf candidates: open the card and wait (bfc.open)",
    old: async (p) => { await p.say("BF Candidates"); await p.wait(3000); },
    new: async (p) => { await open(p, "products.bf.candidates"); await p.wait(3000); } },
  { ...owner, expected: BFX, name: "black friday: Select, tick one, Done (bf.select: the selection is saved)",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=row-]", 0); await p.wait(6000); await p.tap("[data-testid=select-toggle]"); await p.wait(1200); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=sel-]", 0); await p.wait(6000); await p.tap("[data-testid=select-toggle]"); await p.wait(1200); } },

  // ── Black Friday ──
  { ...owner, expected: BFX, name: "black friday: approve the first product to review",
    old: async (p) => { await oldBf(p); await p.tap(rowBtn("approve"), 0); await p.wait(1200); },
    new: async (p) => { await newBf(p); await p.tap(rowBtn("approve"), 0); await p.wait(1200); } },
  { ...owner, expected: BFX, name: "black friday: reject the first product to review",
    old: async (p) => { await oldBf(p); await p.tap(rowBtn("reject"), 0); await p.wait(1200); },
    new: async (p) => { await newBf(p); await p.tap(rowBtn("reject"), 0); await p.wait(1200); } },
  { ...owner, expected: BFX, name: "black friday: use the current photo on the first product",
    old: async (p) => { await oldBf(p); await p.tap(rowBtn("use-current"), 0); await p.wait(1200); },
    new: async (p) => { await newBf(p); await p.tap(rowBtn("use-current"), 0); await p.wait(1200); } },
  { ...owner, expected: BFX, name: "black friday: approve, then Undo on the message",
    old: async (p) => { await oldBf(p); await p.tap(rowBtn("approve"), 0); await p.wait(1200); await p.tap("[data-testid=toast-undo]"); await p.wait(1200); },
    new: async (p) => { await newBf(p); await p.tap(rowBtn("approve"), 0); await p.wait(1200); await p.tap("[data-testid=toast-undo]"); await p.wait(1200); } },
  { ...owner, expected: BFX, name: "black friday: Approve all 30+",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=approve-big]"); await p.wait(1500); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=approve-big]"); await p.wait(1500); } },
  { ...owner, expected: BFX, name: "black friday: tick two, Approve",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=row-]", 0); await p.tap("[data-testid^=row-]", 1); await p.tap("[data-testid=bulk-approve]"); await p.wait(1500); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=sel-]", 0); await p.tap("[data-testid^=sel-]", 1); await p.tap("[data-testid=bulk-approve]"); await p.wait(1500); } },
  { ...owner, expected: BFX, name: "black friday: tick two, Reject",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=row-]", 0); await p.tap("[data-testid^=row-]", 1); await p.tap("[data-testid=bulk-reject]"); await p.wait(1500); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=sel-]", 0); await p.tap("[data-testid^=sel-]", 1); await p.tap("[data-testid=bulk-reject]"); await p.wait(1500); } },
  { ...owner, expected: BFX, name: "black friday: Approved, Remove the first (back to review)",
    old: async (p) => { await oldBf(p, "approved"); await p.tap(rowBtn("remove"), 0); await p.wait(1200); },
    new: async (p) => { await newBf(p, "approved"); await p.tap(rowBtn("remove"), 0); await p.wait(1200); } },
  { ...owner, expected: BFX, name: "black friday: Approved, tick one, Remove",
    old: async (p) => { await oldBf(p, "approved"); await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=row-]", 0); await p.tap("[data-testid=bulk-remove]"); await p.wait(1500); },
    new: async (p) => { await newBf(p, "approved"); await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=sel-]", 0); await p.tap("[data-testid=bulk-remove]"); await p.wait(1500); } },
  // Self-check: approve in the old card, reject in the new one. This must be caught.
  { ...owner, name: "self-check: approve against reject", expect: "different",
    old: async (p) => { await oldBf(p); await p.tap(rowBtn("approve"), 0); await p.wait(1200); },
    new: async (p) => { await newBf(p); await p.tap(rowBtn("reject"), 0); await p.wait(1200); } },

  // ── BF Candidates ── (seed: 12 clothing rows, the first 3 on sale; Removed (1))
  { ...owner, name: "bf candidates: Not for sale on the first row",
    old: async (p) => { await oldCand(p); await p.say("Not for sale", { n: 0 }); await p.wait(1200); },
    new: async (p) => { await newCand(p); await p.tap("[data-act=notForSale]", 0); await p.wait(1200); } },
  { ...owner, name: "bf candidates: Not for sale, then Undo on the row",
    old: async (p) => { await oldCand(p); await p.say("Not for sale", { n: 0 }); await p.wait(1200); await p.say("Undo"); await p.wait(1200); },
    new: async (p) => { await newCand(p); await p.tap("[data-act=notForSale]", 0); await p.wait(1200); await p.tap("[data-act=undoRemove]"); await p.wait(1200); } },
  { ...owner, name: "bf candidates: Remove from sale on the first row on sale",
    old: async (p) => { await oldCand(p); await p.say("Remove from sale", { n: 0 }); await p.wait(1200); },
    new: async (p) => { await newCand(p); await p.tap("[data-act=endSale]", 0); await p.wait(1200); } },
  { ...owner, name: "bf candidates: Removed, Undo the first",
    old: async (p) => { await oldCand(p); await p.say("Removed ("); await p.wait(1000); await p.say("Undo", { in: "[role=dialog]" }); await p.wait(1200); },
    new: async (p) => { await newCand(p); await p.tap("[data-testid=cand-removed]"); await p.wait(1000); await p.tap("[role=dialog] [data-act=undoRemove]"); await p.wait(1200); } },
  { ...owner, name: "bf candidates: Extend one sale to the default day",
    old: async (p) => { await oldCand(p); await p.say("Extend", { n: 1 }); await p.wait(600); await p.say("Extend", { in: "[role=dialog]" }); await p.wait(1200); },
    new: async (p) => { await newCand(p); await p.tap("[role=list] [data-act=extend]", 0); await p.wait(600); await p.say("Extend", { in: "[role=dialog]" }); await p.wait(1200); } },
];
