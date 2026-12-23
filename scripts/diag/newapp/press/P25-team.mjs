// P25-team: Team, one person, Device Codes, Order Alerts. Made-up people only (seed.js).
// SAFE BY DESIGN: these screens hold Delete, Reset PIN, Revoke, Make a Code, Create Staff and Grant Admin. The
// "answer" check really taps one control of each kind, so it is skipped on every screen here, and no step presses,
// or opens the sheet or question of, any of those. Pressing is still held and let go without a tap (the "press" check).
const SAFE = ["answer"];
// Buttons that write ship switched off ("Not tested yet"). Screens whose steps tap such a control on made-up data turn
// them on with the device value qa.p25.writes; "team-person-off" looks at the switched-off page as it ships.
const ON = { "qa.p25.writes": "1" };
const you = (key) => async (p) => { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap(`[data-to='${key}']`); };
const person = (uid) => async (p) => { await you("you.team")(p); await p.tap(`[data-person="${uid}"]`); };

export const screens = [
  { name: "team", as: "super", skip: SAFE, go: you("you.team"), steps: [
    { name: "add staff sheet opens", do: (p) => p.tap("[data-act=add-staff]") },
  ] },
  { name: "team-add", as: "super", skip: SAFE, store: ON, go: async (p) => { await you("you.team")(p); await p.tap("[data-act=add-staff]"); }, steps: [
    { name: "typing a name", do: (p) => p.type("input[data-testid=add-name]", "Test Person") },
    { name: "typing a username", do: (p) => p.type("input[data-testid=add-username]", "Test Person") },
    { name: "typing a PIN", do: (p) => p.type("input[data-testid=add-pin]", "12a34") },
    { name: "quick setup fills the switches", do: (p) => p.say("#nx-sheets .nx-seg__b", "Warehouse") },
    { name: "a stock level is picked", do: (p) => p.say("#nx-sheets .nx-row", "POS") },
    { name: "a permission is switched", do: (p) => p.tap("#nx-sheets [data-perm=insights] [role=switch]") },
  ] },
  { name: "team-person-off", as: "super", skip: SAFE, go: person("qa-u7") },
  { name: "team-person", as: "super", skip: SAFE, store: ON, go: person("qa-u7"), steps: [
    { name: "a permission is switched on", do: (p) => p.tap("[data-perm=insights] [role=switch]") },
    { name: "a stock permission is switched on", do: (p) => p.tap("[data-perm=stock_management] [role=switch]") },
    { name: "a stock level is picked", do: (p) => p.tap("[data-stock=pos]") },
    // The sentence under Store Access names the shop that was picked, as today: it may change its height.
    { name: "a store is picked", do: (p) => p.tap("[data-shop=trophy]"), may: ".nx-group" },
    { name: "a division is picked", do: (p) => p.tap("[data-division=both]"), may: ".nx-group" },
    { name: "the preset question", do: (p) => p.say(".nx-seg__b", "Warehouse") },
    { name: "typing the name", do: (p) => p.type("input[data-testid=staff-name]", " Test") },
  ] },
  { name: "team-not-found", as: "super", skip: SAFE, go: person("qa-u5"), steps: [
    { name: "the person is deleted elsewhere", do: (p) => p.fake("users/qa-u5", null), may: ".nx-scroll" },
  ] },
  { name: "devices", as: "super", skip: SAFE, store: ON, go: you("you.devices"), steps: [
    { name: "a shop device", do: (p) => p.say(".nx-seg__b", "A Shop Device") },
    { name: "typing a name", do: (p) => p.type("input[data-testid=code-name]", "Test tablet") },
    { name: "a division is picked", do: (p) => p.tap(".nx-seg[aria-label=Section] .nx-seg__b", 0) },
  ] },
  { name: "alerts", as: "super", skip: SAFE, store: ON, go: you("you.alerts"), steps: [
    { name: "a hub is switched", do: (p) => p.tap('[role=switch][aria-label$=" alerts for Sipho K."]', 1) },
    { name: "search", do: (p) => p.type('input[placeholder="Search Staff"]', "lerato"), may: ".nx-group" },
  ] },
  { name: "team-refused", as: "warehouse", skip: SAFE, go: async (p) => { await p.evaluate(() => { window.location.hash = "#admin/users"; }); } },
];
