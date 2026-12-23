// P03-cardslip: Card Slip (shop.cardslip; today's CardSlipScreen.jsx). Same writes, one job per action.
// The only thing the screen sends is cardBatchCapture: "slipTills" when it opens, "slip" on Submit. Both are the
// fakes of scripts/diag/signal-studio/functions.js, which answer { ok: true } without a receipt, so both apps end on
// "Not sent — try again" (the server did not confirm it kept the slip). What is compared is what was sent.
//
// Who: "grants" in seed.js, whose /users record gives Marathon PE till 1 (an ABSA till: photo only). The other
// kinds of till are made by changing that record, or the registry, in the made-up data before the job starts.
// The photos are small made-up PNG files of one colour, written to the system's temporary folder.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import zlib from "node:zlib";

/* ── a made-up photo: a w×h PNG of one colour ── */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4), crc = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
function png([r, g, b], w = 64, h = 48) {
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;   // 8 bits, RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "p03-slip-"));
const photo = (name, rgb) => { const f = path.join(dir, `${name}.png`); fs.writeFileSync(f, png(rgb)); return f; };
export const PHOTOS = { a: photo("slip-a", [230, 230, 220]), b: photo("slip-b", [200, 210, 240]), c: photo("slip-c", [240, 200, 200]) };

/* ── the same steps in both apps ── */
const who = { as: "grants", role: "card_slip", size: "iphone" };
// Both apps draw the file input inside its label; the camera one carries capture="environment".
const CAMERA = "input[type=file][capture]", LIBRARY = "input[type=file]:not([capture])";
const attach = async (p, file, css = CAMERA) => {
  const h = await p.$(css); if (!h) throw new Error(`no ${css} on the screen`);
  await h.uploadFile(file); await p.wait(1200);
};
// The new app opens on Card Slip by itself for a device last in that job (links.js screenForRole); if not, it is reached from Shop.
const open = async (p) => { if (!(await p.$("[data-act=take-photo], [data-testid=slip-portal]"))) { await p.tap(".nx-tab[data-tab=shop]"); await p.tap("[data-to='shop.cardslip']"); } };
const set = (p, at, v) => p.evaluate((a, x) => window.__qa.set(a, x), at, v);
const tillOnly = (p, store, till) => set(p, "users/qa-grants/cardSlipTills", { [store]: { [till]: true } });
const submit = { old: (p) => p.say("Submit"), new: (p) => p.tap("[data-act=submit]") };
const NOT_KEPT = "The server did not confirm it kept the slip";

export const jobs = [
  { ...who, name: "card slip: photo only, then submit",
    old: async (p) => { await attach(p, PHOTOS.a); await p.sees("Photo attached"); await submit.old(p); await p.sees(NOT_KEPT); },
    new: async (p) => { await open(p); await attach(p, PHOTOS.a); await p.sees("Photo attached"); await submit.new(p); await p.sees(NOT_KEPT); } },

  { ...who, name: "card slip: choose from the library, retake, then submit (the second photo is sent)",
    old: async (p) => { await attach(p, PHOTOS.a, LIBRARY); await p.sees("Photo attached"); await attach(p, PHOTOS.b, LIBRARY); await submit.old(p); await p.sees(NOT_KEPT); },
    new: async (p) => { await open(p); await attach(p, PHOTOS.a, LIBRARY); await p.sees("Photo attached"); await attach(p, PHOTOS.b, LIBRARY); await submit.new(p); await p.sees(NOT_KEPT); } },

  { ...who, name: "card slip: typed-total till, photo and total",
    old: async (p) => { await tillOnly(p, "trophy", "till-2"); await p.wait(600); await attach(p, PHOTOS.a); await p.type("#slip-total-67000005", "1234.50"); await submit.old(p); await p.sees(NOT_KEPT); },
    new: async (p) => { await tillOnly(p, "trophy", "till-2"); await p.wait(600); await open(p); await attach(p, PHOTOS.a); await p.type("#slip-total-67000005", "1234.50"); await submit.new(p); await p.sees(NOT_KEPT); } },

  { ...who, name: "card slip: Standard Bank report in two photos, total 0",
    old: async (p) => { await tillOnly(p, "marathon-pe", "till-3"); await p.wait(600); await attach(p, PHOTOS.a); await attach(p, PHOTOS.b); await p.sees("2 photos attached"); await p.type("#slip-total-67000003", "0"); await submit.old(p); await p.sees(NOT_KEPT); },
    new: async (p) => { await tillOnly(p, "marathon-pe", "till-3"); await p.wait(600); await open(p); await attach(p, PHOTOS.a); await attach(p, PHOTOS.b); await p.sees("2 photos attached"); await p.type("#slip-total-67000003", "0"); await submit.new(p); await p.sees(NOT_KEPT); } },

  { ...who, name: "card slip: Standard Bank report, start again from the library",
    old: async (p) => { await tillOnly(p, "marathon-pe", "till-3"); await p.wait(600); await attach(p, PHOTOS.a); await attach(p, PHOTOS.b); await attach(p, PHOTOS.c, LIBRARY); await p.sees("Photo attached"); await submit.old(p); await p.sees(NOT_KEPT); },
    new: async (p) => { await tillOnly(p, "marathon-pe", "till-3"); await p.wait(600); await open(p); await attach(p, PHOTOS.a); await attach(p, PHOTOS.b); await attach(p, PHOTOS.c, LIBRARY); await p.sees("Photo attached"); await submit.new(p); await p.sees(NOT_KEPT); } },

  { ...who, name: "card slip: SimplyBLU till, optional backup slip with a total",
    old: async (p) => { await set(p, "config/cardTerminals/67000003/source", "portal"); await tillOnly(p, "marathon-pe", "till-3"); await p.wait(600); await p.sees("comes automatically from SimplyBLU"); await p.say("Add a slip anyway (optional backup)"); await attach(p, PHOTOS.a); await p.type("#slip-total-67000003", "88"); await submit.old(p); await p.sees(NOT_KEPT); },
    new: async (p) => { await set(p, "config/cardTerminals/67000003/source", "portal"); await tillOnly(p, "marathon-pe", "till-3"); await p.wait(600); await open(p); await p.sees("comes automatically from SimplyBLU"); await p.tap("[data-act=backup]"); await attach(p, PHOTOS.a); await p.type("#slip-total-67000003", "88"); await submit.new(p); await p.sees(NOT_KEPT); } },

  // Self-check: the new app types another total. The test must catch it.
  { ...who, name: "card slip: a different total is caught", expect: "different",
    old: async (p) => { await tillOnly(p, "trophy", "till-2"); await p.wait(600); await attach(p, PHOTOS.a); await p.type("#slip-total-67000005", "1234.50"); await submit.old(p); await p.sees(NOT_KEPT); },
    new: async (p) => { await tillOnly(p, "trophy", "till-2"); await p.wait(600); await open(p); await attach(p, PHOTOS.a); await p.type("#slip-total-67000005", "99"); await submit.new(p); await p.sees(NOT_KEPT); } },
];
