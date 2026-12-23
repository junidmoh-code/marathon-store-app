// P25-team-t: the same-writes jobs the package's own file (P25-team.mjs) does not have. Made-up people only (seed.js).
// qa-u4 a few permissions, qa-u7 no permissions and no stock role, qa-u8 warehouse with a short name. NOT RUN by the writer.
const owner = { as: "super", size: "iphone", store: { "qa.p25.writes": "1" } };
const go = (hash) => async (p) => { await p.evaluate((h) => { window.location.hash = h; }, hash); await p.settle(); };
const you = async (p, key) => { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap(`[data-to='${key}']`); };
const both = (oldOpen, newOpen, oldDo, newDo) => ({ old: async (p) => { await oldOpen(p); await oldDo(p); }, new: async (p) => { await newOpen(p); await newDo(p); } });
const team = (p) => you(p, "you.team");
const staff = (uid, oldDo, newDo) => both(go(`#admin/users/${uid}`), async (p) => { await team(p); await p.tap(`[data-person="${uid}"]`); }, oldDo, newDo);
const same = (f) => [f, f];
const OLD_PIN = 'input[placeholder="••••"]';

export const jobs = [
  // ── one person ──
  { ...owner, name: "person: lock to another store, Marathon Pine", ...staff("qa-u4", (p) => p.say("Pine"), (p) => p.tap("[data-shop=marathon-pine]")) },
  { ...owner, name: "person: one division, Marathon", ...staff("qa-u7", (p) => p.say("Marathon"), (p) => p.tap('[data-division="2"]')) },
  { ...owner, name: "person: an added permission is taken away again",
    ...staff("qa-u7", async (p) => { await p.tap("[role=switch]", 10); await p.wait(800); await p.tap("[role=switch]", 10); },
      async (p) => { await p.tap("[data-perm=insights] [role=switch]"); await p.wait(800); await p.tap("[data-perm=insights] [role=switch]"); }) },
  { ...owner, name: "person: stock level Admin (Full)", ...staff("qa-u7", (p) => p.say("Full"), (p) => p.tap("[data-stock=admin]")) },
  { ...owner, name: "person: apply the Store Asst preset",
    ...staff("qa-u8", async (p) => { await p.say("Store Asst"); await p.say("Apply preset"); }, async (p) => { await p.say("Store Asst", { in: ".nx-seg" }); await p.say("Apply Preset", { in: "#nx-alerts" }); }) },
  { ...owner, name: "person: a PIN typed with letters keeps the figures only",
    ...staff("qa-u7", async (p) => { await p.say("Reset PIN"); await p.type(OLD_PIN, "9a8b7c6"); await p.say("Save PIN"); },
      async (p) => { await p.tap("[data-act=reset-pin]"); await p.type("input[data-testid=new-pin]", "9a8b7c6"); await p.tap("[data-act=save-pin]"); }) },
  { ...owner, name: "person: preset and delete, cancelled, write nothing", quiet: true,
    ...staff("qa-u7", async (p) => { await p.say("Warehouse"); await p.say("Cancel"); await p.say("Delete user"); await p.say("Cancel"); await p.sees("Reset PIN"); },
      async (p) => { await p.say("Warehouse", { in: ".nx-seg" }); await p.say("Cancel", { in: "#nx-alerts" }); await p.tap("[data-act=delete-user]"); await p.say("Cancel", { in: "#nx-alerts" }); await p.sees("Reset PIN"); }) },
  { ...owner, name: "person: Escape leaves the name as it was", quiet: true,
    ...staff("qa-u8", async (p) => { await p.say("Naledi R."); await p.keyboard.press("End"); await p.keyboard.type(" Test"); await p.keyboard.press("Escape"); await p.settle(); },
      async (p) => { await p.tap("input[data-testid=staff-name]"); await p.keyboard.press("End"); await p.keyboard.type(" Test"); await p.keyboard.press("Escape"); await p.settle(); }) },
  { ...owner, name: "person: a link to somebody who is not there", quiet: true, hash: "#admin/users/qa-nobody", old: (p) => p.sees("That user no longer exists."), new: (p) => p.sees("That user no longer exists.") },

  // ── the list ──
  { ...owner, name: "team: add an account with one permission more, capitals typed in the username",
    ...both(go("#admin/users"), team,
      async (p) => { await p.say("+ Add staff"); await p.type('input[placeholder="e.g. Sipho Ndlovu"]', "Test Third"); await p.type('input[placeholder="e.g. sipho"]', "Test.Third3"); await p.type(OLD_PIN, "2468"); await p.tap("[role=switch]", 5); await p.say("Create staff"); },
      async (p) => { await p.tap("[data-act=add-staff]"); await p.type("input[data-testid=add-name]", "Test Third"); await p.type("input[data-testid=add-username]", "Test.Third3"); await p.type("input[data-testid=add-pin]", "2468"); await p.tap("#nx-sheets [data-perm=display_checks] [role=switch]"); await p.tap("[data-act=create-staff]"); }) },
  { ...owner, size: "desktop", name: "team: desktop, open the staff list", quiet: true, ...both(go("#admin/users"), team, ...same((p) => p.sees("Sipho K."))) },
  // From the home screen, with the address changed under it, so that both apps have read the same home first. Today's app shows
  // its owner sign-in; the new one stays where it is. What must be the same: neither reads the staff list.
  { ...owner, as: "warehouse", name: "team: refused to anybody but the owner", quiet: true,
    old: async (p) => { await go("#admin/users")(p); await p.sees("Admin Sign In"); },
    new: async (p) => { await go("#admin/users")(p); await p.wait(1500); if (await p.$("[data-act=add-staff], [data-person]")) throw new Error("the staff list opened for somebody who is not the owner"); } },

  // ── order alerts and device codes ──
  // Their third hub is locked in both apps, rightly: it is outside this person's section.
  { ...owner, name: "alerts: the second person's second hub", ...both(go("#admin/notifications"), (p) => you(p, "you.alerts"), ...same((p) => p.tap('[role=switch][aria-label$=" alerts for Lerato N."]', 1))) },
  // The database refuses the save: the switch goes back and the person is named, in both apps.
  { ...owner, name: "alerts: a switch that is refused goes back", store: { ...owner.store, "qa.refuse": "push_assignments/" }, ...both(go("#admin/notifications"), (p) => you(p, "you.alerts"), ...same(async (p) => {
    const sw = '[role=switch][aria-label$=" alerts for Lerato N."]', on = () => p.$$eval(sw, (l) => l[1]?.getAttribute("aria-checked"));
    await p.waitForSelector(sw, { visible: true }); const was = await on(); await p.tap(sw, 1); await p.sees("did not save"); await p.wait(500);
    if ((await on()) !== was) throw new Error("the switch did not go back"); })) },
  { ...owner, name: "codes: a shop device's code made with Return", ...both(go("#admin/devices"), (p) => you(p, "you.devices"),
    async (p) => { await p.say("A shop device"); await p.type('input[aria-label="Device name"]', "Test tablet"); await p.keyboard.press("Enter"); await p.settle(); },
    async (p) => { await p.say("A Shop Device"); await p.type('input[aria-label="Device name"]', "Test tablet"); await p.keyboard.press("Enter"); await p.settle(); }) },

  // Self-check: another store in the new app. It must be caught.
  { ...owner, name: "self-check: another store is caught", expect: "different", ...staff("qa-u7", (p) => p.say("Marathon Pine"), (p) => p.tap("[data-shop=trophy]")) },
];
