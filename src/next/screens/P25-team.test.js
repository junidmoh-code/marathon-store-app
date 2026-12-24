// P25-team: the package file says what PACKAGES.md says, and the lift entry names what is really in the old files.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import pkg from "../packages/P25-team";
import { writeSwitch } from "../writes";

const JOBS = ["create-staff", "grant-admin", "name", "quick-setup", "permission", "stock-level", "store-access", "division", "reset-pin", "delete", "make-code", "revoke", "alert-hub"];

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
  it("uses the one write switch with nothing passed yet, so every write job is off outside the made-up build", () => {
    const host = read("src/next/hosts/P25-team.jsx");
    expect(host).toContain('import { writeSwitch } from "../writes";');
    expect(host).toMatch(/const PASSED = \{\};\nexport const mayWrite = writeSwitch\(PASSED\);/);
    const may = writeSwitch({});   // not mocked: this is how the preview build has it
    for (const job of JOBS) expect(may(job), job).toBe(false);
  });
  it("every control that writes is disabled while its job is off, and its handler checks the same job first", () => {
    // [file, a mark on the control's line, its job]; a disabled check and a handler check must both name the job.
    const writers = [
      ["P25-team.jsx", 'data-act="grant-self"', "grant-admin"], ["P25-team.jsx", 'data-act="create-staff"', "create-staff"],
      ["P25-team.jsx", "<NameField value=", "name"], ["P25-team.jsx", "D.onTapRole", "quick-setup"], ["P25-team.jsx", '"Apply Preset"', "quick-setup"],
      ["P25-team.jsx", 'off={!mayWrite("permission")}', "permission"], ["P25-team.jsx", "data-stock=", "stock-level"],
      ["P25-team.jsx", "data-shop=", "store-access"], ["P25-team.jsx", "data-division=", "division"],
      ["P25-team.jsx", 'data-act="reset-pin"', "reset-pin"], ["P25-team.jsx", 'data-act="delete-user"', "delete"],
      ["P25-team.jsx", "D.handleDelete", "delete"], ["P25-team.jsx", "D.handleResetPin", "reset-pin"],
      ["P25-team-devices.jsx", 'const create = () =>', "make-code"], ["P25-team-devices.jsx", "const revoke = (kind, id) =>", "revoke"],
      ["P25-team-alerts.jsx", "locked={", "alert-hub"],
    ];
    for (const [f, mark, job] of writers) {
      const line = read(`src/next/screens/${f}`).split("\n").find((l) => l.includes(mark));
      expect(line, `${mark} in ${f}`).toBeTruthy();
      expect(line.includes(`mayWrite("${job}")`) || line.includes(`guard("${job}"`), `${mark} in ${f} checks ${job}`).toBe(true);
    }
    const team = read("src/next/screens/P25-team.jsx"), devices = read("src/next/screens/P25-team-devices.jsx"), alerts = read("src/next/screens/P25-team-alerts.jsx");
    for (const job of ["grant-admin", "create-staff", "name", "quick-setup", "permission", "stock-level", "store-access", "division", "reset-pin", "delete"]) expect(team, job).toContain(`guard("${job}"`);
    expect(devices).toMatch(/onClick=\{create\}/); expect(devices).toMatch(/onEnter=\{create\}/);
    expect(devices).toContain('if (!mayWrite("make-code")) return;'); expect(devices).toContain('if (!mayWrite("revoke")) return;');
    expect(devices).not.toMatch(/C\.create\(\)\}|=> C\.revoke/);
    expect(alerts).toContain('if (!mayWrite("alert-hub")) return; P.toggleHub');
    // Off: the words sit beside every row's hub buttons, not only in the heading (S145P preview check).
    expect(alerts).toContain('untested={!mayWrite("alert-hub")}'); expect(alerts).toMatch(/\{untested && <span[^>]*data-testid="not-tested"[^>]*>\{NOT_TESTED\}<\/span>\}/);
    // No TESTED except as NOT_TESTED: blank out each NOT_TESTED first (no lookbehind, which old Safari cannot parse).
    expect((team + devices + alerts).replace(/NOT_TESTED\b/g, " ")).not.toMatch(/__qa|writesOn|TESTED\b/);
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
