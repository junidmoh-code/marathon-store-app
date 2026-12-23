// P11-locator, the jobs its own file lacks: Stock Locator opened with Enter, by an exact code and from Recent; the next
// page of Total Stock. The locator writes only to this device (marathon.stockLocator.recent), Total Stock writes nothing.
const A = { id: "p1700000041906", name: "Velo Airstride 90 Sail Orange", code: "00020002" };   // seed.js
const B = { id: "p1700000043728", name: "Northpeak Court Classic White" };
const FIELD = 'input[placeholder="Name, brand or code"]';   // the same words in both apps
const locator = { as: "super", size: "iphone", role: "stock_locator", quiet: true };
const recent = { "marathon.stockLocator.recent": JSON.stringify([A.id, B.id]) };
const both = (f) => ({ old: f, new: f });

// A real wheel over the list until nothing more is to come ("25 of 48" stands at the end of the list while there is more).
const toTheEnd = async (p) => {
  const more = () => p.evaluate(() => /\b\d+ of \d+\b/.test(document.body.innerText));
  await p.settle();
  if (!(await more())) throw new Error("no next page to ask for: the list is not longer than one page");
  await p.mouse.move(195, 560);
  for (let i = 0; i < 12 && (await more()); i++) { await p.mouse.wheel({ deltaY: 2500 }); await p.wait(500); await p.settle(); }
  if (await more()) throw new Error("the end of the list was not reached");
};

export const jobs = [
  // C341
  { ...locator, name: "locator: Enter opens the first result",
    ...both(async (p) => { await p.type(FIELD, "Velo Airstride"); await p.keyboard.press("Enter"); await p.settle(); await p.sees("in stock"); }) },
  { ...locator, name: "locator: an exact code shows its product, clear, then find by name",
    old: async (p) => { await p.type(FIELD, A.code); await p.sees("in stock"); await p.say("Clear"); await p.type(FIELD, "Court Classic White"); await p.say(B.name); await p.sees("in stock"); },
    new: async (p) => { await p.type(FIELD, A.code); await p.sees("in stock"); await p.say("Clear search"); await p.type(FIELD, "Court Classic White"); await p.say(B.name); await p.sees("in stock"); } },
  { ...locator, name: "locator: open a product from Recent", store: recent,
    ...both(async (p) => { await p.sees("Recent"); await p.say(B.name); await p.sees("in stock"); }) },
  { ...locator, name: "locator: open a product, back, open another",
    old: async (p) => { await p.type(FIELD, "Velo Airstride"); await p.say(A.name); await p.sees("in stock"); await p.say("Back"); await p.say("Velo Airstride 90 Midnight Navy"); await p.sees("in stock"); },
    new: async (p) => { await p.type(FIELD, "Velo Airstride"); await p.say(A.name); await p.sees("in stock"); await p.tap(".nx-back"); await p.say("Velo Airstride 90 Midnight Navy"); await p.sees("in stock"); } },
  // C131
  { as: "super", size: "iphone", role: "total_stock", quiet: true, name: "totals: scroll to the end, every next page", ...both(toTheEnd) },
  // Planted: the new app opens the other product of Recent.
  { ...locator, name: "self-check: another product is opened from Recent", expect: "different", store: recent,
    old: async (p) => { await p.sees("Recent"); await p.say(B.name); await p.sees("in stock"); },
    new: async (p) => { await p.sees("Recent"); await p.say(A.name); await p.sees("in stock"); } },
];
