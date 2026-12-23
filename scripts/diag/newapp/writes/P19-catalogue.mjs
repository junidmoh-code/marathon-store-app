// P19-catalogue same writes (S145-REDESIGN): every action that writes on one product's page (products.detail) and in
// the name clean-up (products.names), done in today's app and in the new screens, on the made-up data only.
// The made-up-data (QA) build switches every P19 write on by itself (tested() in screens/P19-catalogue.jsx), so no
// job sets a flag. On the preview and live they stay off with "Not tested yet" until these jobs AND review pass.
//
// NEVER PRESSED HERE: Generate Suggestions (cleanProductNames, a paid AI run), Find Box / Upload Box (boxFind), and
// anything that leaves the made-up data. Every request off the page is aborted by writes.mjs anyway.
//
// Made up for the job, the same in both apps, and invisible to the comparison (window.__qa.set writes into the fake
// database without logging, see signal-studio/database.js):
//   - the name proposals' confidence: the seed stores "high"/"medium"/"low" (text), so no row is ever "85% or more"
//     and the order is undefined. sure() gives them numbers: the first 0.92, the rest below 0.85.
//   - a box photo on the shoe, for "remove the box photo".
// A photo file is drawn on a canvas in the page (64x64, no real picture) and handed to the app's own file input,
// after tapping the app's own button (the file chooser it opens is cancelled).
const SHOE = "Northpeak Court Classic White";          // sneaker, hub1 only, retail 999, stock 460, has a photo
const NOPIC = "Solstice Sample Pair No Photo Yet";      // sneaker without a photo
const admin = { as: "super", role: "admin", size: "iphone" };
const studio = { as: "super", role: "ai_studio", size: "iphone" };

/* ── shared helpers ── */
// Mark one element of today's app (an attribute on the page, not a database write) so p.tap gives it a real tap.
const mark = (p, fn, ...args) => p.evaluate(`(${fn})(...${JSON.stringify(args)})`).then((ok) => { if (!ok) throw new Error(`nothing to mark (${args.join(", ")})`); });
const pick = async (p, fn, ...args) => { await mark(p, fn, ...args); await p.tap("[data-qa-pick]"); };
// Today's grouped sections: a title div, then the card. The idx-th control in the card (or the first unticked size).
const inSection = function (title, sel, idx) {
  document.querySelectorAll("[data-qa-pick]").forEach((e) => e.removeAttribute("data-qa-pick"));
  const head = [...document.querySelectorAll("div")].find((e) => e.children.length === 0 && e.textContent.trim() === title);
  const card = head && head.nextElementSibling; if (!card) return false;
  const all = [...card.querySelectorAll(sel)];
  // A size button of today: ticked = rgba(60,110,255,.18) behind it, not ticked = rgba(255,255,255,.03).
  const el = idx === "off" ? all.find((b) => /0\.03\)/.test(b.style.background)) : idx === "on" ? all.find((b) => /60, 110, 255, 0\.18/.test(b.style.background)) : all[idx];
  if (!el) return false; el.setAttribute("data-qa-pick", ""); return true;
};
const leaf = function (text) {
  document.querySelectorAll("[data-qa-pick]").forEach((e) => e.removeAttribute("data-qa-pick"));
  const el = [...document.querySelectorAll("div,span")].find((e) => e.children.length === 0 && e.textContent.trim() === text);
  if (!el) return false; el.setAttribute("data-qa-pick", ""); return true;
};
const select = function (sel, word) {
  document.querySelectorAll("[data-qa-pick]").forEach((e) => e.removeAttribute("data-qa-pick"));
  const el = [...document.querySelectorAll(sel)].find((s) => s.textContent.includes(word));
  if (!el) return false; el.setAttribute("data-qa-pick", ""); return true;
};

/** Tap the app's own photo button, cancel the chooser it opens, hand the made-up picture to its file input. */
async function giveFile(p, open, input, n = 0) {
  const chooser = p.waitForFileChooser({ timeout: 4000 }).catch(() => null);
  await open(); const c = await chooser; if (c) await c.cancel().catch(() => {});
  const ok = await p.evaluate(async (css, n) => {
    const cv = document.createElement("canvas"); cv.width = cv.height = 64; const g = cv.getContext("2d");
    g.fillStyle = "#3a6"; g.fillRect(0, 0, 64, 64); g.fillStyle = "#fff"; g.fillRect(16, 16, 32, 32);
    const blob = await new Promise((r) => cv.toBlob(r, "image/png"));
    const el = [...document.querySelectorAll(css)][n]; if (!el) return false;
    const dt = new DataTransfer(); dt.items.add(new File([blob], "made-up.png", { type: "image/png", lastModified: 0 }));
    el.files = dt.files; el.dispatchEvent(new Event("change", { bubbles: true })); return true;
  }, input, n);
  if (!ok) throw new Error(`no file input ${input}`);
  await p.wait(1500); await p.settle();
}
/** A price box: select what is there, type the new price, Enter (both apps save on blur). */
async function price(p, css, n, text) {
  await p.tap(css, n); await p.evaluate(() => document.activeElement?.select?.());
  await p.keyboard.type(text, { delay: 15 }); await p.keyboard.press("Enter"); await p.settle();
}
const seedBox = (p) => p.evaluate((name) => {
  const all = window.__qa.get("products") || {}; const id = Object.keys(all).find((k) => all[k].name === name);
  if (id) window.__qa.set(`products/${id}/photoBoxUrl`, "https://example.invalid/qa-box.jpg"); return !!id;
}, SHOE);
const sure = (p) => p.evaluate(() => {
  const all = window.__qa.get("aiAssistant/nameProposals") || {}; let i = 0;
  for (const k of Object.keys(all).sort()) if (all[k].status === "pending") { window.__qa.set(`aiAssistant/nameProposals/${k}/confidence`, i === 0 ? 0.92 : 0.8 - i / 100); i++; }
});

