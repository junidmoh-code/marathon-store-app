// P19-catalogue-s: what the made-up catalogue could not show ("qa.more": "catalogue-more", signal-studio/more.js): products saved
// without a style code, extra angles, the words of a label, and other boxes beside the one found. WRITTEN, NOT RUN.
const admin = { as: "super", role: "admin", size: "iphone", store: { "qa.more": "catalogue-more" } };
const SHOE = "Velo Airstride 90 Sail Orange", WORDS = "VELO TESTING WORDS";
const O = async (p) => { await p.type('input[placeholder="Search name, code or photo number…"]', SHOE); await p.say(SHOE); await p.wait(800); };
const list = async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.list']"); };
const N = async (p) => { await list(p); await p.type('input[placeholder="Search name, code or photo number…"]', SHOE); await p.tap(`[data-act=open-product][aria-label="${SHOE}"]`); await p.wait(800); };
const oldBoxes = async (p, n) => { await O(p); await p.say("Find box"); await p.wait(1500); await p.say("Other boxes"); await p.tap('[data-testid^="box-"][data-testid*="-qa-box-"]', n); await p.wait(1000); };
const newBoxes = async (p, n) => { await N(p); await p.tap("[data-act=findbox]"); await p.wait(1500); await p.tap("[data-act=findbox-others]"); await p.tap('.nx-shelfb[aria-label*=" box"]', n); await p.wait(1000); };

export const jobs = [
  { ...admin, quiet: true, name: "list: how many have no style code, and why",
    old: async (p) => { await p.sees("2 no-code"); },
    new: async (p) => { await list(p); await p.sees("2 no-code"); await p.tap("[data-act=no-code]"); await p.sees("no_code_exists: 1"); await p.sees("label_missing: 1"); await p.say("OK"); } },
  { ...admin, quiet: true, name: "product: an extra angle opened",
    old: async (p) => { await O(p); await p.sees("EXTRA ANGLES"); await p.tap('img[style*="width: 46px"]', 1); }, new: async (p) => { await N(p); await p.tap('[aria-label="View extra angle"]', 1); } },
  { ...admin, name: "product: copy the words of its label",
    old: async (p) => { await O(p); await p.tap(`button[title="Tap to copy ${WORDS}"]`); }, new: async (p) => { await N(p); await p.sees("Label says"); await p.say(WORDS); } },
  { ...admin, name: "box: Other Boxes, the second one chosen (box.choose)", old: (p) => oldBoxes(p, 1), new: (p) => newBoxes(p, 1) },
  { ...admin, name: "self-check: another box chosen must be caught", expect: "different", old: (p) => oldBoxes(p, 1), new: (p) => newBoxes(p, 0) },
];
