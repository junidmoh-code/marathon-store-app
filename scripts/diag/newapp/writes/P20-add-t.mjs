// P20-add, the test helper's own jobs beside the lead's file (P20-add.mjs, which adds a perfume): a shoe without a
// style code, a shoe with one, clothing, a shoe we already have, a name we already have, a printed barcode, and the
// Still Saving list. WRITTEN, NOT RUN. All names, codes and photos are made up; the server is the fake one.
//
// What the made-up data cannot reach today (told in map/P20.tsv): the gate's "found", "we already have this shoe" and
// "couldn't check" answers (no fake answer for resolveStyleCode), a refused or waiting save, and Share Out, which
// today opens only for a product with no category at all (components/stock/intakeKinds.js).
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import zlib from "node:zlib";

/* ── a made-up photo: a w×h PNG of one colour, in the system's temporary folder (as P03-cardslip.mjs) ── */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4), crc = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
function png([r, g, b], w = 320, h = 240) {
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}
const PHOTO = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "p20-photo-")), "made-up.png"); fs.writeFileSync(PHOTO, png([60, 140, 200]));
/** Gives the photo to the file box the last tapped button opened (press-page.js remembers which one asked). */
const give = async (p) => { const h = (await p.evaluateHandle(() => window.__fileAsk || null)).asElement(); if (!h) throw new Error("the button did not ask for a photo"); await h.uploadFile(PHOTO); await p.wait(2500); await p.settle(); };

const admin = { as: "super", role: "admin", size: "iphone", wait: 4000 };
const NAME = 'input[placeholder="e.g. Nike Air Force 1 Triple White"]', CODE = 'input[placeholder="CT8527-016"]', NO_CODE_NAME = 'input[placeholder="e.g. Gucci Ace Leather Sneaker"]';
const PRINTED = "2000000000015";   // made up: an in-store number with a right check digit, on no real box

const O = {   // today: Admin > Products > Add Product
  start: async (p, key) => { await p.say("Add Product"); await p.select('select[aria-label="Product category"]', key); await p.say("Continue"); },
  into: async (p, id) => { const all = await p.$$("select"); await all[all.length - 1].select(id); await p.settle(); },   // category, then "Receive into"
  size: (p, s) => p.say(s),
  qty: (p, s, n) => p.type(s === "Quantity" ? 'input[aria-label="Quantity received"]' : `input[aria-label="Quantity received, size ${s}"]`, n),   // one size: today's box is "Quantity received"
  photo: async (p) => { await p.say("Choose from photos"); await give(p); },
  save: async (p, name) => { await p.say("Save Product"); await p.sees(name); },
};
// A picker's sheet with more than 12 choices draws only the rows near the top until something is typed in its
// Search box (parts/fields.jsx ChoiceList, LongList): type the label there first, then tap it in the sheet.
const pick = async (p, label) => { if (await p.$(".nx-sheet__b .nx-choice__q input")) await p.type(".nx-sheet__b .nx-choice__q input", label); await p.say(label, { in: ".nx-sheet__b" }); };
/** Waits (up to 10 s) until one of these words is on the screen; says which, or null. */
const shown = (p, words) => p.evaluate((w) => document.body.innerText.includes(w), words);
const until = async (p, ...words) => { for (let t = 0; t < 10000; t += 500) { for (const w of words) if (await shown(p, w)) return w; await p.wait(500); } return null; };
const N = {   // new: Products > Add Product
  start: async (p, label) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.add']"); await p.say("Category"); await pick(p, label); await p.tap("[data-act=continue]"); },
  into: async (p, label) => { await p.say("Receive Into"); await pick(p, label); },
  size: (p, s) => p.tap(`.nx-sz[data-size="${s}"]`),
  qty: (p, s, n) => p.type(`input[data-qty="${s}"]`, n),
  photo: async (p) => { await p.tap("[data-act=choose-photo]"); await give(p); },
  save: async (p) => { await p.tap("[data-act=save]"); await p.sees("Saved."); },
};
const CAP = "Testing Cap Plain Teal", oldCap = async (p) => { await O.start(p, "caps-beanies"); await p.type(NAME, CAP); await O.into(p, "hub2"); await O.qty(p, "Quantity", "4"); await O.save(p, CAP); };
const newCap = async (p) => { await N.start(p, "Caps & Beanies"); await p.type(NAME, CAP); await N.into(p, "Hub 2"); await N.qty(p, "_", "4"); await N.save(p); };

