// P10-moves, third file: the four answers S145L-LIFT made drawable again (newapp/lift-P10, b3fe814b).
//   In Transit "Adjustment booked, close record (admin)": makeCloseShort, src/components/stock/InTransit.engine.jsx
//     (old InTransit.jsx 173-184), the one write switch key "close-short".
//   Central's website-orders strip: useWebsiteOrderRowEngine, src/pages/DisplayChecks/WebsiteOrdersStrip.engine.jsx
//     (old WebsiteOrdersStrip.jsx 42, 76-94, 124-137): Found ("shelf-found"), Not found, two taps
//     ("shelf-notfound"), Put back ("shelf-putback"). Each is one completeDisplayCheck call.
// New side: the builder's wired screens (newapp/P10-moves 24f42e14): [data-act=close-short] in [data-transfer=<id>];
// [data-act=found], [data-act=not-found], [data-act=put-back] in [data-web-row=<key>] (switch keys shelf-*).
//
// SET-UP, the same in both apps, before anything is tapped. Nothing here is a write of either app.
//  - The made-up data has no transfer in "discrepancy". transfers/qa-transfer-1 (and -2 for the self-check) are made
//    short-received through the fake database's own setter: every line settled, the first line one short.
//  - The made-up webShelfList callable answers { ok: true } with no rows (scripts/diag/signal-studio/seed.js
//    CALLABLES has no webShelfList, and the shared seed is not edited). The fake looks the answer up as
//    CALLABLES[name] at call time, so an answer put on Object.prototype under that one name (not enumerable) is
//    found there. It is put in before the page's first script runs, and the page is loaded once more, so the
//    first read already has the rows. A row answered through completeDisplayCheck leaves the list, as on the server.
const stock = (tab) => ({ role: "stock", store: { "tabState:stock": tab } });
const transit = { size: "iphone", ...stock("intransit") };

const shortSetUp = (p, ids = ["qa-transfer-1"]) => p.evaluate((ids) => {
  for (const id of ids) {
    const t = window.__qa.get(`transfers/${id}`); if (!t) throw new Error(`no ${id} in the made-up data`);
    const received = {}; let first = true;
    for (const pid of Object.keys(t.lines || {})) for (const sk of Object.keys(t.lines[pid] || {})) {
      const q = Number(t.lines[pid][sk]) || 0; (received[pid] = received[pid] || {})[sk] = first ? Math.max(0, q - 1) : q; first = false;
    }
    window.__qa.set(`transfers/${id}`, { ...t, status: "discrepancy", received });
  }
}, ids);
const oldClose = { n: 0 }; // the old list is newest first: qa-transfer-1 (45 min) above qa-transfer-2 (130 min)
const CLOSE_OLD = "Adjustment booked — close record (admin)";

// Central's website rows: the seed's own made-up answer ("qa.more": "web-shelf", scripts/diag/signal-studio/more.js):
// qa-web-1 and qa-web-2 to pull, qa-web-3 to put back, the longest waiting first; an answered one is gone from the
// next list. Set before the page loads, the same on both sides. (A page-side answer planted on Object.prototype and a
// reload, used before, left the new app with no website row at all: c5 and dc0ce160 runs.)
const source = { size: "iphone", role: "source", store: { "qa.more": "web-shelf" } };
const shelfSetUp = (p) => p.settle(700, 15000);
const OLD_STRIP = "[data-testid=web-strip]";
const oldShelf = async (p) => { await shelfSetUp(p); await p.waitForSelector(OLD_STRIP, { timeout: 5000 }); };
// The new app opens Source's role on Restock; the strip's row there (ShelfChecksRow) leads to Shelf Checks.
const newShelf = async (p) => { await shelfSetUp(p); await p.waitForSelector(".nx-tabpane[data-on] [data-to='stock.shelfchecks']", { visible: true, timeout: 8000 }); await p.tap("[data-to='stock.shelfchecks']"); await p.waitForSelector("[data-web-row]", { timeout: 8000 }); };
const row = (key, act) => `[data-web-row='${key}'] [data-act=${act}]`;

