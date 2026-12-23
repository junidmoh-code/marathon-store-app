// P24-blackfriday: Black Friday (products.bf) and BF Candidates (products.bf.candidates).
// Run at the three phone widths, then once at tablet and desktop:
//   node scripts/diag/newapp/press.mjs <build> small "bf-"      (320)
//   node scripts/diag/newapp/press.mjs <build> iphone "bf-"     (390)
//   node scripts/diag/newapp/press.mjs <build> iphoneMax "bf-"  (440)
// press.mjs itself checks sideways scroll (wide), 44px targets (target), holding (press) and every step (shift).
// Once src/next/writes.js is in, the made-up-data build has every write on (no flags here), and its callables are
// fakes: Approve, Reject, Put on sale and Remove from sale below reach nothing real. Until then those buttons are
// off and their steps only prove that tapping an off button moves nothing.
//
// THE WINDOW-SCROLL BRIDGE (useWindowIsPage in P24-blackfriday-parts.jsx): while a P24 screen is the active one,
// window.scrollY / scrollTo / scrollBy are its scroll box. Accepted only while useScreen().active (the lead,
// 23 Dec). So: before the screen opens, the browser's own ones are kept; after leaving it (Back, the browser's
// Back, another tab, a screen pushed on top) they must be the browser's own again, and the page where it was.
// A step that finds otherwise stops the screen with the numbers ("stopped" in the report).

const products = (p) => p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]");
const keep = (p) => p.evaluate(() => {
  const d = Object.getOwnPropertyDescriptor(window, "scrollY");
  window.__bridge0 = { has: !!d, get: d && d.get, to: window.scrollTo, by: window.scrollBy, y: document.scrollingElement.scrollTop };
});
const ready = (p, sel) => p.waitForSelector(sel, { visible: true, timeout: 8000 });
const bf = async (p) => { await products(p); await keep(p); await p.tap("[data-to='products.bf']"); await ready(p, "[data-testid=totals]"); };
const cand = async (p) => { await products(p); await keep(p); await p.tap("[data-to='products.bf.candidates']"); await ready(p, "[data-testid=cand-select]"); };
const SEL_BF = "[data-testid=totals]", SEL_CAND = "[data-testid=cand-select]";

/** While the screen is up: window.scrollY is its box, and scrolling the box tells the window. */
const bridged = (mark) => async (p) => {
  const bad = await p.evaluate(async (mark) => {
    const box = document.querySelector(mark)?.closest(".nx-scroll"); if (!box) return [`no scroll box around ${mark}`];
    if (box.scrollHeight - box.clientHeight < 50) return ["proves nothing: the screen's box is too short to scroll"];
    window.__bfBox = box; let told = 0; const on = () => told++; window.addEventListener("scroll", on);
    box.scrollTop = 0; await new Promise(requestAnimationFrame);
    box.scrollTop = Math.min(300, box.scrollHeight - box.clientHeight); await new Promise((r) => setTimeout(r, 150));
    window.removeEventListener("scroll", on);
    const out = [];
    if (box.scrollTop > 0 && window.scrollY !== box.scrollTop) out.push(`while open window.scrollY is ${window.scrollY}, its box is at ${box.scrollTop}`);
    if (box.scrollTop > 0 && !told) out.push("scrolling its box did not tell the window");
    return out;
  }, mark);
  if (bad.length) throw new Error(`bridge: ${bad.join("; ")}`);
};
/** After leaving: the browser's own scrollY, scrollTo, scrollBy; the page where it was; the old box tells nobody. */
const restored = (how) => async (p) => {
  await p.wait(700);
  const bad = await p.evaluate(async () => {
    const b = window.__bridge0, d = Object.getOwnPropertyDescriptor(window, "scrollY"), out = [];
    if (!b) return ["nothing was kept before opening (go did not run keep)"];
    if (!!d !== b.has || (d && d.get !== b.get)) out.push("window.scrollY is not the browser's own");
    if (window.scrollTo !== b.to) out.push("window.scrollTo is not the browser's own");
    if (window.scrollBy !== b.by) out.push("window.scrollBy is not the browser's own");
    const real = document.scrollingElement.scrollTop;
    if (real !== b.y) out.push(`the page is at ${real}, was at ${b.y}`);
    if (window.scrollY !== real) out.push(`window.scrollY says ${window.scrollY}, the page is at ${real}`);
    const box = window.__bfBox;
    if (box && box.isConnected) {                                   // still drawn underneath: it must not speak for the window
      let told = 0; const on = () => told++; window.addEventListener("scroll", on);
      box.scrollTop = box.scrollTop > 50 ? 0 : 200; await new Promise((r) => setTimeout(r, 150));
      window.removeEventListener("scroll", on);
      if (told) out.push("the P24 box underneath still sends scroll to the window");
    }
    return out;
  });
  if (bad.length) throw new Error(`bridge after ${how}: ${bad.join("; ")}`);
};
const back = (p) => p.tap(".nx-nav .nx-back");
const browserBack = async (p) => { await p.evaluate(() => history.back()); await p.wait(700); };

