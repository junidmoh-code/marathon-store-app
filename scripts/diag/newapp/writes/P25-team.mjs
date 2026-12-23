// P25-team: staff accounts (you.team, you.team.person), device codes (you.devices), order alerts (you.alerts).
// One job per action. The old app is opened at its address (#admin/...), the new one through the You tab.
// Made-up people only (seed.js): qa-u7 has no permissions and no stock role, qa-u4 a few permissions, qa-u8 a short name.
// qa.p25.writes turns on the buttons that ship switched off ("Not tested yet", hosts/P25-team.jsx); the old app ignores it.
const owner = { as: "super", size: "iphone", store: { "qa.p25.writes": "1" } };
const go = (hash) => async (p) => { await p.evaluate((h) => { window.location.hash = h; }, hash); await p.settle(); };
const you = async (p, key) => { await p.tap(".nx-tab[data-tab=you]"); await p.tap(`[data-to='${key}']`); };
const team = (p) => you(p, "you.team");
const person = async (p, uid) => { await team(p); await p.tap(`[data-person="${uid}"]`); };
// The old detail page's switches, in catalog order (permissionCatalog.js): 0 Place Orders … 5 Display Checks, 6 Stock, 10 Insights, 12 Customer Database.
const oldSwitch = (n) => (p) => p.tap("[role=switch]", n);
const newSwitch = (key) => (p) => p.tap(`[data-perm=${key}] [role=switch]`);
const both = (oldOpen, newOpen, oldDo, newDo) => ({ old: async (p) => { await oldOpen(p); await oldDo(p); }, new: async (p) => { await newOpen(p); await newDo(p); } });
const staff = (uid, oldDo, newDo) => both(go(`#admin/users/${uid}`), (p) => person(p, uid), oldDo, newDo);
const alertsOf = (oldDo, newDo) => both(go("#admin/notifications"), (p) => you(p, "you.alerts"), oldDo, newDo);
const codes = (oldDo, newDo) => both(go("#admin/devices"), (p) => you(p, "you.devices"), oldDo, newDo);

