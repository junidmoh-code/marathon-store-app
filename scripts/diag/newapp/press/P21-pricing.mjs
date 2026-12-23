// P21-pricing: Missing Prices (+ its price sheet), Bulk Pricing (+ its bar at the bottom), Specials, Categories,
// Marketing Lists, Categories and Sizes. Run at small, iphone and iphoneMax:
//   node scripts/diag/newapp/press.mjs <build> small "p21-"
//
// Besides the runner's own checks (wide, target, press, select, shift, keyboard, answer), two kinds of screen here
// stop with a plain reason instead of opening, so a failure says what is wrong:
//   p21-bar-*      measure the bar at the bottom once something is ticked. Printed every run; fails when it takes
//                  more than a third of the screen's height (at 320x568: 189 px).
//   p21-preview-*  do a price change up to its save button and fail unless "Check Before Saving" is on screen before
//                  anything is written (window.__writes, the made-up database's own list, read only).
//   p21-preview-one-*  one product's own price sheet: same as today, it saves at once with no preview (lead, 23 Dec).
//
// Nothing here switches writes on: no stored flags, no window.__qa. A save button that is still "Not tested yet" cannot
// be pressed, so p21-preview-one-* then prints NOT PROVEN instead of passing.
//
// Taps, from each app's first screen, counted from the code (old: src/App.jsx Admin, BulkPricingTab.jsx, SpecialsTab.jsx;
// new: the P21 screens). Typing is not a tap; tapping into a field is.
//   set one missing price      old 4  Admin card, Missing Prices, Edit Price, Save & Next (the field has the focus)
//                              new 4  Products tab, Missing Prices, the row, Save and Next (the field has the focus)
//   bulk reprice a category    old 7  Admin card, Pricing, the category chip, Select page, % field, Preview…, Apply
//                              new 8  Products tab, Bulk Pricing, the Show button, the category, Select This Page,
//                                     % field, Preview, Apply   ← one more: the categories sit behind a sheet now
//   start a special            old 7  Admin card, Specials, search, tick, % field, Preview…, Start
//                              new 7  Products tab, Specials, search, tick, % field, Preview, Start Special
const owner = { as: "super" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const open = async (p, key) => { await p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
const seg = (p, words) => p.say(".nx-seg__b", words);
const said = new Set(); const once = (k, line) => { if (!said.has(k)) { said.add(k); console.log(line); } };

/** The bar at the bottom: its height, against the screen, and its rows (distinct lines of controls). */
async function measureBar(p, name) {
  const m = await p.evaluate(() => {
    const f = [...document.querySelectorAll(".nx-foot")].find((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom > 0 && r.top < innerHeight; });
    if (!f) return null;
    const r = f.getBoundingClientRect();
    const parts = [...f.querySelectorAll(".nx-row,.nx-seg,.nx-fld,.nx-btn,:scope > span")].filter((e) => !e.parentElement.closest(".nx-row,.nx-seg,.nx-fld,.nx-btn") || e.parentElement === f);
    const tops = new Set(parts.map((e) => Math.round(e.getBoundingClientRect().top / 8)));
    return { h: Math.round(r.height), w: Math.round(r.width), top: Math.round(r.top), vw: innerWidth, vh: innerHeight, rows: tops.size, what: parts.map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 18) || e.className.split(" ")[0]).join(" | ") };
  });
  if (!m) throw new Error(`${name}: no bar at the bottom appeared after ticking`);
  const share = Math.round((m.h / m.vh) * 100);
  once(`${name}${m.vw}`, `   measured ${name} at ${m.vw}x${m.vh}: ${m.h} px tall (${share}% of the screen), ${m.rows} rows, ${m.vh - m.h} px left above it. Rows: ${m.what}`);
  if (m.w > m.vw) throw new Error(`${name}: the bar is ${m.w} px wide on a ${m.vw} px screen`);
  if (m.h > m.vh / 3) throw new Error(`${name}: the bar is ${m.h} px tall, ${share}% of a ${m.vh} px screen, ${m.rows} rows (${m.what}). At most a third (${Math.round(m.vh / 3)} px).`);
}

const writes = (p) => p.evaluate(() => (window.__writes || []).length);
const previewShown = (p) => p.evaluate(() => [...document.querySelectorAll(".nx-sheet")].some((s) => { const r = s.getBoundingClientRect(); return r.height > 0 && r.top < innerHeight && s.textContent.includes("Check Before Saving"); }));
/** One product's own price sheet saves at once today (App.jsx Missing Prices "Save & Next", MarketingView.jsx
    PriceEditModal "Save"): no preview, and the new one must do the same. Pressing save writes, and no preview appears. */
