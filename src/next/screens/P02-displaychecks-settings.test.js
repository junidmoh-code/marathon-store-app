// The scope tap in Display Check Settings is an exact copy of the old one (it sits inline in the old drawing, which
// the lifter cannot move). This test fails the moment either side changes, so the two can never drift apart.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const COPY = "sw.enabled === null ? isDisplayChecksStoreEnabled(store, undefined, {}) : sw.enabled";

describe("Display Check Settings scope rule", () => {
  it("is word for word the old SettingsView's", () => {
    expect(read("../../pages/DisplayChecks/SettingsView.jsx")).toContain(COPY);
    expect(read("./P02-displaychecks-settings.jsx")).toContain(COPY);
  });
});
