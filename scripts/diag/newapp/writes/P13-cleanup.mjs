// P13-cleanup: Possible Duplicates, Duplicates (records) and Merge Products: the same calls as today.
// The made-up data has no precomputed duplicate list (config/duplicates/ready is `true`), so each job first puts one
// group of two real catalogue products there, in both apps, before the list is opened.
// The new app reaches Possible Duplicates and Hub Clean-up by their own rows on the Stock home (homes.jsx), as today's
// Duplicates card does: the Duplicates tab (stock.duplicates) is opened only by the job about it.
const group = async (p) => {
  await p.evaluate(() => {
    const ids = Object.keys(window.__qa.get("products") || {}).slice(0, 2);
    window.__qa.set("config/duplicates/ready", {
      updatedAt: Date.parse("2026-12-23T07:00:00Z"),
      groups: { g1: { pids: ids, strength: 1, pairs: { [`${ids[0]}__${ids[1]}`]: { confidence: 0.92, reason: "same model" } } } },
    });
  });
};
const base = { as: "super", size: "iphone" };
const oldReview = async (p) => { await group(p); await p.say("Review duplicates →"); await p.wait(600); };
const newReview = async (p) => { await group(p); await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates.review']"); await p.wait(600); };

// Hub Clean-up: the first hub on the card, then the same first choice at each step of the register panel.
// Today's screen marks none of its buttons, so in the old app the first button after a heading is found by its text.
const textAfter = (p, words) => p.evaluate((w) => {
  const all = [...document.querySelectorAll("body *")];
  const h = all.filter((e) => e.textContent.includes(w) && ![...e.children].some((c) => c.textContent.includes(w))).pop();
  if (!h) return null;
  const b = all.find((e) => e.tagName === "BUTTON" && !h.contains(e) && (h.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING));
  return b ? b.textContent.trim() : null;
}, words);
const sayAfter = async (p, words) => { const t = await textAfter(p, words); if (!t) throw new Error(`nothing after "${words}"`); await p.say(t); };
const oldCleanup = async (p) => { await p.say("Hub count & displays"); await p.sees("Choose hub"); await sayAfter(p, "Choose hub"); await p.wait(1200); };
const newCleanup = async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.cleanup']"); await p.tap("[data-act=hub]"); await p.wait(1200); };
// DEBUG (S145A, to be removed): what each app shows after opening Hub Clean-up.
const dump = async (p, tag) => { const t = await p.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 1200)); throw new Error(`${tag} TEXT: ${t}`); };
export const jobs = [
  { ...base, name: "DEBUG old hub screen text", quiet: true,
    old: async (p) => { await p.wait(1500); const a = await p.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 600)); await p.say("Hub count & displays"); await p.wait(2500); const t = await p.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 900)); throw new Error(`BEFORE: ${a} || AFTER: ${t}`); },
    new: async (p) => { await p.wait(1500); await dump(p, "NEW-START"); } },
  { ...base, name: "hub clean-up: register the first not-yet-registered shoe, label unreadable",
    old: async (p) => { await oldCleanup(p); await p.say("Register →"); await p.say("This shoe has no readable style number"); await p.say("Label is there but unreadable");
      await sayAfter(p, "2 · WHICH SIZE IS ON DISPLAY?"); await sayAfter(p, "3 · WHICH SHOP IS THIS DISPLAY AT?"); await p.say("✓ REGISTER"); },
    new: async (p) => { await newCleanup(p); await p.tap("[data-act=register-row]"); await p.tap("[data-act=no-code]"); await p.say("Label is there but unreadable");
      await p.tap(".nx-sz", 0); await p.tap("[data-testid=dispstore] .nx-seg__b", 0); await p.tap("[data-act=register]"); } },
  { ...base, name: "possible duplicates: merge the pair",
    old: async (p) => { await oldReview(p); await p.say("MERGE"); await p.say("MERGE — one product remains"); await p.say("Done"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=merge]"); await p.tap("[data-act=merge]"); await p.say("Done"); } },
  { ...base, name: "possible duplicates: keep the other one, then merge",
    old: async (p) => { await oldReview(p); await p.tap("[data-testid=dup-col]", 1); await p.say("MERGE"); await p.say("MERGE — one product remains"); await p.say("Done"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=keep]", 1); await p.tap("[data-act=merge]"); await p.tap("[data-act=merge]"); await p.say("Done"); } },
  { ...base, name: "possible duplicates: swap direction on the confirm, then merge",
    old: async (p) => { await oldReview(p); await p.say("MERGE"); await p.say("⇄ Swap direction"); await p.say("MERGE — one product remains"); await p.say("Done"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=merge]"); await p.tap("[data-act=swap]"); await p.tap("[data-act=merge]"); await p.say("Done"); } },
  { ...base, name: "possible duplicates: not the same",
    old: async (p) => { await oldReview(p); await p.say("NOT THE SAME"); await p.say("Yes"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=not-same]"); await p.say("Yes"); } },
  { ...base, name: "possible duplicates: open the merge and close it again", quiet: true,
    old: async (p) => { await oldReview(p); await p.say("MERGE"); await p.say("✕ Close"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=merge]"); await p.tap(".nx-back"); } },
  // The self-check: the new app says "not the same" where the old one cancels. It must be caught.
  { ...base, name: "self-check: a dismissal the old app did not make", expect: "different",
    old: async (p) => { await oldReview(p); await p.say("NOT THE SAME"); await p.say("Cancel"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=not-same]"); await p.say("Yes"); } },
  // Hub Clean-up. Today it is the second segment of the Duplicates card ("Hub count & displays"); the new app opens it
  // from the Stock area (the lead's row, asked for in the hand-in). The first hub the card lists is chosen in both.
  { ...base, name: "hub clean-up: deactivate the first leftover",
    old: async (p) => { await oldCleanup(p); await p.say("Leftovers"); await p.say("⏸ Deactivate"); },
    new: async (p) => { await newCleanup(p); await p.say("Leftovers", { in: ".nx-seg" }); await p.tap("[data-act=deactivate]"); } },
  { ...base, name: "hub clean-up: open and look at every pass", quiet: true,
    old: async (p) => { await oldCleanup(p); await p.say("Count"); await p.say("Leftovers"); },
    new: async (p) => { await newCleanup(p); await p.say("Count", { in: ".nx-seg" }); await p.say("Leftovers", { in: ".nx-seg" }); } },
  // Duplicate records: the Stock console's admin tab. Its groups come from the catalogue's own names (duplicateGroups.js);
  // if the made-up catalogue has none, both apps say "No duplicate groups" and the job is quiet.
  { ...base, name: "duplicate records: open the list", quiet: true, role: "stock", store: { "tabState:stock": "duplicates" },
    old: async (p) => { await p.wait(1500); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates']"); await p.wait(1500); } },
];
