// Same writes for the write keys of the first screens that had no test yet (S145-REDESIGN, t-slicekeys).
//   productActions  src/next/screens/shop.jsx and shop-wide.jsx: today's "⋯" on a product card (ProductActions.jsx)
//   labelRead       src/next/screens/P01-shop.jsx: a photo of the tongue label (also P01-shop-t.mjs, where nothing is read)
// NO JOB, because nobody can do it in today's app:
//   refillRequest   a cart line is a refill only through addClothingLines (engine/assistant.jsx), which today's app calls only
//                   while mode is "cr"; mode starts at "sneaker", is not kept, and every setMode says "sneaker" or "clothing".
//   btSend          the new BtHandoffStatus (lead-frame-banners.jsx) is not mounted anywhere; today's needs a paired till.
// The label readings are made up (more.js: label-one, label-two, label-words). No picture is read and nothing is paid.
import { photo } from "./P01-shop-t.mjs";

const SHOE = "Velo Airstride 90 Sail Orange", ID = "p1700000041906", SHOE2 = "Solstice Retro Runner Cream Green";
const owner = { as: "super", role: "assistant", size: "iphone" }, desk = { ...owner, size: "desktop" };
const shop = { as: "assistant", role: "assistant", size: "iphone" };

// ── productActions ──
const SHEET = '[style*="z-index: 1400"]';   // today's own sheet, the same piece in both apps
const O = {
  /** Today's "⋯" is on the card; the new app's row is inside the size sheet. So that the sizes are read in both, the old side
   *  looks at the sizes first. The job "straight from the card" does not, and shows what the new app reads more. */
  open: async (p, name = SHOE) => { await p.say(name); await p.say("✕"); await O.direct(p, name); },
  direct: (p, name = SHOE) => p.tap(`[aria-label="Actions for ${name}"]`),
  leave: (p) => p.say("Close", { in: SHEET }),
};
const N = {
  open: async (p, name = SHOE) => { await p.say(name); await p.say("Product Actions"); },
  leave: async (p) => { await p.say("Close", { in: SHEET }); await p.tap("#nx-sheets .nx-x"); },
};
const OD = { open: O.direct, leave: O.leave };   // today's app on a computer: the "⋯" on the card, as the new app has it on the row
const D = { open: (p, name = SHOE) => p.tap(`[aria-label="Product actions, ${name}"]`), leave: O.leave };   // the new app on a computer
// After deactivating at a store that hides retired products, today's card goes and takes the sheet along: no note to wait for.
const deactivate = async (p) => { await p.say("Deactivate — retire", { in: SHEET }); await p.wait(1200); };
const reactivate = async (p) => { await p.say("Reactivate — put it back", { in: SHEET }); await p.sees("Reactivated"); };
/** Marathon Pine's rule (config/assistantVisibility.js) for this store: retired products stay on the wall. Made-up data only. */
const keepsRetired = (p) => p.evaluate(() => window.__qa.set("config/assistantView", { showDeactivatedShops: { "marathon-pe": true } }));
/** Agreed by the lead (24 Dec 2026), for these two paths only and only this shoe's sizes: the new app's row is inside the size
 *  sheet, and opening the size sheet reads what is reserved per size in today's app too. Today's "⋯" is on the card and skips it. */
const SIZE_READS = ["3", "4", "5", "5_5", "6", "7", "8", "9", "10", "11"].flatMap((s) => ["online_reservations", "customer_order_holds"].map((at) => `${at}/${ID}/${s}`));
/** The first big button, whatever it says: what a finger does that taps the same place again. */
const sameButton = async (p, must = true) => {
  const ok = await p.evaluate((s) => { const b = [...document.querySelectorAll(`${s} button`)].find((x) => /^(Deactivate|Reactivate) —/.test(x.textContent.trim())); b?.setAttribute("data-qa-toggle", ""); return !!b; }, SHEET);
  if (ok) return p.tap("[data-qa-toggle]");
  if (must) throw new Error("the sheet has no Deactivate or Reactivate button");
};
/** Twice; the second time only if the sheet is still there. */
const twice = async (p) => { await sameButton(p); await p.wait(1200); await sameButton(p, false); };
/** Every cell is its own write, so this takes longer than sees() waits. */
const zeroed = async (p) => { for (let i = 0; i < 20; i++) if (await p.sees("every one is a movement in the ledger").then(() => true, () => false)) return; throw new Error("the zeroing did not finish"); };
const zero = async (p) => { await p.say("Zero its", { in: SHEET }); await p.say("Yes, zero them", { in: SHEET }); await zeroed(p); };
const merge = async (p, into, { swap = false } = {}) => {
  await p.say("Merge into another product", { in: SHEET }); await p.sees("WHICH PRODUCT IS IT REALLY?");
  await p.type('input[placeholder="…or search by name"]', into); await p.say(into, { in: "button" }).catch(() => p.say(into));
  await p.sees("WHAT WILL HAPPEN"); if (swap) await p.say("⇄ Swap direction");
  await p.sees("MERGE — one product remains"); await p.say("MERGE — one product remains"); await p.sees("Merged."); await p.say("Done");
};
const act = (f, B = N, A = O) => ({ old: (p) => f(p, A), new: (p) => f(p, B) });

