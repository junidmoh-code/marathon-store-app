// P16-missing, Hide (S145T-TEST 3e gap file): "Hide until it is received again" on a card received again, and its Undo.
// Why a file of its own: writes/P16-missing.mjs hides a restock from qa.more "missing-restock", whose sneaker is no card
// of the list, so both apps stopped there ("not found", batch 3 and run 51465937403). Here the receive record is put on
// the FIRST live card of the list itself, with window.__qa.set (not a write of either app; the same in both runs), and the
// page is opened again so the card is read as a restock (restockCore.js: row.restock; only such a row has a Hide:
// MissingProductsScreen.jsx onHide={canAct && d.row.restock ...}, screens/P16-missing.jsx the same).
// Old: MissingRow.jsx [data-action=hide] on the card. New: [data-act=hide] on the card, or the row "Hide Until Received
// Again" on Send to Shops. Both apps put data-card=<pid> on the card, so the planted pid is read from each one's own list.
const job = { as: "super", role: "missing_products", size: "iphone", store: { "qa.more": "missing-policy" } };
const LIVE = "[data-slot-state=live]";
const AT = Date.parse("2026-12-22T08:00:00Z");   // received again yesterday: fixed, so both runs plant the same record

/** Plant a receive record (settings/restocks/t{firstAt}_{pid}, restockCore.js) on the n-th card of the list, then open
 * the page again so the record is there BEFORE the list is built: a record put in while the list is open marks no card in
 * either app (the list is frozen at its opening). The record goes in from the page's own start (evaluateOnNewDocument,
 * after the made-up data is loaded), the same in both apps. Old: the page again (its role opens Missing Products).
 * New: the page again at #missing-products (links.js screenForHash; the address is set first, then reloaded: a goto that
 * changes only the # would not load the page again), since a plain reload opens the Stock list there. */
const restock = (again) => async (p, n = 0) => {
  await p.waitForSelector(`${LIVE}[data-card], ${LIVE} [data-card]`, { visible: true, timeout: 8000 });
  const pid = await p.evaluate((LIVE, n) => [...new Set([...document.querySelectorAll(`${LIVE}[data-card], ${LIVE} [data-card]`)].map((e) => e.getAttribute("data-card")).filter(Boolean))][n] || null, LIVE, n);
  if (!pid) throw new Error(`made-up data: no live card ${n}`);
  await p.evaluateOnNewDocument((pid, at) => {
    const go = () => { if (!window.__qa) return setTimeout(go, 0); const key = `t${String(at).padStart(13, "0")}_${pid}`;
      window.__qa.set(`settings/restocks/${key}`, { pid, firstAt: at, at, seenAt: at, restock: true, units: 6, sizes: { 8: { size: "8", qty: 6 } }, rev: 1, key }); };
    go();
  }, pid, AT);
  await again(p);
  await p.waitForSelector(`${LIVE}[data-card='${pid}'], ${LIVE} [data-card='${pid}']`, { visible: true, timeout: 12000 });
  return pid;
};
const hold = (sel) => async (p) => {
  await p.waitForSelector(sel, { visible: true, timeout: 5000 });
  const at = await p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
  await p.mouse.move(...at); await p.mouse.down(); await p.wait(900); await p.mouse.up(); await p.settle();
};
const O = {
  restock: restock((p) => p.reload({ waitUntil: "load" })),
  hide: (p, pid) => p.tap(`[data-card='${pid}'] [data-action=hide]`),
  undoToast: (p) => p.tap("[data-action=undo]"),
  hidden: hold("[data-title] + div"),
  unhide: (p) => p.say("Unhide"),
};
const N = {
  restock: restock(async (p) => { await p.evaluate(() => history.replaceState(history.state, "", "#missing-products")); await p.reload({ waitUntil: "load" }); }),
  hide: (p, pid) => p.tap(`${LIVE}[data-card='${pid}'] [data-act=hide]`),
  undoToast: (p) => p.tap(".nx-toast__a"),
  hidden: hold("[data-hold] > div"),
  unhide: (p) => p.tap("[data-act=unhide]"),
};
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });

export const jobs = [
  { ...job, name: "Hide a sneaker received again", ...both(async (p, A) => { const pid = await A.restock(p); await A.hide(p, pid); await p.wait(1200); }) },
  { ...job, name: "Hide a sneaker received again, then Undo from the message", ...both(async (p, A) => { const pid = await A.restock(p); await A.hide(p, pid); await p.wait(800); await A.undoToast(p); await p.wait(1200); }) },
  { ...job, name: "Hide a sneaker received again, then Unhide it in Hidden", ...both(async (p, A) => { const pid = await A.restock(p); await A.hide(p, pid); await p.wait(8000); await A.hidden(p); await A.unhide(p); await p.wait(1200); }) },
  { ...job, as: "warehouse", name: "a warehouse account hides a sneaker received again", ...both(async (p, A) => { const pid = await A.restock(p); await A.hide(p, pid); await p.wait(1200); }) },
  // Send to Shops: the same Hide, from the card's own page (new app: one tap more to open it).
  { ...job, name: "Hide from Send to Shops",
    old: async (p) => { const pid = await O.restock(p); await O.hide(p, pid); await p.wait(1200); },
    new: async (p) => { const pid = await N.restock(p); await p.tap(`${LIVE}[data-card='${pid}'] .nx-item__tap`); await p.tap("[data-act=hide]"); await p.wait(1200); } },
  // Self-check: the new side hides the SECOND card where the old side hides the first. It must be caught.
  { ...job, name: "self-check: another card hidden is caught", expect: "different",
    old: async (p) => { const pid = await O.restock(p, 0); await O.restock(p, 1); await O.hide(p, pid); await p.wait(1200); },
    new: async (p) => { await N.restock(p, 0); const pid = await N.restock(p, 1); await N.hide(p, pid); await p.wait(1200); } },
];
