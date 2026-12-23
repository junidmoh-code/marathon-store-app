// Display Checks (package P02-displaychecks): the list with its three segments, the check sheet, the camera cover and
// the settings screen. The owner on Marathon PE, where seed.js has today's checks.
const dc = { as: "super", role: "display_checks" };
const seg = (words) => (p) => p.say(".nx-seg__b", words);

export const screens = [
  { name: "checks-today", ...dc, may: "[data-glide]", steps: [
    { name: "waiting on stock opens", do: (p) => p.say(".nx-day", "Waiting on Stock"), may: "[data-variant=waiting]" },
    { name: "completed opens", do: (p) => p.say(".nx-day", "Completed"), may: "[data-variant=completed]" },
    { name: "another shop is chosen", do: (p) => p.tap("[data-testid=dc-shops] .nx-seg__b", 1), may: "[data-glide],.nx-state,[data-testid=dc-stats]" },
  ] },
  { name: "checks-sheet", ...dc, go: (p) => p.tap("[data-check] .nx-item__tap"), steps: [
    { name: "style code opens", do: (p) => p.tap("[data-act=add-style-code]") },
  ] },
  { name: "checks-style-code", ...dc, go: async (p) => { await p.tap("[data-check] .nx-item__tap"); await p.tap("[data-act=add-style-code]"); }, steps: [
    { name: "typing a code", do: (p) => p.type("[data-testid=style-code]", "CT8527") },
  ] },
  { name: "checks-availability", ...dc, go: seg("Availability"), may: "[data-product],[data-testid=dc-result-card]", steps: [
    { name: "typing a name", do: (p) => p.type("[data-testid=dc-search]", "tee"), may: "[data-product],.nx-state" },
    { name: "a product is chosen", do: async (p) => { await p.type("[data-testid=dc-search]", "tee"); await p.tap("button.nx-row[data-product]"); }, may: "[data-product],[data-testid=dc-result-card],.nx-state,.nx-group" },
  ] },
  { name: "checks-analytics", ...dc, go: seg("Analytics") },
  { name: "checks-settings", ...dc, go: (p) => p.tap("[data-to='shop.checks.settings']"), steps: [
    { name: "a day's person is chosen", do: (p) => p.say(".nx-row", "Mon") },
    { name: "typing the wake delay", do: (p) => p.type("[data-testid=dc-wake]", "2") },
  ] },
  { name: "checks-settings-manager", as: "grants", role: "display_checks", go: (p) => p.tap("[data-to='shop.checks.settings']"), steps: [
    { name: "close time opens", do: (p) => p.say(".nx-field", "Close Time") },
  ] },
];
