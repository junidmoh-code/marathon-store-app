// P19-catalogue, the test helper's own jobs beside the lead's file (P19-catalogue.mjs): the name, receiving stock,
// the photo and box photo, the box tools, a perfume's printed barcode, the name clean-up, and the two lists' reads.
// WRITTEN, NOT RUN. Written against the lead's own newest P19 screens (branch newapp/P19-catalogue, f7f2f465).
// Everything is made up. The box search and the AI name run cost money in the real app: here they only ever reach
// the fakes (functions.js answers { ok: true }), and what is compared is the question that was asked.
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
const PHOTO = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "p19-photo-")), "made-up.png"); fs.writeFileSync(PHOTO, png([210, 120, 60]));
/** Gives the photo to the file box the last tapped button opened (press-page.js remembers which one asked). */
const give = async (p) => { const h = (await p.evaluateHandle(() => window.__fileAsk || null)).asElement(); if (!h) throw new Error("the button did not ask for a photo"); await h.uploadFile(PHOTO); await p.wait(2500); await p.settle(); };

/* ── the same steps in both apps ── */
const admin = { as: "super", role: "admin", size: "iphone", wait: 3000 };
const SHOE = "Velo Airstride 90 Sail Orange", PERFUME = "Atelier Nine Cedar Rain 50ml";   // seed.js NAMES; the shoe is held at Hub 1 only
const OLD_FIND = 'input[placeholder="Search name, code or photo number…"]', NEW_FIND = 'input[placeholder="Search name, code or photo number…"]';   // today's words since P19-catalogue-more.jsx
const O = {   // today: Admin > Products, the category's tab, the search box, the row
  open: async (p, name = SHOE, tab = null) => { if (tab) await p.say(`${tab} (`); await p.type(OLD_FIND, name); await p.say(name); },
};
const N = {   // new: Products > All Products, the same three
  list: async (p) => { await p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]"); await p.tap("[data-to='products.list']"); },
  open: async (p, name = SHOE, tab = null) => {
    await N.list(p); if (tab) await p.say(`${tab} (`);   // the category chips, "Perfume (n)", as today's pills
    await p.type(NEW_FIND, name); await p.tap(`[data-act=open-product][aria-label="${name}"]`);
  },
};
/** Puts `text` in place of what a box holds (both apps keep the old value when a box is tapped). */
const over = async (p, css, text, n = 0) => { await p.tap(css, n); await p.evaluate(() => document.activeElement.select()); await p.keyboard.type(text, { delay: 15 }); await p.settle(); };

// Receive `qty` of the first size the product has into a place. Label: the place's name on screen.
const oldReceive = async (p, id, label, qty) => { await p.say("Add re-order quantities"); await p.select("select", id); await p.type('input[type=number][placeholder="0"]', qty); await p.say(`Receive into ${label}`); await p.sees("Received 1 size"); };
// Today's app opens the label sheet by itself after a receipt (it makes the barcodes); the new app offers it as a button, tapped here.
const newReceive = async (p, label, qty) => { await p.say("Receive Stock"); await p.say("Receive Into"); await p.say(label, { in: ".nx-sheet__b" }); await p.type(".nx-fld--n input", qty); await p.tap("[data-act=receive]"); await p.sees("Received 1 size"); await p.tap("[data-act=print-labels]"); await p.wait(1500); };

// The name clean-up is a tool of AI Studio in both apps.
const studio = { as: "super", role: "ai_studio", size: "iphone", wait: 2500 };
const oldNames = async (p) => { await p.say("Name Cleanup"); await p.sees("AI Name Cleanup"); };
const newNames = async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.photos']"); await p.tap("[data-to='products.names']"); await p.sees("Name Clean-up"); };
const OLD_NAME = 'input[aria-label="Suggested name (editable)"]', NEW_NAME = "[data-testid=suggested-name]";

const PRINTED = "2000000000015";   // made up: an in-store number with a right check digit, on no real box
const printed = async (p) => { await p.type('input[aria-label="Printed barcode number from the box"]', PRINTED); await p.say("Set"); };

