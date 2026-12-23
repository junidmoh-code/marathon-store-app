// P22-photos: the screens to hold, tap and measure (nothing here saves or generates).
const open = (key) => async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
export const screens = [
  { name: "photo studio", as: "super", go: open("products.photos"),
    steps: [{ name: "choose products", do: (p) => p.tap("[data-act=choose]") }] },
  { name: "photo replacement", as: "super", go: open("products.photos.replace") },
  { name: "concrete products", as: "super", go: open("products.concrete") },
  { name: "style kit", as: "super", go: async (p) => { await open("products.photos")(p); await p.tap("[data-to='products.settings.stylekit']"); } },
  { name: "ai spend", as: "super", go: async (p) => { await open("products.photos")(p); await p.tap("[data-to='products.settings.spend']"); } },
];
