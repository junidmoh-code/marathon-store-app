// P29-cards: Card Machines (you.cards, today's CardReconScreen.jsx), Card Terminals (you.cards.terminals,
// TerminalSettings.jsx) and Cost Watch (you.cost, CostWatchCard.jsx). Same writes, one job per action.
//
// Everything sent goes through the fake callables of scripts/diag/signal-studio/functions.js, which answer
// { ok: true }: a photo is "Received", a typed total is extracted and submitted (with no draftId), a terminal
// change is "saved". What is compared is what was sent and read. Made-up data only (seed.js TERMS).
//
// Two tills get a label of their own first (in both apps), so that the old screen's card can be found by its
// words: 67000002 (Marathon PE till 2, camera and email) and 67000005 (Trophy till 2, typed total).
//
// NOT HERE YET: Add, Edit, Moved and Replace TID. Their forms need the POS till list from cardTerminalAdmin
// "options", and the fake answers { ok: true } with no stores, so neither app can fill them. Asked of the lead:
// an "options" answer in seed.js CALLABLES.
import { PHOTOS } from "./P03-cardslip.mjs";

const CAM = "67000002", TYPED = "67000005";
const set = (p, at, v) => p.evaluate((a, x) => window.__qa.set(a, x), at, v);
const labels = async (p) => { await set(p, `config/cardTerminals/${CAM}/label`, "QA Camera Till"); await set(p, `config/cardTerminals/${TYPED}/label`, "QA Typed Till"); await p.wait(600); };
const CAMERA = "input[type=file][capture]", LIBRARY = "input[type=file]:not([capture])";
const attach = async (p, file, css = CAMERA) => { const h = await p.$(css); if (!h) throw new Error(`no ${css} on the screen`); await h.uploadFile(file); await p.wait(1500); };
// The new app opens Card Machines by itself for a device last in that job (screenForRole); if not, from You.
const open = async (p) => { await labels(p); if (!(await p.$("[data-tid]"))) { await p.tap(".nx-tab[data-tab=you]"); await p.tap("[data-to='you.cards']"); } };
const settings = { old: (p) => p.say("Terminal settings"), new: (p) => p.tap("[data-act=settings]") };

const staff = { as: "grants", role: "card_recon", size: "iphone" };
const owner = { as: "super", role: "card_recon", size: "iphone" };

export const jobs = [
  { ...staff, name: "card machines: photograph the slip (the pick is the send)",
    old: async (p) => { await labels(p); await p.say("QA Camera Till"); await attach(p, PHOTOS.a); await p.sees("Received"); },
    new: async (p) => { await open(p); await p.tap(`[data-tid='${CAM}']`); await attach(p, PHOTOS.a); await p.sees("Received"); } },

  { ...staff, name: "card machines: choose the slip from the gallery",
    old: async (p) => { await labels(p); await p.say("QA Camera Till"); await attach(p, PHOTOS.b, LIBRARY); await p.sees("Received"); },
    new: async (p) => { await open(p); await p.tap(`[data-tid='${CAM}']`); await attach(p, PHOTOS.b, LIBRARY); await p.sees("Received"); } },

  { ...owner, name: "card machines: the owner types the total with a photo of the slip",
    old: async (p) => { await labels(p); await p.say("QA Camera Till"); await p.say("Type the total"); await attach(p, PHOTOS.a); await p.sees("Photo attached"); await p.type("input[inputmode=decimal]", "1234.50"); await p.say("Submit"); await p.wait(1200); },
    new: async (p) => { await open(p); await p.tap(`[data-tid='${CAM}']`); await p.tap("[data-act=type-total]"); await attach(p, PHOTOS.a); await p.sees("Photo attached"); await p.type("[data-act=typed-text]", "1234.50"); await p.tap("[data-act=typed-submit]"); await p.wait(1200); } },

  { ...owner, name: "card machines: the owner types the total of a typed-total till",
    old: async (p) => { await labels(p); await p.say("QA Typed Till"); await p.type("input[inputmode=decimal]", "2250"); await p.say("Submit"); await p.wait(1200); },
    new: async (p) => { await open(p); await p.tap(`[data-tid='${TYPED}']`); await p.type("[data-act=typed-text]", "2250"); await p.tap("[data-act=typed-submit]"); await p.wait(1200); } },

  // Only reads: the screen opened and left alone (registry, intake tail, today's card legs).
  { ...staff, name: "card machines: open and look", quiet: true,
    old: async (p) => { await labels(p); await p.sees("QA Camera Till"); },
    new: async (p) => { await open(p); await p.sees("QA Camera Till"); } },

  // The first terminal by label is QA Camera Till (67000002), in both apps.
  { ...owner, name: "card terminals: retire, asked first",
    old: async (p) => { await labels(p); await settings.old(p); await p.wait(900); await p.say("Retire"); await p.say(`Yes, retire ${CAM}`); await p.wait(900); },
    new: async (p) => { await open(p); await settings.new(p); await p.wait(900); await p.tap("[data-act=ts-retire]"); await p.say(`Yes, Retire ${CAM}`); await p.wait(900); } },

  { ...owner, name: "card terminals: reinstate a retired machine",
    old: async (p) => { await set(p, "config/cardTerminals/67000004/retiredAt", 1700000000000); await labels(p); await settings.old(p); await p.wait(900); await p.say("Reinstate"); await p.wait(900); },
    new: async (p) => { await set(p, "config/cardTerminals/67000004/retiredAt", 1700000000000); await open(p); await settings.new(p); await p.wait(900); await p.tap("[data-act=ts-reinstate]"); await p.wait(900); } },

  // Only reads: the settings opened (the "options" call and the network registry).
  { ...owner, name: "card terminals: open and look", quiet: true,
    old: async (p) => { await labels(p); await settings.old(p); await p.sees("Add a terminal"); },
    new: async (p) => { await open(p); await settings.new(p); await p.sees("Add a Terminal"); } },

  // Only reads: Cost Watch, as the owner (three gets and the listen on cost_watch/latest).
  { as: "super", size: "iphone", hash: "#admin/cost", name: "cost watch: open and look", quiet: true,
    old: async (p) => { await p.sees("Cost Watch"); await p.wait(900); },
    new: async (p) => { await p.sees("Cost Watch"); await p.wait(900); } },

  { as: "super", size: "iphone", hash: "#admin/cost", name: "cost watch: refresh", quiet: true,
    old: async (p) => { await p.wait(900); await p.say("Refresh"); await p.wait(900); },
    new: async (p) => { await p.wait(900); await p.tap("[data-act=refresh]"); await p.wait(900); } },

  // Self-check: the new app types another figure. The test must catch it.
  { ...owner, name: "card machines: a different typed total is caught", expect: "different",
    old: async (p) => { await labels(p); await p.say("QA Typed Till"); await p.type("input[inputmode=decimal]", "2250"); await p.say("Submit"); await p.wait(1200); },
    new: async (p) => { await open(p); await p.tap(`[data-tid='${TYPED}']`); await p.type("[data-act=typed-text]", "99"); await p.tap("[data-act=typed-submit]"); await p.wait(1200); } },
];
