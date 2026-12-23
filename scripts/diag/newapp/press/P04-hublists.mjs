// P04-hublists: clothing refills (Hub 2), one refill size by size, display refills (Hub 1) and the size question.
const cr = { as: "warehouse", role: "warehouse", store: { warehouseHub: "hub2", "tabState:warehouse": "clothing" } };
const disp = { as: "warehouse", role: "warehouse", store: { warehouseHub: "hub1", "tabState:warehouse": "refills" } };

export const screens = [
  // The list under the segments is meant to change with them (Open / History / one shop): it may change size.
  { name: "clothing-refills", ...cr, may: "[data-testid=cr-open], [data-testid=cr-history], [data-testid=cr-list]", steps: [
    { name: "history", do: (p) => p.say(".nx-seg__b", "History") },
    { name: "one shop", do: (p) => p.say(".nx-seg__b", "Marathon PE") },
    { name: "back to open", do: (p) => p.say(".nx-seg__b", "Open") },
  ] },
  { name: "clothing-refills-detail", ...cr, go: (p) => p.tap("[data-act=open-refill]"), steps: [
    { name: "one less", do: (p) => p.tap('[aria-label^="Less size"]') },
    { name: "one more", do: (p) => p.tap('[aria-label^="More size"]') },
    { name: "a size refused and back", do: async (p) => { await p.tap("[data-act=cr-reject]"); await p.tap("[data-act=cr-reject]"); } },
    { name: "typing an amount", do: (p) => p.type("[data-act=cr-qty]", "1") },
  ] },
  { name: "display-refills", ...disp, steps: [
    { name: "completed shown", do: (p) => p.tap("[data-act=show-completed]") },
  ] },
  { name: "display-size", ...disp, go: (p) => p.tap("[data-act=refilled]"), steps: [
    { name: "a size chosen", do: (p) => p.tap(".nx-sz") },
  ] },
];
