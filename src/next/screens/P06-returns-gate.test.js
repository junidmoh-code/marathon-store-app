// P06-track: Returns opens only the way it opens today: a device whose saved role is "returns", for a person with the
// returns permission (ROLE_TO_PERMISSION.returns) who has not had it hidden. Made-up people only.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ROLE_TO_PERMISSION, ROLES } from "../../engine/core";
import { returnsOpen, withReturns, RETURNS_KEY } from "./P06-returns-gate";

const person = (perms, extra = {}) => ({ hasPermission: (p) => perms.includes(p), permRecord: {}, isSuperAdmin: false, ...extra });
const withPerm = person([ROLE_TO_PERMISSION[ROLES.RETURNS]]);
const without = person(["warehouse", "store_assistant"]);
const others = (k) => k === "orders.track";   // the rest of canOpen, as access.js answers it
const opens = (saved, app) => withReturns(others, returnsOpen(saved, app))(RETURNS_KEY);

describe("the way into Returns", () => {
  it("saved role returns and the permission: opens", () => {
    expect(ROLE_TO_PERMISSION[ROLES.RETURNS]).toBe("place_orders");
    expect(opens("returns", withPerm)).toBe(true);
  });
  it("saved role returns without the permission: not offered", () => {
    expect(opens("returns", without)).toBe(false);
    expect(opens("returns", person([]))).toBe(false);
  });
  it("any other saved role, or none: not offered", () => {
    for (const saved of [null, undefined, "", "assistant", "warehouse", "customer", "Returns", " returns"]) expect(opens(saved, withPerm)).toBe(false);
  });
  it("hidden for this person, as root.jsx drops the saved role: not offered (the owner is never hidden)", () => {
    const hidden = { permRecord: { hiddenCards: ["returns"] } };
    expect(opens("returns", person(["place_orders"], hidden))).toBe(false);
    expect(opens("returns", person(["place_orders"], { ...hidden, isSuperAdmin: true }))).toBe(true);
  });
  it("every other screen answers exactly as before", () => {
    for (const open of [true, false]) { const may = withReturns(others, open); expect(may("orders.track")).toBe(true); expect(may("orders.queue")).toBe(false); }
  });
  it("the frame asks it where it opens and where it prunes, and nowhere gives Returns a card", () => {
    const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
    expect(app).toContain('withReturns(access.canOpen, returns && has("orders"))(saved)');
    expect(app).toContain("nav.prune(withReturns(access.canOpen, returns))");
    expect(readFileSync(new URL("../access.js", import.meta.url), "utf8")).not.toMatch(/\breturns:/);
  });
});
