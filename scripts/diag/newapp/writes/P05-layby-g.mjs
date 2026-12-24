// P05-layby, the parts no other job did (S145T-TEST 3e): "+ more" on a size in the Hub 3 send sheet, the sheet closed by ×,
// a note dismissed after a send (C081/C082), and the parcel scanner opened and closed (C237).
const at = (hub, tab) => ({ as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: hub, "tabState:warehouse": tab } });
const layby = at("hub1", "layby"), hub3 = at("hub3", "marathon");
// The made-up asks of Hub 3 carry `from` but not the `dest` the list groups by: each gets its own, the same in both apps (as P05-layby-t).
const asks = async (p) => { await p.evaluate((at) => { const m = window.__qa.get(at) || {}; window.__qa.set(at, Object.fromEntries(Object.entries(m).map(([k, x]) => [k, { ...x, dest: x.from }]))); }, "refill_engine/hub3Pull/open"); await p.wait(600); };
const O = {
  hub2: (p) => p.tap("[data-testid=hub3-sub-hub2]"), pull: (p) => p.tap('[data-testid=hub3-pull] [role=tabpanel] > div[style*="cursor: pointer"]'),
  fewer: (p) => p.tap("button[aria-label=fewer]"), more: (p) => p.tap("button[aria-label=more]"), send: (p) => p.say("Send "),
  shut: (p) => p.say("×", { in: "[data-testid=hub3-pull]" }),
  // The old note is a plain div that goes on a tap (Hub3PullTab.jsx notes.map).
  dismiss: (p, text) => p.say(text, { in: "[data-testid=hub3-pull]" }),
};
const N = {
  hub2: (p) => p.say("Hub 2", { in: ".nx-seg" }), pull: (p) => p.tap("[data-act=open-card]"),
  fewer: (p) => p.tap('.nx-sheet [aria-label^="Less size"]'), more: (p) => p.tap('.nx-sheet [aria-label^="More size"]'), send: (p) => p.tap("[data-act=send]"),
  shut: (p) => p.tap(".nx-sheet .nx-x"),
  dismiss: (p, text) => p.tap(`[aria-label^="Dismiss: ${text}"]`),
};
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
/** The sheet is gone: no size line is left on the screen (old: the fixed backdrop; new: an open .nx-sheet with a size line). */
const closed = async (p) => { const left = await p.evaluate(() => document.querySelectorAll('button[aria-label=fewer], .nx-sheet [aria-label^="Less size"]').length && [...document.querySelectorAll('button[aria-label=fewer], .nx-sheet [aria-label^="Less size"]')].some((b) => b.getClientRects().length)); if (left) throw new Error("the send sheet is still open"); };
/** No note that starts with these words is on the screen any more. */
const noNote = async (p, text) => { await p.wait(400); if (await p.evaluate((t) => document.body.innerText.includes(t), text)) throw new Error(`the note "${text}…" is still there`); };

// A camera that shows a plain white picture: the reader runs and reads nothing (as P01-shop-t camera, without a code).
const blank = (p) => p.evaluate(() => {
  const c = document.createElement("canvas"); c.width = 640; c.height = 480; const g = c.getContext("2d"); let t = 0;
  const draw = () => { g.fillStyle = "#fff"; g.fillRect(0, 0, 640, 480); g.fillStyle = t++ % 2 ? "#ddd" : "#eee"; g.fillRect(0, 0, 8, 8); };
  Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async () => { draw(); const s = c.captureStream(15); setInterval(draw, 80); return s; } });
});

// The reader's own title (QrScanner.jsx, the same piece in both apps): there while it is open, gone once it is closed.
const READER = "Scan layby parcel", OLD_READER = 'div[style*="z-index: 1000"]';   // the old reader lies over the page in a fixed layer of its own
const gone = async (p) => { await p.wait(600); if (await p.evaluate((t) => document.body.innerText.replace(/\s+/g, " ").toLowerCase().includes(t.toLowerCase()), READER)) throw new Error("the scanner is still open"); };

export const jobs = [
  // Hub 2's oldest ask is for 2 pairs and Hub 3 has 2: one fewer, one more again, and both are sent.
  { ...hub3, name: "marathon: fewer, then more again, then send", ...both(async (p, A) => { await asks(p); await A.hub2(p); await A.pull(p); await A.fewer(p); await A.more(p); await A.send(p); }) },
  { ...hub3, name: "marathon: open an ask and close it with × sends nothing", quiet: true,
    ...both(async (p, A) => { await asks(p); await A.hub2(p); await A.pull(p); await A.shut(p); await closed(p); }) },
  { ...hub3, name: "marathon: send, then dismiss its note", ...both(async (p, A) => { await asks(p); await A.pull(p); await A.send(p); await p.sees("Sending "); await A.dismiss(p, "Sending "); await noNote(p, "Sending "); }) },

  // The scanner opened on a camera that reads nothing, then Close: back on Receiving, nothing received.
  { ...layby, name: "layby: the scanner opened and closed receives nothing", quiet: true,
    old: async (p) => { await blank(p); await p.say("Scan layby"); await p.wait(1500); await p.sees(READER); await p.say("Close", { in: OLD_READER }); await gone(p); },
    new: async (p) => { await blank(p); await p.tap("[data-act=scan]"); await p.wait(1500); await p.sees(READER); await p.say("Close", { in: "[data-testid=layby-scanner]" }); await gone(p); } },

  { ...hub3, name: "self-check: more not pressed again is caught", expect: "different",
    old: async (p) => { await asks(p); await O.hub2(p); await O.pull(p); await O.fewer(p); await O.more(p); await O.send(p); },
    new: async (p) => { await asks(p); await N.hub2(p); await N.pull(p); await N.fewer(p); await N.send(p); } },
];