export const jobs = [
  // ── Team: the list ──
  { ...owner, name: "team: open the staff list", quiet: true, ...both(go("#admin/users"), team, (p) => p.sees("Sipho K."), (p) => p.sees("Sipho K.")) },
  { ...owner, name: "team: add a staff account",
    ...both(go("#admin/users"), team,
      async (p) => { await p.say("+ Add staff"); await p.type('input[placeholder="e.g. Sipho Ndlovu"]', "Test Person"); await p.type('input[placeholder="e.g. sipho"]', "testperson"); await p.type('input[placeholder="••••"]', "1234"); await p.say("Create staff"); },
      async (p) => { await p.tap("[data-act=add-staff]"); await p.type("input[data-testid=add-name]", "Test Person"); await p.type("input[data-testid=add-username]", "testperson"); await p.type("input[data-testid=add-pin]", "1234"); await p.tap("[data-act=create-staff]"); }) },
  { ...owner, name: "team: add a warehouse account with a stock level of its own",
    ...both(go("#admin/users"), team,
      async (p) => { await p.say("+ Add staff"); await p.type('input[placeholder="e.g. Sipho Ndlovu"]', "Test Hub"); await p.type('input[placeholder="e.g. sipho"]', "testhub"); await p.type('input[placeholder="••••"]', "5678"); await p.say("Warehouse"); await p.say("POS"); await p.say("Create staff"); },
      async (p) => { await p.tap("[data-act=add-staff]"); await p.type("input[data-testid=add-name]", "Test Hub"); await p.type("input[data-testid=add-username]", "testhub"); await p.type("input[data-testid=add-pin]", "5678"); await p.say("Warehouse", { in: "#nx-sheets .nx-seg" }); await p.say("POS", { in: "#nx-sheets" }); await p.tap("[data-act=create-staff]"); }) },
  { ...owner, name: "team: the owner grants themself a stock role",
    ...both(async (p) => { await p.evaluate(() => window.__qa.set("users/qa-super/stockRole", null)); await go("#admin/users")(p); },
      async (p) => { await p.evaluate(() => window.__qa.set("users/qa-super/stockRole", null)); await team(p); },
      (p) => p.say("Grant Admin"), (p) => p.tap("[data-act=grant-self]")) },

  // ── Team: one person ──
  { ...owner, name: "person: open", quiet: true, ...staff("qa-u7", (p) => p.sees("Reset PIN"), (p) => p.sees("Reset PIN")) },
  { ...owner, name: "person: switch a permission on", ...staff("qa-u7", oldSwitch(10), newSwitch("insights")) },
  { ...owner, name: "person: switch a stock permission on, the stock level follows", ...staff("qa-u7", oldSwitch(6), newSwitch("stock_management")) },
  { ...owner, name: "person: switch a permission off", ...staff("qa-u4", oldSwitch(5), newSwitch("display_checks")) },
  { ...owner, name: "person: apply the Warehouse preset",
    ...staff("qa-u7", async (p) => { await p.say("Warehouse"); await p.say("Apply preset"); }, async (p) => { await p.say("Warehouse", { in: ".nx-seg" }); await p.say("Apply Preset"); }) },
  { ...owner, name: "person: stock level", ...staff("qa-u7", (p) => p.say("POS"), (p) => p.tap("[data-stock=pos]")) },
  { ...owner, name: "person: stock level none", ...staff("qa-u8", (p) => p.say("None"), (p) => p.tap("[data-stock=none]")) },
  { ...owner, name: "person: lock to one store", ...staff("qa-u7", (p) => p.say("Trophy"), (p) => p.tap("[data-shop=trophy]")) },
  { ...owner, name: "person: all stores again", ...staff("qa-u4", (p) => p.say("All stores (no restriction)"), (p) => p.tap("[data-shop=all]")) },
  { ...owner, name: "person: both divisions", ...staff("qa-u7", (p) => p.say("Both divisions"), (p) => p.tap("[data-division=both]")) },
  { ...owner, name: "person: rename",
    ...staff("qa-u8", async (p) => { await p.say("Naledi R."); await p.keyboard.press("End"); await p.keyboard.type(" Test"); await p.keyboard.press("Enter"); await p.settle(); },
      async (p) => { await p.tap("input[data-testid=staff-name]"); await p.keyboard.press("End"); await p.keyboard.type(" Test"); await p.keyboard.press("Enter"); await p.settle(); }) },
  { ...owner, name: "person: reset the PIN",
    ...staff("qa-u7", async (p) => { await p.say("Reset PIN"); await p.type('input[placeholder="••••"]', "4321"); await p.say("Save PIN"); },
      async (p) => { await p.tap("[data-act=reset-pin]"); await p.type("input[data-testid=new-pin]", "4321"); await p.tap("[data-act=save-pin]"); }) },
  { ...owner, name: "person: delete",
    ...staff("qa-u7", async (p) => { await p.say("Delete user"); await p.say("Delete"); }, async (p) => { await p.tap("[data-act=delete-user]"); await p.say("Delete", { in: "#nx-alerts" }); }) },
  { ...owner, name: "person: self-check, another permission is caught", expect: "different", ...staff("qa-u7", oldSwitch(10), newSwitch("customer_data")) },

  // ── Order alerts ──
  { ...owner, name: "alerts: open", quiet: true, ...alertsOf((p) => p.sees("Sipho K."), (p) => p.sees("Sipho K.")) },
  { ...owner, name: "alerts: switch a hub off", ...alertsOf(...Array(2).fill((p) => p.tap('[role=switch][aria-label$=" alerts for Sipho K."]', 0))) },
  { ...owner, name: "alerts: switch a hub on", ...alertsOf(...Array(2).fill((p) => p.tap('[role=switch][aria-label$=" alerts for Sipho K."]', 1))) },
  { ...owner, name: "alerts: search, then switch", ...alertsOf(
    async (p) => { await p.type('input[placeholder="Search staff"]', "lerato"); await p.tap('[role=switch][aria-label$=" alerts for Lerato N."]', 0); },
    async (p) => { await p.type('input[placeholder="Search Staff"]', "lerato"); await p.tap('[role=switch][aria-label$=" alerts for Lerato N."]', 0); }) },

  // ── Device codes (the made-up callable answers { ok: true }: no devices or people to revoke, see the hand-in) ──
  { ...owner, name: "codes: open and list", ...codes((p) => p.sees("Make code"), (p) => p.sees("Make Code")) },
  { ...owner, name: "codes: refresh", ...codes((p) => p.say("Refresh"), (p) => p.tap("[data-act=refresh]")) },
  { ...owner, name: "codes: make a code for a person", ...codes(
    async (p) => { await p.type(`input[aria-label="Person's name"]`, "Test Person"); await p.say("Make code"); },
    async (p) => { await p.type(`input[aria-label="Person's name"]`, "Test Person"); await p.tap("[data-act=make-code]"); }) },
  { ...owner, name: "codes: a person who may make codes", ...codes(
    async (p) => { await p.type(`input[aria-label="Person's name"]`, "Test Person"); await p.tap("input[type=checkbox]"); await p.say("Make code"); },
    async (p) => { await p.type(`input[aria-label="Person's name"]`, "Test Person"); await p.tap("[data-testid=code-maker]"); await p.tap("[data-act=make-code]"); }) },
  { ...owner, name: "codes: a shop device in the other division", ...codes(
    async (p) => { await p.say("A shop device"); await p.type('input[aria-label="Device name"]', "Test tablet"); await p.tap('[data-section-pick="1"]'); await p.say("Make code"); },
    async (p) => { await p.say("A Shop Device"); await p.type('input[aria-label="Device name"]', "Test tablet"); await p.tap(".nx-seg[aria-label=Section] .nx-seg__b", 0); await p.tap("[data-act=make-code]"); }) },
];
