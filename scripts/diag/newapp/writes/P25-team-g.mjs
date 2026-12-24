// P25-team-g: the staff page's error banner (C281), which no other job opened. The database refuses the save (qa.refuse "users/"),
// the person's page says so, × takes it away, and a second refused save says so again. Made-up people only (seed.js): qa-u7 has
// no permissions. Today's banner is at the top of the person's page with a ×; the new app shows it as a toast with Dismiss.
const owner = { as: "super", size: "iphone", store: { "qa.p25.writes": "1", "qa.refuse": "users/" } };
const go = (hash) => async (p) => { await p.evaluate((h) => { window.location.hash = h; }, hash); await p.settle(); };
const you = async (p, key) => { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap(`[data-to='${key}']`); };
const person = async (p, uid) => { await you(p, "you.team"); await p.tap(`[data-person="${uid}"]`); };
const SAID = "Permission denied";
// Stop unless the words have left the screen (a closing toast takes 200 ms).
const gone = async (p, text) => {
  for (let i = 0; i < 12; i++) { if (!(await p.evaluate((t) => document.body.innerText.toLowerCase().includes(t.toLowerCase()), text))) return; await p.wait(250); }
  throw new Error(`"${text}" is still on the screen after it was dismissed`);
};
// Today's detail page: switches in catalog order (permissionCatalog.js), 10 Insights, 12 Customer Database.
const oldClose = (p) => p.say("×");
const newClose = (p) => p.tap('#nx-toasts [aria-label="Dismiss"]');
const refusedTwice = (oldSecond, newSecond) => ({
  old: async (p) => { await go("#admin/users/qa-u7")(p); await p.tap("[role=switch]", 10); await p.sees(SAID); await oldClose(p); await gone(p, SAID);
    await oldSecond(p); await p.sees(SAID); await oldClose(p); await gone(p, SAID); },
  new: async (p) => { await person(p, "qa-u7"); await p.tap("[data-perm=insights] [role=switch]"); await p.sees(SAID); await newClose(p); await gone(p, SAID);
    await newSecond(p); await p.sees(SAID); await newClose(p); await gone(p, SAID); },
});

export const jobs = [
  { ...owner, name: "person: a refused save is said, × takes it away, a second refusal is said again",
    ...refusedTwice((p) => p.tap("[role=switch]", 10), (p) => p.tap("[data-perm=insights] [role=switch]")) },
  // Self-check: the second save is another permission in the new app. It must be caught.
  { ...owner, name: "self-check: another permission after the dismissed error is caught", expect: "different",
    ...refusedTwice((p) => p.tap("[role=switch]", 10), (p) => p.tap("[data-perm=customer_data] [role=switch]")) },
];