export const jobs = [
  // ── In Transit: close a short-received record (admin only) ──
  { ...transit, as: "super", name: "transit c: the owner closes a short-received record",
    old: async (p) => { await shortSetUp(p); await p.settle(); await p.say(CLOSE_OLD, oldClose); },
    new: async (p) => { await shortSetUp(p); await p.settle(); await p.tap(`[data-transfer='qa-transfer-1'] [data-act=close-short]`); } },
  { ...transit, as: "admin", name: "transit c: an admin who is not the owner closes a short-received record",
    old: async (p) => { await shortSetUp(p); await p.settle(); await p.say(CLOSE_OLD, oldClose); },
    new: async (p) => { await shortSetUp(p); await p.settle(); await p.tap(`[data-transfer='qa-transfer-1'] [data-act=close-short]`); } },
  // A warehouse account sees the short note but no close button, in either app; nothing is written.
  { ...transit, as: "warehouse", quiet: true, name: "transit c: a warehouse account has no close button",
    old: async (p) => { await shortSetUp(p); await p.settle(); await p.sees("Short-received"); if ((await p.text("body")).includes(CLOSE_OLD)) throw new Error("the old app shows close to a warehouse account"); },
    new: async (p) => { await shortSetUp(p); await p.settle(); await p.waitForSelector("[data-transfer='qa-transfer-1']", { timeout: 5000 }); if (await p.$("[data-act=close-short]")) throw new Error("close shows to a warehouse account"); } },

  // ── Central's website strip: Found, Not found (two taps), Put back ──
  { ...source, as: "super", name: "shelf c: the owner marks a website line found",
    old: async (p) => { await oldShelf(p); await p.tap(`${OLD_STRIP} [data-testid=web-handed]`, 0); },
    new: async (p) => { await newShelf(p); await p.tap(row("qa-web-1", "found")); } },
  { ...source, as: "warehouse", name: "shelf c: a warehouse account marks a website line found",
    old: async (p) => { await oldShelf(p); await p.tap(`${OLD_STRIP} [data-testid=web-handed]`, 0); },
    new: async (p) => { await newShelf(p); await p.tap(row("qa-web-1", "found")); } },
  { ...source, as: "super", name: "shelf c: the owner marks a website line not found (two taps)",
    old: async (p) => { await oldShelf(p); await p.tap(`${OLD_STRIP} [data-testid=web-notfound]`, 0); await p.tap(`${OLD_STRIP} [data-testid=web-notfound]`, 0); },
    new: async (p) => { await newShelf(p); await p.tap(row("qa-web-1", "not-found")); await p.tap(row("qa-web-1", "not-found")); } },
  { ...source, as: "warehouse", name: "shelf c: a warehouse account marks a website line not found (two taps)",
    old: async (p) => { await oldShelf(p); await p.tap(`${OLD_STRIP} [data-testid=web-notfound]`, 0); await p.tap(`${OLD_STRIP} [data-testid=web-notfound]`, 0); },
    new: async (p) => { await newShelf(p); await p.tap(row("qa-web-1", "not-found")); await p.tap(row("qa-web-1", "not-found")); } },
  // One tap of Not found only asks again: nothing is sent in either app.
  { ...source, as: "super", quiet: true, name: "shelf c: not found tapped once sends nothing",
    old: async (p) => { await oldShelf(p); await p.tap(`${OLD_STRIP} [data-testid=web-notfound]`, 0); await p.sees("Tap again"); },
    new: async (p) => { await newShelf(p); await p.tap(row("qa-web-1", "not-found")); } },
  { ...source, as: "super", name: "shelf c: the owner puts a returned piece back",
    old: async (p) => { await oldShelf(p); await p.tap(`${OLD_STRIP} [data-testid=web-put-back]`, 0); },
    new: async (p) => { await newShelf(p); await p.tap(row("qa-web-3", "put-back")); } },
  { ...source, as: "warehouse", name: "shelf c: a warehouse account puts a returned piece back",
    old: async (p) => { await oldShelf(p); await p.tap(`${OLD_STRIP} [data-testid=web-put-back]`, 0); },
    new: async (p) => { await newShelf(p); await p.tap(row("qa-web-3", "put-back")); } },

  // ── Self-checks: a planted difference in each action must be caught ──
  { ...transit, as: "super", name: "self-check c: another short record is closed", expect: "different",
    old: async (p) => { await shortSetUp(p, ["qa-transfer-1", "qa-transfer-2"]); await p.settle(); await p.say(CLOSE_OLD, oldClose); },
    new: async (p) => { await shortSetUp(p, ["qa-transfer-1", "qa-transfer-2"]); await p.settle(); await p.tap(`[data-transfer='qa-transfer-2'] [data-act=close-short]`); } },
  { ...source, as: "super", name: "self-check c: another website line is found", expect: "different",
    old: async (p) => { await oldShelf(p); await p.tap(`${OLD_STRIP} [data-testid=web-handed]`, 0); },
    new: async (p) => { await newShelf(p); await p.tap(row("qa-web-2", "found")); } },
  { ...source, as: "super", name: "self-check c: found where the old said not found", expect: "different",
    old: async (p) => { await oldShelf(p); await p.tap(`${OLD_STRIP} [data-testid=web-notfound]`, 0); await p.tap(`${OLD_STRIP} [data-testid=web-notfound]`, 0); },
    new: async (p) => { await newShelf(p); await p.tap(row("qa-web-1", "found")); } },
  // The made-up list has one piece to put back: the planted difference is a pull answered along with it.
  { ...source, as: "super", name: "self-check c: a pull answered along with the put-back", expect: "different",
    old: async (p) => { await oldShelf(p); await p.tap(`${OLD_STRIP} [data-testid=web-put-back]`, 0); },
    new: async (p) => { await newShelf(p); await p.tap(row("qa-web-3", "put-back")); await p.settle(); await p.tap(row("qa-web-1", "found")); } },
];
