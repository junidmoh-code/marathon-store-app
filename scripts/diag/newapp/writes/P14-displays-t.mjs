// P14-displays, the jobs its own file lacks: the Concrete wall, a shoe with a record at both shops, Cancel, History, a hub
// account, and on Display Labels the quantities, Clear, the filters and the printer choice.
const MISSING = "Ridge Boot Tan", ONREC = "Airstride 90 Sail Orange", TWICE = "Dune Low Sand Olive";   // seed.js: TWICE has a record at Marathon PE and at Trophy
const A = "Velo Airstride 90 Sail Orange", B = "Velo Airstride 90 Midnight Navy", BOOT = "Kairo Ridge Boot Tan";
const wall = { as: "super", size: "iphone", role: "display_registration" };
const openWall = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.displays']"); };
const typeNew = async (p, words) => { await p.type("[data-testid=wall-search]", words); await p.wait(400); };
const findNew = async (p, words) => { await openWall(p); await typeNew(p, words); };
const findOld = async (p, words) => { await p.type('input[placeholder="Search a shoe or barcode…"]', words); await p.wait(400); };
const concreteOld = async (p) => { await p.tap("button[aria-expanded]"); await p.say("Concrete", { in: "[role=listbox]" }); };
const concreteNew = async (p) => { await openWall(p); await p.tap("[data-act=division]"); await p.say("Concrete", { in: ".nx-as" }); };

const labelsOld = (p) => p.say("Labels");
const labelsNew = async (p) => { await openWall(p); await p.tap("[data-act=labels]"); };
const lookOld = (p, words) => p.type('input[placeholder="Search a product by name…"]', words);
const lookNew = (p, words) => p.type("[data-testid=labels-search]", words);
const addNew = (p, name) => p.say(`Add ${name} to the print queue`);
// The system print route: what is printed is compared word for word, so a wrong quantity shows. (Bluetooth stops at the printer list.)
const usbOld = (p) => p.say("USB label printer (Xprinter)"), usbNew = (p) => p.tap("[data-act=printer-xprinter]");

export const jobs = [
  // C029, C031
  { ...wall, name: "displays: the Concrete wall, register a size",
    old: async (p) => { await concreteOld(p); await findOld(p, MISSING); await p.say("On the wall"); await p.say("9"); await p.say("Register — size 9"); await p.sees("No stock moved"); },
    new: async (p) => { await concreteNew(p); await typeNew(p, MISSING); await p.tap("[data-wall-row] [data-act=on-wall]"); await p.tap('.nx-sz[data-size="9"]'); await p.tap("[data-act=confirm]"); await p.sees("No stock moved"); } },
  { ...wall, name: "displays: the Concrete wall, raise a display request",
    old: async (p) => { await concreteOld(p); await findOld(p, MISSING); await p.say("Not on the wall"); await p.sees("display requested"); },
    new: async (p) => { await concreteNew(p); await typeNew(p, MISSING); await p.tap("[data-wall-row] [data-act=not-on-wall]"); await p.sees("display requested"); } },
  { ...wall, name: "displays: a hub account raises a display request", as: "warehouse",
    old: async (p) => { await findOld(p, MISSING); await p.say("Not on the wall"); await p.sees("display requested"); },
    new: async (p) => { await findNew(p, MISSING); await p.tap("[data-wall-row] [data-act=not-on-wall]"); await p.sees("display requested"); } },
  { ...wall, name: "displays: a record at both shops, close the first",
    old: async (p) => { await findOld(p, TWICE); await p.say("Not there — size"); await p.sees("No stock moved"); },
    new: async (p) => { await findNew(p, TWICE); await p.tap("[data-wall-record] [data-act=close-row]"); await p.sees("No stock moved"); } },
  { ...wall, name: "displays: cancel the size, open it again and register",
    old: async (p) => { await findOld(p, MISSING); await p.say("On the wall"); await p.say("8"); await p.say("Cancel"); await p.say("On the wall"); await p.say("10"); await p.say("Register — size 10"); await p.sees("No stock moved"); },
    new: async (p) => { await findNew(p, MISSING); await p.tap("[data-wall-row] [data-act=on-wall]"); await p.tap('.nx-sz[data-size="8"]'); await p.tap(".nx-x"); await p.tap("[data-wall-row] [data-act=on-wall]"); await p.tap('.nx-sz[data-size="10"]'); await p.tap("[data-act=confirm]"); await p.sees("No stock moved"); } },
  { ...wall, name: "displays: read the history, then close the record",
    old: async (p) => { await findOld(p, ONREC); await p.say("History"); await p.sees("Hide history"); await p.say("Not on the wall any more"); await p.sees("No stock moved"); },
    new: async (p) => { await findNew(p, ONREC); await p.tap("[data-wall-record] [data-act=history]"); await p.sees("Hide history"); await p.tap("[data-wall-record] [data-act=close-row]"); await p.sees("No stock moved"); } },

  // C263, C030
  { ...wall, name: "display labels: two products, one more and one less, printed on the USB printer", wait: 3000,
    old: async (p) => { await labelsOld(p); await lookOld(p, "Airstride 90"); await p.say(A); await p.say(B); await p.tap("[aria-label=Increase]"); await p.tap("[aria-label=Increase]"); await p.tap("[aria-label=Increase]", 1); await p.tap("[aria-label=Decrease]"); await usbOld(p); await p.say("Print 4 labels"); },
    new: async (p) => { await labelsNew(p); await lookNew(p, "Airstride 90"); await addNew(p, A); await addNew(p, B); await p.tap('[data-queue] [aria-label^="More "]'); await p.tap('[data-queue] [aria-label^="More "]'); await p.tap('[data-queue] [aria-label^="More "]', 1); await p.tap('[data-queue] [aria-label^="Less "]'); await usbNew(p); await p.sees("Print 4 Labels"); await p.tap("[data-act=print-batch]"); } },
  { ...wall, name: "display labels: clear the queue, then print another product", wait: 3000,
    old: async (p) => { await labelsOld(p); await lookOld(p, "Airstride 90"); await p.say(A); await p.say("Clear"); await p.say(B); await usbOld(p); await p.say("Print 1 label"); },
    new: async (p) => { await labelsNew(p); await lookNew(p, "Airstride 90"); await addNew(p, A); await p.tap("[data-act=clear]"); await addNew(p, B); await usbNew(p); await p.tap("[data-act=print-batch]"); } },
  { ...wall, name: "display labels: choose Trophy and Footwear, then print", wait: 3000,
    old: async (p) => { await labelsOld(p); await p.say("Trophy"); await p.say("Footwear"); await p.say(BOOT); await usbOld(p); await p.say("Print 1 label"); },
    new: async (p) => { await labelsNew(p); await p.tap("[data-act=store]"); await p.say("Trophy", { in: ".nx-menu" }); await p.tap("[data-act=category]"); await p.say("Footwear", { in: ".nx-menu" }); await addNew(p, BOOT); await usbNew(p); await p.tap("[data-act=print-batch]"); } },

  // Planted: the new app closes the record of the other shop.
  { ...wall, name: "self-check: the other shop's record is closed", expect: "different",
    old: async (p) => { await findOld(p, TWICE); await p.say("Not there — size"); await p.sees("No stock moved"); },
    new: async (p) => { await findNew(p, TWICE); await p.tap("[data-wall-record] [data-act=close-row]", 1); await p.sees("No stock moved"); } },
];
