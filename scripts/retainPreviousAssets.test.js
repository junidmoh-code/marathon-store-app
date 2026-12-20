import { describe, it, expect } from "vitest";
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assetNamesIn, nextGenerations, retainPreviousAssets } from "./retainPreviousAssets.mjs";

const resp = (body, type) => ({ ok: true, headers: { get: () => type }, text: async () => body, json: async () => JSON.parse(body), arrayBuffer: async () => Buffer.from(body) });
describe("keeping the previous releases' files", () => {
  it("finds hashed names and keeps three generations, newest first", () => {
    expect(assetNamesIn('<script src="/assets/index-AAA.js"></script> import("./assets/bootstrap-BBB.js") import("./deep-DDD.js") assets/x-C_1.css')).toEqual(["assets/index-AAA.js", "assets/bootstrap-BBB.js", "assets/deep-DDD.js", "assets/x-C_1.css"]);
    expect(nextGenerations(["a"], [["b"], ["c"], ["d"]])).toEqual([["a"], ["b"], ["c"]]);
  });
  it("copies the live release's files into dist, skips what is already there or already gone, and never throws", async () => {
    const dist = mkdtempSync(join(tmpdir(), "retain-")); mkdirSync(join(dist, "assets")); writeFileSync(join(dist, "assets/index-NEW.js"), "new");
    const files = { "index.html": resp('<script src="/assets/index-OLD.js">', "text/html"), "assets/index-OLD.js": resp('import("./assets/bootstrap-OLD.js");import("./assets/gone-OLD.js")', "text/javascript"),
      "assets/bootstrap-OLD.js": resp("// boot", "text/javascript"), "assets/gone-OLD.js": resp("<html>", "text/html") };
    const fetchImpl = async (u) => { const k = u.split(".app/")[1]; if (!files[k]) throw new Error("404"); return files[k]; };
    const r = await retainPreviousAssets({ dist, fetchImpl });
    expect(existsSync(join(dist, "assets/bootstrap-OLD.js"))).toBe(true);
    expect(existsSync(join(dist, "assets/gone-OLD.js"))).toBe(false);
    expect(readFileSync(join(dist, "assets/index-NEW.js"), "utf8")).toBe("new");
    expect(JSON.parse(readFileSync(join(dist, "retained.json"), "utf8")).generations.length).toBe(1);
    expect(r.kept).toBe(2);
    expect((await retainPreviousAssets({ dist, fetchImpl: async () => { throw new Error("offline"); } })).kept).toBe(0);
  });
});
