// P03-cardslip-s: the slip that is kept (seed.js now answers a receipt): Sent, Today's slip is in, Send It Again. Made-up photos. NOT RUN by the writer.
import { photo } from "./P01-shop-t.mjs";
const PHOTOS = { a: photo("slip-sa", [230, 230, 220]), b: photo("slip-sb", [200, 210, 240]), c: photo("slip-sc", [240, 200, 200]) };
const who = { as: "grants", role: "card_slip", size: "iphone" };
const attach = async (p, file) => { const h = await p.$("input[type=file][capture]"); if (!h) throw new Error("no camera input on the screen"); await h.uploadFile(file); await p.wait(1200); await p.sees("Photo attached"); };
const open = async (p) => { if (!(await p.$("[data-act=take-photo], [data-testid=slip-portal]"))) { await p.tap(".nx-tab[data-tab=shop]"); await p.tap("[data-to='shop.cardslip']"); } };
const O = { open: async () => {}, submit: (p) => p.say("Submit"), again: (p) => p.say("Send it again") };
const N = { open, submit: (p) => p.tap("[data-act=submit]"), again: (p) => p.tap("[data-act=again]") };
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
const once = async (p, A) => { await A.open(p); await attach(p, PHOTOS.a); await A.submit(p); await p.sees("Sent — thank you"); await p.wait(800); };

export const jobs = [
  // Today's status is hidden while the receipt shows (both apps); Send It Again brings the form back with it.
  { ...who, name: "card slip: sent, and today's slip is in", ...both(async (p, A) => { await once(p, A); await A.again(p); await p.sees("Today's slip is in"); }) },
  { ...who, name: "card slip: sent, then Send It Again with another photo", ...both(async (p, A) => { await once(p, A); await A.again(p); await attach(p, PHOTOS.b); await A.submit(p); await p.sees("Sent — thank you"); }) },
  // Planted: the new side sends only once.
  { ...who, name: "self-check: a second slip left out is caught", expect: "different",
    old: async (p) => { await once(p, O); await O.again(p); await attach(p, PHOTOS.b); await O.submit(p); await p.sees("Sent — thank you"); }, new: (p) => once(p, N) },
];