async function savesAsToday(p, name, save, button) {
  if (await p.evaluate((b) => { const e = document.querySelector(b); return !e || e.disabled; }, button)) { once(`${name}off`, `   NOT PROVEN ${name}: ${button} is off (Not tested yet), so it cannot be pressed.`); return; }
  const before = await writes(p);
  await save(); await wait(700);
  if (await previewShown(p)) throw new Error(`${name}: a "Check Before Saving" sheet appeared; today this saves at once, with no preview`);
  if ((await writes(p)) - before === 0) throw new Error(`${name}: pressing it wrote nothing; today it saves at once`);
}
/** Press `save` and prove that the preview sheet is up before anything is written. */
async function previewFirst(p, name, save) {
  const before = await writes(p);
  await save(); await wait(700);
  const shown = await previewShown(p), wrote = (await writes(p)) - before;
  if (!shown && wrote > 0) throw new Error(`${name}: ${wrote} writes and no "Check Before Saving" sheet before them`);
  if (!shown) throw new Error(`${name}: no "Check Before Saving" sheet after pressing it`);
  if (wrote > 0) throw new Error(`${name}: the preview is up but ${wrote} writes happened already`);
  if (!await p.evaluate(() => !!document.querySelector(".nx-sheet [data-act=confirm]"))) throw new Error(`${name}: the preview has no confirm button ([data-act=confirm])`);
}
const only = { skip: ["press", "select", "keyboard", "answer", "shift", "wide", "cut", "trapped", "target"] };   // the gate is in `go`

// ── products.prices ──
const prices = (p) => open(p, "products.prices");
const pricesTick = async (p) => { await prices(p); await p.tap("[data-act=tick]"); };
const priceSheet = async (p) => { await prices(p); await p.tap("[data-act=edit]"); };
// ── products.pricing ──
const pricing = (p) => open(p, "products.pricing");
const pricingTick = async (p) => { await pricing(p); await p.tap("[data-act=tick]:not([disabled])"); };
const pricingSet = async (p) => { await pricingTick(p); await seg(p, "Set Price"); };
const pricingSpecial = async (p) => { await pricingTick(p); await p.say("button.nx-row[role=checkbox]", "Special"); };
// ── products.specials ──
const specials = (p) => open(p, "products.specials");
const specialsAdd = async (p) => { await specials(p); await p.type(".nx-search input", "a"); await p.tap("[data-act=tick-add]"); };
const specialsEnd = async (p) => { await specials(p); await p.tap("[data-act=tick-end]"); };
// ── products.categories ──
const cats = (p) => open(p, "products.categories");
const sortHalf = async (p) => { await cats(p); await seg(p, "Uncategorised"); };
// ── products.marketing ──
const marketing = (p) => open(p, "products.marketing");
const marketingTick = async (p) => { await marketing(p); await p.tap("[data-act=tick]:not([disabled])"); };
// ── products.settings.taxonomy: no row leads to it yet (products.settings is the lead's and not built), so the phone
//    is left "last in Admin" with no tab; screenForRole then opens the one admin screen without a tab, this one. ──
const taxonomy = { ...owner, role: "admin", go: async (p) => { if (!await p.evaluate(() => [...document.querySelectorAll("h1")].some((h) => h.textContent.includes("Categories and Sizes")))) throw new Error("Categories and Sizes did not open from the saved Admin role, and no [data-to='products.settings.taxonomy'] row exists to tap"); } };

