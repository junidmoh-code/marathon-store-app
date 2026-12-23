// P25-team: the package file says what PACKAGES.md says, and the lift entry names what is really in the old files.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import pkg from "../packages/P25-team";

const root = path.resolve(__dirname, "../../..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

describe("P25-team package", () => {
  it("draws exactly its four screens", () => {
    expect(Object.keys(pkg.screens).sort()).toEqual(["you.alerts", "you.devices", "you.team", "you.team.person"]);
    for (const C of Object.values(pkg.screens)) expect(typeof C).toBe("function");
  });
  it("adds you.team.person word for word as PACKAGES.md gives it", () => {
    const line = read("docs/newapp/PACKAGES.md").split("\n").find((l) => l.includes('"you.team.person":'));
    const given = JSON.parse(`{${line.trim().replace(/,$/, "").replace(/(\w+):/g, (m, k, at, s) => (s[at - 1] === '"' ? m : `"${k}":`))}}`);
    expect(pkg.more).toEqual(given);
  });
  it("each host answers for its own screens only", () => {
    const keys = ["you.team", "you.team.person", "you.devices", "you.alerts", "you.account", "you.device", "you.home"];
    const hit = (h) => keys.filter((k) => h.for.test(k));
    expect(pkg.hosts.map(hit)).toEqual([["you.team", "you.team.person"], ["you.devices"], ["you.alerts"]]);
  });
  it("every button that writes ships switched off until its part is tested and reviewed", () => {
    expect(read("src/next/hosts/P25-team.jsx")).toMatch(/const TESTED = \{ team: false, person: false, devices: false, alerts: false \};/);
    const writers = {
      "src/next/screens/P25-team.jsx": ['data-act="grant-self"', 'data-act="create-staff"', "<Switch on={on} onChange={onChange}", "D.onTapRole", "data-stock=", "data-shop=", "data-division=", 'data-act="reset-pin"', 'data-act="delete-user"', "<NameField value="],
      "src/next/screens/P25-team-devices.jsx": ['data-act="make-code"', 'data-act="revoke-device"', 'data-act="revoke-person"', "C.create(); }"],
      "src/next/screens/P25-team-alerts.jsx": ["locked={"],
    };
    for (const [f, marks] of Object.entries(writers)) {
      const lines = read(f).split("\n");
      for (const m of marks) {
        const line = lines.find((l) => l.includes(m));
        expect(line, `${m} in ${f}`).toBeTruthy();
        expect(line, `${m} in ${f} is switched off`).toMatch(/writesOn\(|\boff\b|!on\b|if \(on\)/);
      }
    }
  });
  it("the lift entry names components and helpers that are in the old files", () => {
    const entries = JSON.parse(read("scripts/diag/newapp/lift/P25-team.json"));
    for (const e of entries) {
      const src = read(`src/${e.source}`);
      if (e.component) expect(src, `${e.component} in ${e.source}`).toMatch(new RegExp(`function ${e.component}\\(`));
      if (e.last) expect(src, `${e.last} in ${e.source}`).toMatch(new RegExp(`(const|function|let) \\[?[^=;]*\\b${e.last}\\b`));
      for (const h of e.helpers || []) expect(src, `${h} in ${e.source}`).toMatch(new RegExp(`(const|function) ${h}\\b`));
    }
  });
});
