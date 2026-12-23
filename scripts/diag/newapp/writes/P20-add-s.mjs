// P20-add-s: what needed more made-up data (signal-studio/more.js): the gate's answers for a code we hold, two colourways,
// a known shoe and a broken lookup; a save that waits, is refused or was received; and Share Out, which today opens only for
// a product without any category (qa-loose-1, stock at Central). All names and codes are made up. NOT RUN by the writer.
import { photo } from "./P01-shop-t.mjs";
const PHOTO = photo("p20-s", [60, 140, 200]);
const more = (n) => ({ as: "super", role: "admin", size: "iphone", wait: 4000, store: { "qa.more": n } });
const give = async (p) => { const h = (await p.evaluateHandle(() => window.__fileAsk || null)).asElement(); if (!h) throw new Error("the button did not ask for a photo"); await h.uploadFile(PHOTO); await p.wait(2500); await p.settle(); };
const NAME = 'input[placeholder="e.g. Nike Air Force 1 Triple White"]', CODE = 'input[placeholder="CT8527-016"]', TYPED = "ZK4321-010";
const OWNER = "Northpeak Court Classic Black Gum";   // SHOES[1] of seed.js

const O = {
  start: async (p, key) => { await p.say("Add Product"); await p.select('select[aria-label="Product category"]', key); await p.say("Continue"); },
  look: async (p) => { await O.start(p, "sneakers"); await p.type(CODE, TYPED); await p.say("Continue"); await p.wait(900); },
  into: async (p, id) => { const all = await p.$$("select"); await all[all.length - 1].select(id); await p.settle(); },
  finish: async (p, name) => { if (name) await p.type(NAME, name); await p.say("Choose from photos"); await give(p); await O.into(p, "hub1"); await p.say("8"); await p.type('input[aria-label="Quantity received, size 8"]', "3"); await p.say("Save Product"); await p.wait(2500); },
  receive: async (p) => { await p.say("Add re-order quantities"); await p.select("select", "hub1"); await p.type('input[type=number][placeholder="0"]', "2"); await p.say("Receive into Hub 1"); await p.sees("Received 1 size"); },
  cap: async (p) => { await O.start(p, "caps-beanies"); await p.type(NAME, "Testing Cap Plain Rust"); await O.into(p, "hub2"); await p.type('input[aria-label="Quantity received"]', "4"); await p.say("Save Product"); },
};
// A picker's sheet with more than 12 choices draws only the rows near the top until something is typed in its
// Search box (parts/fields.jsx ChoiceList, LongList): type the label there first, then tap it in the sheet.
const pick = async (p, label) => { if (await p.$(".nx-sheet__b .nx-choice__q input")) await p.type(".nx-sheet__b .nx-choice__q input", label); await p.say(label, { in: ".nx-sheet__b" }); };
/** Waits (up to 10 s) until one of these words is on the screen; says which, or null. */
const shown = (p, words) => p.evaluate((w) => document.body.innerText.includes(w), words);
const until = async (p, ...words) => { for (let t = 0; t < 10000; t += 500) { for (const w of words) if (await shown(p, w)) return w; await p.wait(500); } return null; };
const N = {
  start: async (p, label) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.add']"); await p.say("Category"); await pick(p, label); await p.tap("[data-act=continue]"); },
  look: async (p) => { await N.start(p, "Sneakers"); await p.type(CODE, TYPED); await p.tap("[data-act=lookup]"); await p.wait(900); },
  into: async (p, label) => { await p.say("Receive Into"); await pick(p, label); },
  finish: async (p, name) => { if (name) await p.type(NAME, name); await p.tap("[data-act=choose-photo]"); await give(p); await N.into(p, "Hub 1"); await p.tap('.nx-sz[data-size="8"]'); await p.type('input[data-qty="8"]', "3"); await p.tap("[data-act=save]"); await p.wait(2500); },
  receive: async (p) => { await p.say("Receive Stock"); await N.into(p, "Hub 1"); await p.type(".nx-fld--n input", "2"); await p.tap("[data-act=receive]"); await p.sees("Received 1 size"); },
  cap: async (p) => { await N.start(p, "Caps & Beanies"); await p.type(NAME, "Testing Cap Plain Rust"); await N.into(p, "Hub 2"); await p.type('input[data-qty="_"]', "4"); await p.tap("[data-act=save]"); },
  saving: (p) => p.tap("[data-to='products.add.saving']"),
};
/** Until the server was asked `n` times (it retries by itself after 2, 5 and 10 seconds), so both apps tap at the same point. */
const asked = async (p, n) => { for (let i = 0; i < 60; i++) { if (await p.evaluate((n) => (window.__calls || []).filter((c) => c.name === "createProduct").length >= n, n)) return p.wait(600); await p.wait(250); } throw new Error(`the save was not tried ${n} times`); };