// ── labelRead ──
const LABEL = photo("slicekeys-label-a", [226, 224, 210]), OTHER = photo("slicekeys-label-b", [188, 204, 236]);
const F = {
  old: { open: async (p) => { await p.tap("[data-testid=filter-button]"); await p.tap("[data-testid=split-camera]"); },
    order: async (p) => { await p.say("8"); await p.say("Add Size "); await p.say("Checkout"); await p.type('input[placeholder="e.g. Ahmed"]', "Testing Person"); await p.type('input[placeholder="0712345678"]', "0712345678"); await p.say("Place "); await p.sees("placed for Testing Person"); } },
  new: { open: async (p) => { await p.tap('.nx-nav [aria-label="Find by the tongue label"]'); await p.sees("Fold the tongue forward"); },
    order: async (p) => { await p.tap('.nx-sz[data-size="8"]'); await p.tap("[data-testid=add-to-cart]"); await p.tap("[data-testid=cart-bar]"); await p.type("[data-testid=customer-name]", "Testing Person"); await p.type("[data-testid=customer-phone]", "0712345678"); await p.tap("[data-testid=place-order]"); await p.sees("placed for Testing Person"); } },
};
const upload = async (p, file = LABEL) => {
  const h = (await p.evaluateHandle(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Photograph the tongue label"))?.parentElement.querySelector("input[type=file]") || null)).asElement();
  if (!h) throw new Error("the label reader has no photo box");
  await h.uploadFile(file); await p.wait(2500); await p.settle();
};
/** This page's camera shows one still picture, always the same, so that the three frames are equal in both apps. */
const camera = (p, colour) => p.evaluate((colour) => {
  const c = document.createElement("canvas"); c.width = 640; c.height = 480; const g = c.getContext("2d");
  const draw = () => { g.fillStyle = colour; g.fillRect(0, 0, 640, 480); g.fillStyle = "#222"; g.fillRect(120, 160, 400, 40); g.fillRect(120, 240, 260, 40); };
  Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async () => { draw(); const stream = c.captureStream(15); setInterval(draw, 80); return stream; } });
}, colour);
const burst = async (p, colour) => {
  await camera(p, colour); await p.say("📷 Photograph the tongue label"); await p.wait(1200); await p.say("◉ Capture the label"); await p.wait(3500); await p.settle();
  const n = await p.evaluate(() => (window.__calls || []).filter((c) => c.name === "readStyleCodeLabel").length);
  if (n !== 3) throw new Error(`three pictures should be read, ${n} were`);
};
const label = (f) => ({ old: (p) => f(p, F.old, "old"), new: (p) => f(p, F.new, "new") });
const readAs = (name) => ({ store: { "qa.more": name } });
const owned = (p) => p.evaluate((id) => window.__qa.set("style_code_index/QA1000100", { productId: id }), ID);

