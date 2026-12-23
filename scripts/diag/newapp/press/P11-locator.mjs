// Press jobs for package P11-locator: Stock Locator, its product, Total Stock, Stock Audit.
const stock = (p) => p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
const open = (key) => async (p) => { await stock(p); await p.tap(`[data-to='${key}']`); };
const product = async (p) => { await open("stock.locator")(p); await p.type("input[type=search]", "Velo"); await p.tap(".nx-item__tap"); };

export const screens = [
  { name: "locator", as: "super", go: open("stock.locator"), may: "[role=listitem]", steps: [
    { name: "typing a name", do: (p) => p.type("input[type=search]", "Velo"), may: "[role=listitem]" },
    { name: "a code with no match", do: (p) => p.type("input[type=search]", "zzzz"), may: "[role=listitem]" },
  ] },
  { name: "locator-product", as: "super", go: product, steps: [
    { name: "a size is chosen", do: (p) => p.tap(".nx-sz") },
    { name: "the size is let go", do: async (p) => { await p.tap(".nx-sz"); await p.tap(".nx-sz"); } },
  ] },
  { name: "totals", as: "super", go: open("stock.totals"), may: "[role=listitem]", steps: [
    { name: "least first", do: (p) => p.say(".nx-seg__b", "Least First"), may: "[role=listitem]" },
    { name: "typing a search", do: (p) => p.type("input[type=search]", "Velo"), may: "[role=listitem]" },
  ] },
  { name: "audit", as: "super", go: open("stock.audit"), steps: [
    { name: "a line is fixed", do: (p) => p.tap("[data-act=fixed]"), may: "[data-glide]" },
    { name: "hub 2", do: (p) => p.say(".nx-seg__b", "Hub 2"), may: "[data-glide]" },
    { name: "the audit half", do: (p) => p.say(".nx-seg__b", "Audit"), may: "[data-glide]" },
  ] },
  { name: "audit-shop", as: "assistant", go: open("stock.audit"), steps: [
    { name: "the audit half for this shop", do: (p) => p.say(".nx-seg__b", "Audit"), may: "[data-glide]" },
  ] },
];
