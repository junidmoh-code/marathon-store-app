// Taking an order on a computer (screens/shop-wide.jsx, shop-wide-list.jsx), old app against new: what lead-settings.mjs does not do yet.
import { N, O, SHOE, SHOE2, TEE, both, finish, name, phone, wide } from "./lead-settings.mjs";

const wall = { ...wide, as: "super", store: { "mc.orderView": "wall" } };
const send = async (p) => { await p.say("Send to Marathon PE"); await p.sees(`placed for ${name}`); };

/** Brand and sort, then the n-th product of the list is asked for as a display partner: the write names the product, so the list must stand in the same order. */
const sorted = (brand, sort, n, SORT) => ({
  old: async (p) => {
    if (brand) await p.select('select[aria-label="Brand"]', brand); if (sort) await p.select('select[aria-label="Sort"]', sort); await p.settle();
    await p.tap(".ad-grid .ad-card .ad-cat", n); await p.say("Request Display Partner", { in: ".ad-svbody" }); await p.tap(".ad-svadd"); await finish(p, O);
  },
  new: async (p) => {
    if (brand) { await p.tap('[aria-label^="Brand:"]'); await p.say(`${brand} (`, { in: ".nx-menu" }); } if (sort) { await p.tap('[aria-label^="Sort:"]'); await p.say(SORT, { in: ".nx-menu" }); }
    await p.tap(".nx-wrow .nx-item__tap", n); await p.tap('[role=switch][aria-label="Ask for a Display Partner"]'); await p.tap("[data-testid=add-to-cart]"); await finish(p, N);
  },
});

/** Only the keyboard: Tab until the focus stands on what `is` finds, then the key. Stops when it is never reached. Counts every key. */
const walk = (p) => {
  let keys = 0; const press = async (k) => { keys++; await p.keyboard.press(k); };
  const at = (css, text, card) => p.evaluate((css, text, card) => { const e = document.activeElement; return !!e?.matches?.(css) && (!text || e.textContent.trim() === text) && (!card || !!e.closest(".ad-card, .nx-wrow")?.textContent.includes(card)); }, css, text, card);
  return {
    press, count: () => keys,
    to: async (css, text, card) => { for (let i = 0; i < 900; i++) { if (await at(css, text, card)) return; await press("Tab"); } throw new Error(`the Tab key never came to ${css} ${text || ""}`); },
    write: async (t) => { keys += t.length; await p.keyboard.type(t, { delay: 15 }); await p.settle(); },
  };
};
const keysOnly = async (p, who, css) => {
  const k = walk(p);
  await k.press("/"); await k.write("Airstride 90 Sail"); await k.to(css.size, "8", SHOE); await k.press("Enter"); await p.settle();
  await k.to(css.checkout, css.checkoutText); await k.press("Enter"); await p.settle();
  await k.to(css.name); await k.write(name); await k.to(css.phone); await k.write(phone); await k.to(css.place); await k.press("Enter"); await p.settle();
  await p.sees(`placed for ${name}`); console.log(`    keys pressed, ${who} app: ${k.count()}`);
};

