// P23-publish × P22-photos: ONE publish target for the whole browser (components/shopify/publishTarget.js).
// In the new app the Concrete House Style panel (P22, products.settings.styles) points it at "concrete" while open
// (P22-photos-target.js), and P23's online-shop screens point it back at their own store before every write
// (hosts/P23-publish.jsx, aimAt). These jobs prove each write lands in its own store: a P23 write after the panel was
// open must be under shopify_publish (Marathon), never shopify_publish_concrete; and while a P23 batch holds the
// target the panel cannot move it: nothing is written by the panel and the old busy words are shown.
// Today's app does the same writes one screen at a time (Publishing > Concrete > House Style, Close, Marathon, ...).
//
// How the two are both reached in the new app: House Styles has no row on the online-shop screens, so it is opened
// the way an alert or e-mail opens it, by its address (#house-styles; App.jsx's hashchange → nav.open). That puts
// House Styles in the Products stack instead of the online shop; the P23 engine stays mounted only while it HOLDS
// (a batch on its way, App.jsx `held`), which is exactly the batch job below.
// Never pressed: Generate, Regenerate, Approve (house style), plates, test photos (paid generations).
const pub = { as: "super", role: "shopify_publish", size: "iphone", store: { "qa.more": "concrete-more" } };   // the made-up Concrete tee and hoodie
const BUSY = "A publish is still running";               // publishTarget.js TargetBusyError, the old words

const go = async (p, hash) => { await p.evaluate((h) => { window.location.hash = h; }, hash); await p.wait(400); await p.settle(); };
const back = async (p) => { await p.evaluate(() => window.history.back()); await p.wait(400); await p.settle(); };
/** A hurried tap on the control whose text starts with these words: no waiting for the writes it starts. */
const hurry = async (p, text) => {
  const at = await p.evaluate((t) => { const e = [...document.querySelectorAll("button,[role=button]")].find((x) => x.getClientRects().length && !x.disabled && x.textContent.replace(/\s+/g, " ").trim().startsWith(t)); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, text);
  if (!at) throw new Error(`hurry "${text}": not found`); await p.mouse.click(...at);
};

const O = {   // today's words (as in writes/P23-publish.mjs)
  open: (p) => p.tap('[role=button][tabindex="0"][aria-label^="Open "]'),
  grade: (p) => p.say("Excellent — no visible wear"),
  // Publishing > Concrete > House Style (the panel points the target at Concrete), Close, back to Marathon.
  concretePanel: async (p) => { await p.say("Concrete"); await p.say("House Style — Concrete"); await p.sees("Concrete House Style"); await p.say("Close"); await p.say("Marathon"); },
};
const N = {   // the new screens
  open: (p) => p.tap(".nx-item__tap"),
  grade: (p) => p.tap("[data-act=condition]"),
  shop: (p) => p.tap("[data-to='products.publish']"),
  // The panel is only drawn once Concrete is chosen under House (P22-photos-styles.jsx:57).
  panel: async (p) => { await p.say("Concrete", { in: '[aria-label="House"]' }); await p.tap("[data-act=open-house-style]"); await p.sees("Concrete House Style"); },
};
/** Today's batch: the confirm box ("Put 20 products on the public storefront") must be gone before the Concrete
 *  tab can be tapped. If it stays for the whole batch, today's app cannot reach the tab while the batch runs: the
 *  job STOPS with that reason (it is not made to pass). */
const PUT = "Put 20 products on the public storefront";
const boxGone = async (p) => {
  try { await p.waitForFunction((t) => !document.body.innerText.includes(t), { timeout: 15000 }, PUT); }
  catch { throw new Error(`"${PUT}" stays on screen while the batch runs: today's app cannot reach the Concrete tab then (old side impossible)`); }
};

export const jobs = [
  { ...pub, name: "online product open, then the Concrete House Style panel, back: the condition lands in Marathon's store",
    old: async (p) => { await O.concretePanel(p); await O.open(p); await O.grade(p); },
    new: async (p) => { await N.open(p); await go(p, "#house-styles"); await N.panel(p); await back(p); await N.shop(p); await N.open(p); await N.grade(p); } },

  { ...pub, hash: "#house-styles", name: "the Concrete House Style panel first, then the online product: the condition lands in Marathon's store",
    old: async (p) => { await go(p, ""); await O.concretePanel(p); await O.open(p); await O.grade(p); },
    new: async (p) => { await N.panel(p); await back(p); await N.shop(p); await N.open(p); await N.grade(p); } },

  // A batch holds the target for its whole run. Opening the Concrete panel then (new) or the Concrete tab (today) must
  // be refused with the old words; the only writes are the batch's own, under Marathon's store.
  { ...pub, name: "a batch publish holds the target: the Concrete panel cannot take it, nothing else is written", wait: 4000,
    old: async (p) => { await p.say("Select all shown"); await p.say("Publish selected…"); await hurry(p, "Put "); await boxGone(p); await hurry(p, "Concrete"); await p.sees(BUSY); },
    new: async (p) => { await p.tap("[data-act=select-all]"); await p.tap("[data-act=batch]"); await p.quick("[data-act=batch-live]"); await go(p, "#house-styles"); await N.panel(p); await p.sees(BUSY); } },

  // Self-check: the same condition, but the new app writes it in the Concrete store, on the made-up Concrete hoodie
  // (qa.more concrete-more, signal-studio/more.js: listed on Concrete, state awaiting). Must be caught, with the
  // write under shopify_publish_concrete. Both apps offer one condition only (OFFERED_CONDITIONS), the hoodie's own;
  // choosing it again is still a write (setCondition → decide, a node transaction).
  { ...pub, name: "self-check: a condition written in Concrete's store must be caught", expect: "different",
    old: async (p) => { await O.concretePanel(p); await O.open(p); await O.grade(p); },
    new: async (p) => { await p.say("Concrete", { in: '[aria-label="Which online shop"]' }); await p.say("Hoodie"); await N.grade(p); } },
];
