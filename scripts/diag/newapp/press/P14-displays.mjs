// P14-displays: the wall walk, its size sheet, Display Labels, Display Records. NOT YET RUN (see the hand-in).
const openWall = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.displays']"); };
const search = (words) => async (p) => { await openWall(p); await p.type("[data-testid=wall-search]", words); await p.wait(400); };
const rows = "[data-wall-row],[data-wall-record],[data-wall-request],.nx-state,.nx-day";

export const screens = [
  { name: "displays", as: "super", go: openWall, may: rows, steps: [
    { name: "a shoe is searched", do: (p) => p.type("[data-testid=wall-search]", "Ridge"), may: rows },
    { name: "the wall menu opens", do: (p) => p.tap("[data-act=division]") },
  ] },
  { name: "displays-missing", as: "super", go: search("Ridge Boot Tan"), may: rows, steps: [
    { name: "the size sheet opens", do: (p) => p.tap("[data-wall-row] [data-act=on-wall]") },
    { name: "the print sheet opens", do: (p) => p.tap("[data-wall-row] [data-act=print]") },
  ] },
  { name: "displays-size-sheet", as: "super", go: async (p) => { await search("Ridge Boot Tan")(p); await p.tap("[data-wall-row] [data-act=on-wall]"); }, steps: [
    { name: "a size is chosen", do: (p) => p.tap('.nx-sz[data-size="9"]') },
  ] },
  { name: "displays-record", as: "super", go: search("Airstride 90 Sail Orange"), may: rows, steps: [
    { name: "history opens", do: (p) => p.tap("[data-wall-record] [data-act=history]"), may: "[data-wall-record]" },
    { name: "different size opens", do: (p) => p.tap("[data-wall-record] [data-act=different-size]") },
  ] },
  { name: "displays-labels", as: "super", go: async (p) => { await openWall(p); await p.tap("[data-act=labels]"); }, may: "[data-label-product],[data-queue],.nx-group", steps: [
    { name: "a product is queued", do: (p) => p.tap("[data-label-product] [data-act=add]"), may: "[data-label-product],[data-queue],.nx-group,.nx-item" },
    { name: "typing in search", do: (p) => p.type("[data-testid=labels-search]", "Velo"), may: "[data-label-product],.nx-item,.nx-state" },
  ] },
  { name: "displays-records", as: "super", go: async (p) => { await openWall(p); await p.tap("[aria-haspopup=menu]"); await p.say(".nx-mi", "Display Records"); }, may: "[data-records-class],.nx-item,.nx-state" },
  { name: "displays-warehouse", as: "warehouse", go: openWall, may: rows },   // not an admin: "Registering is admin-only."
];