export const screens = [
  // Missing Prices
  { name: "p21-prices", ...owner, go: prices, steps: [
    { name: "first tick: the price bar appears", do: (p) => p.tap("[data-act=tick]") },
    { name: "Select This Page", do: (p) => p.tap("[data-act=select-page]"), may: ".nx-item" },
    { name: "the Show sheet opens", do: (p) => p.tap("[data-act=filter]") },
    { name: "the Sort menu opens", do: (p) => p.tap(".nx-nav__trail button") },
    { name: "typing in search", do: (p) => p.type(".nx-search input", "ni"), may: ".nx-item" },
  ] },
  { name: "p21-prices-bar", ...owner, go: pricesTick, may: ".nx-item", steps: [
    { name: "typing a stock price in the bar", do: (p) => p.type("[data-testid=bulk-stock]", "120") },
    { name: "typing a retail price in the bar", do: (p) => p.type("[data-testid=bulk-retail]", "260") },
    { name: "Clear: the bar goes", do: (p) => p.tap(".nx-foot [data-act=clear]") },
  ] },
  { name: "p21-price-sheet", ...owner, go: priceSheet, steps: [
    { name: "typing the missing price", do: (p) => p.type("[data-testid=cost],[data-testid=retail]", "250") },
  ] },
  { name: "p21-bar-prices", ...owner, ...only, go: async (p) => { await pricesTick(p); await measureBar(p, "Missing Prices bar"); } },
  { name: "p21-preview-prices-fill", ...owner, ...only, go: async (p) => {
    await prices(p); await p.tap("[data-act=tick]", 0); await p.tap("[data-act=tick]", 1);
    await p.type("[data-testid=bulk-stock]", "120"); await p.type("[data-testid=bulk-retail]", "260");
    await previewFirst(p, "Missing Prices: fill two", () => p.tap("[data-act=preview]"));
  } },
  { name: "p21-preview-one-price", ...owner, ...only, go: async (p) => {
    await priceSheet(p); await p.type("[data-testid=cost],[data-testid=retail]", "250");
    await savesAsToday(p, "Missing Prices: one product, Save and Next", () => p.tap("[data-act=save-next]"), "[data-act=save-next]");
  } },

  // Bulk Pricing
  { name: "p21-pricing", ...owner, go: pricing, steps: [
    { name: "first tick: the change bar appears", do: (p) => p.tap("[data-act=tick]:not([disabled])") },
    { name: "Select This Page", do: (p) => p.tap("[data-act=select-page]"), may: ".nx-item" },
    { name: "the Show sheet opens", do: (p) => p.tap("[data-act=filter]") },
    { name: "a category from the Show sheet", do: async (p) => { await p.tap("[data-act=filter]"); await p.tap(".nx-sheet .nx-row", 1); }, may: ".nx-item" },
  ] },
  { name: "p21-pricing-bar", ...owner, go: pricingTick, may: ".nx-item", steps: [
    { name: "typing a percentage", do: (p) => p.type("[data-testid=percent]", "-10") },
    { name: "% Change to Set Price", do: (p) => seg(p, "Set Price") },
    { name: "Retail off", do: (p) => p.say("button.nx-row[role=checkbox]", "Retail") },
    { name: "Clear: the bar goes", do: (p) => p.tap(".nx-foot [data-act=clear]") },
  ] },
  { name: "p21-pricing-bar-set", ...owner, go: pricingSet, may: ".nx-item", steps: [
    { name: "typing a stock price", do: (p) => p.type(".nx-foot [data-testid=stock]", "120") },
    { name: "typing a retail price", do: (p) => p.type(".nx-foot [data-testid=retail]", "260") },
  ] },
  { name: "p21-bar-pricing-percent", ...owner, ...only, go: async (p) => { await pricingTick(p); await measureBar(p, "Bulk Pricing bar, % Change"); } },
  { name: "p21-bar-pricing-set", ...owner, ...only, go: async (p) => { await pricingSet(p); await measureBar(p, "Bulk Pricing bar, Set Price"); } },
  { name: "p21-preview-pricing-percent", ...owner, ...only, go: async (p) => {
    await pricingTick(p); await p.type("[data-testid=percent]", "-10");
    await previewFirst(p, "Bulk Pricing: -10%", () => p.tap("[data-act=preview]"));
  } },
  { name: "p21-preview-pricing-set", ...owner, ...only, go: async (p) => {
    await pricingSet(p); await p.type(".nx-foot [data-testid=stock]", "120"); await p.type(".nx-foot [data-testid=retail]", "260");
    await previewFirst(p, "Bulk Pricing: set prices", () => p.tap("[data-act=preview]"));
  } },
  { name: "p21-preview-pricing-special", ...owner, ...only, go: async (p) => {
    await pricingSpecial(p); await p.type("[data-testid=percent]", "-20");
    await previewFirst(p, "Bulk Pricing: as a special", () => p.tap("[data-act=preview]"));
  } },
  { name: "p21-pricing-preview-sheet", ...owner, go: async (p) => { await pricingTick(p); await p.type("[data-testid=percent]", "-10"); await p.tap("[data-act=preview]"); } },

  // Specials
  { name: "p21-specials", ...owner, go: specials, steps: [
    { name: "a running special ticked: the End bar appears", do: (p) => p.tap("[data-act=tick-end]") },
    { name: "typing a search: candidates appear", do: (p) => p.type(".nx-search input", "a"), may: ".nx-item" },
    { name: "Refresh", do: (p) => p.tap("[data-act=refresh]"), may: ".nx-item" },
  ] },
  { name: "p21-specials-bar", ...owner, go: specialsAdd, may: ".nx-item", steps: [
    { name: "typing % off", do: (p) => p.type(".nx-foot [data-testid=percent]", "20") },
    { name: "% Off to Sale Price", do: (p) => seg(p, "Sale Price") },
    { name: "Clear: the bar goes", do: (p) => p.tap(".nx-foot [data-act=clear]") },
  ] },
  { name: "p21-bar-specials", ...owner, ...only, go: async (p) => { await specialsAdd(p); await measureBar(p, "Specials bar"); } },
  { name: "p21-bar-specials-end", ...owner, ...only, go: async (p) => { await specialsEnd(p); await measureBar(p, "Specials End bar"); } },
  { name: "p21-preview-specials-start", ...owner, ...only, go: async (p) => {
    await specialsAdd(p); await p.type(".nx-foot [data-testid=percent]", "20");
    await previewFirst(p, "Specials: start 20% off", () => p.tap("[data-act=preview]"));
  } },
  { name: "p21-preview-specials-end", ...owner, ...only, go: async (p) => {
    await specialsEnd(p); await previewFirst(p, "Specials: end one", () => p.tap("[data-act=end]"));
  } },

  // Categories
  { name: "p21-categories", ...owner, go: cats, steps: [
    { name: "first tick: the assign bar appears", do: (p) => p.tap("[data-act=tick-row]") },
    { name: "Pick: the category sheet", do: (p) => p.tap("[data-act=pick]") },
    { name: "Select All Shown", do: (p) => p.tap("[data-act=select-all]"), may: ".nx-item" },
    { name: "the Uncategorised half", do: (p) => seg(p, "Uncategorised"), may: ".nx-item" },
    { name: "typing a search", do: (p) => p.type(".nx-search input", "ni"), may: ".nx-item" },
  ] },
  { name: "p21-categories-photo", ...owner, go: async (p) => { await cats(p); await p.tap("[data-act=photo]"); } },
  { name: "p21-categories-sort", ...owner, go: sortHalf, steps: [
    { name: "first tick: the sort bar appears", do: (p) => p.tap("[data-act=tick-row]") },
    { name: "Move…: the category list", do: (p) => p.tap("[data-act=move]") },
    { name: "Select All Matching", do: (p) => p.tap("[data-act=select-all]"), may: ".nx-item" },
  ] },
  { name: "p21-bar-categories", ...owner, ...only, go: async (p) => { await cats(p); await p.tap("[data-act=tick-row]"); await measureBar(p, "Categories assign bar"); } },

  // Marketing Lists
  { name: "p21-marketing", ...owner, go: marketing, steps: [
    { name: "first tick: the reprice bar appears", do: (p) => p.tap("[data-act=tick]:not([disabled])") },
    { name: "another list", do: (p) => p.tap(".nx-seg__b[aria-pressed=false]"), may: ".nx-item" },
  ] },
  { name: "p21-marketing-bar", ...owner, go: marketingTick, may: ".nx-item", steps: [
    { name: "typing a percentage", do: (p) => p.type(".nx-foot [data-testid=percent]", "-10") },
    { name: "% Change to Set Price", do: (p) => seg(p, "Set Price") },
  ] },
  { name: "p21-marketing-price", ...owner, go: async (p) => { await marketing(p); await p.tap("[data-act=edit-price]"); }, steps: [
    { name: "typing a retail price", do: (p) => p.type("[data-testid=retail-price]", "9") },
  ] },
  { name: "p21-bar-marketing", ...owner, ...only, go: async (p) => { await marketingTick(p); await measureBar(p, "Marketing reprice bar"); } },
  { name: "p21-preview-marketing", ...owner, ...only, go: async (p) => {
    await marketingTick(p); await p.type(".nx-foot [data-testid=percent]", "-10");
    await previewFirst(p, "Marketing: -10%", () => p.tap("[data-act=preview]"));
  } },
  { name: "p21-preview-one-marketing", ...owner, ...only, go: async (p) => {
    await marketing(p); await p.tap("[data-act=edit-price]"); await p.type("[data-testid=retail-price]", "9");
    await savesAsToday(p, "Marketing: one product, Save", () => p.tap("[data-act=save-price]"), "[data-act=save-price]");
  } },

  // Categories and Sizes
  { name: "p21-taxonomy", ...taxonomy, steps: [
    { name: "typing a size", do: (p) => p.type("[data-testid^=add-size-]", "5X") },
    { name: "Size Runs to Categories", do: (p) => p.tap("[aria-label=Panel] .nx-seg__b[aria-pressed=false]") },
  ] },
  { name: "p21-taxonomy-categories", ...taxonomy, go: async (p) => { await taxonomy.go(p); await p.tap("[aria-label=Panel] .nx-seg__b[aria-pressed=false]"); }, steps: [
    { name: "typing a new category name: what saving will do appears", do: (p) => p.type("[data-testid=new-category-name]", "Scarves") },
    { name: "another group", do: (p) => p.tap("[aria-label=Group] .nx-seg__b[aria-pressed=false]") },
    { name: "another refill lane", do: (p) => p.tap("[aria-label='Refill lane'] .nx-seg__b[aria-pressed=false]") },
    { name: "Edit: the category sheet", do: (p) => p.tap("[data-act=edit-category]") },
  ] },
];
