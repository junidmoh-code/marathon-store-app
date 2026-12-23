// P19-catalogue: All Products (products.list), one product (products.detail), Name Clean-up (products.names, owner).
// Run at the three phone widths, then once at tablet and desktop:
//   node scripts/diag/newapp/press.mjs <build> small "catalogue"      (320)
//   node scripts/diag/newapp/press.mjs <build> iphone "catalogue"     (390)
//   node scripts/diag/newapp/press.mjs <build> iphoneMax "catalogue"  (440)
// press.mjs checks sideways scroll, 44px targets, holding, segments/switches/sizes, the keyboard on every field in
// sight, and every step below. In the made-up-data build every write is on, and every write reaches only the fakes.
//
// "GENERATE SUGGESTIONS" (data-act=generate-names) STARTS A PAID AI RUN (cleanProductNames). NEVER PRESSED. How:
//   1. `go` of every screen here, before anything opens, puts a guard in the page: any [data-act=generate-names]
//      that appears is made `disabled` at once (a MutationObserver), so press.mjs counts it "off" and neither holds
//      it (press) nor taps it (answer); and a capture-phase listener on the window swallows any touch, pointer,
//      mouse or click that lands on it, before React can see it.
//   2. Every step checks afterwards that cleanProductNames was never called (window.__calls) and stops if it was.
//   Nothing in press.mjs is changed. The same guard covers the box panel's paid draws: Generate Box
//   (data-act=findbox-generate, boxFind action "generate") and Generate with the <brand> box (data-act=autobox).
//
// window.confirm (today's Delete and Approve All ask with the browser's own box): every page here answers it
// "Cancel" and keeps the words, so nothing is deleted and nothing hangs. The step "delete asks first" proves the
// question comes.

const guard = (p) => {
  if (!p.__dialogs) { p.__dialogs = []; p.on("dialog", (d) => { p.__dialogs.push(d.message()); d.dismiss().catch(() => {}); }); }
  return p.evaluate(() => {
    if (window.__noPaidRun) return; window.__noPaidRun = true;
    const PAID = "[data-act=generate-names],[data-act=findbox-generate],[data-act=autobox]";
    const off = () => document.querySelectorAll(PAID).forEach((b) => { if (!b.disabled) b.disabled = true; });
    new MutationObserver(off).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] }); off();
    for (const t of ["touchstart", "touchend", "pointerdown", "pointerup", "mousedown", "mouseup", "click"]) {
      window.addEventListener(t, (e) => { if (e.target instanceof Element && e.target.closest(PAID)) { e.preventDefault(); e.stopImmediatePropagation(); } }, { capture: true, passive: false });
    }
  });
};
const noPaidRun = async (p) => {
  const n = await p.evaluate(() => (window.__calls || []).filter((c) => c.name === "cleanProductNames" || (c.name === "boxFind" && c.data && c.data.action === "generate")).length);
  if (n) throw new Error(`a paid run (cleanProductNames, or boxFind generate) was called ${n}×`);
};
/** A step that also proves the paid run was not started. */
const st = (name, act, may) => ({ name, may, do: async (p) => { await act(p); await noPaidRun(p); } });

const products = (p) => p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]");
const list = async (p) => { await guard(p); await products(p); await p.tap("[data-to='products.list']"); await p.waitForSelector("[data-testid=product-count]", { visible: true, timeout: 8000 }); };
const detail = (p) => shoe(p);   // every product-page screen opens the same sneaker (box photo, shoebox and box tools are sneaker-only)
const SHOE = "Velo Airstride 90 Sail Orange";   // a sneaker in the made-up data with box tools (as press/P19-catalogue-box.mjs)
const shoe = async (p) => { await list(p); await p.type("input[type=search]", "Airstride"); await p.tap(`[data-act=open-product][aria-label="${SHOE}"]`); await p.waitForSelector("[data-type=sneaker]", { timeout: 8000 }); };
const into =(sel) => (p) => p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) throw new Error(`not on the screen: ${sel}`); e.scrollIntoView({ block: "center" }); }, sel);
const has = (p, sel) => p.$(sel).then(Boolean);
const openReceive = async (p) => { await into(".nx-day")(p); await p.say(".nx-day", "Receive Stock"); };
const pickPlace = async (p) => { await p.say(".nx-row", "Receive Into"); await p.tap(".nx-sheet [role=radio]"); };
const receiveOne = async (p) => {
  await openReceive(p); await pickPlace(p);
  await into(".nx-fld--n input")(p); await p.type(".nx-fld--n input", "1");
  await into("[data-act=receive]")(p); await p.tap("[data-act=receive]");
};
const names = async (p) => { await list(p); await p.tap("[aria-haspopup=menu]"); await p.say(".nx-mi", "Name Clean-up"); await p.waitForSelector("[data-testid=to-review]", { timeout: 8000 }); };
const back = (p) => p.tap(".nx-nav .nx-back");
const GROW = ".nx-group";   // a section that opens in place pushes what is under it down: meant

