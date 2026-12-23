// The question "Send to <shop>" before an order, answered twice in a row: Enter twice, or two quick taps. One order, never two.
// Today's app is answered once; the new app twice, faster than the question can close. (S145-REDESIGN, lead-once: a closing alert takes no second Enter.)
const SHOE = "Velo Airstride 90 Sail Orange", SEND = "Send to Marathon PE";
const shop = { as: "super", role: "assistant", size: "iphone", wait: 3000, single: "this job presses twice by itself" };
const customer = async (p, name, phone) => { await p.type(name, "Testing Person"); await p.type(phone, "0712345678"); };
const old = async (p) => {
  await p.say(SHOE); await p.say("8"); await p.say("Add Size "); await p.say("Checkout"); await customer(p, 'input[placeholder="e.g. Ahmed"]', 'input[placeholder="0712345678"]');
  await p.say("Place "); await p.say(SEND); await p.sees("placed for Testing Person");
};
/** Up to the open question; gives the middle of its Send button, with the focus on it. */
const asked = async (p, size) => {
  await p.say(SHOE); await p.tap(`.nx-sz[data-size="${size}"]`); await p.tap("[data-testid=add-to-cart]"); await p.tap("[data-testid=cart-bar]"); await customer(p, "[data-testid=customer-name]", "[data-testid=customer-phone]");
  await p.tap("[data-testid=place-order]"); await p.sees(SEND);
  const at = await p.evaluate((t) => { const b = [...document.querySelectorAll("#nx-alerts button")].find((x) => x.textContent.trim() === t && !x.closest("[inert]")); if (!b) return null; b.focus(); const r = b.getBoundingClientRect(); return document.activeElement === b ? [r.left + r.width / 2, r.top + r.height / 2] : null; }, SEND);
  if (!at) throw new Error(`the button "${SEND}" is not in the question, or can not have the focus`); return at;
};
const enters = async (p, size = "8") => { await asked(p, size); await p.keyboard.press("Enter"); await p.keyboard.press("Enter"); await p.sees("placed for Testing Person"); };
const taps = async (p) => { const at = await asked(p, "8"); await p.mouse.click(...at); await p.mouse.click(...at); await p.sees("placed for Testing Person"); };

// The queue: Out of Stock is confirmed for order 090 while the Sent button of order 001 lies exactly under the finger (its card is moved there, as a
// scrolled queue could have it). The second tap comes after `gap` ms. S145-REDESIGN, lead-hold: src/next/doubletap.js.
const hub = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub1", "tabState:warehouse": "queue" }, wait: 3000, single: "this job taps twice by itself" };
const card = (no) => `[data-order-card^="${no}"]`;
const outOld = async (p) => { await p.say("Out of Stock…", { in: card("090") }); await p.say("✓ Confirm Out of Stock", { in: card("090") }); };
const outTwice = async (p, gap) => {
  await p.tap(`${card("090")} [data-act=out]`); await p.wait(500);
  const at = await p.evaluate(() => { const b = [...document.querySelectorAll("#nx-alerts button")].find((x) => x.textContent.trim() === "Out of Stock"); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  if (!at) throw new Error("the question has no button Out of Stock");
  const under = () => p.evaluate((sel, x, y) => {
    const c = document.querySelector(sel), b = c?.querySelector("[data-act=sent]"); if (!b || b.disabled) return false;
    c.style.transform = ""; const r = b.getBoundingClientRect(); c.style.position = "relative"; c.style.zIndex = "9"; c.style.transform = `translate(${x - r.left - r.width / 2}px, ${y - r.top - r.height / 2}px)`; return true;
  }, card("001"), ...at);
  if (!(await under())) throw new Error("order 001 has no Sent button to put under the finger");
  await p.mouse.click(...at); const t = Date.now(); await p.wait(gap - 50); await under(); await p.wait(Math.max(0, gap - (Date.now() - t))); await p.mouse.click(...at); await p.settle();
};

export const jobs = [
  { ...shop, name: "order: Enter twice on where it ships, one order", old, new: (p) => enters(p) },
  { ...shop, name: "order: two quick taps on where it ships, one order", old, new: taps },
  { ...hub, name: "hub: a double tap on Out of Stock leaves the order under it alone", old: outOld, new: (p) => outTwice(p, 200) },
  { ...hub, name: "self-check: the second tap lands on the other order when it comes later", expect: "different", old: outOld, new: (p) => outTwice(p, 900) },
  { ...shop, name: "self-check: another size after Enter twice is caught", expect: "different", old, new: (p) => enters(p, "9") },
];
