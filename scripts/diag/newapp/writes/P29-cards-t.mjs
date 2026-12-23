// P29-cards-t: the jobs P29-cards.mjs does not have. The fake cardBatchCapture answers { ok: true }; made-up tills only. NOT RUN by the writer.
import { PHOTO, PHOTO2, give } from "./P27-customers-t.mjs";
const CAM = "67000002";
const labels = async (p) => { await p.evaluate((a) => window.__qa.set(a, "QA Camera Till"), `config/cardTerminals/${CAM}/label`); await p.wait(600); };
const open = async (p) => { await labels(p); if (!(await p.$("[data-tid]"))) { await p.tap(".nx-tab[data-tab=you]"); await p.tap("[data-to='you.cards']"); } };
const owner = { as: "super", role: "card_recon", size: "iphone" }, staff = { ...owner, as: "grants" };
const cost = { as: "super", size: "iphone", hash: "#admin/cost" };
const CAMERA = "input[type=file][capture]", LIBRARY = "input[type=file]:not([capture])";

export const jobs = [
  // The second photo takes the first one's place: only the second may be sent.
  { ...owner, name: "card machines: typed total, another photo in place of the first",
    old: async (p) => { await labels(p); await p.say("QA Camera Till"); await p.say("Type the total"); await give(p, CAMERA, PHOTO); await p.sees("Photo attached"); await give(p, LIBRARY, PHOTO2); await p.sees("Photo attached"); await p.type("input[inputmode=decimal]", "1234.50"); await p.say("Submit"); await p.wait(1200); },
    new: async (p) => { await open(p); await p.tap(`[data-tid='${CAM}']`); await p.tap("[data-act=type-total]"); await give(p, CAMERA, PHOTO); await p.sees("Photo attached"); await give(p, "[data-act=typed-replace] input[type=file]", PHOTO2); await p.sees("Photo attached"); await p.type("[data-act=typed-text]", "1234.50"); await p.tap("[data-act=typed-submit]"); await p.wait(1200); } },
  { ...cost, name: "cost watch: copy a prompt (the clipboard)",
    old: async (p) => { await p.wait(900); await p.say("Copy prompt"); }, new: async (p) => { await p.wait(900); await p.tap("[data-act=copy-prompt]"); } },

  // ── reads only ──
  { ...cost, quiet: true, name: "cost watch: show a prompt",
    old: async (p) => { await p.wait(900); await p.say("Show prompt"); await p.sees("Hide prompt"); }, new: async (p) => { await p.wait(900); await p.tap("[data-act=show-prompt]"); await p.sees("Hide prompt"); } },
  { ...staff, quiet: true, name: "card machines: chooser opened and cancelled, nothing sent",
    old: async (p) => { await labels(p); await p.say("QA Camera Till"); await p.say("Cancel"); },
    new: async (p) => { await open(p); await p.tap(`[data-tid='${CAM}']`); await p.tap("#nx-sheets [aria-label=Close]"); } },
  { ...owner, quiet: true, name: "card terminals: retire, kept at the question",
    old: async (p) => { await labels(p); await p.say("Terminal settings"); await p.wait(900); await p.say("Retire"); await p.say("Keep it"); },
    new: async (p) => { await open(p); await p.tap("[data-act=settings]"); await p.wait(900); await p.tap("[data-act=ts-retire]"); await p.say("Keep It"); } },

  // Self-check: two figures swapped in the new app. It must be caught.
  { ...owner, name: "self-check: another total with a photo is caught", expect: "different",
    old: async (p) => { await labels(p); await p.say("QA Camera Till"); await p.say("Type the total"); await give(p, CAMERA, PHOTO); await p.type("input[inputmode=decimal]", "1234.50"); await p.say("Submit"); await p.wait(1200); },
    new: async (p) => { await open(p); await p.tap(`[data-tid='${CAM}']`); await p.tap("[data-act=type-total]"); await give(p, CAMERA, PHOTO); await p.type("[data-act=typed-text]", "1243.50"); await p.tap("[data-act=typed-submit]"); await p.wait(1200); } },
];
