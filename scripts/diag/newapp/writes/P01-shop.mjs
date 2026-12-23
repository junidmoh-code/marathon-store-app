// P01-shop: Find by Label and the Sale Re-tag List. Both only read: every job is `quiet`, and what they read and
// call (style_code_index, the labelAlias and bfSaleStoreList calls) is compared.
// The new app reaches Find by Label through the camera button on the order screen once the lead has swapped
// LabelFinder in shop.jsx for nav.push("shop.label"); before that the jobs stop at [data-testid=label-reader].
const shop = { as: "assistant", role: "assistant", size: "iphone", quiet: true };
const TYPED = 'input[placeholder^="…or type the style number"]';
const SHOE = "Velo Airstride 90 Sail Orange";

const O = { open: async (p) => { await p.tap("[data-testid=filter-button]"); await p.tap("[data-testid=split-camera]"); }, search: 'input[placeholder="…or search by name"]' };
const N = { open: async (p) => { await p.tap('.nx-nav [aria-label="Find by the tongue label"]'); await p.tap("[data-testid=label-reader] input"); }, search: "[data-testid=label-name-search]" };
const typed = async (p, A, code) => { await A.open(p); await p.type(TYPED, code); await p.say("Set"); await p.wait(1500); };

export const jobs = [
  { ...shop, name: "find by label: a typed style number",
    old: (p) => typed(p, O, "QA1000-100"), new: (p) => typed(p, N, "QA1000-100") },
  { ...shop, name: "find by label: name search, the shoe opens with its sizes",
    old: async (p) => { await O.open(p); await p.type(O.search, "Airstride"); await p.say(SHOE, { in: "[role=button]" }); await p.sees("Add Size"); },
    new: async (p) => { await N.open(p); await p.type(N.search, "Airstride"); await p.tap("[data-candidate] .nx-item__tap"); await p.sees("Add Size"); } },
  { ...shop, name: "find by label: show me everything",
    old: async (p) => { await typed(p, O, "QA1000-100"); await p.say("It's not one of these"); },
    new: async (p) => { await typed(p, N, "QA1000-100"); await p.tap("[data-act=show-all]"); } },
  { ...shop, name: "re-tag list: opened by the alert for a shop, then another shop", hash: "#bf-sale-list/marathon-pe",
    old: async (p) => { await p.sees("re-tag list"); await p.say("Trophy"); },
    new: async (p) => { await p.sees("Sale Re-tag List"); await p.say("Trophy", { in: ".nx-seg" }); } },
  { ...shop, name: "re-tag list: its address with no shop", hash: "#bf-sale-list",
    old: (p) => p.sees("re-tag list"), new: (p) => p.sees("Sale Re-tag List") },
  { as: "warehouse", size: "iphone", quiet: true, name: "re-tag list: someone with no Shop area", hash: "#bf-sale-list",
    old: (p) => p.sees("re-tag list"), new: (p) => p.sees("Sale Re-tag List") },

  // Self-check: another style number is looked up, so the reads differ and the comparison must say so.
  { ...shop, name: "self-check: another style number", expect: "different",
    old: (p) => typed(p, O, "QA1000-100"), new: (p) => typed(p, N, "QA1001-101") },
];
