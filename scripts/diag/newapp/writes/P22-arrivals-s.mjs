// P22-arrivals-s: planted differences the runner MUST catch (expect: "different"), on the same made-up New Arrivals as
// P22-arrivals.mjs (more.js "arrivals-cards"). Each one does a real, allowed step in both apps, but not the same one: if
// any of these comes out SAME, the New Arrivals jobs prove nothing. Nothing here generates, posts or pays. WRITTEN, NOT RUN.
import { O, N } from "./P22-arrivals.mjs";
const owner = { as: "super", size: "iphone", wait: 2500, store: { "qa.more": "arrivals-cards", "newArrivals.group": "clothing" } };
const S = (name, old, now) => ({ ...owner, name: `self-check: ${name}`, expect: "different",
  old: async (p) => { await O.open(p); await old(p, O); await p.wait(1200); },
  new: async (p) => { await N.open(p); await now(p, N); await p.wait(1200); } });

export const jobs = [
  // Another callable altogether: newArrivalsApprove against newArrivalsSkip.
  S("approve against skip", (p, A) => A.approve(p, 1), (p, A) => A.skip(p, 1)),
  // The same callable, another value only: newArrivalsLove on qa-gen-1b against qa-gen-1a.
  S("love the shown photo against the earlier one (genId only)", (p, A) => A.loveMain(p, 1), (p, A) => A.loveEarlier(p, 1)),
  // The same price save, another number: products/qa-arrival-2 stockPrice 150 against 160.
  S("stock price 150 against 160", (p, A) => A.stockPrice(p, 2, "150"), (p, A) => A.stockPrice(p, 2, "160")),
  // arrivals.open: one list call more in the new app (the Approved tab read).
  S("open against open and the Approved tab", async (p) => { await p.wait(3000); }, async (p, A) => { await A.tab(p, "Approved"); await p.wait(3000); }),
  // A lost write: the Undo's newArrivalsRestore is made in the old app only.
  S("skip and Undo against skip alone", async (p, A) => { await A.skip(p, 3); await A.undo(p); }, (p, A) => A.skip(p, 3)),
];
