// newapp/lead-frame: the question before switching shop (C257), and going back to one's own shop (C258).
// Each switch is a line in the shop-switch log, sent through the server call logStoreSwitch, and a value kept on this device.
// The Bluetooth note (btSend) cannot be run here: the made-up browser has no Bluetooth and no paired till.
const shop = { as: "assistant", role: "assistant", size: "iphone" }, wide = { ...shop, size: "desktop" };
const ask = { old: (p, to = "Trophy") => p.say(to), new: async (p, to = "Trophy") => { await p.tap("button.nx-context"); await p.say(to); } };
const O = { ask: ask.old, yes: (p) => p.tap("[data-testid=store-switch-confirm]"), no: (p) => p.tap("[data-testid=store-switch-cancel]"), home: (p) => p.tap("[data-testid=store-back-home]") };
const N = { ask: ask.new, yes: (p) => p.tap("[data-act=switch-yes]"), no: (p) => p.tap("[data-act=switch-no]"), home: (p) => p.tap("[data-act=back-home]") };
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
// The list of writes starts empty again with the page: what is compared then is the going home, not the switch before it.
const again = async (p) => { await p.reload({ waitUntil: "load" }); await p.settle(700, 15000); };
/** Two taps at one place with nothing between them, as a hurried hand does. The second falls on whatever is there by then. */
const twice = async (p, sel) => {
  const at = await p.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length && !x.closest("[inert]")); if (!e || e.disabled) return null; const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return e.contains(document.elementFromPoint(x, y)) ? [x, y] : null; }, sel);
  if (!at) throw new Error(`double tap ${sel}: not there, switched off or covered`);
  await p.mouse.click(...at); await p.mouse.click(...at); await p.settle();
};
export const jobs = [
  { ...shop, name: "switchStore: yes", ...both(async (p, A) => { await A.ask(p); await A.yes(p); await p.sees("Working in TROPHY"); }) },
  { ...shop, name: "switchStore: cancel writes nothing", quiet: true, ...both(async (p, A) => { await A.ask(p); await A.no(p); }) },
  { ...shop, name: "switchStore: Escape writes nothing", quiet: true, ...both(async (p, A) => { await A.ask(p); await p.sees("Yes, switch to TROPHY"); await p.keyboard.press("Escape"); await p.settle(); }) },
  { ...shop, name: "switchStore: cancel, ask again, yes", ...both(async (p, A) => { await A.ask(p); await A.no(p); await A.ask(p); await A.yes(p); await p.sees("Working in TROPHY"); }) },
  { ...shop, name: "switchStore: from one other shop to a third", ...both(async (p, A) => { await A.ask(p); await A.yes(p); await A.ask(p, "Pine"); await A.yes(p); await p.sees("Working in PINE"); }) },
  { ...shop, name: "backHome: from the strip at the top", ...both(async (p, A) => { await A.ask(p); await A.yes(p); await p.sees("Working in TROPHY"); await A.home(p); }) },
  { ...shop, name: "backHome: still away after the app starts again, then home", ...both(async (p, A) => { await A.ask(p); await A.yes(p); await again(p); await p.sees("Working in TROPHY"); await A.home(p); }) },
  { ...shop, name: "switchStore: a double tap on Yes switches once",
    old: async (p) => { await O.ask(p); await p.sees("Yes, switch to TROPHY"); await twice(p, "[data-testid=store-switch-confirm]"); await p.sees("Working in TROPHY"); },
    new: async (p) => { await N.ask(p); await p.sees("Yes, switch to TROPHY"); await twice(p, "[data-act=switch-yes]"); await p.sees("Working in TROPHY"); } },
  { ...shop, name: "backHome: a double tap on Back goes home once",
    old: async (p) => { await O.ask(p); await O.yes(p); await p.sees("Working in TROPHY"); await twice(p, "[data-testid=store-back-home]"); },
    new: async (p) => { await N.ask(p); await N.yes(p); await p.sees("Working in TROPHY"); await twice(p, "[data-act=back-home]"); } },
  { ...wide, name: "computer: switch, then back home",
    old: async (p) => { await p.say("Trophy"); await O.yes(p); await p.sees("Working in TROPHY"); await O.home(p); },
    new: async (p) => { await p.say("Trophy"); await N.yes(p); await p.sees("Working in TROPHY"); await N.home(p); } },
  // One planted fault per key: the test must see it, for this reason and no other.
  { ...shop, name: "self-check switchStore: another shop than today's is caught", expect: "different",
    old: async (p) => { await O.ask(p); await O.yes(p); await p.sees("Working in TROPHY"); },
    new: async (p) => { await N.ask(p, "Pine"); await N.yes(p); await p.sees("Working in PINE"); } },
  { ...shop, name: "self-check backHome: staying away is caught", expect: "different",
    old: async (p) => { await O.ask(p); await O.yes(p); await p.sees("Working in TROPHY"); await O.home(p); },
    new: async (p) => { await N.ask(p); await N.yes(p); await p.sees("Working in TROPHY"); } },
];