/* ── Share Out ── */
const LOOSE = "Made Up Loose Tee Plain", KEY = "initial_distribution_draft_v1:qa-loose-1";
const share = more("uncategorised"), left = { ...share, store: { ...share.store, [KEY]: JSON.stringify({ schema: 1, productId: "qa-loose-1", productName: LOOSE, batchId: "qa-batch-1", moved: 2, pending: [{ dest: "trophy", size: "M", qty: 2 }, { dest: "trophy", size: "L", qty: 1 }] }) } };
/** One unit received into Central on the product's page: that is what opens Share Out. */
const oldShare = async (p) => { await p.say("Uncategorized ("); await p.type('input[placeholder="Search name, code or photo number…"]', LOOSE); await p.say(LOOSE); await p.say("Add re-order quantities"); await p.select("select", "central"); await p.type('input[type=number][placeholder="0"]', "1"); await p.say("Receive into Central"); await p.wait(1200); };
const newShare = async (p) => {
  await p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]"); await p.tap("[data-to='products.list']"); await p.say("Uncategorized (");   // the category chips, as today's pills
  await p.type('input[placeholder="Search name, code or photo number…"]', LOOSE); await p.tap(`[data-act=open-product][aria-label="${LOOSE}"]`);
  await p.say("Receive Stock"); await N.into(p, "Central"); await p.type(".nx-fld--n input", "1"); await p.tap("[data-act=receive]"); await p.wait(1200); await p.tap("[data-act=distribute]");
};
/** Central runs short of M the moment the next button is tapped, after the screen took its numbers: those lines are refused. */
const short = (p) => p.evaluate(() => window.addEventListener("click", () => window.__qa.set("stock/central/qa-loose-1/M", { qty: 0 }), { once: true }));
const back = async (p) => { await p.evaluate(() => window.__qa.set("stock/central/qa-loose-1/M", { qty: 40 })); await p.wait(500); };

