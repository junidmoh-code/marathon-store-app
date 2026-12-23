// Same writes for P20-add "Needs a Person" (src/next/screens/P20-add-issues.jsx), S145-REDESIGN.
// Made-up data only (signal-studio fakes). WRITTEN, NOT YET RUN: the lead runs the browser jobs.
//
// Today's list (src/createProduct/SaveIssuesList.jsx) writes nothing: it calls the productSaveIssues read
// when the Admin screen opens (and every 10 minutes while in front), and its one button, "Open", is never
// drawn because AdminView gives it no onOpen. The new list is given the same read by Still Saving and keeps
// "Open" off ("Not ready yet", then the write switch). So the jobs here compare that one read, and a
// self-check plants a missing read that the comparison must catch. Nothing here pays, posts, prints or uploads.
// The fake callable answers { ok: true } (no issues), so no row is drawn in either app: the rows and the off
// button are proved by src/next/screens/P20-add-issues.test.jsx.
const admin = { as: "super", role: "admin", size: "iphone", wait: 3000 };

const openSaving = async (p) => {
  await p.tap(".nx-tab[data-tab=products]");
  await p.tap("[data-to='products.add']");
  await p.tap("[data-to='products.add.saving']");
};

export const jobs = [
  // Opening: today's Admin screen asks productSaveIssues once; the new Still Saving screen asks the same, once.
  { ...admin, name: "needs a person: the same productSaveIssues read on opening, nothing written", quiet: true,
    old: async (p) => { await p.sees("Add Product"); },
    new: async (p) => { await openSaving(p); await p.sees("Still Saving"); } },

  // Self-check: the new app never opens Still Saving, so the productSaveIssues call is missing. Must be caught.
  { ...admin, name: "self-check: a missing productSaveIssues read is caught", expect: "different", quiet: true,
    old: async (p) => { await p.sees("Add Product"); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=products]"); } },
];
