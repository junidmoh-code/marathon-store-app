import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { _raw, appSource, engineOf, wholeSource } from "./appSource.js";
// The proof that moving logic out of an old file changed nothing: with every moved
// piece put back, the text is the live file it was taken from, byte for byte.
//
// HOW TO RENEW after main moved:
//   App.jsx        node scripts/diag/newapp/lift.mjs --from <main's App.jsx>, then put the new hash here.
//   any other file put main's whole file in its place, then run the lifter. It lifts again and records the hash:
//                    git checkout origin/main -- src/components/stock/X.jsx
//                    node scripts/diag/newapp/lift.mjs --only <package>
//                  Never edit a hash in lift/<package>.sha.json by hand: a wrong one means the old screen changed.
const LIVE_APP_SHA256 = "21cde155499cbc9fcaaf4e0c1f5e0a33616be24ee421866bf719ccc43c95abf3";
const sha = (text) => createHash("sha256").update(text).digest("hex");
const src = fileURLToPath(new URL("..", import.meta.url)), lift = fileURLToPath(new URL("../../scripts/diag/newapp/lift/", import.meta.url));
const recorded = (existsSync(lift) ? readdirSync(lift) : []).filter((f) => f.endsWith(".sha.json")).sort()
  .flatMap((f) => Object.entries(JSON.parse(_raw.read(lift + f, "utf8"))).map(([file, hash]) => ({ file, hash, by: f })));

describe("the engine is the old files' own code", () => {
  it("puts back together to exactly the live App.jsx", () => {
    expect(sha(appSource())).toBe(LIVE_APP_SHA256);
  });
  it("puts every other lifted file back together to exactly the file it was taken from", () => {
    expect(recorded.filter((r) => sha(wholeSource(r.file)) !== r.hash).map((r) => `${r.file} (${r.by})`)).toEqual([]);
  });
  it("has a recorded hash for every engine file, and one package for each", () => {
    const made = readdirSync(src, { recursive: true }).map((f) => f.replaceAll("\\", "/")).filter((f) => /\.engine\.jsx?$/.test(f) && _raw.read(src + f, "utf8").startsWith("// ─── ENGINE of "));
    expect(made.filter((f) => !recorded.some((r) => engineOf(r.file) === f))).toEqual([]);
    expect(recorded.map((r) => r.file).filter((f, i, all) => all.indexOf(f) !== i)).toEqual([]);
  });
});
