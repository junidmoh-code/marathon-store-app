// P28-social: the Social screens (src/next/packages/P28-social.js). Made-up data only (signal-studio seed:
// qa-post-0..2 are drafts, 3..4 approved, 7 failed). Nothing here can reach a real queue or a real account.
// Generate is PAID: no job presses it, in either app. Approve and Post now write to the made-up queue only.
const base = { as: "super", size: "iphone", role: "social" };
const social = async (p) => { await p.tap(".nx-tab[data-tab=you]"); await p.tap("[data-to='you.social']"); };
const settings = async (p) => { await social(p); await p.tap("[data-to='you.social.settings']"); };
const CAP = "Fresh in this week";
const openOld = (p, n = 0) => p.say(CAP, { n });                     // today's row opens in place
const openNew = (p, n = 0) => p.tap("[data-act=open-post]", n);
const filterNew = async (p, label) => { await p.tap("button[aria-label=Show]"); await p.say(label, { in: ".nx-menu" }); };

export const jobs = [
  { ...base, name: "social: open the queue (reads only)", quiet: true, old: async (p) => { await p.sees(CAP); }, new: async (p) => { await social(p); await p.sees(CAP); } },
  { ...base, name: "social: approve a draft", old: async (p) => { await openOld(p); await p.say("Approve"); }, new: async (p) => { await social(p); await openNew(p); await p.tap("[data-act=approve]"); } },
  { ...base, name: "social: throw a draft away", old: async (p) => { await openOld(p); await p.say("Throw away"); }, new: async (p) => { await social(p); await openNew(p); await p.tap("[data-act=discard]"); } },
  { ...base, name: "social: switch TikTok on a draft", old: async (p) => { await openOld(p); await p.say("TikTok"); }, new: async (p) => { await social(p); await openNew(p); await p.say("TikTok", { in: ".nx-sheet" }); } },
  { ...base, name: "social: edit and save a caption",
    old: async (p) => { await openOld(p); await p.type("textarea", " See you soon."); await p.say("Save caption"); },
    new: async (p) => { await social(p); await openNew(p); await p.type(".nx-sheet textarea", " See you soon."); await p.tap("[data-act=save-caption]"); } },
  { ...base, name: "social: un-approve an approved post",
    old: async (p) => { await p.say("Approved"); await openOld(p); await p.say("Un-approve"); },
    new: async (p) => { await social(p); await filterNew(p, "Approved"); await openNew(p); await p.tap("[data-act=unapprove]"); } },
  { ...base, name: "social: post an approved post now (made-up queue)",
    old: async (p) => { await p.say("Approved"); await openOld(p); await p.say("Post now"); },
    new: async (p) => { await social(p); await filterNew(p, "Approved"); await openNew(p); await p.tap("[data-act=post-now]"); } },
  { ...base, name: "social: put a failed post back in the queue",
    old: async (p) => { await p.say("Discarded"); await openOld(p, 1); await p.say("Put back in the queue"); },
    new: async (p) => { await social(p); await filterNew(p, "Discarded"); await openNew(p, 1); await p.tap("[data-act=retry]"); } },
  { ...base, name: "social: revive the publisher", old: async (p) => { await p.say("Revive publisher"); }, new: async (p) => { await social(p); await p.tap("[data-act=revive]"); } },
  { ...base, name: "social: open the album (reads only)", quiet: true, old: async (p) => { await p.say("Album"); await p.wait(800); }, new: async (p) => { await social(p); await p.say("Album", { in: ".nx-seg" }); await p.wait(800); } },
  { ...base, name: "social: switch a style reference off",
    old: async (p) => { await p.say("Style library"); await p.say("On"); },
    new: async (p) => { await social(p); await p.say("Styles", { in: ".nx-seg" }); await p.tap(".nx-item [role=switch]"); } },
  { ...base, name: "social: delete a style reference",
    old: async (p) => { await p.say("Style library"); await p.say("Delete"); },
    new: async (p) => { await social(p); await p.say("Styles", { in: ".nx-seg" }); await p.tap("[data-act=ref-open]"); await p.tap("[data-act=ref-delete]"); } },
  // The same keys go into the same browser's date box in both apps, so the written time is the same.
  { ...base, name: "social: reschedule a draft",
    old: async (p) => { await openOld(p); await p.type("input[type=datetime-local]", "01062027"); await p.keyboard.press("Enter"); },
    new: async (p) => { await social(p); await openNew(p); await p.type(".nx-sheet input[type=datetime-local]", "01062027"); await p.keyboard.press("Enter"); } },
  { ...base, name: "social: edit a style reference's note and save it",
    old: async (p) => { await p.say("Style library"); await p.type("textarea[placeholder='Note (optional)']", " warm"); await p.say("Save"); },
    new: async (p) => { await social(p); await p.say("Styles", { in: ".nx-seg" }); await p.tap("[data-act=ref-open]"); await p.type(".nx-sheet textarea", " warm"); await p.tap("[data-act=ref-save]"); } },
  { ...base, name: "social: save the policy with one more photo time",
    old: async (p) => { await p.say("Policy"); await p.say("+ Add a time", { n: 1 }); await p.say("Save"); },
    new: async (p) => { await settings(p); await p.tap("[data-act=add-photos]"); await p.tap("[data-act=policy-save]"); } },
  // The test must catch a difference: approving in the old app, throwing away in the new.
  { ...base, name: "social: a different action is caught", expect: "different",
    old: async (p) => { await openOld(p); await p.say("Approve"); }, new: async (p) => { await social(p); await openNew(p); await p.tap("[data-act=discard]"); } },
];
