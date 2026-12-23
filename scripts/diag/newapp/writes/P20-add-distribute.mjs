// Same writes for P20-add's Share Out and Still Saving (S145-REDESIGN, the P20 helper's screens).
// Made-up product, made-up data (signal-studio), the made-up-data build only. WRITTEN, NOT YET RUN: the lead runs
// the browser jobs. Keys of src/next/writes.js these jobs are for: distribute.create, distribute.resume,
// distribute.retry, saving.trynow, print.open.
//
// The way in, both apps: add a perfume (no size run: one size "_", so the standard tables suggest nothing and no
// destination is ticked) with one unit received into Central. AdminView then opens the Initial
// Distribution wizard by itself; the new app's products.add opens Share Out (products.distribute) by itself.
// There, tick Hub 1, one unit, and create the one transfer line: one transfer_out by applyMovement, reason
// initial_distribution, link.transferId = the batch's push() key, movementId from transferMovementId.
//
// NOT YET A JOB (said plainly, so nobody counts them as tested):
// - distribute.resume needs an unfinished batch in this device's storage for a product the wizard is opened for.
//   The add flow's product id is made at save time, so the draft cannot be put in `store` beforehand; and the
//   product page's receive (A043) opens today's wizard in P19's screen, not Share Out. Needs: P19 to open Share Out.
// - distribute.retry needs a line to fail (Central short between Create and the write): the fakes cannot do that.
// - saving.trynow needs a product waiting for signal, then the signal back: the driver has no "signal back".
// - print.open: covered only as the way in (the saved row's button, when the quick save is the path); the print step itself (after Skip/Done) is products.add's PrintStep (the main builder's).
const NAME = "Testing Scent Cedar 50ml";
const admin = { as: "super", role: "admin", size: "iphone", wait: 3000 };

/** Today's Add Product, perfume, one unit into Central (the same steps as writes/P20-add.mjs). */
const addOld = async (p, name = NAME) => {
  await p.say("Add Product");
  await p.select("select", "perfumes");
  await p.say("Continue");
  await p.type('input[placeholder="e.g. Nike Air Force 1 Triple White"]', name);
  await p.say("Barcode unreadable — generate a shop barcode instead");
  const selects = await p.$$("select");
  await selects[selects.length - 1].select("central");
  await p.type('input[aria-label="Quantity received"]', "1");
  await p.say("Save Product");
};
// A picker's sheet with more than 12 choices draws only the rows near the top until something is typed in its
// Search box (parts/fields.jsx ChoiceList, LongList): type the label there first, then tap it in the sheet.
const pick = async (p, label) => { if (await p.$(".nx-sheet__b .nx-choice__q input")) await p.type(".nx-sheet__b .nx-choice__q input", label); await p.say(label, { in: ".nx-sheet__b" }); };
const addNew = async (p, name = NAME) => {
  await p.tap(".nx-tab[data-tab=products]");
  await p.tap("[data-to='products.add']");
  await p.say("Category");
  await pick(p, "Perfumes");
  await p.say("Continue");
  await p.type('input[placeholder="e.g. Nike Air Force 1 Triple White"]', name);
  await p.tap("[data-act=barcode-auto]");
  await p.say("Receive Into");
  await pick(p, "Central");
  await p.type('input[data-qty="_"]', "1");
  await p.tap("[data-act=save]");
};
// AdminView opens the wizard by itself after a direct save (admin.jsx :930), and through the saved row's
// "Distribute / print labels" after a quick save (openReceivedFollowUp, :351). Not yet seen which one runs: both covered.
const shown = (p, words) => p.evaluate((w) => document.body.innerText.includes(w), words);
const until = async (p, ...words) => { for (let t = 0; t < 10000; t += 500) { for (const w of words) if (await shown(p, w)) return w; await p.wait(500); } return null; };
const toWizardOld = async (p) => { if ((await until(p, "Start Distribution", "Distribute / print labels")) !== "Start Distribution") await p.say("Distribute / print labels"); };
const toWizardNew = async (p) => { await p.wait(1500); if (!(await p.$("[data-act=start]"))) await p.tap("[data-act=received]"); };

export const jobs = [
  { ...admin, name: "share out: one unit from Central to Hub 1 (distribute.create)",
    old: async (p) => {
      await addOld(p); await toWizardOld(p);
      await p.say("Start Distribution");
      await p.say("Hub 1");                                   // the destination pill
      await p.say("+");                                        // the one size's stepper (only Hub 1 is ticked)
      await p.say("Create 1 transfer line");
      await p.sees("1 units distributed");
    },
    new: async (p) => {
      await addNew(p); await toWizardNew(p);
      await p.tap("[data-act=start]");
      await p.tap("[data-dest=hub1]");
      await p.tap("[data-line='hub1:_'] [aria-label^=\"More Hub\"]");
      await p.tap("[data-act=create]");
      await p.sees("1 Units Distributed");
    } },
  // Self-check: sending to another place must be caught.
  { ...admin, name: "self-check: another destination is caught", expect: "different",
    old: async (p) => {
      await addOld(p); await toWizardOld(p);
      await p.say("Start Distribution"); await p.say("Hub 1"); await p.say("+"); await p.say("Create 1 transfer line");
    },
    new: async (p) => {
      await addNew(p); await toWizardNew(p);
      await p.tap("[data-act=start]"); await p.tap("[data-dest=hub2]");
      await p.tap("[data-line='hub2:_'] [aria-label^=\"More Hub\"]"); await p.tap("[data-act=create]");
    } },
];