/* ── today's app ── */
const O = {
  open: async (p, name = SHOE) => { await pick(p, leaf, name); },
  sec: (p, title, sel, idx) => pick(p, inSection, title, sel, idx),
  photoIn: 'input[type=file][accept="image/*"]',            // 0 = the photo, 1 = the box photo
  price: 'input[type=number][placeholder="—"]',              // 0 = stock, 1 = retail
  names: (p) => p.say("Name Cleanup"),
};
/* ── the new screens ── */
const N = {
  // find: type the name into the list's search first (a product further down the list is not drawn until scrolled to).
  open: async (p, name = SHOE, find = false) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.list']");
    if (find) await p.type('input[placeholder="Search name, code or photo number…"]', name);
    await p.tap(`[data-act=open-product][aria-label="${name}"]`); },
  price: (id) => `input[data-testid=${id}], [data-testid=${id}] input`,
  // Through AI Studio, as today's job (role ai_studio, AiStudioView): not through the list, which starts AdminView's
  // engine (marathon_admin_section, shopify_publish_concrete) that today's AI Studio never runs.
  names: async (p) => { await p.tap(".nx-tab[data-tab=products]"); if (!(await p.$("[data-to='products.names']"))) await p.tap("[data-to='products.photos']"); await p.tap("[data-to='products.names']"); },
};

