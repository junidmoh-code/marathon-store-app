// P13-cleanup-s: Possible Duplicates with three in a group, with more than ten groups, the merge into another product (by name,
// by a typed style number), and the Duplicates list (two records of one name). Each job puts its own rows in, the same in both apps.
// WRITTEN, NOT RUN.
const base = { as: "super", size: "iphone" };
const WHITE = "p1700000043728", GUM = "p1700000042817", SAIL = "p1700000041906";   // seed.js: the first three shoes
const OTHER = "Velo Airstride 90 Midnight Navy", OTHER_ID = "p1700000040995";
/** groups: lists of product ids; every pair in a group is a match. */
const plant = (p, groups) => p.evaluate((groups) => {
  const g = {}; groups.forEach((pids, i) => { const pairs = {}; pids.forEach((a, x) => pids.slice(x + 1).forEach((b) => { pairs[`${a}__${b}`] = { confidence: 0.92, reason: "same model" }; })); g[`g${i + 1}`] = { pids, strength: 100 - i, pairs }; });
  window.__qa.set("config/duplicates/ready", { updatedAt: Date.parse("2026-12-23T07:00:00Z"), groups: g });
}, groups);
const pairsOf = (p, n) => p.evaluate((n) => { const ids = Object.keys(window.__qa.get("products") || {}).sort(); return Array.from({ length: n }, (_, i) => [ids[i * 2], ids[i * 2 + 1]]); }, n);
const O = { open: async (p) => { await p.say("Review duplicates →"); await p.wait(800); }, merge: async (p) => { await p.say("MERGE — one product remains"); await p.say("Done"); } };
/** A device last in Hub Count opens on Hub Clean-up by itself; if not, by its row on the Stock home. */
const cleanup = async (p) => { if (await p.at("Hub Clean-up")) return; await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.cleanup']"); };
const N = {
  open: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates.review']"); await p.wait(800); },
  merge: async (p) => { await p.tap("[data-act=merge]"); await p.say("Done"); },
};
/** Both apps show a photo here only from products/<id>/photo, which the made-up shoes have empty. */
const photos = (p) => p.evaluate((ids) => ids.forEach((id) => window.__qa.set(`products/${id}/photo`, "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='80' height='80'><rect width='80' height='80' fill='gray'/></svg>")), [WHITE, GUM]);
const PAIR = [[WHITE, GUM]], THREE = [[WHITE, GUM, SAIL]];
const groupsLeft = async (p, want) => { const n = await p.evaluate(() => { const b = [...document.querySelectorAll("button")].find((e) => /^show more/i.test(e.textContent.trim())); return b ? 1 : 0; }); if (n !== want) throw new Error(want ? "no Show More on the list" : "Show More is still there"); };

/* the Duplicates list: its groups come from the catalogue's own names, so one shoe is given the other's name */
const list = { ...base, role: "stock", store: { "tabState:stock": "duplicates" } };
const twin = async (p) => { await p.evaluate(({ a, b }) => window.__qa.set(`products/${b}/name`, window.__qa.get(`products/${a}/name`)), { a: WHITE, b: GUM }); await p.wait(1500); };
const newList = async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates']"); await p.wait(1000); };

/* Hub Clean-up on the first hub of the card (Hub 1). Today's buttons carry no marks: the first button under a heading is said by its own words. */
const SHOE = "Northpeak Heritage Mid Burgundy", ON_DISPLAY = "Northpeak Court Classic White", NOBODY = "ZZ9999-999";   // the second is on Hub 1's display register; no product has the third
const sayUnder = async (p, words) => {
  const t = await p.evaluate((w) => { const all = [...document.querySelectorAll("body *")], h = all.filter((e) => e.textContent.includes(w) && ![...e.children].some((c) => c.textContent.includes(w))).pop();
    return h ? all.find((e) => e.tagName === "BUTTON" && !h.contains(e) && (h.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING))?.textContent.trim() : null; }, words);
  if (!t) throw new Error(`nothing under "${words}"`); await p.say(t); };
const H = {
  open: async (p, tab) => { await p.say("Possible duplicate products to merge"); await p.wait(800); await p.say("Hub count & displays"); await p.sees("Choose hub"); await sayUnder(p, "Choose hub"); await p.wait(1200); if (tab) { await p.say(tab); await p.wait(1500); } },
  find: async (p, name, tab) => { await p.type(tab === "Count" ? 'input[placeholder="…or search by name"]' : 'input[placeholder="Search the catalogue by name…"]', name); await p.say(name); await p.wait(800); },
  size: async (p) => { await sayUnder(p, "WHICH SIZE ARE YOU COUNTING?"); await p.sees("Expect on this shelf"); },
};
const J = {
  open: async (p, tab) => { await cleanup(p); await p.tap("[data-act=hub]"); await p.wait(1200); if (tab) { await p.say(tab, { in: ".nx-seg" }); await p.wait(1500); } },
  find: async (p, name, tab) => { await p.type(tab === "Count" ? 'input[placeholder="Or search by name"]' : 'input[placeholder="Search the catalogue by name"]', name); await p.tap("[data-act=hit]"); await p.wait(800); },
  size: async (p) => { await p.tap(".nx-sz"); await p.sees("Expect on this shelf"); },
};
const typed = async (p) => { await p.type('input[placeholder="…or type the style number, e.g. CT8527-016"]', NOBODY); await p.say("Set"); await p.wait(1500); };
const counted = (A) => async (p) => { await A.open(p, "Count"); await A.find(p, SHOE, "Count"); await A.size(p); };

export const jobs = [
  { ...base, name: "possible duplicates: three in a group, Not This One",
    old: async (p) => { await plant(p, THREE); await O.open(p); await p.say("Not this one"); await p.wait(800); },
    new: async (p) => { await plant(p, THREE); await N.open(p); await p.tap("[data-act=not-this-one]"); await p.wait(800); } },
  { ...base, name: "possible duplicates: merge, Choose Another, a product by name",
    old: async (p) => { await plant(p, PAIR); await O.open(p); await p.say("MERGE"); await p.say("Choose another"); await p.type('input[placeholder="…or search by name"]', OTHER); await p.say(OTHER); await O.merge(p); },
    new: async (p) => { await plant(p, PAIR); await N.open(p); await p.tap("[data-act=merge]"); await p.tap("[data-act=choose-another]"); await p.type('input[placeholder="Or search by name"]', OTHER); await p.tap("[data-act=target]"); await N.merge(p); } },
  { ...base, name: "possible duplicates: merge, Choose Another, by a typed style number",
    old: async (p) => { await plant(p, PAIR); const code = await codeOf(p); await O.open(p); await p.say("MERGE"); await p.say("Choose another"); await p.type('input[placeholder="…or type the style number, e.g. CT8527-016"]', code); await p.say("Set"); await p.wait(1200); await p.say(OTHER); await O.merge(p); },
    new: async (p) => { await plant(p, PAIR); const code = await codeOf(p); await N.open(p); await p.tap("[data-act=merge]"); await p.tap("[data-act=choose-another]"); await p.type('input[placeholder="…or type the style number, e.g. CT8527-016"]', code); await p.say("Set"); await p.wait(1200); await p.tap(`[data-act=pick][aria-label$=": ${OTHER}"]`); await N.merge(p); } },
  { ...list, name: "duplicate records: two of one name, keep the one it suggests, merge",
    old: async (p) => { await twin(p); await p.say("Open merge"); await O.merge(p); },
    new: async (p) => { await twin(p); await newList(p); await p.tap("[data-act=open-merge]"); await N.merge(p); } },

  { ...base, quiet: true, name: "possible duplicates: more than ten groups, Show More",
    old: async (p) => { await plant(p, await pairsOf(p, 12)); await O.open(p); await groupsLeft(p, 1); await p.say("Show more"); await p.wait(500); await groupsLeft(p, 0); },
    new: async (p) => { await plant(p, await pairsOf(p, 12)); await N.open(p); await groupsLeft(p, 1); await p.say("Show More"); await p.wait(500); await groupsLeft(p, 0); } },
  { ...base, quiet: true, name: "possible duplicates: the photo larger, then Not the Same and Cancel",
    old: async (p) => { await photos(p); await plant(p, PAIR); await O.open(p); await p.tap("[data-testid=dup-col] img"); await p.tap('div[style*="z-index: 9999"]'); await p.say("NOT THE SAME"); await p.say("Cancel"); await p.wait(500); },
    new: async (p) => { await photos(p); await plant(p, PAIR); await N.open(p); await p.tap('[aria-label="Show the photo larger"]'); await p.tap(".nx-cover .nx-back"); await p.tap("[data-act=not-same]"); await p.say("Cancel"); await p.wait(500); } },

  { ...base, name: "hub clean-up: count a size, the shelf matches",
    old: async (p) => { await counted(H)(p); await p.say("✓ SHELF MATCHES"); await p.wait(1500); },
    new: async (p) => { await counted(J)(p); await p.tap("[data-act=shelf-matches]"); await p.wait(1500); } },
  { ...base, name: "hub clean-up: count a size, another number, Adjust",
    old: async (p) => { await counted(H)(p); await p.type('input[placeholder="Different? Enter the real count"]', "2"); await p.say("Adjust"); await p.wait(1500); },
    new: async (p) => { await counted(J)(p); await p.type('input[placeholder="Different? Enter the real count"]', "2"); await p.tap("[data-act=adjust]"); await p.wait(1500); } },
  { ...base, name: "hub clean-up: a typed label nothing owns, linked to a shoe",
    old: async (p) => { await H.open(p, "Count"); await typed(p); await p.type('input[placeholder="This is the same shoe as…"]', SHOE); await p.say(SHOE); await p.wait(1500); },
    new: async (p) => { await J.open(p, "Count"); await typed(p); await p.type('input[placeholder="This is the same shoe as…"]', SHOE); await p.tap("[data-act=link-hit]"); await p.wait(1500); } },
  { ...base, name: "hub clean-up: a typed label nothing owns, noted as never registered",
    old: async (p) => { await H.open(p, "Count"); await typed(p); await p.say("It's genuinely not in the catalogue"); await p.wait(1500); },
    new: async (p) => { await J.open(p, "Count"); await typed(p); await p.tap("[data-act=note-never]"); await p.wait(1500); } },
  // The deactivation proves that the panel is gone: with it still open, the pass behind it cannot be tapped.
  { ...base, name: "hub clean-up: a register panel closed with Close, then a leftover deactivated",
    old: async (p) => { await H.open(p); await p.say("Register →"); await p.say("✕ Close"); await p.say("Leftovers"); await p.say("⏸ Deactivate"); await p.wait(1200); },
    new: async (p) => { await J.open(p); await p.tap("[data-act=register-row]"); await p.tap(".nx-cover .nx-back"); await p.wait(600); await p.say("Leftovers", { in: ".nx-seg" }); await p.tap("[data-act=deactivate]"); await p.wait(1200); } },
  { ...base, name: "hub clean-up: a second display of a size that is already registered",
    old: async (p) => { await H.open(p); await H.find(p, ON_DISPLAY); await sayUnder(p, "2 · WHICH SIZE IS ON DISPLAY?"); await sayUnder(p, "3 · WHICH SHOP IS THIS DISPLAY AT?"); await p.say("This is a SECOND physical display"); await p.wait(1500); },
    new: async (p) => { await J.open(p); await J.find(p, ON_DISPLAY); await p.tap(".nx-sz"); await p.tap("[data-testid=dispstore] .nx-seg__b"); await p.tap("[data-act=extra]"); await p.wait(1500); } },
  { ...base, name: "self-check: one counts what is there, the other a different number", expect: "different",
    old: async (p) => { await counted(H)(p); await p.say("✓ SHELF MATCHES"); await p.wait(1500); },
    new: async (p) => { await counted(J)(p); await p.type('input[placeholder="Different? Enter the real count"]', "2"); await p.tap("[data-act=adjust]"); await p.wait(1500); } },

  // Planted: the new side takes another product out of the group.
  { ...base, name: "self-check: another product taken out of the group is caught", expect: "different",
    old: async (p) => { await plant(p, THREE); await O.open(p); await p.say("Not this one"); await p.wait(800); },
    new: async (p) => { await plant(p, THREE); await N.open(p); await p.tap("[data-act=not-this-one]", 1); await p.wait(800); } },
];
async function codeOf(p) { const c = await p.evaluate((id) => window.__qa.get(`products/${id}/styleCode`), OTHER_ID); if (!c) throw new Error("the made-up shoe has no style code"); return c; }
