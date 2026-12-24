// P28-social: the Social screens (src/next/packages/P28-social.js). Made-up data only (signal-studio seed:
// qa-post-0..2 are drafts, 3..4 approved, 7 failed, 8 discarded). Nothing here can reach a real queue or a real account.
// Generate is PAID: no job presses it, in either app. Approve and Post now write to the made-up queue only.
//
// KNOWN TO STOP, waiting on the made-up data (S145T's first cloud run, 24 Dec): "social: approve a draft" and the
// self-check "social: a different action is caught" stop in BOTH apps, because Approve is switched off on every draft.
// Both apps switch it off when postReadiness(post) gives a reason (SocialView.jsx `disabled={busy || !!notReady}`,
// P28-social.jsx `disabled={... || !!E.notReady}`), and every seeded post has the caption "Fresh in this week. Clean
// lines, easy colours. Come and see them in store.", whose "in store" the shop rule refuses (socialCore.js
// SHOP_PHRASES /\bin[-\s]?store\b/: "online only, never the physical stores"). What the seed lacks: at least one
// social_posts draft (status "draft") whose caption mentions no shop, e.g. "Fresh in this week. Clean lines, easy
// colours." (12+ characters, 1-10 images, at least one platform on). The jobs are left as they are until it has one.
const base = { as: "super", size: "iphone", role: "social" };
// The saved role "social" already opens Social, so going there again opened it twice (an extra socialPublisher read
// in every job). p.at arrives in writes.mjs with S145T's next push: until then `p.at &&` keeps the old way working.
const social = async (p) => { if (p.at && await p.at("Social")) return; await p.tap(".nx-tab[data-tab=you]"); await p.tap("[data-to='you.social']"); };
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
  // Failed posts are shown under "Discarded" in both apps (socialCore.js QUEUE_FILTERS), newest first
  // (loadPostsByStatuses sorts by createdAt): the failed qa-post-7 is the FIRST row, the discarded qa-post-8 the
  // second. The second row has no "Put back in the queue", which is why the job stopped in both apps.
  { ...base, name: "social: put a failed post back in the queue",
    old: async (p) => { await p.say("Discarded"); await openOld(p, 0); await p.say("Put back in the queue"); },
    new: async (p) => { await social(p); await filterNew(p, "Discarded"); await openNew(p, 0); await p.tap("[data-act=retry]"); } },
  { ...base, name: "social: revive the publisher", old: async (p) => { await p.say("Revive publisher"); }, new: async (p) => { await social(p); await p.tap("[data-act=revive]"); } },
  { ...base, name: "social: open the album (reads only)", quiet: true, old: async (p) => { await p.say("Album"); await p.wait(800); }, new: async (p) => { await social(p); await p.say("Album", { in: ".nx-seg" }); await p.wait(800); } },
  { ...base, name: "social: switch a style reference off",
    old: async (p) => { await p.say("Style library"); await p.say("On"); },
    new: async (p) => { await social(p); await p.say("Styles", { in: ".nx-seg" }); await p.tap(".nx-item [role=switch]"); } },
  { ...base, name: "social: delete a style reference",
    old: async (p) => { await p.say("Style library"); await p.say("Delete"); },
    new: async (p) => { await social(p); await p.say("Styles", { in: ".nx-seg" }); await p.tap("[data-act=ref-open]"); await p.tap("[data-act=ref-delete]"); } },
  // The same keys go into the same browser's date box in both apps, so the written time is the same.
  { ...base, name: "social: reschedule a draft",   // a whole date AND time (1 Jun 2027 10:30): a date alone is half a value; today's app then stores a wrong date, the new one saves nothing (S145T, 02:05)
    old: async (p) => { await openOld(p); await p.type("input[type=datetime-local]", "010620271030A"); await p.keyboard.press("Enter"); },
    new: async (p) => { await social(p); await openNew(p); await p.type(".nx-sheet input[type=datetime-local]", "010620271030A"); await p.keyboard.press("Enter"); } },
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
