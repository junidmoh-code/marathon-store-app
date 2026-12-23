// The actions of the first screens that are switched off on live data until these jobs pass AND are reviewed
// (PASSED in src/next/screens/shop.jsx and hub.jsx). One block per key, in the same order as the switches' brief.
// Not here, on purpose: productActions, labelRead, refillRequest.
//
// writes.mjs already fails a job in which nothing at all was written. That is not enough here: opening a screen, or
// the first of two sends, writes too. So every job also calls `wrote`, which STOPS it when the write the job is about
// did not happen after the tap. Two apps that both do nothing can never pass.
const SHOE = "Velo Airstride 90 Sail Orange";   // its display pair in the made-up Marathon PE is size 6
const shop = { as: "assistant", role: "assistant", size: "iphone" };
const hub = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub1", "tabState:warehouse": "queue" } };
const card = (no) => `[data-order-card^="${no}"]`;
const openOrder = (p, no) => p.tap(`${card(no)} .nx-item__tap`);

/* ── proof that the write happened ── */
const mark = (p) => p.evaluate(() => (window.__log || []).length);
/** Stops the job unless, after `from`, at least `times` things were written that hold every one of `words`. */
async function wrote(p, from, what, words, times = 1) {
  let n = 0;
  for (let i = 0; i < 20; i++) {
    n = await p.evaluate((from, words) => (window.__log || []).slice(from).filter((e) => !["read", "listen", "get", "rest", "unlisten"].includes(e.k)).map((e) => JSON.stringify(e)).filter((s) => words.every((w) => s.includes(w))).length, from, words);
    if (n >= times) return;
    await p.wait(250);
  }
  throw new Error(`${what} was not written (${n} of ${times})`);
}

/* ── the made-up data, changed the same way in both apps before the job starts ── */
/** The display pair of SHOE size 6: `aged` = on the wall since 1 December (22 days), `last` = the only pair the hub has. */
async function display(p, how) {
  const ok = await p.evaluate((name, how) => {
    const q = window.__qa, pid = Object.values(q.get("products")).find((x) => x.name === name)?.id, slot = `settings/displaySlots/marathon-pe/${pid}`;
    if (q.get(slot)?.size !== "6" || !(q.get(`stock/hub1/${pid}/6/qty`) > 1)) return false;
    if (how === "aged") q.set(`${slot}/at`, "2026-12-01T08:00:00.000Z"); else q.set(`stock/hub1/${pid}/6/qty`, 1);
    return true;
  }, SHOE, how);
  if (!ok) throw new Error("the made-up data changed: this shoe has no display pair in size 6, or hub 1 has not more than one");
  await p.settle();
}
/** Selling the pair on the wall closes its display record under a key that holds the time to the millisecond
    ("closed_2026-12-23T08-00-06-114Z"), a form writes.mjs does not make equal. So both apps place this order at one
    and the same held moment, 08:02:00, and that key is compared as it is. Nothing is forgiven. */
const holdClock = (p) => p.evaluate(() => { const D = window.Date, at = D.parse("2026-12-23T08:02:00.000Z"); window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(at); } static now() { return at; } }; });
async function noSize(p, no) {
  await p.evaluate((no) => window.__qa.set(`orders/${no}/size`, null), no);
  if (await p.evaluate((no) => window.__qa.get(`orders/${no}/size`) != null || window.__qa.get(`orders/${no}/sentSize`) != null, no)) throw new Error(`order ${no} still has a size`);
  await p.settle();
}

