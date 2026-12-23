// The question "Send to <shop>" before an order, answered twice in a row: Enter twice, or two quick taps. One order, never two.
// Today's app is answered once; the new app twice, faster than the question can close. (S145-REDESIGN, lead-once: a closing alert takes no second Enter.)
const SHOE = "Velo Airstride 90 Sail Orange", SEND = "Send to Marathon PE";
const shop = { as: "super", role: "assistant", size: "iphone", wait: 3000 };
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

export const jobs = [
  { ...shop, name: "order: Enter twice on where it ships, one order", old, new: (p) => enters(p) },
  { ...shop, name: "order: two quick taps on where it ships, one order", old, new: taps },
  { ...shop, name: "self-check: another size after Enter twice is caught", expect: "different", old, new: (p) => enters(p, "9") },
];