/* ── asked for by the review of 997091f2, each with a planted fault ── */
const spot = (p, css) => p.evaluate((css) => { const e = [...document.querySelectorAll(css)].find((x) => x.getClientRects().length); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, css);
/** Up to the question where the order goes to; the account has no home shop. */
const toSend = async (p, A) => { await A.add(p, SHOE, "8"); await A.checkout(p); await A.customer(p); await A.place(p); await p.sees("Send to Marathon PE"); };
const placed = (p) => p.sees(`placed for ${name}`);
const sendButton = (p, f) => p.evaluate(f, "Send to Marathon PE");
const sendOnce = async (p) => { await toSend(p, O); await p.say("Send to Marathon PE"); await placed(p); };
const enterTwice = async (p) => {
  await toSend(p, N); if (!(await sendButton(p, (t) => { const b = [...document.querySelectorAll("#nx-alerts button")].find((x) => x.textContent === t); b?.focus(); return document.activeElement === b; }))) throw new Error("the Send button does not take the focus");
  await p.keyboard.press("Enter"); await p.wait(60); await p.keyboard.press("Enter"); await p.settle(); await placed(p);
};
/** The second press reaches the closing window's button for certain: a click from the page passes `inert`. The screen's own lock (once, shop-wide.jsx) must hold. */
const pressTwice = async (p) => { await toSend(p, N); await sendButton(p, (t) => { const b = [...document.querySelectorAll("#nx-alerts button")].find((x) => x.textContent === t); b.click(); return new Promise((ok) => setTimeout(() => { b.click(); ok(true); }, 60)); }); await p.settle(); await placed(p); };

const PLACE = "[data-testid=place-order]", once = async (p) => { await O.add(p, SHOE, "8"); await finish(p, O); };
const enterThenClick = async (p) => {
  await N.add(p, SHOE, "8"); await N.checkout(p); await N.customer(p); const at = await spot(p, PLACE);
  if (!(await p.evaluate((css) => { const b = document.querySelector(css); b.focus(); return document.activeElement === b && !b.disabled; }, PLACE))) throw new Error("Place cannot be pressed");
  await p.keyboard.press("Enter"); await p.mouse.click(...at); await p.settle(); await placed(p);
};

/** SHOE size 6 is on the wall in Marathon PE. aged: since 1 December (22 days). last: it is the only pair Hub 1 has. */
const display = async (p, how) => {
  const ok = await p.evaluate((card, how) => {
    const q = window.__qa, pid = Object.values(q.get("products")).find((x) => x.name === card)?.id, slot = `settings/displaySlots/marathon-pe/${pid}`;
    if (q.get(slot)?.size !== "6" || !(q.get(`stock/hub1/${pid}/6/qty`) > 1)) return false;
    if (how === "aged") q.set(`${slot}/at`, "2026-12-01T08:00:00.000Z"); else q.set(`stock/hub1/${pid}/6/qty`, 1); return true;
  }, SHOE, how); if (!ok) throw new Error("the made-up data changed: no display pair in size 6, or Hub 1 has not more than one"); await p.settle();
};
/** The display record of a pair that is sold gets a key with the time to the millisecond: both apps place at one held moment (see slice-off.mjs). */
const holdClock = (p) => p.evaluate(() => { const D = window.Date, at = D.parse("2026-12-23T08:02:00.000Z"); window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(at); } static now() { return at; } }; });
const ASK = { aged: ["on display 22 days", "Order Display Pair"], last: ["Display is the last pair", "Request Display Partner"] };
const fromRow = (how) => both(async (p, A) => {
  await display(p, how); await A.add(p, SHOE, "6"); await p.sees(ASK[how][0]); if (how === "aged") await holdClock(p);
  if (A === O) await p.tap("[data-testid=order-display-pair]"); else await p.say(ASK[how][1], { in: "#nx-alerts" }); await finish(p, A);
});

/** Another till sells the last pairs of SHOE size 8 after Add and before Place. */
const soldOut = async (p) => { await p.evaluate((card) => { const q = window.__qa, pid = Object.values(q.get("products")).find((x) => x.name === card).id; for (const h of ["hub1", "hub2"]) if (q.get(`stock/${h}/${pid}/8`)) q.set(`stock/${h}/${pid}/8/qty`, 0); }, SHOE); await p.settle(); };
const wrote = (p, from = 0) => p.evaluate((from) => (window.__log || []).slice(from).filter((e) => !["read", "listen", "get", "rest", "unlisten"].includes(e.k)).map((e) => `${e.k} ${e.path || e.name || e.op || ""}`), from);
const refused = async (p, A) => {
  await A.add(p, SHOE, "8"); await A.add(p, SHOE2, "9"); await A.checkout(p); await A.customer(p); await soldOut(p);
  const from = await p.evaluate(() => window.__log.length); await A.place(p); await p.settle();
  const why = (await p.text(A === O ? "[data-testid=confirm-order] [role=alert]" : ".nx-sheet [role=alert]")).trim(); if (!why) throw new Error("no reason on the screen");
  console.log(`    the reason, ${A === O ? "old" : "new"} app: ${why}`);
  const w = await wrote(p, from); if (w.length) throw new Error(`refused, but written: ${w.join(", ")}`);
  const n = await p.evaluate((css) => document.querySelectorAll(css).length, A === O ? ".ad-line" : ".nx-oline"); if (n !== 2) throw new Error(`the cart has ${n} lines, not 2`);
};
const thenRest = {
  old: async (p) => { await refused(p, O); await p.tap("[data-testid=confirm-order] .ad-svclose"); await O.step(p, SHOE, "−"); await O.checkout(p); await O.place(p); await placed(p); },
  new: async (p) => { await refused(p, N); await p.say(`Remove ${SHOE}`); await N.place(p); await placed(p); },
};

