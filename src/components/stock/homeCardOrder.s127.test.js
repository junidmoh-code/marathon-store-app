// [S127-DUPLICATES] Home card order (Junid, 19 Dec 2026): Display Registration
// first, then the groups, then Hub Count and Shipment Release, then the
// notification row. Source-text pin on src/App.jsx, both branches: it pins
// the render ORDER and that Hub Count / Shipment Release sit outside the
// anyCards ternary; it cannot catch a change to a card's visibility condition.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const src = readFileSync(resolve(__dirname, "../../App.jsx"), "utf8");

// Locate the two render sites inside RoleSelector by its NotificationSettingsRow usages.
const rsStart = src.indexOf("function RoleSelector(");
const rsEnd = src.indexOf("\nfunction ", rsStart + 1);
const nots = [...src.slice(rsStart, rsEnd).matchAll(/<NotificationSettingsRow push=\{push\} mute=\{mute\} \/>/g)].map(m => rsStart + m.index);
const desktopEnd = nots[0];
const mobileEnd = nots[1];

// Net bracket depth of a JSX slice: 0 means the slice closes everything it opens,
// i.e. the end point is at the same nesting level as the start (outside the ternary).
function depth(text) {
  let d = 0;
  for (const ch of text) { if (ch === "{" || ch === "(") d++; else if (ch === "}" || ch === ")") d--; }
  return d;
}

function branch(startMarker, end) {
  const start = src.lastIndexOf(startMarker, end);
  expect(start).toBeGreaterThan(-1);
  return src.slice(start, end);
}

describe("S127 home card order", () => {
  it("finds exactly two render sites in RoleSelector", () => {
    expect(rsStart).toBeGreaterThan(-1);
    expect(nots.length).toBe(2);
  });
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
      // hub count and shipment release are OUTSIDE the anyCards ternary, so an
      // admin with no other tiles still sees them
      expect(depth(b.slice(iGroups, iHub))).toBe(0);
      // each card appears once in the branch (no duplicate render)
      expect(b.split("displayRegCard").length - 1).toBe(1 + (name === "desktop" ? 1 : 0));
    });
  }
});
