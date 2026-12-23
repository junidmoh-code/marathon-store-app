// P03-cardslip: Card Slip (shop.cardslip). Every kind of till the screen draws, and its states.
// "grants" in seed.js sends Marathon PE till 1 (photo only); the other tills are made by changing the made-up data.
import { PHOTOS } from "../writes/P03-cardslip.mjs";

const who = { as: "grants", role: "card_slip" };
const open = async (p) => { if (!(await p.$("[data-act=take-photo], [data-testid=slip-portal], .nx-state"))) { await p.tap(".nx-tab[data-tab=shop],.nx-side__i[data-tab=shop]"); await p.tap("[data-to='shop.cardslip']"); } };
const till = (store, id) => async (p) => { await p.fake("users/qa-grants/cardSlipTills", { [store]: { [id]: true } }); await p.wait(600); await open(p); };
// Bring a low box into view before the step is watched, so only the typing is (the browser scrolls to a focused box).
const into = (sel) => async (p) => { await p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) throw new Error(`not on the screen: ${sel}`); e.scrollIntoView({ block: "center" }); }, sel); await p.wait(400); };
const attach = async (p, file, css = "input[type=file][capture]") => { const h = await p.$(css); if (!h) throw new Error(`no ${css} on the screen`); await h.uploadFile(file); await p.wait(1200); };
// What comes and goes inside one till's section when a photo lands or a slip is sent.
const SECTION = "[data-testid=slip-form] .nx-group, [data-testid=slip-form] .nx-row, [data-testid=slip-not-sent]";
// Submit replaces the form with the receipt ("Sent — thank you"): the till's section is meant to change size then.
const SENT_MAY = "section[aria-label^='Card slip'], section[aria-label^='Card slip'] *";

export const screens = [
  { name: "cardslip", ...who, go: open, may: SECTION, steps: [
    { name: "a photo is attached", do: (p) => attach(p, PHOTOS.a), may: SECTION },
    // The photo is attached in `from`, before the step is watched: only the Submit tap runs under SENT_MAY.
    { name: "submit, sent", from: (p) => attach(p, PHOTOS.a), do: async (p) => { await p.tap("[data-act=submit]"); await p.wait(900); }, may: SENT_MAY },
  ] },
  { name: "cardslip-typed", ...who, go: till("trophy", "till-2"), may: SECTION, steps: [
    { name: "typing the total", from: into("[data-act=total]"), do: (p) => p.type("[data-act=total]", "1234.50") },
    { name: "a photo is attached", do: (p) => attach(p, PHOTOS.a), may: SECTION },
    // Photo and total in `from`, before the step is watched: only the Submit tap runs under SENT_MAY.
    { name: "photo then submit", from: async (p) => { await attach(p, PHOTOS.a); await p.type("[data-act=total]", "0"); }, do: async (p) => { await p.tap("[data-act=submit]"); await p.wait(900); }, may: SENT_MAY },
  ] },
  { name: "cardslip-report", ...who, go: till("marathon-pe", "till-3"), may: SECTION, steps: [
    { name: "two photos of the report", do: async (p) => { await attach(p, PHOTOS.a); await attach(p, PHOTOS.b); }, may: SECTION },
    { name: "typing today's total", from: into("[data-act=total]"), do: (p) => p.type("[data-act=total]", "0") },
  ] },
  { name: "cardslip-portal", ...who, go: async (p) => { await p.fake("config/cardTerminals/67000003/source", "portal"); await till("marathon-pe", "till-3")(p); }, steps: [
    { name: "backup slip opens", do: (p) => p.tap("[data-act=backup]"), may: "section, section *" },
  ] },
  { name: "cardslip-none", ...who, go: till("concrete", "till-9") },
];