/* ── ordering ── */
const buyer = async (p, name, phone) => { await p.type(name, "Testing Person"); await p.type(phone, "0712345678"); };
const placeOld = async (p) => { await p.say("Checkout"); await buyer(p, 'input[placeholder="e.g. Ahmed"]', 'input[placeholder="0712345678"]'); await p.say("Place "); await p.sees("placed for Testing Person"); };
const placeNew = async (p, cart = "[data-testid=cart-bar]") => { await p.tap(cart); await buyer(p, "[data-testid=customer-name]", "[data-testid=customer-phone]"); await p.tap("[data-testid=place-order]"); await p.sees("placed for Testing Person"); };
const PULL = ["orders", '"displayPairRequest":true', '"size":"6"'], PARTNER = ["orders", '"requestDisplayPartner":true', '"size":"6"'];
const sellOld = (how, question, words) => async (p) => { await display(p, how); await p.say(SHOE); await p.say("6"); await p.sees(question); if (how === "aged") await holdClock(p); const from = await mark(p); await p.tap("[data-testid=order-display-pair]"); await placeOld(p); await wrote(p, from, "the display order", words); };
const sellNew = (how, question, button, words) => async (p) => { await display(p, how); await p.say(SHOE); await p.tap('.nx-sz[data-size="6"]'); await p.sees(question); if (how === "aged") await holdClock(p); const from = await mark(p); await p.say(button, { in: "#nx-alerts" }); await placeNew(p); await wrote(p, from, "the display order", words); };

/* ── a hub's order: the size, then a clear yes ── */
const READY = (no) => [`"orders/${no}"`, '"status":"ready"'], OUT = (no) => [`"orders/${no}"`, '"status":"out_of_stock"'];
const sizedOld = (no, size, before) => async (p) => { await before?.(p, no); const from = await mark(p); await p.say("Send display pair", { in: card(no) }); await p.say(size, { in: card(no) }); await p.say("✓ CONFIRM SEND", { in: card(no) }); await wrote(p, from, "the send", [...READY(no), `"sentSize":"${size}"`]); };
const outOld = (no, before) => async (p) => { await before?.(p, no); const from = await mark(p); await p.say("Out of Stock…", { in: card(no) }); await p.say("✓ Confirm Out of Stock", { in: card(no) }); await wrote(p, from, "out of stock", OUT(no)); };
/** where: "row" = the buttons in the queue, "order" = the order's own screen. */
const button = async (p, no, where, act) => { if (where === "order") { await openOrder(p, no); await p.tap(`.nx-foot [data-act=${act}]`); } else await p.tap(`${card(no)} [data-act=${act}]`); };
const sizedNew = (no, size, where, before) => async (p) => { await before?.(p, no); const from = await mark(p); await button(p, no, where, "sent"); await p.tap(`.nx-sz[data-size="${size}"]`); await p.tap("[data-testid=confirm-send]"); await wrote(p, from, "the send", [...READY(no), `"sentSize":"${size}"`]); };
const outNew = (no, where, before) => async (p) => { await before?.(p, no); const from = await mark(p); await button(p, no, where, "out"); await p.say("Out of Stock", { in: "#nx-alerts" }); await wrote(p, from, "out of stock", OUT(no)); };

/* ── a send that did not save ── */
/** The database refuses the write and puts the order back as it was, as the real one does when a write is rejected.
    15 seconds after the tap the app looks, brings the card back and offers Retry. */
async function refused(p, no, send) {
  const was = await p.evaluate((no) => window.__qa.get(`orders/${no}`), no), from = await mark(p);
  await send(p); await wrote(p, from, "the first send", READY(no));
  await p.evaluate((no, was) => window.__qa.set(`orders/${no}`, was), no, was);
  await p.wait(15500); await p.sees(`#${no} did not save`);
  return mark(p);
}
const retry = (no, send, words = []) => async (p) => { const from = await refused(p, no, send); await p.say("Retry"); await wrote(p, from, "the second send", [...READY(no), ...words]); };

/** The next write that marks this order as sent is refused AT ONCE with an error, as the server does with
    PERMISSION_DENIED: the attempt is in the log, its promise rejects, nothing is saved, every other write goes on.
    (The fake database counts its pending work inside the promise it returns; an error there rejects that promise.) */