export const jobs = [
  { ...admin, name: "add a shoe without a style code, with its photo, two sizes into Hub 1",
    old: async (p) => {
      await O.start(p, "sneakers"); await p.say("This shoe has no style code"); await p.type(NO_CODE_NAME, "Testing Runner Plain Teal"); await p.say("Search existing products");
      await p.say("This shoe has no style code at all"); await p.say("Add without a style code");
      await O.photo(p); await O.into(p, "hub1"); await O.size(p, "6"); await O.size(p, "7"); await O.qty(p, "6", "2"); await O.qty(p, "7", "1"); await O.save(p, "Testing Runner Plain Teal");
    },
    new: async (p) => {
      await N.start(p, "Sneakers"); await p.tap("[data-act=no-code]"); await p.type(NO_CODE_NAME, "Testing Runner Plain Teal"); await p.tap("[data-act=dup-search]");
      await p.say("This shoe has no style code at all", { in: ".nx-sheet__b" }); await p.tap("[data-act=bypass]");
      await N.photo(p); await N.into(p, "Hub 1"); await N.size(p, "6"); await N.size(p, "7"); await N.qty(p, "6", "2"); await N.qty(p, "7", "1"); await N.save(p);
    } },
  { ...admin, name: "add a shoe with a style code nobody knows",
    old: async (p) => {
      await O.start(p, "sneakers"); await p.type(CODE, "ZK4321-010"); await p.say("Continue"); await p.say("Enter the details"); await p.type(NAME, "Testing Court Plain Amber");
      await O.photo(p); await O.into(p, "hub1"); await O.size(p, "8"); await O.qty(p, "8", "3"); await O.save(p, "Testing Court Plain Amber");
    },
    new: async (p) => {
      await N.start(p, "Sneakers"); await p.type(CODE, "ZK4321-010"); await p.tap("[data-act=lookup]"); await p.tap("[data-act=details]"); await p.type(NAME, "Testing Court Plain Amber");
      await N.photo(p); await N.into(p, "Hub 1"); await N.size(p, "8"); await N.qty(p, "8", "3"); await N.save(p);
    } },
  { ...admin, name: "add clothing with prices, one size received and one at zero",
    old: async (p) => {
      await O.start(p, "t-shirts"); await p.type(NAME, "Testing Tee Plain Teal"); await O.into(p, "hub2"); await O.size(p, "M"); await O.size(p, "L"); await O.qty(p, "M", "5"); await O.qty(p, "L", "0");
      await p.type('input[placeholder="Stock price (R)"]', "120"); await p.type('input[placeholder="Retail price (R)"]', "299"); await O.save(p, "Testing Tee Plain Teal");
    },
    new: async (p) => {
      await N.start(p, "T-Shirts"); await p.type(NAME, "Testing Tee Plain Teal"); await N.into(p, "Hub 2"); await N.size(p, "M"); await N.size(p, "L"); await N.qty(p, "M", "5"); await N.qty(p, "L", "0");
      await p.tap('input[placeholder="0.00"]', 0); await p.keyboard.type("120", { delay: 15 }); await p.settle(); await p.tap('input[placeholder="0.00"]', 1); await p.keyboard.type("299", { delay: 15 }); await p.settle(); await N.save(p);
    } },
  // seed.js: Velo Airstride 90 Sail Orange carries QA1002-102, so the gate offers it; stock is then received on its page.
  { ...admin, name: "type the code of a shoe we have, add stock to it instead",
    old: async (p) => {
      await O.start(p, "sneakers"); await p.type(CODE, "QA1002-102"); await p.say("Continue"); await p.say("ADD STOCK →");
      await p.say("Add re-order quantities"); await p.select("select", "hub1"); await p.type('input[type=number][placeholder="0"]', "2"); await p.say("Receive into Hub 1"); await p.sees("Received 1 size");
    },
    new: async (p) => {
      await N.start(p, "Sneakers"); await p.type(CODE, "QA1002-102"); await p.tap("[data-act=lookup]"); await p.tap("[data-candidate] .nx-item__tap");
      await p.say("Receive Stock"); await N.into(p, "Hub 1"); await p.type(".nx-fld--n input", "2"); await p.tap("[data-act=receive]"); await p.sees("Received 1 size");
    } },
  // What was typed in the form (place and quantity) travels to the product's own page.
  { ...admin, name: "type a name we have, use that product, receive what was typed",
    old: async (p) => { await O.start(p, "caps-beanies"); await O.into(p, "hub2"); await O.qty(p, "Quantity", "3"); await p.type(NAME, "Marathon Club Six Panel Cap Navy"); await p.say("USE THIS →"); await p.say("Receive into Hub 2"); await p.sees("Received 1 size"); },
    new: async (p) => { await N.start(p, "Caps & Beanies"); await N.into(p, "Hub 2"); await N.qty(p, "_", "3"); await p.type(NAME, "Marathon Club Six Panel Cap Navy"); await p.tap("[data-candidate] .nx-item__tap"); await p.tap("[data-act=receive]"); await p.sees("Received 1 size"); } },
  { ...admin, name: "add a perfume with the barcode printed on its box",
    old: async (p) => { await O.start(p, "perfumes"); await p.type(NAME, "Testing Scent Plain Teal 50ml"); await p.type('input[aria-label="Printed barcode number from the box"]', PRINTED); await p.say("Set"); await O.into(p, "hub2"); await O.qty(p, "Quantity", "2"); await O.save(p, "Testing Scent Plain Teal 50ml"); },
    new: async (p) => { await N.start(p, "Perfumes"); await p.type(NAME, "Testing Scent Plain Teal 50ml"); await p.type('input[placeholder="…or type the number"]', PRINTED); await p.say("Set"); await N.into(p, "Hub 2"); await N.qty(p, "_", "2"); await N.save(p); } },
  { ...admin, name: "still saving: add a cap, then hide its finished line",
    old: async (p) => { await oldCap(p); await until(p, "Hide"); await p.say("Hide"); },   // the row says Hide once the server has it
    new: async (p) => { await newCap(p); await p.tap("[data-to='products.add.saving']"); await p.sees(CAP); await p.tap("[data-act=dismiss]"); } },
  // Today the product list itself asks the server for saves that need a person (productSaveIssues).
  { ...admin, quiet: true, name: "still saving: open the list, saves needing a person are asked for",
    old: async (p) => { await p.sees("Add Product"); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.list']"); await p.tap("[data-to='products.add.saving']"); } },

  // C198: the name is in the catalogue already, and a new product is made all the same.
  { ...admin, name: "type a name we have, none of these, save it as a new product",
    old: async (p) => { await O.start(p, "caps-beanies"); await O.into(p, "hub2"); await O.qty(p, "Quantity", "3"); await p.type(NAME, "Marathon Club Six Panel Cap Navy"); await p.say("None of these — create new"); await O.save(p, "Marathon Club Six Panel Cap Navy"); },
    new: async (p) => { await N.start(p, "Caps & Beanies"); await N.into(p, "Hub 2"); await N.qty(p, "_", "3"); await p.type(NAME, "Marathon Club Six Panel Cap Navy"); await p.tap("[data-act=create-new]"); await N.save(p); } },
  // Self-check: four caps in the old app, five in the new one. This must be caught.
  { ...admin, name: "self-check: another quantity is caught", expect: "different",
    old: oldCap,
    new: async (p) => { await N.start(p, "Caps & Beanies"); await p.type(NAME, CAP); await N.into(p, "Hub 2"); await N.qty(p, "_", "5"); await N.save(p); } },
];
