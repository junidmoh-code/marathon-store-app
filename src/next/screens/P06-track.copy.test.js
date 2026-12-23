// P06-track: the pieces Track an Order takes from CustomerView's DRAWING part (App.jsx), which the lifter cannot
// move (they sit inside the JSX and the desktop branch). Each must stay word for word today's text, and give
// today's answers. If App.jsx changes one of them, this fails and the screen is brought in line by hand.
import { describe, expect, it } from "vitest";
import { appSource, _raw } from "../../engine/appSource";

const app = appSource();
const mine = _raw.read(new URL("./P06-track.jsx", import.meta.url), "utf8");
const PIECES = {
  "phone input": 'e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^([A-Z]{0,3})(.*)$/, (_m, p, rest) => p + rest.replace(/[^0-9]/g, ""))',
  "keypad rule": 'heldOrders.some(o => /^[A-QS-Z]/.test(String(o?.id ?? ""))) ? "text" : "numeric"',
  "desktop list": [
    "    const q = orderId.trim().toLowerCase();",
    "    // A number lists only customer orders with that number (this shop first,",
    "    // open first, newest first) — a substring of the key used to pull in every",
    '    // refill line "R007-…" from other days. Anything else searches by name.',
    "    const railList = (q",
    '      ? (parseTypedOrderNumber(q) ? rankOrdersForNumber(heldOrders, q, { shop, nowMs: serverNowMs() }) : heldOrders.filter(o => String(o.id).toLowerCase() === q || (o.customerName || "").toLowerCase().includes(q)))',
    "      : heldOrders).slice(0, 60);",
  ].join("\n"),
  "order pane": [
    "    const statusAt = found ? ({ [STATUS.INCOMING]: found.createdAt, [STATUS.READY]: found.readyAt, [STATUS.OUT_OF_STOCK]: found.outOfStockAt, [STATUS.COMING_TOMORROW]: found.comingTomorrowAt, [STATUS.COLLECTED]: found.collectedAt }[found.status] || found.updatedAt) : null;",
    "    const subbed = found && found.sentSize && found.sentSize !== found.size ? found.sentSize : null;",
    "    const tags = [];",
    '    if (found?.isLayby) tags.push("Layby");',
    '    if (found?.requestDisplayPartner) tags.push("Display Partner");',
    '    else if (found?.requestDisplay) tags.push("Display");',
  ].join("\n"),
};

describe("P06-track: what Track an Order copies from CustomerView's drawing", () => {
  it("is word for word in today's CustomerView and in the new screen", () => {
    const old = app.slice(app.indexOf("function CustomerView("), app.indexOf("// ─── TV DISPLAY VIEW"));
    expect(old.length).toBeGreaterThan(1000);
    for (const [name, text] of Object.entries(PIECES)) {
      expect(old.includes(text), `${name}: not in CustomerView`).toBe(true);
      expect(mine.includes(text), `${name}: not in P06-track.jsx`).toBe(true);
    }
  });
  it("gives today's answers", () => {
    // the two one-line pieces, run as their own text
    const input = new Function("e", `return ${PIECES["phone input"]};`);
    const keys = new Function("heldOrders", `return ${PIECES["keypad rule"]};`);
    const typed = (value) => input({ target: { value } });
    expect(["#007", "p7x", "ab12", "12a3", "R001"].map(typed)).toEqual(["007", "P7", "AB12", "123", "R001"]);
    expect(keys([{ id: "001" }, { id: "R1-2" }])).toBe("numeric");
    expect(keys([{ id: "001" }, { id: "P003" }])).toBe("text");
  });
});