const refuseNext = (p, no) => p.evaluate((no) => {
  const log = window.__log, push = log.push; let armed = false, done = false, n = window.__pending || 0;
  log.push = function (e) { const r = push.call(this, e); if (!done && e.k === "write" && e.path === `orders/${no}` && e.value?.status === "ready") { done = armed = true; } return r; };
  Object.defineProperty(window, "__pending", { configurable: true, get: () => n, set: (v) => { if (armed) { armed = false; push.call(log, { k: "write refused", path: `orders/${no}` }); throw new Error("PERMISSION_DENIED: Permission denied"); } n = v; } });
}, no);
const TOLD = (no) => ["sendWhatsApp", '"order_ready"', `"${no}"`];
/** A send that fails at once, then `again`. Both apps only say so 15 seconds later; the job stops if that changes. */
const failsAtOnce = (no, send, again) => async (p) => {
  await refuseNext(p, no); const start = await mark(p); await send(p);
  await wrote(p, start, "the refusal", ['"write refused"', `orders/${no}`]);
  if (await p.evaluate((no) => window.__qa.get(`orders/${no}/status`), no) !== "incoming") throw new Error("the refused write was saved");
  if ((await p.text("body")).includes("did not save")) throw new Error("the failure is told at once now: look at this job again");
  await p.wait(15500); await p.sees(`#${no} did not save`);
  const from = await mark(p); await again(p);
  await wrote(p, from, "the second send", READY(no)); await wrote(p, start, "the customer's message", TOLD(no), 2);
  if (await p.evaluate((no) => window.__qa.get(`orders/${no}/status`), no) !== "ready") throw new Error("the second send was not saved");
};
const sentOld = (no) => (p) => p.say("Mark as Sent", { in: card(no) }), sentNew = (no) => (p) => p.tap(`${card(no)} [data-act=sent]`);

/* ── two taps on Retry ── */
/** Two taps on the same spot, straight after each other: what a hurried finger does. The second one lands on whatever
    is there by then. */
const twoTaps = async (p) => {
  const at = await p.evaluate(() => { const b = [...document.querySelectorAll(".nx-toast__a")].find((x) => x.textContent.trim() === "Retry" && x.getClientRects().length); if (!b) return null; const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return b.contains(document.elementFromPoint(x, y)) ? [x, y] : null; });
  if (!at) throw new Error("Retry is not there, or covered");
  await p.mouse.click(...at); await p.mouse.click(...at); await p.settle();
};
/** Two taps before the screen has drawn again, so both reach the same button. This is the case the guard is for. */
const twoAtOnce = async (p) => {
  if (!await p.evaluate(() => { const b = [...document.querySelectorAll(".nx-toast__a")].find((x) => x.textContent.trim() === "Retry" && x.getClientRects().length); if (!b) return false; b.click(); b.click(); return true; })) throw new Error("Retry is not there");
  await p.settle();
};
const retryTwice = (no, send, taps) => async (p) => {
  const from = await refused(p, no, send); await taps(p); await wrote(p, from, "the second send", READY(no)); await p.wait(1000);
  const n = await p.evaluate((from) => window.__log.slice(from).filter((e) => e.k === "write" && /^orders\/[^/]+$/.test(e.path) && e.value?.status === "ready").length, from);
  if (n !== 1) throw new Error(`two taps on Retry sent ${n} times, not once`);
};

/* ── the pair is not on the wall after all ── */
/** Order `no` becomes an order for THE pair on the wall, with the records such an order leaves (the job "Order Display
    Pair" shows them): the wall's place is empty, and the day counts one display sold. */
