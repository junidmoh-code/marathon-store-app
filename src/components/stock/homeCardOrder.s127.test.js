// [S127-DUPLICATES] Home card order (Junid, 19 Dec 2026): Display Registration first, then Hub Count, then Shipment
// Release. On the sky home these are ordinary cards in the Admin hub (Junid, 12 Nov 2026), so the pin is on their order
// there and on the one notification row in Settings. Source-text pin on src/App.jsx.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const src = appSource();
const start = src.indexOf("function RoleSelector(");
const home = src.slice(start, src.indexOf("\nfunction ", start + 1));
const at = (key) => home.indexOf(`{ key:"${key}"`);

describe("S127 home card order", () => {
  it("Display Registration, then Hub Count, then Shipment Release, each once", () => {
    for (const k of ["display_registration", "hub_sneaker_count", "stock_hold"]) {
      expect(at(k)).toBeGreaterThan(-1);
      expect(home.split(`{ key:"${k}"`).length - 1).toBe(1);
    }
    expect(at("display_registration")).toBeLessThan(at("hub_sneaker_count"));
    expect(at("hub_sneaker_count")).toBeLessThan(at("stock_hold"));
  });
  it("each keeps its own gate", () => {
    expect(home).toMatch(/hubCountVisible && \{ key:"hub_sneaker_count"/);
    expect(home).toMatch(/stockHoldAllowed && \{ key:"stock_hold"/);
    expect(home).toMatch(/\(canAccessStock \|\| isSuperAdmin\) && \{ key:"display_registration"/);
  });
  it("the notification row is drawn once, in Settings", () => {
    expect(home.split("<NotificationSettingsRow push={push} mute={mute} />").length - 1).toBe(1);
  });
});
