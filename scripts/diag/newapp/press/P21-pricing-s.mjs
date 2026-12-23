// WRITTEN, NOT RUN. P21: Categories with four made-up products to sort (qa.more uncategorised, signal-studio/more.js).
// The lead's p21-categories screens find an empty list without it. The steps stop at the question: nothing is saved.
const owner = { as: "super", store: { "qa.p21.writes": "1", "qa.more": "uncategorised" } };
const TEE = '[aria-label="Select Made Up Loose Tee Plain"]', CAP = '[aria-label="Select Made Up Loose Cap Plain"]', two = async (p) => { await p.tap(TEE); await p.tap(CAP); };
const assign = async (p) => { await p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]"); await p.tap("[data-to='products.categories']"); };
const sort = async (p) => { await assign(p); await p.say(".nx-seg__b", "Uncategorised"); };
const choose = async (p, words) => { await p.say(".nx-foot button", "Assign To"); await p.say("#nx-sheets .nx-row", words); };
export const screens = [
  { name: "p21-s categories", ...owner, go: assign, steps: [
    { name: "first tick: the assign bar appears", do: (p) => p.tap(TEE) },
    { name: "Pick: the category sheet", do: (p) => p.tap("[data-act=pick]") },
    { name: "Auto-Assign asks first", do: (p) => p.tap("[data-act=stamp]") },
    { name: "two ticked, one category: Assign asks first", do: async (p) => { await two(p); await choose(p, "T-Shirts"); await p.tap("[data-act=assign]"); } },
  ] },
  { name: "p21-s categories photo", ...owner, go: async (p) => { await assign(p); await p.tap("[data-act=photo]"); }, steps: [
    { name: "the list under the photo: a category is chosen and the photo closes", do: (p) => p.say("#nx-covers .nx-choice [role=radio]", "T-Shirts") },
  ] },
  { name: "p21-s uncategorised", ...owner, go: sort, steps: [
    { name: "Move…: the category list", do: (p) => p.tap("[data-act=move]") },
    { name: "two ticked, one category: Review asks first", do: async (p) => { await two(p); await choose(p, "Bags"); await p.tap("[data-act=review]"); } },
  ] },
];
