// P23-publish, the jobs P23-publish.mjs does not have (S145T-TEST). They write publishing INTENTS into the made-up
// database only: nothing reaches a shop, and no job touches AI Studio (a paid generation).
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import zlib from "node:zlib";

/* ── a made-up photo: a small PNG of one colour ── */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4), crc = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
function png([r, g, b], w = 64, h = 48) {
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;   // 8 bits, RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}
const PHOTO = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "p23-photo-")), "made-up.png"); fs.writeFileSync(PHOTO, png([210, 180, 90]));
const attach = async (p, css) => { const h = await p.$(css); if (!h) throw new Error(`no ${css} on the screen`); await h.uploadFile(PHOTO); await p.wait(2500); };

const pub = { as: "super", role: "shopify_publish", size: "iphone" };
// The first live product has no price, so no RRP is offered on it: the RRP job opens one that has a price.
const priced = (p) => p.tap('[aria-label="Open Court Classic Black Gum"]');
const O = {
  open: (p) => p.tap('[role=button][tabindex="0"][aria-label^="Open "]'),
  search: (p, t) => p.type('input[placeholder^="Search the original name"]', t),
  tick: (p, n) => p.tap('input[type=checkbox][aria-label$="for batch publish"]:not([disabled])', n),
  live: async (p) => { await p.say("Publish selected…"); await p.say("Put 1 live"); await p.sees("publish intent"); },
};
const N = {
  open: (p) => p.tap(".nx-item__tap"),
  search: (p, t) => p.type(".nx-search input", t),
  tick: (p, n) => p.tap("[data-act=select]:not([disabled])", n),
  live: async (p) => { await p.tap("[data-act=batch]"); await p.tap("[data-act=batch-live]"); await p.sees("publish intent"); },
};
// The made-up storage gives back an address that is not the shop's own, so both apps upload the photo and then refuse
// to put it on the list. What is compared: the server's answer about the photo, the upload, and the refusal.
const REFUSED = "own Firebase Storage files";

export const jobs = [
  { ...pub, name: "tick one product, clear, tick it again and publish it",
    old: async (p) => { await O.tick(p, 0); await p.say("Clear"); await O.tick(p, 0); await O.live(p); },
    new: async (p) => { await N.tick(p, 0); await p.say("Clear", { in: "[data-testid=batch-bar]" }); await N.tick(p, 0); await N.live(p); } },
  { ...pub, name: "choose a department and a shelf, then grade the first product there",
    old: async (p) => { await p.say("Clothing"); await p.say("T-Shirts"); await p.say("Excellent"); },
    new: async (p) => { await p.say("Clothing"); await p.say("T-Shirts"); await p.tap("[data-act=grade]"); } },
  { ...pub, name: "search by the original name, then grade what is found",
    old: async (p) => { await O.search(p, "Hoodie"); await p.say("Excellent"); },
    new: async (p) => { await N.search(p, "Hoodie"); await p.tap("[data-act=grade]"); } },
  { ...pub, name: "a live product: choose the 65% RRP",
    old: async (p) => { await p.say("Live"); await priced(p); await p.say("70%"); await p.say("65%"); },
    new: async (p) => { await p.say("Live", { in: '[aria-label="Which products"]' }); await priced(p); await p.tap("[data-act=rrp-70]"); await p.tap("[data-act=rrp-65]"); } },
  { ...pub, name: "add a photo from the gallery: uploaded, then refused because the made-up address is not the shop's",
    old: async (p) => { await O.open(p); await attach(p, "input[type=file][multiple]"); await p.sees(REFUSED); },
    new: async (p) => { await N.open(p); await attach(p, "input[type=file][multiple]"); await p.sees(REFUSED); } },
  { ...pub, name: "take a photo: uploaded, then refused because the made-up address is not the shop's",
    old: async (p) => { await O.open(p); await attach(p, 'input[type=file][capture][accept="image/*"]'); await p.sees(REFUSED); },
    new: async (p) => { await N.open(p); await attach(p, 'input[type=file][capture][accept="image/*"]'); await p.sees(REFUSED); } },
  { ...pub, name: "open a product and change nothing: the same reads", quiet: true,
    old: async (p) => { await O.open(p); await p.sees("RRP on the website"); },
    new: async (p) => { await N.open(p); await p.sees("RRP on the website"); } },

  { ...pub, name: "self-check: publishing another product must be caught", expect: "different",
    old: async (p) => { await O.tick(p, 0); await O.live(p); },
    new: async (p) => { await N.tick(p, 1); await N.live(p); } },
];
