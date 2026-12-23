// P01-shop-s: a tongue label whose number one shoe has claimed ("qa.more": "code-index"), so that the shoe opens by itself, and the
// re-tag list with shoes that go back to the normal price ("retag-back"; both in signal-studio/more.js). WRITTEN, NOT RUN.
const shop = (more) => ({ as: "assistant", role: "assistant", size: "iphone", quiet: true, store: { "qa.more": more } });
const typed = async (p, code) => { await p.type('input[placeholder^="…or type the style number"]', code); await p.say("Set"); await p.wait(1500); await p.sees("Select a Size"); };
const O = async (p, code) => { await p.tap("[data-testid=filter-button]"); await p.tap("[data-testid=split-camera]"); await typed(p, code); };
const N = async (p, code) => { await p.tap('.nx-nav [aria-label="Find by the tongue label"]'); await p.tap("[data-testid=label-reader] input"); await typed(p, code); };
const list = async (p) => { await p.settle(); await p.evaluate(() => { window.location.hash = "#bf-sale-list/marathon-pe"; }); await p.wait(1200); await p.sees("Back to normal price"); await p.sees("sale ended (was"); };

export const jobs = [
  { ...shop("code-index"), name: "find by label: the number is one shoe's, it opens by itself", old: (p) => O(p, "QA1002-102"), new: (p) => N(p, "QA1002-102") },
  { ...shop("retag-back"), name: "re-tag list: the tags that go back to the normal price", old: list, new: list },
  // Planted: the list of the one is opened for a shop, the other finds a shoe by its label.
  { ...shop("code-index,retag-back"), name: "self-check: the list opened in the one, a label read in the other", expect: "different", old: list, new: (p) => N(p, "QA1002-102") },
];