/** Add in the shoe's window, then a click on the plus beside the list after `gap` ms. */
const addThenPlus = (gap) => async (p) => {
  await p.setViewport({ width: 1100, height: 800, deviceScaleFactor: 1 }); await p.settle(); await N.add(p, SHOE2, "9"); const at = await spot(p, `.nx-oline [aria-label^="More ${SHOE2}"]`);
  await N.open(p, SHOE); await p.tap('.nx-sz[data-size="8"]'); const add = await spot(p, "[data-testid=add-to-cart]");
  await p.mouse.click(...add); if (gap) await p.wait(gap); await p.mouse.click(...at); await p.settle(); await finish(p, N);
};
const addOnly = async (p) => { await O.add(p, SHOE2, "9"); await O.open(p, SHOE); await p.say("8", { in: ".ad-svsz" }); await p.tap(".ad-svadd"); await finish(p, O); };

const review = [
  { ...wide, as: "super", name: "wide: no home shop, Enter twice quickly on Send to Marathon PE places once", old: sendOnce, new: enterTwice },
  { ...wide, as: "super", name: "wide: no home shop, the Send button of the closing window is pressed again: places once", old: sendOnce, new: pressTwice },
  { ...wide, as: "super", name: "wide self-check: no home shop, the order is placed twice", expect: "different", old: sendOnce, new: async (p) => { await enterTwice(p); await N.add(p, SHOE, "8"); await finish(p, N); } },
  { ...wide, name: "wide: Enter on Place, then a click at once, places once", old: once, new: enterThenClick },
  { ...wide, name: "wide self-check: the same order is placed twice", expect: "different", old: once, new: async (p) => { await enterThenClick(p); await N.add(p, SHOE, "8"); await finish(p, N); } },
  { ...wide, name: "wide: a size in the row, a display pair of 14 days or more, ordered", ...fromRow("aged") },
  { ...wide, name: "wide self-check: a display partner instead of the display pair", expect: "different", old: fromRow("aged").old,
    new: async (p) => { await display(p, "aged"); await N.open(p, SHOE); await p.tap('[role=switch][aria-label="Ask for a Display Partner"]'); await p.tap('.nx-sz[data-size="6"]'); await p.tap("[data-testid=add-to-cart]"); await finish(p, N); } },
  { ...wide, name: "wide: a size in the row, the display is the last pair, asked for", ...fromRow("last") },
  { ...wide, name: "wide self-check: a plain pair instead of the last pair's question", expect: "different", old: fromRow("last").old, new: async (p) => { await N.add(p, SHOE, "6"); await finish(p, N); } },
  { ...wide, name: "wide: a size sells out between Add and Place: refused, then the rest is placed", ...thenRest },
  { ...wide, name: "wide self-check: the sold-out line is placed after all", expect: "different", old: thenRest.old, new: async (p) => { await N.add(p, SHOE, "8"); await N.add(p, SHOE2, "9"); await finish(p, N); } },
  { ...wide, name: "wide: 1100 wide, a second click on the plus as the window closes adds nothing", old: addOnly, new: addThenPlus(0) },
  { ...wide, name: "wide self-check: the click on plus comes later and counts", expect: "different", old: addOnly, new: addThenPlus(900) },
];

