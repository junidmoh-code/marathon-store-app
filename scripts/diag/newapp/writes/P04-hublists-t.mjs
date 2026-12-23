// P04-hublists, more jobs (S145T-TEST): one shop's refills, Refresh, more than counted, a reject taken back, history
// further down, the size question changed or cancelled, and the display refill whose stock has arrived again (107).
const at = (hub, tab) => ({ as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: hub, "tabState:warehouse": tab } });
const cr = at("hub2", "clothing"), disp = at("hub1", "refills"), CARD = "[data-order-card]";
const O = {
  open: (p, n = 0) => p.tap(`${CARD} [role=button][aria-expanded]`, n), send: (p) => p.say("Send", { in: CARD }), refresh: (p) => p.say("Refresh"), shop: (p, s) => p.say(s),
  plus: (p) => p.say("+", { in: CARD }), reject: (p) => p.say("✕", { in: CARD }), undo: (p, n) => p.say("Undo", { n }),
};
const N = {
  open: (p, n = 0) => p.tap("[data-act=open-refill]", n), send: (p) => p.tap("[data-act=cr-send]"), refresh: (p) => p.tap("[data-act=refresh]"), shop: (p, s) => p.say(s, { in: ".nx-seg" }),
  plus: (p) => p.tap('[aria-label^="More size"]'), reject: (p) => p.tap("[data-act=cr-reject]"), undo: (p, n) => p.tap("[data-act=cr-undo]", n),
};
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
// One of the made-up requests is made Trophy's, the same in both apps (records no write).
const oneForTrophy = async (p) => { await p.evaluate(() => window.__qa.set("orders/R1-2/destShop", "trophy")); await p.settle(); };

/** Old cards have no marks to find them by: taps the button with this text on the card that says `words`. */
const onCard = async (p, text, words) => {
  const n = await p.evaluate((text, words) => {
    const same = (e) => [...e.querySelectorAll("button")].filter((b) => b.getClientRects().length && b.textContent.trim() === text), all = same(document);
    return all.findIndex((b) => { let x = b; while (x.parentElement && same(x.parentElement).length === 1) x = x.parentElement; return x.textContent.includes(words); });
  }, text, words);
  if (n < 0) throw new Error(`no "${text}" on a card with ${words}`);
  await p.say(text, { n });
};
const OLD_SIZE = 'button[style*="min-width: 56px"]', ARRIVED = "Stock has arrived";

export const jobs = [
  { ...cr, name: "clothing refill: one shop only, then send", ...both(async (p, A) => { await oneForTrophy(p); await A.refresh(p); await A.shop(p, "Trophy"); await A.open(p); await A.send(p); }) },
  { ...cr, name: "clothing refill: send, refresh, send the next one", ...both(async (p, A) => { await A.open(p); await A.send(p); await A.refresh(p); await A.open(p); await A.send(p); }) },
  // The third request asks 3 and the hub has counted 1: it starts at 1 and may be raised to 3.
  { ...cr, name: "clothing refill: more than the hub has counted", ...both(async (p, A) => { await A.open(p, 2); await A.plus(p); await A.plus(p); await A.send(p); }) },
  { ...cr, name: "clothing refill: a size rejected, taken back, then sent", ...both(async (p, A) => { await A.open(p); await A.reject(p); await A.reject(p); await A.send(p); }) },
  { ...cr, name: "clothing refill: undo the fourth one in history", ...both(async (p, A) => { await p.say("History"); await A.undo(p, 3); }) },

  { ...disp, name: "display refill: another size after all, then confirmed",
    old: async (p) => { await p.say("Refilled"); await p.tap(OLD_SIZE); await p.tap(OLD_SIZE, 1); await p.say("is on the display"); },
    new: async (p) => { await p.tap("[data-act=refilled]"); await p.tap(".nx-sz"); await p.tap(".nx-sz", 1); await p.tap("[data-act=display-size-send]"); } },
  { ...disp, name: "display refill: the size question is cancelled", quiet: true,
    old: async (p) => { await p.say("Refilled"); await p.tap(OLD_SIZE); await p.say("Cancel"); }, new: async (p) => { await p.tap("[data-act=refilled]"); await p.tap(".nx-sz"); await p.say("Cancel", { in: ".nx-sheet" }); } },
  // 107 was marked Stock Depleted, and the hub has pairs again: it is back among the ones that are due.
  { ...disp, name: "display refill: stock has arrived again, refilled with a size",
    old: async (p) => { await p.sees(ARRIVED); await onCard(p, "Refilled", "#107"); await p.tap(OLD_SIZE); await p.say("is on the display"); },
    new: async (p) => { await p.sees(ARRIVED); await p.tap('[data-refill="107"] [data-act=refilled]'); await p.tap(".nx-sz"); await p.tap("[data-act=display-size-send]"); } },
  { ...disp, name: "display refill: stock has arrived again, still depleted, then undone",
    old: async (p) => { await p.sees(ARRIVED); await onCard(p, "Stock Depleted", "#107"); await p.say("Show Completed"); await onCard(p, "Undo", "#107"); },
    new: async (p) => { await p.sees(ARRIVED); await p.tap('[data-refill="107"] [data-act=depleted]'); await p.tap("[data-act=show-completed]"); await p.tap('[data-done="107"] [data-act=display-undo]'); } },

  { ...cr, name: "self-check: one unit more is sent", expect: "different",
    old: async (p) => { await O.open(p, 2); await O.plus(p); await O.send(p); }, new: async (p) => { await N.open(p, 2); await N.plus(p); await N.plus(p); await N.send(p); } },
];
