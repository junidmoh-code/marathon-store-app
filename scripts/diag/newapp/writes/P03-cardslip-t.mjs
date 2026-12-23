// P03-cardslip, more jobs (S145T-TEST). qa.more "slip-not-kept": the fake server answers { ok: true } without a receipt, so "Sent" is never
// reached: both apps end on "did not confirm it kept the slip". What is compared is what was sent.
import { photo } from "./P01-shop-t.mjs";
const who = { as: "grants", role: "card_slip", size: "iphone", store: { "qa.more": "slip-not-kept" } };
const A = photo("slip-a", [230, 230, 220]), B = photo("slip-b", [200, 210, 240]);
const NOT_KEPT = "Sent — thank you";   // seed.js now keeps the slip and answers a receipt (name kept from before)
const attach = async (p, file) => { const h = await p.$("input[type=file][capture]"); if (!h) throw new Error("no camera box on the screen"); await h.uploadFile(file); await p.wait(1200); await p.sees("Photo attached"); };
// The new app opens on Card Slip by itself for a device last in that job; if not, it is reached from Shop.
const open = async (p) => { if (!(await p.$("[data-act=take-photo], [data-testid=slip-portal]"))) { await p.tap(".nx-tab[data-tab=shop]"); await p.tap("[data-to='shop.cardslip']"); } };
const till = async (p, store, id) => { await p.evaluate((s, t) => window.__qa.set("users/qa-grants/cardSlipTills", { [s]: { [t]: true } }), store, id); await p.wait(600); };
const O = { open: async () => {}, submit: (p) => p.say("Submit") }, N = { open, submit: (p) => p.tap("[data-act=submit]") };
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });

export const jobs = [
  { ...who, name: "card slip: sent, then the same photo sent again", ...both(async (p, S) => { await S.open(p); await attach(p, A); await S.submit(p); await p.sees(NOT_KEPT); await (S === O ? p.say("Send it again") : p.tap("[data-act=again]")); await attach(p, A); await S.submit(p); await p.wait(600); await p.sees(NOT_KEPT); }) },
  { ...who, name: "card slip: typed-total till, the photo alone", ...both(async (p, S) => { await till(p, "trophy", "till-2"); await S.open(p); await attach(p, A); await S.submit(p); await p.sees(NOT_KEPT); }) },
  // Opening the screen asks the server for this person's tills (one call, no slip).
  { ...who, name: "card slip: a till whose machine is not set up", ...both(async (p, S) => { await S.open(p); await till(p, "concrete", "till-9"); await p.sees("set up here yet"); }) },
  { ...who, name: "self-check: another photo is sent", expect: "different",
    old: async (p) => { await attach(p, A); await O.submit(p); await p.sees(NOT_KEPT); }, new: async (p) => { await open(p); await attach(p, B); await N.submit(p); await p.sees(NOT_KEPT); } },
];
