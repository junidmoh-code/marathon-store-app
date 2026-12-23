// P19-catalogue, the box buttons on the product page (C313/C314): Find box, Use this box, Upload box.
// Each job is done in today's product page and in the new one (screens/P19-catalogue-box.jsx), on made-up
// data; the box server is the fake (signal-studio/functions.js records every call, answers from seed.js).
// NEVER "Generate box": it starts a paid drawing. No job here taps it.
//
// Run: node scripts/diag/newapp/writes.mjs <qa build dir> P19-catalogue-box
//
// Known before the first run (for the lead):
//  - The new product page draws the box panel only once the P19 builder swaps FindBoxPanel/UploadBoxPanel in and
//    App.jsx's productBoxApi lands; until then the new side STOPS at [data-act=findbox] ("not there"), as it must.
//  - "use this box" needs the fake to answer boxFind with a found box. seed.js has no CALLABLES.boxFind, so the
//    fake answers { ok: true } and no box is shown: that job STOPS on both sides until seed.js gets one
//    (a shared file; not changed here).
import path from "node:path";
import { fileURLToPath } from "node:url";

const PHOTO = path.join(path.dirname(fileURLToPath(import.meta.url)), "P19-catalogue-box.svg");   // a drawn box, made up
const SHOE = "Velo Airstride 90 Sail Orange";
const admin = { as: "super", role: "admin", size: "iphone" };

const O = {   // today's admin product page
  open: async (p) => { await p.say("Products"); await p.say(SHOE); },
  find: (p) => p.say("Find box"),
  again: (p) => p.say("Search again"),
  use: (p) => p.say("Use this box"),
  upload: 'input[data-testid^="uploadbox-file-"]',
  tick: 'input[data-testid^="uploadbox-brand-"]',
  save: (p) => p.say("Save box"),
};
const N = {   // the new product page
  open: async (p) => { await p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]"); await p.tap("[data-to='products.list']"); await p.tap(`[data-act=open-product][aria-label="${SHOE}"]`); },
  find: (p) => p.tap("[data-act=findbox]"),
  again: (p) => p.tap("[data-act=findbox-again]"),
  use: (p) => p.tap("[data-act=findbox-use]"),
  upload: 'input[data-testid^="uploadbox-file-"]',
  tick: "[data-act=box-for-brand]",
  save: (p) => p.tap("[data-act=box-upload-save]"),
};
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
// The phone's picker is not drawn by the page: the made-up photo is handed to the hidden input, in both apps.
const pickPhoto = async (p, A) => { const input = await p.waitForSelector(A.upload, { timeout: 8000 }); await input.uploadFile(PHOTO); await p.wait(400); };

export const jobs = [
  { ...admin, name: "box: find box for a product (box.find)",
    ...both(async (p, A) => { await A.open(p); await A.find(p); await p.wait(2000); }) },

  { ...admin, name: "box: find box, then use the box found (box.use)",
    ...both(async (p, A) => { await A.open(p); await A.find(p); await p.wait(2000); await A.use(p); }) },

  { ...admin, name: "box: upload a photo of the box, for this product only (box.upload)",
    ...both(async (p, A) => { await A.open(p); await A.find(p); await p.wait(2000); await pickPhoto(p, A); await A.save(p); await p.sees("Box saved for this product"); }) },

  { ...admin, name: "box: upload a photo of the box, for the whole brand (box.upload)",
    old: async (p) => { await O.open(p); await O.find(p); await p.wait(2000); await pickPhoto(p, O); await p.tap(O.tick); await O.save(p); await p.sees("Box saved for this product"); },
    new: async (p) => { await N.open(p); await N.find(p); await p.wait(2000); await pickPhoto(p, N); await p.tap(N.tick); await N.save(p); await p.sees("Box saved for this product"); } },

  { ...admin, name: "box self-check: a search again must be caught against a first find", expect: "different",
    old: async (p) => { await O.open(p); await O.find(p); await p.wait(2000); },
    new: async (p) => { await N.open(p); await N.find(p); await p.wait(2000); await N.again(p); await p.wait(2000); } },
];
