// P01-shop, more jobs (S145T-TEST): a photo of the label, a suggested shoe tapped, Show More.
// Also holds the two made-up things other "-t" files borrow: a photo file and a camera picture with a code in it.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import zlib from "node:zlib";

/** A made-up photo: a 64 x 48 PNG of one colour, in the system's temporary folder. */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4), crc = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "newapp-t-"));
export function photo(name, rgb, w = 64, h = 48) {
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]), f = path.join(dir, `${name}.png`);
  fs.writeFileSync(f, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]));
  return f;
}

/** QR codes, 21 x 21, one hexadecimal number a row. Made once with the QR writer inside html5-qrcode and read back with its reader. */
export const QR = {
  "L-00054": "1fcb7f 105741 174b5d 17445d 17515d 104d41 1fd57f 700 154a12 eac4b 16c914 113c48 f4156 12a9 1fc2e4 104fb9 1752e5 174c6a 175d1d 104863 1fd175",
  "00020024": "1fd87f 105341 17535d 17445d 175d5d 104741 1fd57f 300 13f597 a1155 1460d1 15060c ac84b 1327 1fd1f6 105bb8 17576d 175b1c 17404f 1044d5 1fd206",
};
/** From now on this page's camera shows that code: only getUserMedia is replaced, the app's own reader does the reading. */
export const camera = (p, text) => p.evaluate((hex) => {
  const c = document.createElement("canvas"); c.width = 640; c.height = 480; const g = c.getContext("2d"), rows = hex.split(" ").map((x) => parseInt(x, 16)), n = 21, s = 10; let t = 0;
  const draw = () => { g.fillStyle = "#fff"; g.fillRect(0, 0, 640, 480); g.fillStyle = "#000"; rows.forEach((r, y) => { for (let x = 0; x < n; x++) if ((r >> (n - 1 - x)) & 1) g.fillRect((640 - n * s) / 2 + x * s, (480 - n * s) / 2 + y * s, s, s); }); g.fillStyle = t++ % 2 ? "#ddd" : "#eee"; g.fillRect(0, 0, 8, 8); };
  Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async () => { draw(); const stream = c.captureStream(15); setInterval(draw, 80); return stream; } });
}, QR[text]);

const shop = { as: "assistant", role: "assistant", size: "iphone" };
const TYPED = 'input[placeholder^="…or type the style number"]', SHOE = "Velo Airstride 90 Sail Orange";
const openOld = async (p) => { await p.tap("[data-testid=filter-button]"); await p.tap("[data-testid=split-camera]"); };
const openNew = async (p) => { await p.tap('.nx-nav [aria-label="Find by the tongue label"]'); await p.tap("[data-testid=label-reader] input"); };
const typed = async (p, code) => { await p.type(TYPED, code); await p.say("Set"); await p.wait(1500); };

// The label reader is one shared piece in both apps: its own hidden file box, beside its own button. The reading is the fake
// (it answers "ok" with nothing read), so both must say so and offer typing.
const LABEL = photo("label-a", [228, 226, 214]), OTHER = photo("label-b", [190, 205, 235]);
const photograph = async (p, file) => {
  const h = (await p.evaluateHandle(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Photograph the tongue label"))?.parentElement.querySelector("input[type=file]") || null)).asElement();
  if (!h) throw new Error("the label reader has no photo box");
  await h.uploadFile(file); await p.wait(2500); await p.sees("Nothing readable on that photo");
};

// Sixty made-up shoes more, so that "show me everything" is longer than its first page of 40. Copies of one the shop sells.
const more = async (p) => {
  await p.evaluate((name) => {
    const all = window.__qa.get("products"), like = Object.values(all).find((x) => x.name === name), next = { ...all };
    for (let i = 1; i <= 60; i++) { const id = `qa-extra-${String(i).padStart(2, "0")}`, x = { ...like, id, name: `Extra Shoe ${String(i).padStart(2, "0")}` }; for (const k of Object.keys(x)) if (/barcode|styleCode|sku/i.test(k)) delete x[k]; next[id] = x; }
    window.__qa.set("products", next);
  }, SHOE);
  await p.settle();
};
const extras = (p) => p.evaluate(() => (document.body.innerText.match(/Extra Shoe \d\d/g) || []).length);
const showMore = async (p, press) => {
  const before = await extras(p); await press(); const after = await extras(p);
  if (!(after > before)) throw new Error(`Show More showed nothing more (${before} made-up shoes before, ${after} after)`);
};

export const jobs = [
  { ...shop, name: "find by label: a photo of the label is read",
    old: async (p) => { await openOld(p); await photograph(p, LABEL); }, new: async (p) => { await openNew(p); await photograph(p, LABEL); } },
  { ...shop, name: "find by label: a suggested shoe is tapped and opens with its sizes", quiet: true,
    // The first row under the message: the old cards are the only role=button inside the finder's fixed page that say TAP.
    old: async (p) => { await openOld(p); await typed(p, "QA1000-100"); await p.say("TAP", { in: "[role=button]" }); await p.sees("Select a Size"); },
    new: async (p) => { await openNew(p); await typed(p, "QA1000-100"); await p.tap("[data-testid=label-result] [data-candidate] .nx-item__tap"); await p.sees("Select a Size"); } },
  { ...shop, name: "find by label: show more, with sixty more shoes", quiet: true,
    old: async (p) => { await more(p); await openOld(p); await typed(p, "QA1000-100"); await p.say("It's not one of these"); await showMore(p, () => p.say("Show more")); },
    new: async (p) => { await more(p); await openNew(p); await typed(p, "QA1000-100"); await p.tap("[data-act=show-all]"); await showMore(p, () => p.tap("[data-act=show-more]")); } },

  // Self-check: the new app is given another photo, so what is sent to be read differs.
  { ...shop, name: "self-check: another photo of a label", expect: "different",
    old: async (p) => { await openOld(p); await photograph(p, LABEL); }, new: async (p) => { await openNew(p); await photograph(p, OTHER); } },
];