export const screens = [
  // ── All Products ──
  { name: "catalogue-list", as: "super", go: list, may: "[data-product]", steps: [
    st("another category, one tap", (p) => p.tap('[aria-label="Which products"] [role=radio][aria-checked=false]'), "[data-product]"),
    st("Clothing, then back to the first", async (p) => {
      if (!(await has(p, '[aria-label="Which products"] [data-cat="Clothing"]'))) throw new Error('proves nothing: no [data-cat="Clothing"] chip');
      await p.tap('[aria-label="Which products"] [data-cat="Clothing"]'); await p.tap('[aria-label="Which products"] [role=radio]');
    }, "[data-product]"),
    st("a product opens", (p) => p.tap("[data-act=open-product]")),
    st("the other lists menu", (p) => p.tap("[aria-haspopup=menu]")),
    st("no-code explained", async (p) => {
      if (!(await has(p, "[data-act=no-code]"))) throw new Error("proves nothing: no No Style Code row (no product in the made-up data is exempt)");
      await p.tap("[data-act=no-code]");
    }),
  ] },
  { name: "catalogue-list-search", as: "super", go: list, may: "[data-product]", steps: [
    st("typing a name", (p) => p.type("input[type=search]", "Air"), "[data-product]"),
    st("typing what finds nothing", (p) => p.type("input[type=search]", "zzqx"), "[data-product]"),
  ] },

  // ── One product ──
  { name: "catalogue-detail", as: "super", go: detail, steps: [
    st("the photo opens", (p) => p.tap(".nx-hero")),
    st("name: edit opens", (p) => p.tap("[data-act=name-edit]"), GROW),
    st("name: typing, then Cancel", async (p) => { await p.tap("[data-act=name-edit]"); await p.type("[data-testid=name-input]", " X"); await p.tap("[data-act=name-cancel]"); }, GROW),
    st("type: the one it is already", async (p) => { await into("[data-type=sneaker]")(p); await p.tap("[data-type=sneaker]"); }),
    st("a size on and off", async (p) => { await into(".nx-sz")(p); await p.tap(".nx-sz"); await p.tap(".nx-sz"); }),
    st("a hub on and off", async (p) => { await into("[data-hub]")(p); await p.tap("[data-hub]:not([disabled])"); await p.tap("[data-hub]:not([disabled])"); }),
    st("Shoebox Option on and off", async (p) => { await into('[role=switch][aria-label="Shoebox Option"]')(p); await p.tap('[role=switch][aria-label="Shoebox Option"]'); await p.tap('[role=switch][aria-label="Shoebox Option"]'); }),
    st("Receive Stock opens", openReceive, GROW),
    st("delete asks first", async (p) => {
      const before = p.__dialogs.length; await into("[data-act=delete-product]")(p); await p.tap("[data-act=delete-product]");
      if (p.__dialogs.length === before && !(await has(p, ".nx-alert,[role=alertdialog]"))) throw new Error("Delete Product asked nothing (or the button is off)");
    }),
    st("type: change to clothing", async (p) => { await into("[data-type=clothing]")(p); await p.tap("[data-type=clothing]"); }, GROW),
  ] },
  // the fields with the keyboard up: press.mjs's keyboard check runs on what is in sight when the screen is ready
  { name: "catalogue-detail-name", as: "super", go: async (p) => { await detail(p); await p.tap("[data-act=name-edit]"); await into("[data-testid=name-input]")(p); }, steps: [
    st("typing a name", (p) => p.type("[data-testid=name-input]", " Low")),
    st("save", async (p) => { await p.type("[data-testid=name-input]", " Low"); await p.tap("[data-act=name-save]"); }, GROW),
  ] },
  { name: "catalogue-detail-prices", as: "super", go: async (p) => { await detail(p); await into("[data-testid=stock-price]")(p); }, steps: [
    st("typing a stock price, Enter", async (p) => { await p.type("[data-testid=stock-price]", "5"); await p.keyboard.press("Enter"); }),
    st("typing a retail price, Enter", async (p) => { await p.type("[data-testid=retail-price]", "9"); await p.keyboard.press("Enter"); }),
  ] },
  { name: "catalogue-detail-receive", as: "super", go: async (p) => { await detail(p); await openReceive(p); await into(".nx-fld--n input")(p); }, steps: [
    st("where to receive: the sheet", (p) => p.say(".nx-row", "Receive Into")),
    st("a place picked", pickPlace),
    st("typing a quantity", (p) => p.type(".nx-fld--n input", "2")),
    st("received: first distribution opens by itself", async (p) => { await pickPlace(p); await into(".nx-fld--n input")(p); await p.type(".nx-fld--n input", "1"); await into("[data-act=receive]")(p); await p.tap("[data-act=receive]"); }, GROW),
  ] },
  // After a receive the first-distribution screen (P20) opens by itself, as today; back from it, the label row waits.
  { name: "catalogue-detail-after-receive", as: "super", go: async (p) => {
    await detail(p); await receiveOne(p); await p.wait(800);
    if (!(await has(p, "[data-act=receive]"))) await back(p);
    await into("[data-act=print-labels],[data-act=distribute]")(p);
  }, steps: [
    st("Not Now", async (p) => { if (await has(p, "[data-act=print-labels]")) await p.say(".nx-row", "Not Now"); else throw new Error("proves nothing: no Print Barcode Labels row after receiving"); }, GROW),
  ] },
  { name: "catalogue-detail-photo", as: "super", go: async (p) => { await detail(p); await into("[data-act=replace-photo]")(p); }, steps: [
    st("remove the photo, then Undo", async (p) => {
      if (!(await has(p, "[data-act=remove-photo]"))) throw new Error("proves nothing: this product has no photo to remove");
      await p.tap("[data-act=remove-photo]"); await p.wait(400);
      if (!(await has(p, "[data-act=undo-photo]"))) throw new Error("no Undo Photo after Remove Photo");
      await p.tap("[data-act=undo-photo]");
    }),
    st("box photo: remove", async (p) => {
      if (!(await has(p, "[data-act=box-photo]"))) throw new Error("proves nothing: no Box Photo section (not a sneaker)");
      if (!(await has(p, "[data-act=remove-box-photo]"))) throw new Error("proves nothing: no box photo in the made-up data to remove");
      await into("[data-act=remove-box-photo]")(p); await p.tap("[data-act=remove-box-photo]");
    }),
  ] },

  // Find the Box / Upload Box (P19-catalogue-box.jsx), drawn on a sneaker's page. Generate Box is never pressed (guard).
  { name: "catalogue-detail-box", as: "super", go: async (p) => { await shoe(p); if (!(await has(p, "[data-act=findbox]"))) throw new Error("no Find Box on this product (hasBoxTools false)"); await into("[data-act=findbox]")(p); }, steps: [
    st("Find Box opens the panel", (p) => p.tap("[data-act=findbox]"), GROW),
    st("Find Box, then Close Box", async (p) => { await p.tap("[data-act=findbox]"); await p.wait(1500); await p.tap("[data-act=findbox]"); }, GROW),
    st("Upload Box: a photo picked, Save and Cancel come", async (p) => {
      const input = await p.$("[data-testid^=uploadbox-file-]"); if (!input) throw new Error("no Upload Box file input");
      await input.uploadFile(new URL("../writes/P19-catalogue-box.svg", import.meta.url).pathname); await p.wait(800);
      if (!(await has(p, "[data-act=box-upload-save]"))) throw new Error("a picked photo showed no Save Box");
    }, GROW),
    st("Upload Box: picked, then Cancel", async (p) => {
      const input = await p.$("[data-testid^=uploadbox-file-]"); if (!input) throw new Error("no Upload Box file input");
      await input.uploadFile(new URL("../writes/P19-catalogue-box.svg", import.meta.url).pathname); await p.wait(800); await p.say(".nx-row", "Cancel");
    }, GROW),
  ] },

  // ── Name Clean-up (the owner) ──
  { name: "catalogue-names", as: "super", go: names, may: "[data-suggestion]", steps: [
    st("typing a new name", (p) => p.type("[data-testid=suggested-name]", " X")),
    st("approve one", (p) => p.tap("[data-act=approve-name]"), "[data-suggestion]"),
    st("reject one", (p) => p.tap("[data-act=reject-name]"), "[data-suggestion]"),
    st("approve the high ones", async (p) => { if (!(await has(p, "[data-act=approve-high]"))) throw new Error("proves nothing: no high-confidence suggestion"); await p.tap("[data-act=approve-high]"); }, "[data-suggestion]"),
    st("approve all asks first", async (p) => {
      const before = p.__dialogs.length; await p.tap("[data-act=approve-all]");
      if (p.__dialogs.length === before && !(await has(p, ".nx-alert,[role=alertdialog]"))) throw new Error("Approve All asked nothing");
    }),
  ] },
];
