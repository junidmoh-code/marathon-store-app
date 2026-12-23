// P22-photos-live.js: untested saving buttons may be on ONLY in the made-up-data build (version "qa.0", every
// firebase entry point swapped for the fakes). Anywhere else (the preview, the real app, tests) they are off.
import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const KEYS = ["products.photos", "products.photos.replace", "products.settings.stylekit", "products.settings.styles", "products.concrete", "products.concrete.all"];
const load = async (version) => {
  vi.resetModules();
  if (version === undefined) delete globalThis.__BUILD_VERSION__; else globalThis.__BUILD_VERSION__ = version;
  return import("./P22-photos-live.js");
};
afterEach(() => { delete globalThis.__BUILD_VERSION__; });
const read = (f) => fs.readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");

describe("P22 saving buttons", () => {
  it("nothing is marked tested yet", async () => {
    const m = await load(undefined);
    expect([...m.TESTED]).toEqual([]);
  });
  it.each([undefined, "", "qa", "qa.1", "QA.0", " qa.0", "3f9a1c2.1766476800000", "nogit.1766476800000", 0, null])("off when the build version is %j", async (v) => {
    const m = await load(v);
    for (const k of KEYS) expect(m.live(k), k).toBe(false);
  });
  it("on only in the made-up-data build", async () => {
    const m = await load("qa.0");
    for (const k of KEYS) expect(m.live(k), k).toBe(true);
  });
  it("the real build can never be qa.0: its version is <git sha>.<time>", () => {
    const real = read("vite.config.js");
    expect(real).toMatch(/const buildVersion = `\$\{gitSha\(\)\}\.\$\{Date\.now\(\)\}`;/);
    expect(real).toMatch(/__BUILD_VERSION__: JSON\.stringify\(buildVersion\)/);
    expect(real).not.toMatch(/qa\.0/);
  });
  it("the only build that says qa.0 swaps every firebase entry point for the fakes", () => {
    const qa = read("scripts/diag/signal-studio/vite.config.mjs");
    expect(qa).toMatch(/__BUILD_VERSION__: JSON\.stringify\("qa\.0"\)/);
    expect(qa).toMatch(/\["app", "auth", "database", "functions", "storage", "messaging"\]\.map\(\(m\) => \(\{ find: `firebase\/\$\{m\}`, replacement: `\$\{H\}\$\{m\}\.js` \}\)\)/);
    // and the new-app QA build is that config, unchanged in what it defines and swaps
    const newapp = read("scripts/diag/newapp/vite.qa.mjs");
    expect(newapp).toMatch(/import base from "\.\.\/signal-studio\/vite\.config\.mjs";/);
    expect(newapp).not.toMatch(/alias/);
    // the one thing it adds is the mark of the shared write switch (src/next/writes.js)
    expect(newapp.match(/\bdefine\b/g).length).toBeLessThanOrEqual(2); expect(newapp).toContain('__MADE_UP_DATA__: "true"'); expect(newapp).not.toMatch(/__BUILD_VERSION__/);
  });
});