export const jobs = [
  // ── receiving stock on the product's page ──
  { ...admin, name: "product: receive two pairs into Hub 1",
    old: async (p) => { await O.open(p); await oldReceive(p, "hub1", "Hub 1", "2"); },
    new: async (p) => { await N.open(p); await newReceive(p, "Hub 1", "2"); } },
  { ...admin, name: "product: receive three pairs into Central",
    old: async (p) => { await O.open(p); await oldReceive(p, "central", "Central", "3"); },
    new: async (p) => { await N.open(p); await newReceive(p, "Central", "3"); } },

  // ── the name ──
  { ...admin, name: "product: change the name",
    old: async (p) => { await O.open(p); await p.tap("[data-testid=name-edit]"); await over(p, "[data-testid=name-input]", "Velo Airstride 90 Test Orange"); await p.tap("[data-testid=name-save]"); await p.sees("Saved."); },
    new: async (p) => { await N.open(p); await p.tap("[data-act=name-edit]"); await over(p, "[data-testid=name-input]", "Velo Airstride 90 Test Orange"); await p.tap("[data-act=name-save]"); await p.sees("Saved."); } },

  // ── prices, hubs, type ──
  { ...admin, name: "product: change the stock price, then the retail price",
    old: async (p) => { await O.open(p); for (const [n, v] of [[0, "700"], [1, "1499"]]) { await over(p, 'input[type=number][placeholder="—"]', v, n); await p.keyboard.press("Enter"); await p.settle(); } },
    new: async (p) => { await N.open(p); for (const [k, v] of [["stock", "700"], ["retail", "1499"]]) { await over(p, `[data-testid=${k}-price]`, v); await p.keyboard.press("Enter"); await p.settle(); } } },
  { ...admin, name: "product: add Hub 2, then take Hub 1 off",
    old: async (p) => { await O.open(p); await p.say("Hub 2"); await p.say("Hub 1"); },
    new: async (p) => { await N.open(p); await p.tap("[data-hub=hub2]"); await p.tap("[data-hub=hub1]"); } },
  { ...admin, name: "product: change the type to Clothing",
    old: async (p) => { await O.open(p); await p.say("Clothing"); },
    new: async (p) => { await N.open(p); await p.tap("[data-type=clothing]"); } },

  { ...admin, size: "desktop", name: "product on a computer: switch the shoebox option",
    old: async (p) => { await O.open(p); await p.say("Shoebox option"); },
    new: async (p) => { await N.open(p); await p.tap('[role=switch][aria-label="Shoebox Option"]'); } },

  // ── photos ──
  { ...admin, wait: 5000, name: "product: replace the photo, then undo it",
    old: async (p) => { await O.open(p); await p.say("Replace photo"); await give(p); await p.say("↶ Undo photo"); },
    new: async (p) => { await N.open(p); await p.tap("[data-act=replace-photo]"); await give(p); await p.tap("[data-act=undo-photo]"); } },
  { ...admin, name: "product: remove the photo",
    old: async (p) => { await O.open(p); await p.say("Remove photo"); },
    new: async (p) => { await N.open(p); await p.tap("[data-act=remove-photo]"); } },
  { ...admin, wait: 5000, name: "product: add a box photo, then remove it",
    old: async (p) => { await O.open(p); await p.say("＋ Add"); await give(p); await p.say("Remove"); },
    new: async (p) => { await N.open(p); await p.tap("[data-act=box-photo]"); await give(p); await p.tap("[data-act=remove-box-photo]"); } },
  { ...admin, name: "product: find box (the fake answers nothing)",
    old: async (p) => { await O.open(p); await p.tap("button[data-testid^=findbox-]"); },
    new: async (p) => { await N.open(p); await p.tap("[data-act=findbox]"); } },
  { ...admin, name: "product: upload a box and save it",
    old: async (p) => { await O.open(p); await p.tap("button[data-testid^=uploadbox-]"); await give(p); await p.tap("[data-testid^=uploadbox-save-]"); },
    new: async (p) => { await N.open(p); await p.tap("[data-act=box-upload]"); await give(p); await p.tap("[data-act=box-upload-save]"); } },

  // ── a perfume keeps the barcode printed on its box ──
  { ...admin, name: "product: give a perfume its printed barcode",
    old: async (p) => { await O.open(p, PERFUME, "Perfume"); await printed(p); },
    new: async (p) => { await N.open(p, PERFUME, "Perfume"); await printed(p); } },

  // ── the name clean-up ──
  { ...studio, name: "names: approve the first suggestion",
    old: async (p) => { await oldNames(p); await p.say("Approve"); },
    new: async (p) => { await newNames(p); await p.tap("[data-act=approve-name]"); } },
  { ...studio, name: "names: edit the first suggestion, then approve it",
    old: async (p) => { await oldNames(p); await over(p, OLD_NAME, "Northpeak Test Name"); await p.say("Approve"); },
    new: async (p) => { await newNames(p); await over(p, NEW_NAME, "Northpeak Test Name"); await p.tap("[data-act=approve-name]"); } },
  { ...studio, name: "names: reject the first suggestion",
    old: async (p) => { await oldNames(p); await p.say("Reject"); },
    new: async (p) => { await newNames(p); await p.tap("[data-act=reject-name]"); } },
  { ...studio, wait: 12000, name: "names: approve all (after the confirmation)",
    old: async (p) => { await oldNames(p); await p.say("Approve all ("); },
    new: async (p) => { await newNames(p); await p.tap("[data-act=approve-all]"); } },
  // "Generate suggestions" (names-run, a paid AI run) is never pressed, not even against the fake (lead S145E, 24 Dec).

  // ── reading ──
  { ...admin, name: "product: copy the style code",
    old: async (p) => { await O.open(p); await p.tap('button[title^="Tap to copy"]'); },
    new: async (p) => { await N.open(p); await p.tap("[data-copy]"); } },
  { ...admin, quiet: true, name: "list: another category, then a search that finds nothing",
    old: async (p) => { await p.say("Clothing ("); await p.type(OLD_FIND, "Essential Tee White"); await p.sees("Marathon Club Essential Tee White"); await over(p, OLD_FIND, "zzqx nothing"); await p.sees("No products match your search."); },
    new: async (p) => { await N.list(p); await p.say("Clothing ("); await p.type(NEW_FIND, "Essential Tee White"); await p.sees("Marathon Club Essential Tee White"); await over(p, NEW_FIND, "zzqx nothing"); await p.sees("No products match your search."); } },

  // Self-check: Hub 2 in the old app, Hub 3 in the new one. This must be caught.
  { ...admin, name: "self-check: another hub is caught", expect: "different",
    old: async (p) => { await O.open(p); await p.say("Hub 2"); },
    new: async (p) => { await N.open(p); await p.tap("[data-hub=hub3]"); } },
];
