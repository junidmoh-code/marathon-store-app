// P19-catalogue: the product list, one product's page and the name clean-up. Made-up data only; what is pressed here
// reaches the fakes and nothing else. WRITTEN, NOT RUN, against the lead's newest P19 screens (f7f2f465).
const ME = { as: "super" };
const SEARCH = "input[placeholder='Name, code or photo number']";
const products = (p) => p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]");
const list = async (p) => { await products(p); await p.tap("[data-to='products.list']"); };
const find = (name, tab) => async (p) => { await list(p); if (tab) { await p.tap("[data-act=category]"); await p.say(".nx-as button", tab); } await p.type(SEARCH, name); await p.tap("[data-act=open-product]"); };
const shoe = find("Airstride 90 Sail"), names = async (p) => { await products(p); await p.tap("[data-to='products.photos']"); await p.tap("[data-to='products.names']"); };
const receive = async (p) => { await shoe(p); await p.say("button.nx-day", "Receive Stock"); };

export const screens = [
  { name: "catalogue-list", ...ME, go: list, steps: [
    { name: "the category choices open", do: (p) => p.tap("[data-act=category]") },
    { name: "another category is chosen", do: async (p) => { await p.tap("[data-act=category]"); await p.say(".nx-as button", "Clothing"); }, may: "[data-product]" },
    { name: "the other lists open", do: (p) => p.tap("[aria-label='Other product lists']") },
    { name: "a search that finds nothing", do: (p) => p.type(SEARCH, "zzqx"), may: "[data-product]" },
    { name: "a product opens", do: (p) => p.tap("[data-act=open-product]") },
  ] },
  { name: "catalogue-product", ...ME, go: shoe, steps: [
    { name: "the photo opens", do: (p) => p.tap("button.nx-hero") },
    { name: "the name opens for typing", do: (p) => p.tap("[data-act=name-edit]") },
    { name: "a style code is copied", do: (p) => p.tap("[data-copy]") },
    { name: "a size is ticked or unticked", do: (p) => p.tap(".nx-sz") },
    { name: "a hub is ticked", do: (p) => p.tap("[data-hub=hub2]") },
    { name: "the shoebox option is switched", do: (p) => p.tap("[role=switch][aria-label='Shoebox Option']") },
    { name: "typing a retail price", do: (p) => p.type("[data-testid=retail-price]", "9") },
    { name: "receive stock opens", do: (p) => p.say("button.nx-day", "Receive Stock"), may: ".nx-group" },
    { name: "find box opens", do: (p) => p.tap("[data-act=findbox]"), may: ".nx-group" },
  ] },
  { name: "catalogue-product-receive", ...ME, go: receive, steps: [
    { name: "the places open", do: (p) => p.say("[aria-haspopup=dialog]", "Receive Into") },
    { name: "typing a quantity", do: (p) => p.type(".nx-fld--n input", "2") },
    { name: "one more", do: (p) => p.tap("button.nx-stepb[aria-label^='More']") },
  ] },
  { name: "catalogue-product-perfume", ...ME, go: find("Cedar Rain", "Perfume"), steps: [
    { name: "typing the printed barcode", do: (p) => p.type("input[aria-label='Printed barcode number from the box']", "2000000000015") },
  ] },
  { name: "catalogue-names", ...ME, go: names, steps: [
    { name: "typing in a suggestion", do: (p) => p.type("[data-testid=suggested-name]", "x") },
    { name: "a suggestion is approved and leaves", do: (p) => p.tap("[data-act=approve-name]"), may: "[data-suggestion]" },
    { name: "a suggestion is rejected and leaves", do: (p) => p.tap("[data-act=reject-name]"), may: "[data-suggestion]" },
  ] },
];