async function pull(p, no) {
  const ok = await p.evaluate((name, no) => {
    const q = window.__qa, x = Object.values(q.get("products")).find((y) => y.name === name), o = q.get(`orders/${no}`), slot = `settings/displaySlots/marathon-pe/${x?.id}`, was = q.get(slot);
    if (was?.size !== "6" || o?.status !== "incoming" || o.placedAtHub !== "hub1") return false;
    q.set(`orders/${no}`, { ...o, productId: x.id, productName: x.name, productPhotoUrl: x.photoUrl, size: "6", sentSize: null, destShop: "marathon-pe", requestDisplayPartner: true, displayPairRequest: true, displayPairStore: "marathon-pe", displayAwaitsSale: null });
    q.set(slot, { ...was, size: null, sizeKey: null, prevSize: "6", source: "display_sold", orderId: no, at: o.createdAt });
    q.set(`settings/displaySellDaily/2026-12-23/o_${no}`, { store: "marathon-pe", productId: x.id, size: "6", via: "pull", at: o.createdAt });
    return true;
  }, SHOE, no);
  if (!ok) throw new Error("the made-up data changed: no display pair in size 6, or this order is not waiting at hub 1");
  await p.settle();
}
/** Out of stock on such an order also puts the pair back on the wall and takes it off the day's count. */
const backOnWall = (no, out) => async (p) => {
  const from = await mark(p); await out(p);
  await wrote(p, from, "the pair back on the wall", ["settings/displaySlots/marathon-pe/", '"size":"6"', '"source":"manual"', `"orderId":"${no}"`]);
  await wrote(p, from, "the day's count", [`settings/displaySellDaily/2026-12-23/o_${no}`, '"cancelled":true']);
  await p.settle();
  const now = await p.evaluate((no) => { const q = window.__qa, o = q.get(`orders/${no}`); return [q.get(`settings/displaySlots/marathon-pe/${o.productId}/size`), q.get(`settings/displaySellDaily/2026-12-23/o_${no}/cancelled`), o.status].join(); }, no);
  if (now !== "6,true,out_of_stock") throw new Error(`after Out of Stock the records say ${now}`);
};

/* ── a label printer that answers ── */
/** The driver's own printer list is always closed by the person, so a label is never made. Here a printer is chosen,
    and what reaches it is kept: the words drawn on the label, and the length and checksum of all its bytes. */
const printer = (p) => p.evaluate(() => {
  const label = { k: "label", value: { words: [], bytes: 0, sum: "" } }; let sum = 0x811c9dc5, listed = false;
  const draw = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { label.value.words.push(String(t)); return draw.call(this, t, ...a); };
  const uuid = (x) => `0000${x}-0000-1000-8000-00805f9b34fb`;
  const char = { uuid: uuid("ff02"), properties: { write: true }, writeValue: async (v) => {
    if (!listed) { listed = true; window.__log.push(label); }
    for (const b of new Uint8Array(v.buffer || v, v.byteOffset || 0, v.byteLength)) sum = Math.imul(sum ^ b, 0x01000193) >>> 0;
    label.value.bytes += v.byteLength; label.value.sum = `x${sum.toString(16)}`;
  } };
  const gatt = { connected: false, connect: async () => { gatt.connected = true; return { getPrimaryServices: async () => [{ uuid: uuid("ff00"), getCharacteristics: async () => [char] }] }; } };
  const device = { id: "made-up", name: "Made-up printer", gatt, addEventListener() {}, removeEventListener() {} };
  navigator.bluetooth.requestDevice = async () => { window.__log.push({ k: "printer", op: "bluetooth" }); return device; };
});
const LABEL = (no) => ['"k":"label"', no];
const reprintNew = (no) => async (p) => { await printer(p); await p.say("Ready"); await openOrder(p, no); const from = await mark(p); await p.tap('[aria-label="Order actions"]'); await p.say("Reprint Label"); await p.sees("Label reprinted for"); await wrote(p, from, "the label", LABEL(no)); };

/* ── the paper slip, at the desk ── */
const desk = { as: "assistant", role: "assistant", size: "desktop" };
const SLIP = ['"k":"print"', "Testing Person"];
const deskOld = async (p) => { await p.say(SHOE); await p.say("8", { in: ".ad-svsz" }); await p.tap(".ad-svadd"); await p.tap(".ad-place"); await buyer(p, 'input[placeholder="e.g. Ahmed"]', 'input[placeholder="0712345678"]'); await p.tap("[data-testid=confirm-order] .ad-svadd"); };
const deskNew = async (p) => { await p.say(SHOE); await p.tap('.nx-sz[data-size="8"]'); await p.tap("[data-testid=add-to-cart]"); await placeNew(p, await p.$("[data-testid=wide-checkout]") ? "[data-testid=wide-checkout]" : undefined); };   // the wide order screen (switch orderWide) has the order beside the list, not a cart bar
/** Today's app draws "Reprint slip" on a desktop, but under its own full-screen desk layout: no finger can reach it.
    Its handler is the one to compare with, so it is started from the page. The job stops if the button is ever in reach. */
