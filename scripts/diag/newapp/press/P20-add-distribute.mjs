// P20-add: Share Out (products.distribute) and the print step after it. The earlier P20 press file (press/P20-add.mjs,
// end) could not reach Share Out; it is reachable now in the made-up-data build, where every write is on and reaches
// only the fakes:
//   from "add"     a saved product with stock received into Central: products.add opens Share Out by itself
//                  (useDistributeWhenAsked, P20-add-parts.jsx), or through the saved row's "received" button.
//                  The way in is the one writes/P20-add-distribute.mjs uses: a perfume, one size "_", one unit at Central.
//   from "detail"  a product page (P19) after Receive Stock into Central: "Send First Stock Out" (data-act=distribute).
//
// Run at the three phone widths:
//   node scripts/diag/newapp/press.mjs <build> small     "^distribute-"     (320)
//   node scripts/diag/newapp/press.mjs <build> iphone    "^distribute-"     (390)
//   node scripts/diag/newapp/press.mjs <build> iphoneMax "^distribute-"     (440)
// Every screen here is named "distribute-…", so "^distribute-" runs exactly this file.
//
// NOTHING THAT PAYS, POSTS OR PRINTS FOR REAL:
//   - "Print Labels" (data-act=print / print-labels) opens the label sheet, which reserves barcodes and leads to the
//     printer. It is never tapped in a step, and screens that show the print step skip "answer" (press.mjs taps one
//     control of each kind there). Holding it (press) triggers nothing. Only "Not Now" (data-act=print-later) is tapped.
//   - window.print and any dialog are answered by the page guard below: print is swallowed and counted, a dialog is
//     dismissed. Every step checks afterwards that nothing was printed and stops if it was.
//   - Create / Resume / Retry make transfers in the made-up database only (the made-up-data build). They are tapped
//     only where a step says so.
// WRITTEN, NOT RUN (no browser here): `node --check` only. Selectors come from P20-add-distribute.jsx, P20-add-parts.jsx,
// P19-catalogue-detail.jsx and the two earlier P20/P19 files; a step that cannot find its control stops and says so.
//
// Screens:
//   distribute-ask             Share Out opened after the save: "Start Distribution" / "Skip for Now"
//   distribute-empty           the edit step with nothing ticked (a perfume: the standard tables suggest nothing)
//   distribute-one             one place ticked, one unit
//   distribute-several         three places ticked, a unit each
//   distribute-suggestion      from a product page after Receive: a sneaker with sizes, the suggestion already ticked
//   distribute-done            Create pressed: "n Units Distributed"
//   distribute-print           after Share Out is closed: the print step on Add Product (open), then Not Now (closed)
//   distribute-still-sending   Back while transfers are on their way: the "Still Sending" question
// Not reachable on this data (said, not faked): the resume step (needs an unfinished batch for the product being
// opened; its id is made at save time) and the retry step (a line must fail between Create and the write).

const ME = { as: "super", role: "admin" };
const NAME = "Testing Scent Cedar 50ml";
const GROW = ".nx-group";   // a ticked place adds its own group of sizes under it: meant to move what is below

/** No print and no stuck dialog, in any step (see the top). */
const guard = (p) => {
  if (!p.__dialogs) { p.__dialogs = []; p.on("dialog", (d) => { p.__dialogs.push(d.message()); d.dismiss().catch(() => {}); }); }
  return p.evaluate(() => { if (window.__noPrint) return; window.__noPrint = true; window.__printed = 0; window.print = () => { window.__printed += 1; }; });
};
const noPrint = async (p) => { const n = await p.evaluate(() => window.__printed || 0); if (n) throw new Error(`printed ${n}× (must never happen here)`); };
/** A step that also proves nothing was printed. */
const st = (name, act, may) => ({ name, may, do: async (p) => { await guard(p); await act(p); await noPrint(p); } });

const products = (p) => p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]");
/** Add Product: a perfume with a shop barcode, one unit into Central, Save. Share Out then opens by itself. */
const savePerfume = async (p) => {
  await guard(p);
  await products(p); await p.tap("[data-to='products.add']");
  await p.say("[aria-haspopup=dialog]", "Category"); await p.type(".nx-choice__q input", "perf"); await p.say("[role=radio]", "Perfumes");
  await p.tap("[data-act=continue]");
  await p.type("input[placeholder^='e.g. Nike Air Force']", NAME);
  await p.tap("[data-act=barcode-auto]");
  await p.say("[aria-haspopup=dialog]", "Receive Into"); await p.say("[role=radio]", "Central");
  await p.type("input[data-qty='_']", "1");
  await p.evaluate(() => document.activeElement?.blur?.());
  await p.tap("[data-act=save]"); await p.wait(1500);
};
/** Share Out's first step, from the add flow: by itself, or through Still Saving's saved row ("Distribute / print labels"). */
const ask = async (p) => {
  await savePerfume(p);
  if (!(await p.$("[data-act=start]"))) { await p.tap("[data-to='products.add.saving']"); await p.tap("[data-act=received]"); }
  await p.waitForSelector("[data-act=start]", { timeout: 8000 });
};
const edit = async (p) => { await ask(p); await p.tap("[data-act=start]"); await p.waitForSelector("[data-act=create]", { timeout: 8000 }); };
const more = (p, dest) => p.tap(`[data-line^='${dest}:'] button.nx-stepb[aria-label^='More']`);
/** Tick the n-th place and give its first size one unit. */
const place = async (p, n) => { const dest = await p.evaluate((n) => document.querySelectorAll("[data-dest]")[n]?.getAttribute("data-dest") || null, n); if (!dest) throw new Error(`no place number ${n + 1} to tick`); await p.tap(`[data-dest='${dest}']`); await more(p, dest); };
const one = async (p) => { await edit(p); await place(p, 0); };
const several = async (p) => { await edit(p); for (const n of [0, 1, 2]) await place(p, n); };

