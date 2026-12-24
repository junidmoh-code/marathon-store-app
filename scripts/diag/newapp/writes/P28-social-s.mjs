// P28-social-s: a send nobody confirmed, a reel with its story, a post that cannot be drawn, more style references than one page
// (qa.more social-unsure, social-twins, social-broken, styles-many). Made-up queue only: nothing posts. NOT RUN by the writer.
const base = (more) => ({ as: "super", size: "iphone", role: "social", store: { "qa.more": more } });
const social = async (p) => { if (await p.at("Social")) return; await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap("[data-to='you.social']"); };
const show = async (p, label) => { await p.tap("button[aria-label=Show]"); await p.say(label, { in: ".nx-menu" }); };
const UNSURE = "Made-up unsure post", REEL = "Made-up reel";
const unsure = { old: async (p) => { await p.say("Discarded"); await p.say(UNSURE); }, new: async (p) => { await social(p); await show(p, "Discarded"); await p.sees(UNSURE); await p.tap("[data-act=open-post]", 0); } };
const twins = { old: (p) => p.say(REEL), new: async (p) => { await social(p); await p.sees(REEL); await p.tap("[data-act=open-post]", 0); } };

export const jobs = [
  { ...base("social-unsure"), name: "social: a send nobody confirmed, Yes it posted",
    old: async (p) => { await unsure.old(p); await p.say("Yes, it posted"); }, new: async (p) => { await unsure.new(p); await p.tap("[data-act=yes-posted]"); } },
  { ...base("social-unsure"), name: "social: a send nobody confirmed, No it didn't",
    old: async (p) => { await unsure.old(p); await p.say("No, it didn't"); }, new: async (p) => { await unsure.new(p); await p.tap("[data-act=not-posted]"); } },
  { ...base("social-twins"), name: "social: approve a reel and its story in one decision",
    old: async (p) => { await twins.old(p); await p.say("Approve"); }, new: async (p) => { await twins.new(p); await p.tap("[data-act=approve]"); } },
  { ...base("social-twins"), name: "social: throw a reel and its story away in one decision",
    old: async (p) => { await twins.old(p); await p.say("Throw away"); }, new: async (p) => { await twins.new(p); await p.tap("[data-act=discard]"); } },
  { ...base("social-broken"), name: "social: discard a post that cannot be drawn",
    old: (p) => p.say("Discard it"), new: async (p) => { await social(p); await p.say("Discard It"); } },
  { ...base("styles-many"), quiet: true, name: "social: styles, load the next page",
    old: async (p) => { await p.say("Style library"); await p.say("Load 24 more"); },
    new: async (p) => { await social(p); await p.say("Styles", { in: ".nx-seg" }); await p.tap("[data-act=load-more]"); } },
  { ...base("social-unsure"), name: "self-check: the other answer is caught", expect: "different",
    old: async (p) => { await unsure.old(p); await p.say("Yes, it posted"); }, new: async (p) => { await unsure.new(p); await p.tap("[data-act=not-posted]"); } },
];