async function hiddenReprint(p) {
  const r = await p.evaluate(() => {
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("Reprint slip")); if (!b) return "not there";
    b.scrollIntoView({ block: "center" }); const q = b.getBoundingClientRect(), top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
    if (top && b.contains(top)) return "in reach now: tap it in this job instead"; b.click(); return "";
  });
  if (r) throw new Error(`Reprint slip: ${r}`);
  await p.settle();
}
const slipsOld = async (p) => { const from = await mark(p); await deskOld(p); await wrote(p, from, "the first slip", SLIP); await hiddenReprint(p); await wrote(p, from, "the second slip", SLIP, 2); };

export const jobs = [
  // 1. displayPairSell
  { ...shop, name: "displayPairSell: a display pair of 14 days or more, Order Display Pair",
    old: sellOld("aged", "on display 22 days", PULL), new: sellNew("aged", "on display 22 days", "Order Display Pair", PULL) },
  { ...shop, name: "displayPairSell: the display is the last pair, Request Display Partner",
    old: sellOld("last", "Display is the last pair", PARTNER), new: sellNew("last", "Display is the last pair", "Request Display Partner", PARTNER) },
  // The nearest wrong wiring: a display partner in the same size, but not THE pair on the wall.
  { ...shop, name: "displayPairSell self-check: a display partner is ordered instead of the display pair", expect: "different",
    old: sellOld("aged", "on display 22 days", PULL),
    new: async (p) => { await display(p, "aged"); await p.say(SHOE); await p.tap('[role=switch][aria-label="Ask for a Display Partner"]'); await p.tap('.nx-sz[data-size="6"]'); await p.tap("[data-testid=add-to-cart]"); await placeNew(p); } },

  // 2. sendFromOrder. Today's app has no screen for one order: its card in the queue is the nearest, and the same action.
  { ...hub, name: "sendFromOrder: a display pair sent from the order's own screen (today: from its card)", old: sizedOld("090", "8"), new: sizedNew("090", "8", "order") },
  { ...hub, name: "sendFromOrder: a display pair out of stock from the order's own screen (today: from its card)", old: outOld("090"), new: outNew("090", "order") },
  { ...hub, name: "sendFromOrder self-check: another size is sent", expect: "different", old: sizedOld("090", "8"), new: sizedNew("090", "9", "order") },

  { ...hub, name: "sendFromOrder: the pair on the wall is out of stock, from the row: back on the wall, off the day's count",
    old: backOnWall("001", outOld("001", pull)), new: backOnWall("001", outNew("001", "row", pull)) },
  { ...hub, name: "sendFromOrder: the pair on the wall is out of stock, from the order's own screen (today: from its card)",
    old: backOnWall("001", outOld("001", pull)), new: backOnWall("001", outNew("001", "order", pull)) },
  { ...hub, name: "sendFromOrder self-check: the wall and the day's count are left as they were", expect: "different",
    old: backOnWall("001", outOld("001", pull)),
    new: outNew("001", "row", async (p, no) => { await pull(p, no); await p.evaluate((no) => window.__qa.set(`orders/${no}/displayPairRequest`, false), no); await p.settle(); }) },

  // 3. sendNoSize. The made-up data has no such order, so order 001 loses its size first.
  { ...hub, name: "sendNoSize: a shoe without a size, sent from the row", old: sizedOld("001", "8", noSize), new: sizedNew("001", "8", "row", noSize) },
  { ...hub, name: "sendNoSize: a shoe without a size, out of stock from the row", old: outOld("001", noSize), new: outNew("001", "row", noSize) },
  { ...hub, name: "sendNoSize: a shoe without a size, sent from the order's own screen (today: from its card)", old: sizedOld("001", "8", noSize), new: sizedNew("001", "8", "order", noSize) },
  { ...hub, name: "sendNoSize: a shoe without a size, out of stock from the order's own screen (today: from its card)", old: outOld("001", noSize), new: outNew("001", "order", noSize) },
  { ...hub, name: "sendNoSize self-check: another size is sent", expect: "different", old: sizedOld("001", "8", noSize), new: sizedNew("001", "9", "row", noSize) },

  // 4. retry
  { ...hub, name: "retry: a send that did not save, then Retry",
    old: retry("001", (p) => p.say("Mark as Sent", { in: card("001") })), new: retry("001", (p) => p.tap(`${card("001")} [data-act=sent]`)) },
  // Retry has to remember the size that was chosen.
  { ...hub, name: "retry: a display pair that did not save, then Retry keeps its size",
    old: retry("090", sizedOld("090", "8"), ['"sentSize":"8"']), new: retry("090", sizedNew("090", "8", "row"), ['"sentSize":"8"']) },
  { ...hub, name: "retry self-check: the message is closed instead of Retry", expect: "different",
    old: retry("001", (p) => p.say("Mark as Sent", { in: card("001") })),
    new: async (p) => { await refused(p, "001", (q) => q.tap(`${card("001")} [data-act=sent]`)); await p.say("Dismiss"); } },
  { ...hub, name: "retry: a send refused at once with an error, then Sent again by hand",
    old: failsAtOnce("001", sentOld("001"), sentOld("001")), new: failsAtOnce("001", sentNew("001"), sentNew("001")) },
  { ...hub, name: "retry: a send refused at once with an error, then Retry",
    old: failsAtOnce("001", sentOld("001"), (p) => p.say("Retry")), new: failsAtOnce("001", sentNew("001"), (p) => p.say("Retry")) },
  { ...hub, name: "retry self-check: refused at once, then another order is sent by hand", expect: "different",
    old: failsAtOnce("001", sentOld("001"), sentOld("001")),
    new: async (p) => { await refuseNext(p, "001"); const from = await mark(p); await sentNew("001")(p); await wrote(p, from, "the refusal", ['"write refused"']); await p.wait(15500); await p.sees("#001 did not save"); await sentNew("011")(p); } },

  // Two taps have to write what ONE Retry writes in today's app.
  { ...hub, name: "retry: a quick double tap on Retry sends once (today: one tap)",
    old: retry("001", sentOld("001")), new: retryTwice("001", sentNew("001"), twoTaps) },
  { ...hub, name: "retry: two taps on Retry before the screen is drawn again send once (today: one tap)",
    old: retry("001", sentOld("001")), new: retryTwice("001", sentNew("001"), twoAtOnce) },
  { ...hub, name: "retry self-check: Retry, then the same order is sent once more", expect: "different",
    old: retry("001", sentOld("001")),
    new: async (p) => { const was = await p.evaluate(() => window.__qa.get("orders/001")); await retry("001", sentNew("001"))(p); await p.evaluate((was) => window.__qa.set("orders/001", was), was); await p.wait(15500); const from = await mark(p); await sentNew("001")(p); await wrote(p, from, "the extra send", READY("001")); } },

  // 5. reprintFromOrder. Today's app has it on the card only.
  { ...hub, name: "reprintFromOrder: the label again from the order's own screen (today: from its card)",
    old: async (p) => { await printer(p); await p.say("Ready"); const from = await mark(p); await p.tap(`${card("002")} [aria-label="Order actions"]`); await p.say("Reprint"); await p.sees("Label reprinted for"); await wrote(p, from, "the label", LABEL("002")); },
    new: reprintNew("002") },
  { ...hub, name: "reprintFromOrder self-check: another order's label", expect: "different",
    old: async (p) => { await printer(p); await p.say("Ready"); await p.tap(`${card("002")} [aria-label="Order actions"]`); await p.say("Reprint"); await p.sees("Label reprinted for"); },
    new: reprintNew("007") },

  // 6. slipAgain, desktop only
  { ...desk, name: "slipAgain: the slip a second time (today: its button is drawn but covered, started from the page)",
    old: slipsOld, new: async (p) => { const from = await mark(p); await deskNew(p); await wrote(p, from, "the first slip", SLIP); await p.say("Print the Slip Again"); await wrote(p, from, "the second slip", SLIP, 2); } },
  { ...desk, name: "slipAgain self-check: the slip is printed once only", expect: "different",
    old: slipsOld, new: async (p) => { const from = await mark(p); await deskNew(p); await wrote(p, from, "the first slip", SLIP); } },
];
