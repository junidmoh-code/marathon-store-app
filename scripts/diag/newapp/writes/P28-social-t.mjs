// P28-social-t: the jobs P28-social.mjs does not have. Made-up queue, album and library only (seed.js). NOT RUN by the writer.
// Generate is PAID: it is not pressed here either, in neither app; its choices are tried and left. Nothing here posts.
import { PHOTO, give } from "./P27-customers-t.mjs";
const base = { as: "super", size: "iphone", role: "social" };
// The saved role opens Social by itself, in both apps. Going there again would open it twice, and read the publisher twice.
const social = async (p) => { for (let i = 0; i < 12; i++) { if (await p.$("[data-testid=publisher]")) return; await p.wait(250); } await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap("[data-to='you.social']"); };
const part = async (p, words) => { await social(p); await p.say(words, { in: ".nx-seg" }); };
const settings = async (p) => { await social(p); await p.tap("[data-to='you.social.settings']"); };
const CAP = "Fresh in this week";
const show = async (p, label) => { await p.tap("button[aria-label=Show]"); await p.say(label, { in: ".nx-menu" }); };
/** A date or time as the phone's own wheel hands it over: the value and its input event; then the box is left. */
const setTime = async (p, css, v, n = 0) => {
  for (let i = 0; i < 20 && !(await p.$(css)); i++) await p.wait(250);
  await p.evaluate((css, v, n) => { const e = document.querySelectorAll(css)[n]; if (!e) throw new Error(`no ${css} on the screen`); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, css, v, n);
  await p.settle(); await p.evaluate(() => document.activeElement?.blur()); await p.settle();
};
/** Replace what is in a box: tap it, choose all of it, type. */
const fill = async (p, css, text) => { await p.tap(css); await p.evaluate(() => document.activeElement.select()); await p.keyboard.type(text, { delay: 15 }); await p.settle(); };
const TILE = 'button[title*=" product"]';

export const jobs = [
  // ── writes ──
  { ...base, name: "social: reschedule a draft",
    old: async (p) => { await p.say(CAP); await setTime(p, "input[type=datetime-local]", "2026-12-28T10:30"); },
    new: async (p) => { await social(p); await p.tap("[data-act=open-post]"); await setTime(p, 'input[aria-label="Date and Time"]', "2026-12-28T10:30"); } },
  { ...base, name: "social: throw an approved post away",
    old: async (p) => { await p.say("Approved"); await p.say(CAP); await p.say("Throw away"); },
    new: async (p) => { await social(p); await show(p, "Approved"); await p.tap("[data-act=open-post]"); await p.tap("[data-act=discard]"); } },
  { ...base, name: "social: policy, change the reel's time, remove the photo's, save",
    old: async (p) => { await p.say("Policy"); await setTime(p, "input[type=time]", "09:15"); await p.say("Remove", { n: 1 }); await p.say("Save"); },
    new: async (p) => { await settings(p); await setTime(p, "input[type=time]", "09:15"); await p.tap("[data-act=remove-photos]"); await p.tap("[data-act=policy-save]"); } },
  { ...base, name: "social: a style reference's note and tags, saved",
    old: async (p) => { await p.say("Style library"); await fill(p, 'textarea[placeholder="Note (optional)"]', "Made-up note"); await fill(p, 'input[placeholder="tags, comma separated"]', "studio, test"); await p.say("Save"); },
    new: async (p) => { await part(p, "Styles"); await p.tap("[data-act=ref-open]"); await fill(p, '.nx-sheet textarea[placeholder="Note (optional)"]', "Made-up note"); await fill(p, '.nx-sheet input[placeholder="comma separated"]', "studio, test"); await p.tap("[data-act=ref-save]"); } },
  { ...base, name: "social: switch a style reference back on",
    old: async (p) => { await p.say("Style library"); await p.say("Off"); },
    new: async (p) => { await part(p, "Styles"); await p.tap(".nx-item [role=switch][aria-label=Off]"); } },
  { ...base, name: "social: add a style photo with a note and tags (fake storage)",
    old: async (p) => { await p.say("Style library"); await p.type(`input[placeholder="Note for what you're about to add (optional)"]`, "Made-up look"); await p.type('input[placeholder^="Tags, comma separated (optional)"]', "outdoor, test"); await give(p, "input[type=file][multiple]", PHOTO); },
    new: async (p) => { await part(p, "Styles"); await p.type("input[placeholder=Optional]", "Made-up look"); await p.type('input[placeholder="flat lay, outdoor, moody"]', "outdoor, test"); await give(p, "input[type=file][multiple]", PHOTO); } },
  { ...base, name: "social: album, copy a picture's link (the clipboard)",
    old: async (p) => { await p.say("Album"); await p.tap(TILE); await p.say("Copy image link"); },
    new: async (p) => { await part(p, "Album"); await p.tap("[data-act=album-open]"); await p.tap("[data-act=copy-link]"); } },

  // ── reads only ──
  { ...base, quiet: true, name: "social: album, full fits, reels and everything again",
    old: async (p) => { await p.say("Album"); await p.say("Full fits"); await p.say("Reels"); await p.say("Everything"); await p.sees("9 of 9 pictures"); },
    new: async (p) => { await part(p, "Album"); await p.say("Full Fits", { in: ".nx-seg" }); await p.say("Reels", { in: ".nx-seg" }); await p.say("Everything", { in: ".nx-seg" }); await p.sees("9 of 9 pictures"); } },
  { ...base, quiet: true, name: "social: every filter of the queue",
    old: async (p) => { for (const f of ["Approved", "Posted", "Discarded", "Samples", "Drafts"]) await p.say(f); await p.sees(CAP); },
    new: async (p) => { await social(p); for (const f of ["Approved", "Posted", "Discarded", "Samples", "Drafts"]) await show(p, f); await p.sees(CAP); } },
  { ...base, quiet: true, name: "social: a caption typed, then cancelled",
    old: async (p) => { await p.say(CAP); await p.type("textarea", " Not kept."); await p.say("Cancel"); },
    new: async (p) => { await social(p); await p.tap("[data-act=open-post]"); await p.type(".nx-sheet textarea", " Not kept."); await p.tap("[data-act=cancel-caption]"); } },
  { ...base, quiet: true, name: "social: styles, one tag",
    old: async (p) => { await p.say("Style library"); await p.say("studio 6"); },
    new: async (p) => { await part(p, "Styles"); await p.tap("button[aria-label=Tag]"); await p.say("studio 6", { in: ".nx-menu" }); } },
  // The paid button itself is NOT pressed: only its words are read.
  { ...base, quiet: true, name: "social: generate, choices only (Generate is not pressed)",
    old: async (p) => { await p.say("Generate"); await p.say("Flat-lay"); await p.say("Clean white — advertising"); await p.say("TikTok"); await p.sees("Generate 2 posts"); },
    new: async (p) => { await part(p, "Generate"); await p.tap("[data-act=kind-flatlay]"); await p.say("Clean White", { in: ".nx-seg" }); await p.say("TikTok"); await p.sees("Generate 2 posts"); } },

  // Self-check: another time in the new app. It must be caught.
  { ...base, name: "self-check: another time is caught", expect: "different",
    old: async (p) => { await p.say(CAP); await setTime(p, "input[type=datetime-local]", "2026-12-28T10:30"); },
    new: async (p) => { await social(p); await p.tap("[data-act=open-post]"); await setTime(p, 'input[aria-label="Date and Time"]', "2026-12-29T16:30"); } },
];
