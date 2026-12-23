// P17-policy: Engine Policy's writes sit behind THE ONE WRITE SWITCH (src/next/writes.js), one key per job.
// Read as text, so the test needs no Firebase: every handler that calls setCategoryPolicy without dryRun and is
// handed to the screens must leave the host wrapped in guard(JOBS.x, ...), PASSED must still be empty (no job has
// a passed same-writes test and review yet), and the screen must ask mayWrite for each button.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { writeSwitch } from "../writes";

const ROOT = path.resolve(__dirname, "../../..");
const host = fs.readFileSync(path.join(ROOT, "src/next/hosts/P17-policy-engine.jsx"), "utf8");
const screen = fs.readFileSync(path.join(ROOT, "src/next/screens/P17-policy.jsx"), "utf8");

const WRITERS = {
  save: "save", saveGroup: "group", addMember: "group", removeMember: "group", toggleArmed: "group",
  revert: "revert", revertTargets: "revert", revertCentralFed: "revert",
  saveConcreteDivision: "division", savePolicyFollow: "follow", saveCentralFed: "centralFed", saveRows: "rows",
};

describe("P17-policy Engine Policy write switch", () => {
  it("no job has passed yet", () => {
    expect(host).toMatch(/\nconst PASSED = \{\};\n/);
    expect(host).toMatch(/export const mayWrite = writeSwitch\(PASSED\);/);
  });
  it("is off without the made-up build", () => {
    const may = writeSwitch({}, false);
    for (const job of ["policy-save", "policy-group", "policy-revert", "policy-division", "policy-follow", "policy-clothing", "policy-rows-save"]) expect(may(job)).toBe(false);
  });
  const ret = host.slice(host.indexOf("const guard = (job, fn)"));
  for (const [name, job] of Object.entries(WRITERS)) {
    it(`${name} leaves the host behind JOBS.${job}`, () => {
      expect(ret).toContain(`${name}: guard(JOBS.${job}, ${name})`);
      // and never unwrapped in the plain list
      const plain = ret.slice(0, ret.indexOf("save: guard("));
      expect(plain).not.toMatch(new RegExp(`[ ,]${name},`));
    });
  }
  it("the screen has no other switch and asks per job", () => {
    expect(screen).not.toMatch(/writesOn|__qa|\bTESTED\b/);
    for (const job of ["save", "rows", "group", "revert", "follow", "centralFed"]) expect(screen).toContain(`mayWrite(JOBS.${job})`);
    expect(host).not.toMatch(/__qa|writesOn/);
  });
});