export const jobs = [
  // ── the gate ──
  { ...more("code-owned"), name: "gate: we have this shoe, add stock to it",
    old: async (p) => { await O.look(p); await p.say("Add stock to this product"); await O.receive(p); },
    new: async (p) => { await N.look(p); await p.tap("[data-act=add-stock]"); await N.receive(p); } },
  { ...more("code-two"), name: "gate: two colourways, choose the second, add stock to it",
    old: async (p) => { await O.look(p); await p.say(OWNER); await p.say("Add stock to this product"); await O.receive(p); },
    new: async (p) => { await N.look(p); await p.tap(`[aria-label="This one: ${OWNER}"]`); await p.tap("[data-act=add-stock]"); await N.receive(p); } },
  { ...more("code-owned"), name: "gate: a new colourway of a code we have",
    old: async (p) => { await O.look(p); await p.say("None of these — it's a new colourway of this code"); await O.finish(p, "Testing Airstride Plain Rust"); },
    new: async (p) => { await N.look(p); await p.tap("[data-act=new-colourway]"); await N.finish(p, "Testing Airstride Plain Rust"); } },
  { ...more("code-found"), name: "gate: the catalogue knows it, Confirm, then save",
    old: async (p) => { await O.look(p); await p.say("✓ Confirm — this is it"); await O.finish(p); },
    new: async (p) => { await N.look(p); await p.tap("[data-act=confirm]"); await N.finish(p); } },
  { ...more("code-found"), name: "gate: the catalogue is wrong, entered by hand",
    old: async (p) => { await O.look(p); await p.say("✗ Not this shoe — enter it myself"); await O.finish(p, "Testing Court Plain Rust"); },
    new: async (p) => { await N.look(p); await p.tap("[data-act=reject]"); await N.finish(p, "Testing Court Plain Rust"); } },
  { ...more("code-broken"), name: "gate: the lookup is down, tried again, then added anyway",
    old: async (p) => { await O.look(p); await p.say("Try the lookup again"); await p.wait(900); await p.say("Add it anyway — enter the details"); await O.finish(p, "Testing Court Plain Moss"); },
    new: async (p) => { await N.look(p); await p.tap("[data-act=retry]"); await p.wait(900); await p.tap("[data-act=anyway]"); await N.finish(p, "Testing Court Plain Moss"); } },

  // ── Still Saving ──
  { ...more("save-waits"), name: "still saving: no connection, Try Now",
    old: async (p) => { await O.cap(p); await asked(p, 3); await p.say("Try now"); await p.wait(1500); },
    new: async (p) => { await N.cap(p); await N.saving(p); await asked(p, 3); await p.tap("[data-act=try-now]"); await p.wait(1500); } },
  { ...more("save-refused"), name: "still saving: refused, opened in the form, saved again",
    old: async (p) => { await O.cap(p); await p.wait(1000); await p.say("Open in the form"); await p.say("Save Product"); await p.wait(2000); },
    new: async (p) => { await N.cap(p); await N.saving(p); await p.tap("[data-act=fix]"); await p.tap("[data-act=save]"); await p.wait(2000); } },
  { ...more("save-received"), name: "still saving: received at Hub 2, on to its labels",
    // Today a save that received stock elsewhere may open the print sheet by itself: then there is nothing to tap.
    old: async (p) => { await O.cap(p); if ((await until(p, "Print barcodes", "Print labels")) !== "Print barcodes") await p.say("Print labels"); await p.wait(1000); },
    new: async (p) => { await N.cap(p); await N.saving(p); await p.tap("[data-act=received]"); await p.wait(1000); } },

  // ── Share Out ──
  { ...share, name: "share out: received into Central, the suggested numbers, then create",
    old: async (p) => { await oldShare(p); await p.say("Start Distribution"); await p.say("Create "); await p.sees("units distributed"); await p.say("Done"); },
    new: async (p) => { await newShare(p); await p.tap("[data-act=start]"); await p.tap("[data-act=create]"); await p.sees("Units Distributed"); await p.tap("[data-act=done]"); } },
  { ...share, name: "share out: without Trophy, with Hub 2",
    old: async (p) => { await oldShare(p); await p.say("Start Distribution"); await p.say("✓ Trophy"); await p.say("Hub 2", { in: 'div[style*="z-index: 70"]' }); await p.say("Create "); await p.sees("units distributed"); },
    new: async (p) => { await newShare(p); await p.tap("[data-act=start]"); await p.tap("[data-dest=trophy]"); await p.tap("[data-dest=hub2]"); await p.tap("[data-act=create]"); await p.sees("Units Distributed"); } },
  { ...share, name: "share out: Skip for Now",
    old: async (p) => { await oldShare(p); await p.say("Skip for Now"); await p.wait(800); }, new: async (p) => { await newShare(p); await p.tap("[data-act=skip]"); await p.wait(800); } },
  { ...share, name: "share out: lines that failed, tried again",
    old: async (p) => { await oldShare(p); await p.say("Start Distribution"); await short(p); await p.say("Create "); await p.sees("failed"); await back(p); await p.say("Retry failed lines"); await p.sees("units distributed"); },
    new: async (p) => { await newShare(p); await p.tap("[data-act=start]"); await short(p); await p.tap("[data-act=create]"); await p.sees("failed"); await back(p); await p.tap("[data-act=retry]"); await p.sees("Units Distributed"); } },
  { ...share, name: "share out: lines that failed, kept for later",
    old: async (p) => { await oldShare(p); await p.say("Start Distribution"); await short(p); await p.say("Create "); await p.sees("failed"); await p.say("Close (keep for later)"); await p.wait(600); },
    new: async (p) => { await newShare(p); await p.tap("[data-act=start]"); await short(p); await p.tap("[data-act=create]"); await p.sees("failed"); await p.tap("[data-act=keep]"); await p.wait(600); } },
  { ...left, name: "share out: an unfinished batch, resumed",
    old: async (p) => { await oldShare(p); await p.say("Resume Distribution"); await p.sees("units distributed"); }, new: async (p) => { await newShare(p); await p.tap("[data-act=resume]"); await p.sees("Units Distributed"); } },
  { ...left, name: "share out: an unfinished batch, discarded",
    old: async (p) => { await oldShare(p); await p.say("Discard Distribution"); await p.wait(800); }, new: async (p) => { await newShare(p); await p.tap("[data-act=discard]"); await p.wait(800); } },

  // Planted: the new side sends to Hub 2 as well.
  { ...share, name: "self-check: another place in the batch is caught", expect: "different",
    old: async (p) => { await oldShare(p); await p.say("Start Distribution"); await p.say("Create "); await p.sees("units distributed"); },
    new: async (p) => { await newShare(p); await p.tap("[data-act=start]"); await p.tap("[data-dest=hub2]"); await p.tap("[data-act=create]"); await p.sees("Units Distributed"); } },
];
