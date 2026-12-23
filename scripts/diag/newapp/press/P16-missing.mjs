// P16-missing: Missing Products and Send to Shops. Nothing may move under a finger.
const open = { as: "super", role: "missing_products", store: { "qa.more": "missing-policy" } };
const LIVE = "[data-slot-state=live]";
// Hidden is reached as today: a finger held on the unlabelled strip above the title (HoldSpot, 600 ms).
const hidden = async (p) => {
  const at = await p.evaluate(() => { const b = document.querySelector("[data-hold] > div").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  await p.down(at); await p.wait(900); await p.up(); await p.wait(500);
};

// 26 made-up auto-solves (one more than a page), so History has rows, an Undo and "Show Older".
const history = async (p) => {
  const rows = {};
  for (let i = 0; i < 26; i++) {
    const at = Date.parse("2026-12-22T08:00:00Z") + i * 60000;
    rows[`k${String(at).padStart(14, "0")}qa${String(i).padStart(4, "0")}`] = { kind: "autosolve", pid: "p1", name: `Made-up shoe ${i + 1}`, at, byName: "Auto-solve", msg: `Auto-solved ${i + 1}`, requestIds: [], seedPaths: [] };
  }
  await p.fake("settings/missingProductsSolved", rows);
  await p.tap("[data-act=history]");
};

export const screens = [
  { name: "missing", ...open, steps: [
    { name: "a destination is chosen", do: (p) => p.tap(`${LIVE} [data-dest]`) },
    { name: "the kind is switched", do: (p) => p.say(".nx-seg__b", "Clothing"), may: "[data-slot]" },
    { name: "the division button is armed", do: (p) => p.tap(`${LIVE} [data-act=division]`) },
    { name: "a card is solved: it stays in its slot", do: async (p) => { await p.tap(`${LIVE} [data-dest]`); await p.tap(`${LIVE} [data-act=solve]`); } },
    { name: "the list is refreshed", do: (p) => p.tap("[data-act=refresh]"), may: "[data-slot]" },
  ] },
  { name: "missing-search", ...open, steps: [
    { name: "typing a search", do: (p) => p.type(".nx-search input", "air"), may: "[data-slot]" },
  ] },
  { name: "missing-solve", ...open, go: (p) => p.tap(`${LIVE}.nx-item .nx-item__tap`), steps: [
    { name: "a destination row is chosen", do: (p) => p.tap(".nx-group [data-dest]") },
  ] },
  { name: "missing-solve-clothing", ...open, go: async (p) => { await p.say(".nx-seg__b", "Clothing"); await p.tap(`${LIVE}.nx-item .nx-item__tap`); }, steps: [
    { name: "a shop row is chosen", do: (p) => p.tap(".nx-group [data-dest]") },
    { name: "the division row is armed", do: (p) => p.tap("[data-act=division]") },
  ] },
  { name: "missing-history", ...open, go: history, steps: [
    { name: "older rows are shown", do: (p) => p.tap("[data-act=older]"), may: "[data-history-row]" },
  ] },
  { name: "missing-hidden", ...open, go: hidden, steps: [
    { name: "the sort is turned", do: (p) => p.tap("[data-act=sort]"), may: "[data-hidden-row]" },
  ] },
  { name: "missing-notlisted", ...open, go: (p) => p.tap("[data-act=not-listed]"), steps: [
    { name: "typing a search", do: (p) => p.type(".nx-cover .nx-search input", "a"), may: "[data-not-listed-row]" },
  ] },
];