/** Hold a row 700 ms with a finger (the old card's long press is 500 ms); the mouse's right button where there is no finger. */
const longPress = async (p) => {
  const at = await p.evaluate(() => { const e = document.querySelector("[data-testid^=row-] .nx-order__t > span"); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(40, r.width / 2)), y: Math.round(r.top + r.height / 2) }; });
  if (!at) throw new Error("no row to hold");
  await p.down(at); await p.wait(700); await p.up(); await p.wait(500);
  if (!(await p.$(".nx-as"))) { await p.mouse.click(at.x, at.y, { button: "right" }); await p.wait(500); }
  if (!(await p.$(".nx-as"))) throw new Error("holding a row opened no sheet");
};
const bfTab = (p, words) => p.say('[aria-label="Black Friday lists"] .nx-seg__b', words);
const candTab = (p, words) => p.say('[aria-label="Candidate lists"] .nx-seg__b', words);
const ROWS_BF = "[data-testid^=row-]", ROWS_CAND = "[data-pid]";

export const screens = [
  // ── Black Friday ──
  { name: "bf-list", as: "super", go: bf, may: ROWS_BF, steps: [
    { name: "New tab", do: (p) => bfTab(p, "New"), may: ROWS_BF },
    { name: "Approved tab", do: (p) => bfTab(p, "Approved"), may: ROWS_BF },
    { name: "Posted tab", do: (p) => bfTab(p, "Posted"), may: ROWS_BF },
    { name: "To review again", do: async (p) => { await bfTab(p, "Posted"); await bfTab(p, "To review"); }, may: ROWS_BF },
    { name: "Show under 13", do: (p) => p.tap("[role=switch]"), may: ROWS_BF },
    { name: "Select, then a row ticked: the bar comes up", do: async (p) => { await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=sel-]"); } },
    { name: "Select, then Done", do: async (p) => { await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid=select-toggle]"); } },
    { name: "approve one", do: (p) => p.tap("[data-testid^=approve-]") },
    { name: "reject one", do: (p) => p.tap("[data-testid^=reject-]") },
  ] },
  { name: "bf-approved", as: "super", go: async (p) => { await bf(p); await bfTab(p, "Approved"); }, may: ROWS_BF, steps: [
    { name: "Scheduling opens", do: (p) => p.tap("[data-testid=scheduling-open]"), may: ROWS_BF },
  ] },
  { name: "bf-scheduling", as: "super", go: async (p) => { await bf(p); await bfTab(p, "Approved"); await p.tap("[data-testid=scheduling-open]"); await ready(p, "[data-testid=scheduling]"); }, steps: [
    { name: "back to Approved", do: (p) => p.tap("[data-testid=scheduling-close]"), may: ROWS_BF },
  ] },
  { name: "bf-select", as: "super", go: async (p) => { await bf(p); await p.tap("[data-testid=select-toggle]"); }, steps: [
    { name: "two rows ticked", do: async (p) => { await p.tap("[data-testid^=sel-]"); await p.tap("[data-testid^=sel-]", 1); } },
    { name: "Clear", do: async (p) => { await p.tap("[data-testid^=sel-]"); await p.tap("[data-testid=bulk-clear]"); } },
  ] },
  { name: "bf-viewer", as: "super", go: async (p) => { await bf(p); await p.tap("[data-testid^=thumb-]"); await ready(p, "[data-testid=viewer]"); }, steps: [
    { name: "next product", do: (p) => p.tap("[data-testid=viewer-next-product]") },
    { name: "next product, then previous", do: async (p) => { await p.tap("[data-testid=viewer-next-product]"); await p.tap("[data-testid=viewer-back-product]"); } },
    { name: "a photo zooms", do: (p) => p.tap("[aria-label^=Zoom]") },
  ] },
  { name: "bf-long-press", as: "super", go: bf, steps: [
    { name: "holding a row opens Generate / Approve", do: longPress },
    { name: "the sheet's Cancel", do: async (p) => { await longPress(p); await p.tap(".nx-as__c"); } },
  ] },
  { name: "bf-loading-more", as: "super", go: bf, steps: [
    { name: "Loading more… comes into sight and appends", may: "[data-testid=more]", do: async (p) => {
      if (!(await p.$("[data-testid=more]"))) throw new Error("proves nothing: no \"Loading more…\" line. The fake bfCampaignList (seed.js) has no counts or pages, so every tab is complete at once");
      const before = await p.$$eval(ROWS_BF, (r) => r.length);
      await p.evaluate(() => document.querySelector("[data-testid=more]").scrollIntoView({ block: "end" })); await p.wait(1500);
      if ((await p.$$eval(ROWS_BF, (r) => r.length)) <= before) throw new Error("Loading more… was in sight 1.5 s and no rows came");
    } },
  ] },
  { name: "bf-rejected", as: "super", go: bf, steps: [
    { name: "Rejected list opens", may: ROWS_BF, do: async (p) => {
      if (!(await p.$("[data-testid=rejected-link]"))) throw new Error("proves nothing: no Rejected row. The fake bfCampaignList (seed.js) has rejected: []");
      await p.tap("[data-testid=rejected-link]");
    } },
  ] },
  { name: "bf-bridge", as: "super", go: bf, steps: [
    { name: "window scroll while open, then Back", do: async (p) => { await bridged(SEL_BF)(p); await back(p); await restored("Back")(p); } },
    { name: "the browser's Back", do: async (p) => { await bridged(SEL_BF)(p); await browserBack(p); await restored("the browser's Back")(p); } },
    { name: "another tab", do: async (p) => { await bridged(SEL_BF)(p); await p.tap(".nx-tab[data-tab=orders],.nx-side__i[data-tab=orders]"); await restored("going to Orders")(p); } },
    { name: "House Styles pushed on top", do: async (p) => { await bridged(SEL_BF)(p); await p.tap("[data-testid=house-styles-link]"); await restored("House Styles opened over it")(p); } },
  ] },

  // ── BF Candidates ──
  { name: "bf-candidates", as: "super", go: cand, may: ROWS_CAND, steps: [
    { name: "Sneakers tab", do: (p) => candTab(p, "Sneakers"), may: ROWS_CAND },
    { name: "On sale tab", do: (p) => candTab(p, "On sale"), may: ROWS_CAND },
    { name: "In store since opens", do: (p) => p.say(".nx-row", "In store since") },
    { name: "Select, then all", do: async (p) => { await p.tap("[data-testid=cand-select]"); await p.say("[data-testid=cand-select-bar] button", "Select all"); } },
    { name: "Removed list opens", do: (p) => p.tap("[data-testid=cand-removed]") },
    { name: "put one on sale", do: async (p) => { await p.type('input[placeholder="Sale price"]', "150"); await p.say("[data-act=sale]", "Put on sale"); }, may: ROWS_CAND },
    { name: "end a sale", do: (p) => p.tap("[data-act=endSale]"), may: ROWS_CAND },
  ] },
  { name: "bf-candidates-onsale", as: "super", go: async (p) => { await cand(p); await candTab(p, "On sale"); }, may: ROWS_CAND, steps: [
    { name: "end a sale on the On sale tab", do: (p) => p.tap("[data-act=endSale]"), may: ROWS_CAND },
    { name: "Extend opens", do: (p) => p.tap("[data-act=extend]") },
  ] },
  { name: "bf-candidates-bridge", as: "super", go: cand, steps: [
    { name: "window scroll while open, then Back", do: async (p) => { await bridged(SEL_CAND)(p); await back(p); await restored("Back")(p); } },
    { name: "the browser's Back", do: async (p) => { await bridged(SEL_CAND)(p); await browserBack(p); await restored("the browser's Back")(p); } },
    { name: "another tab", do: async (p) => { await bridged(SEL_CAND)(p); await p.tap(".nx-tab[data-tab=orders],.nx-side__i[data-tab=orders]"); await restored("going to Orders")(p); } },
  ] },
];
