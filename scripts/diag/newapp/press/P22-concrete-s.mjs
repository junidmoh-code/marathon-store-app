// WRITTEN, NOT RUN. P22: the Concrete plates, and the Concrete house style with a photo that waits (qa.more plates, concrete-more).
// The steps stop at the question: nothing is made, approved or remade.
const style = async (p) => { await p.evaluate(() => { window.location.hash = "#house-styles"; }); await p.wait(900); await p.say(".nx-seg__b", "Concrete"); await p.tap("[data-act=open-house-style]"); await p.wait(800); };
const owner = (more) => ({ as: "super", store: { "qa.more": more } });
export const screens = [
  { name: "p22-s concrete plates", ...owner("plates"), go: async (p) => { await p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]"); await p.tap("[data-to='products.concrete']"); await p.tap("[data-act=open-plates]"); await p.wait(800); }, steps: [
    { name: "Remake asks first", do: (p) => p.tap("[data-act=remake-bag]") },
  ] },
  { name: "p22-s concrete house style", ...owner("concrete-more"), go: style, steps: [
    { name: "a product is ticked", do: (p) => p.say(".nx-row", "Made Up Concrete Tee Plain") },
    { name: "Generate asks for the cost", do: async (p) => { await p.say(".nx-row", "Made Up Concrete Tee Plain"); await p.tap("[data-act=house-style-generate]"); } },
    { name: "Regenerate asks for the cost", do: (p) => p.tap("[data-act=house-style-regenerate]") },
  ] },
];
