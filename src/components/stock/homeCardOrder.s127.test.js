// [S127-DUPLICATES] Home card order (Junid, 19 Dec 2026): Display Registration
// first, then the groups, then Hub Count and Shipment Release, then the
// notification row. Source-text pin on src/App.jsx, both branches.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const src = readFileSync(resolve(__dirname, "../../App.jsx"), "utf8");

// Locate the two render sites by their NotificationSettingsRow usages.
const nots = [...src.matchAll(/<NotificationSettingsRow push=\{push\} mute=\{mute\} \/>/g)].map(m => m.index);
const desktopEnd = nots[nots.length - 2];
const mobileEnd = nots[nots.length - 1];

function branch(startMarker, end) {
  const start = src.lastIndexOf(startMarker, end);
  expect(start).toBeGreaterThan(-1);
  return src.slice(start, end);
}

describe("S127 home card order", () => {
  const cases = [
    ["desktop", () => branch("{displayRegCard && <div", desktopEnd), "{!anyCards ? (", "{hubCountCard && <div", "{stockHoldCard && <div"],
    ["mobile", () => branch("{displayRegCard}", mobileEnd), "{anyCards ? groups", "{hubCountCard}", "{stockHoldCard}"],
  ];
  for (const [name, get, groups, hub, hold] of cases) {
    it(`${name}: displayReg, then groups, then hubCount, stockHold, before NotificationSettingsRow`, () => {
      const b = get();
      const iReg = b.indexOf("displayRegCard");
      const iGroups = b.indexOf(groups);
      const iHub = b.indexOf(hub);
      const iHold = b.indexOf(hold);
      for (const i of [iReg, iGroups, iHub, iHold]) expect(i).toBeGreaterThan(-1);
      expect(iReg).toBeLessThan(iGroups);
      expect(iGroups).toBeLessThan(iHub);
      expect(iHub).toBeLessThan(iHold);
      // each card appears once in the branch (no duplicate render)
      expect(b.split("displayRegCard").length - 1).toBe(1 + (name === "desktop" ? 1 : 0));
    });
  }
});