export const jobs = [
  /* ── photo ── */
  { ...admin, name: "photo: give a product without a photo its first photo",
    old: async (p) => { await O.open(p, NOPIC); await giveFile(p, () => p.say("Replace photo"), O.photoIn, 0); },
    new: async (p) => { await N.open(p, NOPIC, true); await giveFile(p, () => p.tap("[data-act=replace-photo]"), "[data-testid=photo-file]"); } },
  { ...admin, name: "photo: replace a product's photo",
    old: async (p) => { await O.open(p); await giveFile(p, () => p.say("Replace photo"), O.photoIn, 0); },
    new: async (p) => { await N.open(p); await giveFile(p, () => p.tap("[data-act=replace-photo]"), "[data-testid=photo-file]"); } },
  { ...admin, name: "photo: remove the photo (after the confirmation)",
    old: async (p) => { await O.open(p); await p.say("Remove photo"); },
    new: async (p) => { await N.open(p); await p.tap("[data-act=remove-photo]"); } },
  { ...admin, name: "photo: replace it, then Undo Photo",
    old: async (p) => { await O.open(p); await giveFile(p, () => p.say("Replace photo"), O.photoIn, 0); await p.say("Undo photo"); },
    new: async (p) => { await N.open(p); await giveFile(p, () => p.tap("[data-act=replace-photo]"), "[data-testid=photo-file]"); await p.tap("[data-act=undo-photo]"); } },

  /* ── box photo ── */
  { ...admin, name: "box photo: add one",
    old: async (p) => { await O.open(p); await giveFile(p, () => p.say("＋ Add"), O.photoIn, 1); },
    new: async (p) => { await N.open(p); await giveFile(p, () => p.tap("[data-act=box-photo]"), "[data-testid=box-file]"); } },
  { ...admin, name: "box photo: remove it (after the confirmation)",
    old: async (p) => { await seedBox(p); await O.open(p); await p.say("Remove"); },
    new: async (p) => { await seedBox(p); await N.open(p); await p.tap("[data-act=remove-box-photo]"); } },

  /* ── name ── */
  { ...admin, name: "name: edit and save",
    old: async (p) => { await O.open(p); await p.tap("[data-testid=name-edit]"); await p.type("[data-testid=name-input]", " Low"); await p.tap("[data-testid=name-save]"); },
    new: async (p) => { await N.open(p); await p.tap("[data-act=name-edit]"); await p.type("input[data-testid=name-input], [data-testid=name-input] input", " Low"); await p.tap("[data-act=name-save]"); } },

  /* ── type, sizes ── */
  { ...admin, name: "type: change a sneaker to Clothing",
    old: async (p) => { await O.open(p); await O.sec(p, "Type", "button", 1); },
    new: async (p) => { await N.open(p); await p.tap("[data-type=clothing]"); } },
  { ...admin, name: "sizes: add the first size that is not ticked",
    old: async (p) => { await O.open(p); await O.sec(p, "Available sizes", "button", "off"); },
    new: async (p) => { await N.open(p); await p.tap('.nx-sz[aria-pressed="false"]'); } },
  { ...admin, name: "sizes: take the first ticked size off",
    old: async (p) => { await O.open(p); await O.sec(p, "Available sizes", "button", "on"); },
    new: async (p) => { await N.open(p); await p.tap('.nx-sz[aria-pressed="true"]'); } },

  /* ── receive stock ── */
  { ...admin, name: "receive stock: 2 of the first size into Central",
    old: async (p) => { await O.open(p); await p.say("Add re-order quantities"); await mark(p, select, "select", "— location —"); await p.select("[data-qa-pick]", "central"); await p.settle();
      await p.type('input[type=number][placeholder="0"]', "2"); await p.say("Receive into "); },
    new: async (p) => { await N.open(p); await p.tap(".nx-day[aria-expanded=false]"); await p.say("Receive Into"); await p.say("Central", { in: "[role=dialog]" });
      await p.type(".nx-fld--n input", "2"); await p.tap("[data-act=receive]");
      await p.tap("[data-act=print-labels]"); } },   // today opens the label sheet by itself after a receive

  /* ── prices, shoebox ── */
  { ...admin, name: "price: change the stock price",
    old: async (p) => { await O.open(p); await price(p, O.price, 0, "500"); },
    new: async (p) => { await N.open(p); await price(p, N.price("stock-price"), 0, "500"); } },
  { ...admin, name: "price: change the retail price",
    old: async (p) => { await O.open(p); await price(p, O.price, 1, "1500"); },
    new: async (p) => { await N.open(p); await price(p, N.price("retail-price"), 0, "1500"); } },
  // Retail below the stock price: saveProductPrices asks first (window.confirm); writes.mjs accepts every dialog.
  { ...admin, name: "price: an unusual retail price, confirmed",
    old: async (p) => { await O.open(p); await price(p, O.price, 1, "300"); },
    new: async (p) => { await N.open(p); await price(p, N.price("retail-price"), 0, "300"); } },
  { ...admin, name: "shoebox option: switch it on",
    old: async (p) => { await O.open(p); await p.say("Shoebox option"); },
    new: async (p) => { await N.open(p); await p.tap('[role=switch][aria-label="Shoebox Option"]'); } },

  /* ── hubs, delete ── */
  { ...admin, name: "hubs: tick the second hub",
    old: async (p) => { await O.open(p); await O.sec(p, "Hubs", ":scope > div > div:first-child", 1); },
    new: async (p) => { await N.open(p); await p.tap("[data-hub]", 1); } },
  { ...admin, name: "delete the product (after the confirmation)",
    old: async (p) => { await O.open(p); await p.say("Delete product"); },   // today's words (App.jsx:4482)
    new: async (p) => { await N.open(p); await p.tap("[data-act=delete-product]"); } },

  /* ── name clean-up (Generate Suggestions is never pressed: paid) ── */
  { ...studio, name: "names: approve the first suggestion",
    old: async (p) => { await sure(p); await O.names(p); await p.say("Approve"); },
    new: async (p) => { await sure(p); await N.names(p); await p.tap("[data-act=approve-name]"); } },
  { ...studio, name: "names: edit the first suggestion, then approve",
    old: async (p) => { await sure(p); await O.names(p); await p.type('input[aria-label="Suggested name (editable)"]', " II"); await p.say("Approve"); },
    new: async (p) => { await sure(p); await N.names(p); await p.type("input[data-testid=suggested-name], [data-testid=suggested-name] input", " II"); await p.tap("[data-act=approve-name]"); } },
  { ...studio, name: "names: reject the first suggestion",
    old: async (p) => { await sure(p); await O.names(p); await p.say("Reject"); },
    new: async (p) => { await sure(p); await N.names(p); await p.tap("[data-act=reject-name]"); } },
  { ...studio, name: "names: approve the high-confidence ones",
    old: async (p) => { await sure(p); await O.names(p); await p.say("Approve 1 high-confidence"); },
    new: async (p) => { await sure(p); await N.names(p); await p.tap("[data-act=approve-high]"); } },
  { ...studio, name: "names: approve all (after the confirmation)", wait: 4000,
    old: async (p) => { await sure(p); await O.names(p); await p.say("Approve all ("); },
    new: async (p) => { await sure(p); await N.names(p); await p.tap("[data-act=approve-all]"); } },

  /* ── self-check: must be caught ── */
  { ...admin, name: "self-check: a different retail price must be caught", expect: "different",
    old: async (p) => { await O.open(p); await price(p, O.price, 1, "1500"); },
    new: async (p) => { await N.open(p); await price(p, N.price("retail-price"), 0, "1400"); } },
];