/** A product page (P19) after one unit of every size is received into Central, then "Send First Stock Out". */
const into = (sel) => (p) => p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) throw new Error(`not on the screen: ${sel}`); e.scrollIntoView({ block: "center" }); }, sel);
const fromDetail = async (p) => {
  await guard(p);
  await products(p); await p.tap("[data-to='products.list']"); await p.waitForSelector("[data-testid=product-count]", { visible: true, timeout: 8000 });
  await p.tap("[data-act=open-product]"); await p.waitForSelector("[data-type]", { timeout: 8000 });
  await into(".nx-day")(p); await p.say(".nx-day", "Receive Stock");
  await p.say(".nx-row", "Receive Into"); await p.say(".nx-sheet [role=radio]", "Central");
  const n = await p.evaluate(() => document.querySelectorAll(".nx-fld--n input").length);
  for (let i = 0; i < Math.min(n, 4); i++) { await into(".nx-fld--n input")(p); await p.tap(".nx-fld--n input", i); await p.keyboard.type("2", { delay: 40 }); }
  await p.evaluate(() => document.activeElement?.blur?.());
  await into("[data-act=receive]")(p); await p.tap("[data-act=receive]"); await p.wait(1500);
  await into("[data-act=distribute]")(p); await p.tap("[data-act=distribute]");
  await p.waitForSelector("[data-act=start],[data-act=create]", { timeout: 8000 });
  if (await p.$("[data-act=start]")) await p.tap("[data-act=start]");
  await p.waitForSelector("[data-act=create]", { timeout: 8000 });
};

/** Close Share Out the way the person does (Skip for Now / Cancel / Done): Add Product shows the print step. */
const toPrint = async (p) => { await ask(p); await p.tap("[data-act=skip]"); await p.waitForSelector("[data-act=print-later]", { timeout: 8000 }); };

export const screens = [
  { name: "distribute-ask", ...ME, go: ask, skip: ["answer"], steps: [
    st("start distribution", (p) => p.tap("[data-act=start]")),
    st("skip for now: back to Add Product, the print step shows", (p) => p.tap("[data-act=skip]")),
  ] },
  { name: "distribute-empty", ...ME, go: edit, steps: [
    st("a place is ticked: its sizes appear", (p) => p.tap("[data-dest]"), GROW),
    st("a place ticked and unticked", async (p) => { await p.tap("[data-dest]"); await p.tap("[data-dest]"); }, GROW),
  ] },
  { name: "distribute-one", ...ME, go: one, steps: [
    st("one more unit: Central's remaining goes down", (p) => p.tap("button.nx-stepb[aria-label^='More']")),
    st("one unit less", (p) => p.tap("button.nx-stepb[aria-label^='Less']")),
    st("more than Central holds: the warning", async (p) => { for (let i = 0; i < 3; i++) await p.tap("button.nx-stepb[aria-label^='More']"); }, GROW),
  ] },
  { name: "distribute-several", ...ME, go: several, steps: [
    st("a quantity changed in the last place", async (p) => { const dests = await p.evaluate(() => [...document.querySelectorAll("[data-line]")].map((e) => e.getAttribute("data-line").split(":")[0])); await more(p, dests[dests.length - 1]); }),
    st("the first place unticked: its group goes", (p) => p.tap("[data-dest]"), GROW),
  ] },
  { name: "distribute-suggestion", ...ME, go: fromDetail, steps: [
    st("change a suggested quantity", (p) => p.tap("button.nx-stepb[aria-label^='More']")),
    st("untick a suggested place", (p) => p.tap("[data-dest]"), GROW),
  ] },
  { name: "distribute-done", ...ME, go: async (p) => { await one(p); await p.tap("[data-act=create]"); await p.waitForSelector("[data-act=done]", { timeout: 8000 }); }, skip: ["answer"], steps: [
    st("done: back to Add Product, the print step shows", (p) => p.tap("[data-act=done]")),
  ] },
  // The print step on Add Product, open; "Not Now" closes it. "Print Labels" is never tapped (see the top).
  { name: "distribute-print", ...ME, go: toPrint, skip: ["answer"], steps: [
    st("not now: the print step closes", (p) => p.tap("[data-act=print-later]"), GROW),
  ] },
  // The same, reached from a product page: Share Out closed with Cancel, then the product page's "After Receiving".
  { name: "distribute-print-detail", ...ME, go: async (p) => { await fromDetail(p); await p.tap("[data-act=cancel]"); await p.wait(800); }, skip: ["answer"], steps: [
    st("not now: the print row goes", (p) => p.say(".nx-row", "Not Now"), GROW),
  ] },
  // Back while Create is on its way: "Still Sending" asks first. Create and Back are pressed in the same moment
  // (the made-up writes answer within a quarter of a second, too fast for two separate taps).
  { name: "distribute-still-sending", ...ME, go: one, skip: ["answer"], steps: [
    st("back while sending: the question opens", async (p) => {
      await p.evaluate(() => { document.querySelector("[data-act=create]")?.click(); document.querySelector(".nx-nav .nx-back")?.click(); });
      await p.wait(300);
      if (!(await p.evaluate(() => document.body.innerText.includes("Still Sending")))) throw new Error("the Still Sending question did not open (the transfers may have finished before Back)");
    }),
  ] },
];
