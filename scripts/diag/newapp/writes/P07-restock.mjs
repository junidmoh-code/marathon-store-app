// P07-restock: Restock (today's Source screen), src/next/packages/P07-restock.js.
// The new screen runs today's code: SourceView's head lifted, its rest and RefillQueue copied word for word. These
// jobs do the same refill job in both apps on the made-up shop and compare every database write, read and device
// write: the picking claim, the transfer movement and the request answer (Junid's three), and Out of Stock. Both
// apps open Source on the tab they remember; on a fresh device that is Hub 1 Refill in both. One key of the write
// switch per job shape (screens/P07-restock.jsx): fulfil-request, fulfil-partial, out-of-stock-request.
//
// NOT RUNNABLE today, so not here (and their keys stay out of PASSED for good):
// - Sale lines (keys available, complete-no-transfer, fulfil-sale, out-of-stock-sale): SALE_RAISED_REQUESTS is false
//   (src/config/saleRaisedRequests.js), so every sale row is "covered" (saleRowPolicyCap.js) and no sale line is drawn
//   in either app. "Available" as shopstaff could not run anyway: qa-shopstaff has no "source" permission.
// - Undo (keys undo, undo-completed): only a sale line has it, and Completed Today holds sale rows only.
// - Release now (key release-now): admin only, it asks through window.prompt, which this harness cannot answer.
// - A request row offers Central only as its source (P07-restock-queue.jsx, sources for a request), so there is no
//   "Fulfil from another place" job.
const src = { as: "warehouse", role: "source", size: "iphone" };
// Role "source" boots the new app straight onto Restock (App.jsx screenForRole), as the old one boots onto Source.
// Tapping the Stock tab there pops to Stock home and Restock opens a second time (an extra webShelfList read), so
// only go there when Restock is not already on screen (its List bar or a Fulfil line drawn, no Restock link).
const onRestock = (p) => p.evaluate(() => {
  const seen = (sel) => [...document.querySelectorAll(sel)].some((e) => e.getClientRects().length && !e.closest("[inert]"));
  return (seen("[aria-label=List]") || seen("[data-act=fulfil]")) && !seen("[data-to='stock.restock']");
});
const go = async (p) => { if (await onRestock(p)) return; await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.restock']"); };
const openSheet = async (p, n = 0) => { await go(p); await p.tap("[data-act=fulfil]", n); };

export const jobs = [
  { ...src, name: "open Restock: the same reads as today's Source", quiet: true,
    old: async (p) => { await p.say("Fulfil"); },
    new: async (p) => { await openSheet(p); } },

  { ...src, name: "Fulfil a request: claim, transfer movement, request answer",
    old: async (p) => { await p.say("Fulfil"); await p.say("Central"); await p.say("Transfer & Fulfil"); await p.wait(4000); },
    new: async (p) => { await openSheet(p); await p.tap("[data-act=from-central]"); await p.tap("[data-act=transfer]"); await p.wait(4000); } },

  { ...src, as: "super", name: "Fulfil a request as the owner (super)",
    old: async (p) => { await p.say("Fulfil"); await p.say("Central"); await p.say("Transfer & Fulfil"); await p.wait(4000); },
    new: async (p) => { await openSheet(p); await p.tap("[data-act=from-central]"); await p.tap("[data-act=transfer]"); await p.wait(4000); } },

  // A partial send: one less than asked, with the stepper. Needs a first line that asks for 2 or more (else the
  // stepper is not drawn in either app and the job stops in both: say so, do not count it).
  { ...src, name: "Fulfil part of a request (one less, with the stepper)",
    old: async (p) => { await p.say("Fulfil"); await p.say("Central"); await p.say("−"); await p.say("Transfer & Fulfil"); await p.wait(4000); },
    new: async (p) => { await openSheet(p); await p.tap("[data-act=from-central]"); await p.tap("[aria-label='Less quantity']"); await p.tap("[data-act=transfer]"); await p.wait(4000); } },

  { ...src, name: "Out of Stock on a request",
    old: async (p) => { await p.say("Out of Stock"); await p.wait(3000); },
    new: async (p) => { await go(p); await p.tap("[data-act=out]"); await p.wait(3000); } },

  { ...src, as: "super", name: "Out of Stock on a request as the owner (super)",
    old: async (p) => { await p.say("Out of Stock"); await p.wait(3000); },
    new: async (p) => { await go(p); await p.tap("[data-act=out]"); await p.wait(3000); } },

  // Writes nothing to the database; the remembered line is a device value, compared all the same.
  { ...src, name: "Hub 2: switch to Clothing", quiet: true,
    old: async (p) => { await p.say("Hub 2 Refill"); await p.say("Clothing"); await p.wait(2500); },
    // The list bar (screens/P07-restock.jsx ListBar) is a Segmented or, past 4 lists, a chip row; both are
    // [aria-label=List] with the short label "Hub 2", so one say covers both.
    new: async (p) => { await go(p); await p.say("Hub 2", { in: "[aria-label=List]" }); await p.say("Clothing", { in: "[aria-label=Line]" }); await p.wait(2500); } },

  // Self-checks: a planted difference on a request row must be CAUGHT.
  { ...src, name: "self-check: fulfilling another line is caught", expect: "different",
    old: async (p) => { await p.say("Fulfil"); await p.say("Central"); await p.say("Transfer & Fulfil"); await p.wait(4000); },
    new: async (p) => { await openSheet(p, 1); await p.tap("[data-act=from-central]"); await p.tap("[data-act=transfer]"); await p.wait(4000); } },
  // Same line, a different quantity: the old app sends all of it, the new one one less (needs a first line asking 2+).
  { ...src, name: "self-check: sending a different quantity is caught", expect: "different",
    old: async (p) => { await p.say("Fulfil"); await p.say("Central"); await p.say("Transfer & Fulfil"); await p.wait(4000); },
    new: async (p) => { await openSheet(p); await p.tap("[data-act=from-central]"); await p.tap("[aria-label='Less quantity']"); await p.tap("[data-act=transfer]"); await p.wait(4000); } },
  { ...src, name: "self-check: Out of Stock on another line is caught", expect: "different",
    old: async (p) => { await p.say("Out of Stock"); await p.wait(3000); },
    new: async (p) => { await go(p); await p.tap("[data-act=out]", 1); await p.wait(3000); } },
];