export const jobs = [
  // productActions, on a phone: product, Product Actions, then today's own sheet
  { ...owner, name: "productActions: deactivate", ...act(async (p, A) => { await A.open(p); await deactivate(p); }) },
  { ...owner, name: "productActions: deactivate, a shop person with stock rights", as: "shopstaff-plus", ...act(async (p, A) => { await A.open(p); await deactivate(p); }) },
  { ...owner, name: "productActions: deactivate, straight from the card", allowReads: SIZE_READS, ...act(async (p, A) => { await A.open(p); await deactivate(p); }, N, OD) },
  { ...owner, name: "productActions: the same button twice", ...act(async (p, A) => { await A.open(p); await twice(p); }) },
  { ...owner, name: "productActions: the same button twice, store that keeps retired products", ...act(async (p, A) => { await keepsRetired(p); await A.open(p); await twice(p); }) },
  { ...owner, name: "productActions: deactivate, close, open again, reactivate, store that keeps retired products", ...act(async (p, A) => { await keepsRetired(p); await A.open(p); await deactivate(p); await A.leave(p); await A.open(p); await reactivate(p); }) },
  { ...owner, name: "productActions: zero its remaining units", ...act(async (p, A) => { await A.open(p); await zero(p); }) },
  { ...owner, name: "productActions: zero, one count changed while the question was open", ...act(async (p, A) => {
    await A.open(p); await p.say("Zero its", { in: SHEET }); await p.sees("Yes, zero them");
    const was = await p.evaluate((at) => { const n = window.__qa.get(at); window.__qa.set(at, n + 3); return n; }, `stock/central/${ID}/3/qty`); if (!(was > 0)) throw new Error("the made-up data changed: central has none in size 3");
    await p.say("Yes, zero them", { in: SHEET }); for (let i = 0; i < 20; i++) if (await p.sees("1 refused").then(() => true, () => false)) return; throw new Error("the changed size was not refused");
  }) },
  { ...owner, name: "productActions: deactivate, then zero, store that keeps retired products", ...act(async (p, A) => { await keepsRetired(p); await A.open(p); await deactivate(p); await zero(p); }) },
  { ...owner, name: "productActions: merge into another product", ...act(async (p, A) => { await A.open(p); await merge(p, SHOE2); }) },
  { ...owner, name: "productActions: merge the other way round", ...act(async (p, A) => { await A.open(p); await merge(p, SHOE2, { swap: true }); }) },
  // On a computer: the "⋯" on the row (only seen there once "orderWide" is on too)
  { ...desk, name: "productActions, computer: deactivate", ...act(async (p, A) => { await A.open(p); await deactivate(p); }, D, OD) },
  { ...desk, name: "productActions, computer: the same button twice", ...act(async (p, A) => { await A.open(p); await twice(p); }, D, OD) },
  { ...desk, name: "productActions, computer: zero its remaining units", ...act(async (p, A) => { await A.open(p); await zero(p); }, D, OD) },
  { ...desk, name: "productActions, computer: merge into another product", ...act(async (p, A) => { await A.open(p); await merge(p, SHOE2); }, D, OD) },
  // Planted: the new app does it wrong, and the comparison has to say so
  { ...owner, name: "productActions self-check: another shoe is deactivated", expect: "different", old: async (p) => { await O.open(p); await deactivate(p); }, new: async (p) => { await N.open(p, SHOE2); await deactivate(p); } },
  { ...owner, name: "productActions self-check: another shoe is zeroed", expect: "different", old: async (p) => { await O.open(p); await zero(p); }, new: async (p) => { await N.open(p, SHOE2); await zero(p); } },
  { ...owner, name: "productActions self-check: merged the wrong way round", expect: "different", old: async (p) => { await O.open(p); await merge(p, SHOE2); }, new: async (p) => { await N.open(p); await merge(p, SHOE2, { swap: true }); } },

  // labelRead
  { ...shop, ...readAs("label-one"), name: "labelRead: one number, its shoe opens and is ordered", ...label(async (p, A) => { await owned(p); await A.open(p); await upload(p); await A.order(p); }) },
  { ...shop, ...readAs("label-one"), name: "labelRead: one number that no shoe has", ...label(async (p, A) => { await A.open(p); await upload(p); await p.sees("No product carries QA1000-100 exactly"); }) },
  { ...shop, ...readAs("label-two"), name: "labelRead: two numbers, the other one is tapped", ...label(async (p, A) => { await A.open(p); await upload(p); await p.sees("Wrong? Tap the right one"); await p.say("QA1001-101", { in: "div:has(> button)" }); await p.wait(1500); await p.sees("No product carries QA1001-101 exactly"); }) },
  { ...shop, ...readAs("label-words"), name: "labelRead: only words on the label", ...label(async (p, A) => { await A.open(p); await upload(p); await p.sees("this wording"); }) },
  { ...shop, ...readAs("label-words"), name: "labelRead: the camera, three quick pictures", ...label(async (p, A) => { await A.open(p); await burst(p, "#e8e4d8"); await p.sees("this wording"); }) },
  // Planted
  { ...shop, ...readAs("label-two"), name: "labelRead self-check: the other number is not tapped", expect: "different", ...label(async (p, A, side) => { await A.open(p); await upload(p); await p.sees("Wrong? Tap the right one"); if (side === "old") { await p.say("QA1001-101", { in: "div:has(> button)" }); await p.wait(1500); } }) },
  { ...shop, ...readAs("label-one"), name: "labelRead self-check: another photo is sent", expect: "different", ...label(async (p, A, side) => { await A.open(p); await upload(p, side === "old" ? LABEL : OTHER); }) },
  { ...shop, ...readAs("label-words"), name: "labelRead self-check: the camera sees another label", expect: "different", ...label(async (p, A, side) => { await A.open(p); await burst(p, side === "old" ? "#e8e4d8" : "#b8c8e8"); }) },
];