export const jobs = [
  ...review,
  { ...wide, name: "wide: a known customer, picked by phone number", ...both(async (p, A) => {
    await A.add(p, SHOE, "8"); await A.checkout(p); await p.type(A === O ? '[data-testid=confirm-order] input[placeholder="0712345678"]' : "[data-testid=customer-phone]", "0000000003");
    await p.say("Lerato N.", { in: A === O ? "[data-testid=confirm-order]" : ".nx-suggest" }); await A.place(p); await p.sees("placed for Lerato N."); }) },
  { ...wide, name: "wide: clothing only", ...both(async (p, A) => { await A.clothing(p); await A.add(p, TEE, "L"); await finish(p, A); }) },
  { ...wide, name: "wide: several lines, two of one size, another shoe, a shirt", ...both(async (p, A) => {
    await A.add(p, SHOE, "8"); await A.add(p, SHOE, "8"); await A.add(p, SHOE2, "9"); await A.clothing(p); await A.add(p, TEE, "L"); await finish(p, A); }) },
  { ...wide, name: "wide: the keyboard only, from the search to Place",
    old: (p) => keysOnly(p, "old", { size: ".ad-sz", checkout: ".ad-dfoot button", name: '[data-testid=confirm-order] input[placeholder="e.g. Ahmed"]', phone: '[data-testid=confirm-order] input[placeholder="0712345678"]', place: "[data-testid=confirm-order] .ad-svadd" }),
    new: (p) => keysOnly(p, "new", { size: ".nx-wsz", checkout: "[data-testid=wide-checkout]", name: "[data-testid=customer-name]", phone: "[data-testid=customer-phone]", place: "[data-testid=place-order]" }) },
  { ...wide, name: "wide: one brand, lowest price first, then the third product", ...sorted("Velo", "pl", 2, "Price, Low First") },
  { ...wide, name: "wide: highest price first, then the sixth product", ...sorted(null, "ph", 5, "Price, High First") },
  { ...wide, name: "wide: by name, then the fourth product", ...sorted(null, "az", 3, "Name, A to Z") },
  { ...wide, name: "wide: one brand, featured order, then the second product", ...sorted("Kairo", null, 1) },
  { ...wide, name: "wide: ten shirts asked for, fewer in the hub: what there is goes in the order",
    old: async (p) => { await O.clothing(p); await O.open(p, TEE); await p.say("L-34", { in: ".ad-svsz" }); for (let i = 0; i < 9; i++) await p.say("+", { in: ".ad-svbody" }); await p.tap(".ad-svadd"); await p.tap(".ad-svclose"); await finish(p, O); },
    new: async (p) => { await N.clothing(p); await N.open(p, TEE); await p.tap('.nx-sz[data-size="L"]'); for (let i = 0; i < 9; i++) await p.say("More pairs"); await p.tap("[data-testid=add-to-cart]"); await p.tap(".nx-x"); await finish(p, N); } },
  { ...wide, name: "wide: checkout closed and opened again keeps the customer",
    old: async (p) => { await O.add(p, SHOE, "8"); await O.checkout(p); await O.customer(p); await p.tap("[data-testid=confirm-order] .ad-svclose"); await O.add(p, SHOE2, "9"); await O.checkout(p); await O.place(p); await p.sees(`placed for ${name}`); },
    new: async (p) => { await N.add(p, SHOE, "8"); await N.checkout(p); await N.customer(p); await p.tap(".nx-x"); await N.add(p, SHOE2, "9"); await N.checkout(p); await N.place(p); await p.sees(`placed for ${name}`); } },
  { ...wall, name: "wide: the photo wall, an alternative, back to the first shoe, another size",
    old: async (p) => { await p.tap(`.sw-tile[aria-label="${SHOE}"]`); await p.say("7", { in: ".ad-svsz" }); await p.tap(".alt-tile"); await p.tap(".ad-svback"); await p.say("8", { in: ".ad-svsz" }); await p.tap(".ad-svadd"); await p.tap(".sw-pill"); await O.checkout(p); await O.customer(p); await O.place(p); await send(p); },
    new: async (p) => { await p.tap(`.nx-wall__b[aria-label="${SHOE}"]`); await p.tap('.nx-sz[data-size="7"]'); await p.tap(".nx-alt"); await p.tap("[data-testid=wall-back]"); await p.tap('.nx-sz[data-size="8"]'); await p.tap("[data-testid=add-to-cart]"); await N.checkout(p); await N.customer(p); await N.place(p); await send(p); } },
  { ...wide, name: "wide self-check: another place in the sorted list", expect: "different", old: sorted(null, "ph", 5, "Price, High First").old, new: sorted(null, "ph", 4, "Price, High First").new },
];
