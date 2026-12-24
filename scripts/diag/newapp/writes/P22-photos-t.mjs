// P22-photos, the rest (S145T-TEST): the jobs the package's own file (P22-photos.mjs) leaves out. AI Studio, Photo
// Replacement, Concrete Products, All Products, Style Kit, House Styles.
// Generate, Regenerate and Make Plate are pressed here ONLY because every callable is a fake (signal-studio/functions.js):
// nothing is made, nothing is paid. The photos uploaded are small made-up files of one colour, written to the system's
// temporary folder.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import zlib from "node:zlib";

/* a made-up photo: a 640×480 PNG of one colour */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4), crc = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
const png = (rgb, w = 640, h = 480) => {
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;   // 8 bits, RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "p22-photo-"));
const file = (name, rgb) => { const f = path.join(dir, `${name}.png`); fs.writeFileSync(f, png(rgb)); return f; };
const PHOTOS = { a: file("photo-a", [230, 230, 220]), b: file("photo-b", [200, 210, 240]) };

const owner = { as: "super", size: "iphone" };
const studio = { ...owner, role: "ai_studio" };
const open = async (p, key) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
const photos = (p) => open(p, "products.photos");
/** A file into the page's own file input. */
const attach = async (p, file, css) => { const h = await p.$(css); if (!h) throw new Error(`no ${css} on the screen`); await h.uploadFile(file); await p.wait(1500); };
/** One choice of an old drop-down list. */
const choose = async (p, css, value) => { const h = await p.$(css); if (!h) throw new Error(`no ${css} on the screen`); await h.select(value); await p.settle(); };
/** Types at the END of a box that already has words (a tap puts the cursor wherever the finger lands). */
const addTo = async (p, css, text) => { await p.tap(css); await p.evaluate(() => { const e = document.activeElement; e.setSelectionRange(e.value.length, e.value.length); }); await p.keyboard.type(text, { delay: 15 }); await p.settle(); };
const leaveBox = async (p) => { await p.evaluate(() => document.activeElement.blur()); await p.wait(900); };
/** A row of the new app that opens a list of choices, then one choice. */
const pick = async (p, row, choice) => { await p.say(row); await p.say(choice, { in: ".nx-choice" }); await p.wait(500); };

// ── AI Studio ──
const SHEET = "[role=dialog]", MODAL = "div[style*='z-index: 10000']", FIND = "[placeholder^='Search products by name']";
const BAG = "Northpeak Everyday Backpack Black", TEE = "Marathon Club Essential Tee White";
const GO = { old: "[data-testid=stage-go]", new: "[data-act=stage-go]" };
const go = async (p, side) => { await p.tap(GO[side]); await p.wait(1500); };
const browse = {
  old: async (p, text) => { await p.say("Choose products"); await p.say("Browse categories"); await p.type(FIND, text); },
  new: async (p, text) => { await p.tap("[data-act=choose]"); await p.say("Browse Categories", { in: SHEET }); await p.type(FIND, text); },
};
const regen = {
  old: (p) => p.say("Regenerate", { n: 0 }),
  new: async (p) => { await p.tap("[data-act=regenerate]", 0); await p.wait(500); },
};

// ── Style Kit ──
const kit = {
  old: (p) => p.say("Style Kit"),
  new: async (p) => { await photos(p); await p.tap("[data-to='products.settings.stylekit']"); await p.wait(500); },
};
const clothingKit = {
  old: async (p) => { await kit.old(p); await p.say("Clothing ·"); },
  new: async (p) => { await kit.new(p); await p.say("Clothing", { in: "button.nx-row[aria-pressed]" }); },
};
const REFS = "input[type=file][multiple]";
const PRODUCT = "input[placeholder^='Find a product to put in']";
const answer = (p, name) => p.evaluate((name) => { window.prompt = () => name; }, name);   // what the person types in the question

// ── Concrete ──
const concrete = { ...owner, hash: "#concrete-products" };
const SWITCH = "[data-pid] [role=switch]";
const openConcrete = (p) => open(p, "products.concrete");
const all = { ...owner, role: "admin", store: { marathon_admin_section: "all-products" } };
const openAll = async (p) => { await open(p, "products.list"); await p.tap("[aria-label='Other product lists']"); await p.say("All Products", { in: "[role=menu]" }); await p.wait(600); };

// ── House Styles ──
const styles = { ...owner, hash: "#house-styles" };
const REF = "[aria-label='Open Clothing reference 1']";
const concreteHouse = { old: (p) => p.tap("[data-testid=house-concrete]"), new: (p) => p.say("Concrete", { in: ".nx-seg" }) };
// The Concrete House Style panel: today inside Publishing > Concrete, in the new app on House Styles.
const publish = { ...owner, role: "shopify_publish" };
const panel = {
  // The same way in both apps: the new app's panel lives on House Styles, and opening House Styles' Concrete side reads
  // houseStyles {get} and concretePlates {get} in BOTH apps. So the old side opens it too (as a person would look
  // at the plates first), then goes back to Publishing > Concrete for the panel. Reads only; the writes compared are
  // the panel's.
  old: async (p) => {
    await p.evaluate(() => { window.location.hash = "#house-styles"; }); await p.settle(700); await concreteHouse.old(p); await p.wait(800);
    await p.evaluate(() => { window.location.hash = ""; }); await p.settle(700);
    await p.say("Concrete ·"); await p.say("House Style — Concrete"); await p.wait(500);
  },
  new: async (p) => { await p.evaluate(() => { window.location.hash = "#house-styles"; }); await p.settle(700); await concreteHouse.new(p); await p.tap("[data-act=open-house-style]"); await p.wait(500); },
};

export const jobs = [
  // ── AI Studio: the review queue ──
  { ...studio, name: "photo studio: Approve all",
    old: async (p) => { await p.say("Approve all ("); await p.wait(2500); },
    new: async (p) => { await photos(p); await p.tap("[data-act=approve-all]"); await p.wait(2500); } },
  { ...studio, name: "photo studio: keep the first as an extra angle, then remove that angle",
    old: async (p) => { await p.say("Keep angle", { n: 0 }); await p.wait(900); await p.tap("[aria-label='Remove extra angle']"); await p.wait(900); },
    new: async (p) => { await photos(p); await p.tap("[data-act=keep-angle]", 0); await p.wait(900); await p.tap("[aria-label='Remove extra angle']"); await p.wait(900); } },
  { ...studio, name: "photo studio: Download the first photo",
    old: async (p) => { await p.say("Download", { n: 0 }); await p.wait(1500); },
    new: async (p) => { await photos(p); await p.tap("[data-act=download]", 0); await p.wait(1500); } },
  { ...studio, name: "photo studio: open the first new photo large", quiet: true,
    old: async (p) => { await p.tap("img[style*='zoom-in']", 1); await p.wait(700); },
    new: async (p) => { await photos(p); await p.tap("[aria-label='After: show larger']", 0); await p.wait(700); } },

  // ── AI Studio: the picker and Generate (the fake generateProductPhotos) ──
  { ...studio, name: "photo studio: browse, find a bag, Generate it",
    old: async (p) => { await browse.old(p, "Backpack"); await p.say(BAG); await p.say("Generate 1 selected"); await go(p, "old"); },
    new: async (p) => { await browse.new(p, "Backpack"); await p.say(BAG, { in: SHEET }); await p.tap("[data-act=generate-selected]"); await go(p, "new"); } },
  { ...studio, name: "photo studio: high quality with OpenAI, find a tee, Generate it",
    old: async (p) => { await choose(p, "select[title^='OpenAI image quality']", "high"); await choose(p, "select[title^='Engine']", "openai"); await browse.old(p, "Essential Tee White"); await p.say(TEE); await p.say("Generate 1 selected"); await go(p, "old"); },
    new: async (p) => { await photos(p); await pick(p, "Quality", "High"); await pick(p, "Engine", "OpenAI"); await browse.new(p, "Essential Tee White"); await p.say(TEE, { in: SHEET }); await p.tap("[data-act=generate-selected]"); await go(p, "new"); } },
  { ...studio, name: "photo studio: house style, a tee, close the picker, Generate from the page",
    old: async (p) => { await p.say("⌗ House style"); await browse.old(p, "Essential Tee White"); await p.say(TEE); await p.say("Close picker"); await p.say("Generate 1 picked"); await go(p, "old"); },
    new: async (p) => { await photos(p); await p.say("House Style", { in: ".nx-seg" }); await browse.new(p, "Essential Tee White"); await p.say(TEE, { in: SHEET }); await p.tap("[role=dialog] [aria-label=Close]"); await p.wait(700); await p.tap("[data-act=generate]"); await go(p, "new"); } },
  { ...studio, name: "photo studio: Recent with the already-done ones, Select all, Generate",
    old: async (p) => { await p.say("Choose products"); await p.tap("input[type=checkbox]"); await p.say("+ Select all"); await p.say("Generate 8 selected"); await go(p, "old"); },
    new: async (p) => { await photos(p); await p.tap("[data-act=choose]"); await p.tap("[aria-label='Include Already-Done Products']"); await p.say("Select All 8", { in: SHEET }); await p.tap("[data-act=generate-selected]"); await go(p, "new"); } },
  { ...studio, name: "photo studio: pick a bag, Clear, close: nothing is asked for", quiet: true,
    old: async (p) => { await browse.old(p, "Backpack"); await p.say(BAG); await p.say("Clear"); await p.say("Close picker"); },
    new: async (p) => { await browse.new(p, "Backpack"); await p.say(BAG, { in: SHEET }); await p.say("Clear", { in: SHEET }); await p.tap("[role=dialog] [aria-label=Close]"); } },
  { ...studio, name: "photo studio: the stage sheet, Cancel: nothing is made",
    old: async (p) => { await browse.old(p, "Backpack"); await p.say(BAG); await p.say("Generate 1 selected"); await p.tap("[data-testid=stage-cancel]"); await p.wait(700); },
    new: async (p) => { await browse.new(p, "Backpack"); await p.say(BAG, { in: SHEET }); await p.tap("[data-act=generate-selected]"); await p.wait(700); await p.tap("[role=dialog][aria-label='Photo stages'] [aria-label=Close]"); await p.wait(700); } },

  // ── AI Studio: Regenerate ──
  { ...studio, name: "photo studio: Regenerate the first as it is",
    old: async (p) => { await regen.old(p); await p.say("✦ Regenerate at"); await go(p, "old"); },
    new: async (p) => { await photos(p); await regen.new(p); await p.tap("[data-act=regenerate-go]"); await go(p, "new"); } },
  { ...studio, name: "photo studio: Regenerate with Gemini, a fix, a comment, and keep the old photo",
    old: async (p) => { await regen.old(p); await p.say("Gemini", { in: MODAL }); await p.say("Blurry", { in: MODAL }); await addTo(p, `${MODAL} textarea`, " Sole must be white"); await p.tap(`${MODAL} input[type=checkbox]`); await p.say("✦ Regenerate at"); await go(p, "old"); },
    new: async (p) => { await photos(p); await regen.new(p); await p.say("Gemini", { in: SHEET }); await p.say("Blurry", { in: SHEET }); await addTo(p, `${SHEET} textarea`, " Sole must be white"); await p.tap(`${SHEET} [role=checkbox]`); await p.tap("[data-act=regenerate-go]"); await go(p, "new"); } },
  { ...studio, name: "photo studio: house style, Regenerate, add a box photo, regenerate",
    old: async (p) => { await p.say("⌗ House style"); await regen.old(p); await attach(p, PHOTOS.a, `${MODAL} input[type=file]`); await p.say("⌗ Regenerate in house style"); await go(p, "old"); },
    new: async (p) => { await photos(p); await p.say("House Style", { in: ".nx-seg" }); await regen.new(p); await attach(p, PHOTOS.a, `${SHEET} input[type=file]`); await p.tap("[data-act=regenerate-go]"); await go(p, "new"); } },

  // ── Photo Replacement ──
  { ...owner, hash: "#photo-replacement", store: { "qa.more": "photo-queue" }, name: "photo replacement: a new photo from the camera",
    old: async (p) => { await p.tap("[data-testid=pr-camera]"); await attach(p, PHOTOS.a, "[data-testid=pr-camera-input]"); await p.wait(1500); },
    new: async (p) => { await open(p, "products.photos.replace"); await p.tap("[data-testid=pr-camera]"); await attach(p, PHOTOS.a, "[data-testid=pr-camera-input]"); await p.wait(1500); } },
  { ...owner, hash: "#photo-replacement", store: { "qa.more": "photo-queue" }, name: "photo replacement: a new photo from the library",
    old: async (p) => { await p.tap("[data-testid=pr-library]"); await attach(p, PHOTOS.b, "[data-testid=pr-library-input]"); await p.wait(1500); },
    new: async (p) => { await open(p, "products.photos.replace"); await p.tap("[data-testid=pr-library]"); await attach(p, PHOTOS.b, "[data-testid=pr-library-input]"); await p.wait(1500); } },
  { ...owner, hash: "#photo-replacement", store: { "qa.more": "photo-queue" }, name: "photo replacement: skip the first, use the next one's photo",
    old: async (p) => { await p.tap("[data-testid=pr-skip]"); await p.tap("[data-testid=pr-keep]"); await p.wait(900); },
    new: async (p) => { await open(p, "products.photos.replace"); await p.tap("[data-testid=pr-skip]"); await p.tap("[data-testid=pr-keep]"); await p.wait(900); } },
  { ...owner, hash: "#photo-replacement", store: { "qa.more": "photo-queue" }, name: "photo replacement: tap the second of Up Next, use its photo",
    old: async (p) => { await p.tap("[data-testid=pr-upnext-row]", 1); await p.tap("[data-testid=pr-keep]"); await p.wait(900); },
    new: async (p) => { await open(p, "products.photos.replace"); await p.tap("[data-testid=pr-upnext-row]", 1); await p.wait(700); await p.tap("[data-testid=pr-keep]"); await p.wait(900); } },

  // ── Concrete Products ──
  { ...concrete, name: "concrete products: switch the first on",
    old: async (p) => { await p.tap(SWITCH, 0); await p.wait(900); },
    new: async (p) => { await openConcrete(p); await p.tap(SWITCH, 0); await p.wait(900); } },
  { ...concrete, name: "concrete products: switch the first on, then Undo",
    old: async (p) => { await p.tap(SWITCH, 0); await p.wait(900); await p.say("Undo"); await p.wait(900); },
    new: async (p) => { await openConcrete(p); await p.tap(SWITCH, 0); await p.wait(900); await p.say("Undo"); await p.wait(900); } },
  { ...concrete, name: "concrete products: find a tee, switch it on and off again",
    old: async (p) => { await p.type("[placeholder^='Search name']", "Essential Tee White"); await p.tap(SWITCH, 0); await p.wait(900); await p.tap(SWITCH, 0); await p.wait(900); },
    new: async (p) => { await openConcrete(p); await p.type("[placeholder^='Search name']", "Essential Tee White"); await p.tap(SWITCH, 0); await p.wait(900); await p.tap(SWITCH, 0); await p.wait(900); } },

  // ── All Products (Admin) ──
  { ...all, name: "all products: select two, Add to Concrete, Yes",
    old: async (p) => { await p.tap("input[type=checkbox]", 0); await p.tap("input[type=checkbox]", 1); await p.say("Add to Concrete"); await p.say("Yes, add 2"); await p.wait(900); },
    new: async (p) => { await openAll(p); await p.tap(".nx-item__tap", 0); await p.tap(".nx-item__tap", 1); await p.tap("[data-act=add-concrete]"); await p.say("Yes, Add 2"); await p.wait(900); } },
  { ...all, name: "all products: switch the first on, select it, Remove from Concrete, Yes",
    old: async (p) => { await p.tap("[role=switch]", 0); await p.wait(900); await p.tap("input[type=checkbox]", 0); await p.say("Remove from Concrete"); await p.say("Yes, remove 1"); await p.wait(900); },
    new: async (p) => { await openAll(p); await p.tap("[role=switch]", 0); await p.wait(900); await p.tap(".nx-item__tap", 0); await p.tap("[data-act=remove-concrete]"); await p.say("Yes, Remove 1"); await p.wait(900); } },
  { ...all, name: "all products: select one, Add to Concrete, Cancel: nothing is saved", quiet: true,
    old: async (p) => { await p.tap("input[type=checkbox]", 0); await p.say("Add to Concrete"); await p.say("Cancel", { in: "[role=dialog]" }); },
    new: async (p) => { await openAll(p); await p.tap(".nx-item__tap", 0); await p.tap("[data-act=add-concrete]"); await p.say("Cancel", { in: "[role=alertdialog]" }); } },

  // ── Style Kit ──
  { ...studio, name: "style kit: add a sub-category, then delete it",
    old: async (p) => { await kit.old(p); await answer(p, "Trucker"); await p.say("＋ Sub-category under"); await p.wait(900); await p.say("Delete Trucker"); await p.wait(900); },
    new: async (p) => { await kit.new(p); await answer(p, "Trucker"); await p.tap("[data-act=add-subkit]"); await p.wait(900); await p.tap("[data-act=delete-subkit]"); await p.wait(900); } },
  { ...studio, name: "style kit: the first category goes to Caps",
    old: async (p) => { await kit.old(p); await p.say("Show categories"); await choose(p, "select", "caps"); await p.wait(700); },
    new: async (p) => { await kit.new(p); await p.tap("[aria-label='Categories → Kits']"); await p.tap("button.nx-row[aria-haspopup=dialog]", 0); await p.say("Caps", { in: ".nx-choice" }); await p.wait(700); } },
  { ...studio, name: "style kit: add a reference photo, switch it off",
    old: async (p) => { await kit.old(p); await attach(p, PHOTOS.a, REFS); await p.say("✓ Enabled"); await p.wait(700); },
    new: async (p) => { await kit.new(p); await attach(p, PHOTOS.a, REFS); await p.tap("[data-ref] [role=switch]"); await p.wait(700); } },
  { ...studio, name: "style kit: add a reference photo, move it to Caps",
    old: async (p) => { await kit.old(p); await attach(p, PHOTOS.a, REFS); await choose(p, "select[title^='Move this photo']", "caps"); await p.wait(700); },
    new: async (p) => { await kit.new(p); await attach(p, PHOTOS.a, REFS); await pick(p, "Move to Kit", "Caps"); } },
  { ...studio, name: "style kit: add a reference photo, delete it",
    old: async (p) => { await kit.old(p); await attach(p, PHOTOS.a, REFS); await p.tap("[aria-label='Delete reference']"); await p.wait(700); },
    new: async (p) => { await kit.new(p); await attach(p, PHOTOS.a, REFS); await p.tap("[aria-label='Delete reference']"); await p.wait(700); } },
  { ...studio, name: "style kit: a clothing reference, labelled jacket",
    old: async (p) => { await clothingKit.old(p); await attach(p, PHOTOS.b, REFS); await choose(p, "select[title^='Garment-type label']", "jacket"); await p.wait(700); },
    new: async (p) => { await clothingKit.new(p); await attach(p, PHOTOS.b, REFS); await pick(p, "Label", "jacket"); } },
  { ...studio, name: "style kit: put a product in this kit, then take it out",
    old: async (p) => { await kit.old(p); await p.type(PRODUCT, "Everyday Backpack"); await p.say("Put in Sneakers"); await p.wait(700); await p.tap("[aria-label=Unassign]"); await p.wait(700); },
    new: async (p) => { await kit.new(p); await p.type(PRODUCT, "Everyday Backpack"); await p.say("Put in Sneakers"); await p.wait(700); await p.tap("[aria-label^='Unassign ']"); await p.wait(700); } },
  { ...studio, name: "style kit: add a line to the prompt, Save, then Reset to default",
    old: async (p) => { await kit.old(p); await addTo(p, "textarea", " Soft shadow."); await p.say("Save prompt"); await p.wait(900); await p.say("Reset to default"); await p.wait(900); },
    new: async (p) => { await kit.new(p); await addTo(p, "textarea", " Soft shadow."); await p.tap("[data-act=save-prompt]"); await p.wait(900); await p.say("Reset to Default"); await p.wait(900); } },

  // ── House Styles ──
  { ...styles, name: "house styles: upload a Marathon clothing photo",
    old: async (p) => { await attach(p, PHOTOS.a, "[data-testid=slot-marathon-clothing] input[type=file]"); },
    new: async (p) => { await attach(p, PHOTOS.a, "[data-act=upload-marathon-clothing] + input[type=file]"); } },
  { ...styles, name: "house styles: write the Marathon clothing scene note",
    old: async (p) => { await addTo(p, "[data-testid=slot-marathon-clothing] textarea", "Plain wall, soft light"); await leaveBox(p); },
    new: async (p) => { await addTo(p, ".nx-group:has([data-act=upload-marathon-clothing]) textarea", "Plain wall, soft light"); await leaveBox(p); } },
  { ...styles, name: "house styles: open the first clothing photo, delete it",
    old: async (p) => { await p.tap(REF); await p.say("Delete photo"); await p.wait(900); },
    new: async (p) => { await p.tap(REF); await p.tap("[data-act=delete-reference]"); await p.wait(900); } },
  { ...styles, name: "house styles: Concrete, make the single-piece plate from the first photo",
    old: async (p) => { await concreteHouse.old(p); await p.tap(REF); await p.tap("[data-testid=make-plate-single]"); await p.tap("[data-testid=confirm-make-plate]"); await p.wait(1200); },
    new: async (p) => { await concreteHouse.new(p); await p.tap(REF); await p.tap("[data-act=make-plate-single]"); await p.wait(700); await p.say("Make Plate", { in: "[role=alertdialog]" }); await p.wait(1200); } },
  { ...publish, name: "concrete house style: add a line to the prompt, Save",
    old: async (p) => { await panel.old(p); await addTo(p, "textarea", " Soft shadow."); await p.say("Save"); await p.wait(900); },
    new: async (p) => { await panel.new(p); await addTo(p, ".nx-group:has([data-act=save-house-style]) textarea", " Soft shadow."); await p.tap("[data-act=save-house-style]"); await p.wait(900); } },
  { ...publish, name: "concrete house style: add a reference photo, delete it",
    old: async (p) => { await panel.old(p); await attach(p, PHOTOS.a, REFS); await p.tap("[aria-label='Delete reference']"); await p.wait(900); },
    new: async (p) => { await panel.new(p); await attach(p, PHOTOS.a, "[data-act=add-style-refs] + input[type=file]"); await p.tap("[aria-label='Delete reference']"); await p.wait(900); } },

  // Self-check: the first product in the old app, the second in the new one. This must be caught.
  { ...concrete, name: "self-check: another product switched on", expect: "different",
    old: async (p) => { await p.tap(SWITCH, 0); await p.wait(900); },
    new: async (p) => { await openConcrete(p); await p.tap(SWITCH, 1); await p.wait(900); } },
];
