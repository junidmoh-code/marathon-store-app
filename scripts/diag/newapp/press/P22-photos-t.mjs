// P22-photos, the rest (S145T-TEST): the sheets and screens the package's own file (P22-photos.mjs) does not open.
// Nothing here saves or generates: the steps stop at the sheet that asks.
const open = (key) => async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
const photos = open("products.photos");
const picker = async (p) => { await photos(p); await p.tap("[data-act=choose]"); };
const browse = async (p) => { await picker(p); await p.say("[role=dialog] .nx-seg__b", "Browse Categories"); };
const oneBag = async (p) => { await browse(p); await p.type("[role=dialog] input[type=search]", "Backpack"); await p.tap("[role=dialog] [role=checkbox]"); };
const kit = async (p) => { await photos(p); await p.tap("[data-to='products.settings.stylekit']"); };
const all = async (p) => { await open("products.list")(p); await p.tap("[aria-label='Other product lists']"); await p.say("[role=menu] button", "All Products"); };
const styles = async (p) => { await p.evaluate(() => { window.location.hash = "#house-styles"; }); await p.wait(900); };
const concrete = async (p) => { await styles(p); await p.say(".nx-seg__b", "Concrete"); };

export const screens = [
  { name: "photo studio: the review cards", as: "super", go: photos, steps: [
    { name: "house style", do: (p) => p.say(".nx-seg__b", "House Style") },
    { name: "the quality list opens", do: (p) => p.say(".nx-row", "Quality") },
    { name: "the engine list opens", do: (p) => p.say(".nx-row", "Engine") },
    { name: "a photo opens large", do: (p) => p.tap("[aria-label='After: show larger']") },
    { name: "the regenerate options open", do: (p) => p.tap("[data-act=regenerate]") },
  ] },
  { name: "photo studio: the picker, Recent", as: "super", go: picker, steps: [
    { name: "the already-done ones join", do: (p) => p.tap("[aria-label='Include Already-Done Products']"), may: "[role=dialog] .nx-group,[role=dialog] .nx-state" },
  ] },
  { name: "photo studio: the picker, Browse", as: "super", go: browse, steps: [
    { name: "a product is ticked", do: (p) => p.tap("[role=dialog] [role=checkbox]") },
    { name: "the category list opens", do: (p) => p.say("[role=dialog] .nx-row", "Category") },
    { name: "typing a search", do: (p) => p.type("[role=dialog] input[type=search]", "Backpack"), may: "[role=dialog] .nx-group" },
  ] },
  { name: "photo studio: regenerate options", as: "super", go: async (p) => { await photos(p); await p.tap("[data-act=regenerate]"); }, steps: [
    { name: "Gemini is chosen", do: (p) => p.say("[role=dialog] .nx-row", "flat per-image") },
    { name: "a fix is ticked", do: (p) => p.say("[role=dialog] .nx-cap", "Blurry") },
    { name: "typing a comment", do: (p) => p.type("[role=dialog] textarea", "Sole must be white") },
    { name: "keep the photo first", do: (p) => p.tap("[role=dialog] [role=checkbox]") },
  ] },
  { name: "photo studio: house style regenerate options", as: "super", go: async (p) => { await photos(p); await p.say(".nx-seg__b", "House Style"); await p.tap("[data-act=regenerate]"); } },
  { name: "photo studio: the photo stages", as: "super", go: async (p) => { await oneBag(p); await p.tap("[data-act=generate-selected]"); }, steps: [
    { name: "Concrete is chosen", do: (p) => p.say("[aria-label='Photo stages'] .nx-seg__b", "Concrete") },
  ] },

  { name: "photo replacement: the next one", as: "super", go: open("products.photos.replace"), steps: [
    { name: "a product of Up Next is chosen", do: (p) => p.tap("[data-testid=pr-upnext-row]", 1), may: "[data-testid=pr-upnext-row],[data-testid=pr-current]" },
    { name: "skip", do: (p) => p.tap("[data-testid=pr-skip]"), may: "[data-testid=pr-upnext-row],[data-testid=pr-current]" },
  ] },

  { name: "concrete products: filters and plates", as: "super", go: open("products.concrete"), steps: [
    { name: "only the ones that are on", do: (p) => p.say(".nx-seg__b", "On"), may: ".nx-item" },
    { name: "a category", do: (p) => p.say("[aria-label=Category] button", "Clothing"), may: ".nx-item,[aria-label=Subcategory]" },
    { name: "the plates open", do: (p) => p.tap("[data-act=open-plates]") },
  ] },
  { name: "all products", as: "super", go: all, steps: [
    { name: "a product is selected: the bar appears", do: (p) => p.tap(".nx-item__tap") },
    { name: "the add question", do: async (p) => { await p.tap(".nx-item__tap"); await p.tap("[data-act=add-concrete]"); } },
    { name: "only Marathon's", do: (p) => p.say(".nx-seg__b", "Marathon"), may: ".nx-item" },
  ] },

  { name: "style kit: clothing", as: "super", go: async (p) => { await kit(p); await p.say("button.nx-row[aria-pressed]", "Clothing"); }, steps: [
    { name: "categories to kits", do: (p) => p.tap("[aria-label='Categories → Kits']"), may: ".nx-group" },
    { name: "a product is looked for", do: (p) => p.type("input[placeholder^='Find a product']", "Backpack"), may: ".nx-item,.nx-group" },
    { name: "typing in the prompt", do: (p) => p.type("textarea", " Soft") },
  ] },

  { name: "house styles: Marathon", as: "super", go: styles, steps: [
    { name: "a photo opens", do: (p) => p.tap("[aria-label='Open Clothing reference 1']") },
    { name: "typing a scene note", do: (p) => p.type("textarea", "Plain wall") },
  ] },
  { name: "house styles: Concrete", as: "super", go: concrete, steps: [
    { name: "the plate question", do: async (p) => { await p.tap("[aria-label='Open Clothing reference 1']"); await p.tap("[data-act=make-plate-single]"); } },
  ] },
  { name: "house styles: the Concrete house style", as: "super", go: async (p) => { await concrete(p); await p.tap("[data-act=open-house-style]"); } },
];
