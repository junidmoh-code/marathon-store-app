import { describe, it, expect } from "vitest";
import { transform } from "esbuild";
import { nameTopLevel, topLevelNames } from "./keepTopNames.mjs";

const CODE = `function PostRow(p){const inner=()=>p.a;return inner}
const Queue=(q)=>q.length, LIMIT=3;
class Boundary{}
async function loadIt(){}
globalThis.__t=[PostRow,Queue,Boundary,loadIt];`;

describe("names in the production build", () => {
  it("finds top-level functions and classes only", () => {
    expect(topLevelNames(CODE)).toEqual(["PostRow", "Queue", "Boundary", "loadIt"]);
  });
  it("they keep their names after minifying, and a function made inside a render carries no wrapper", async () => {
    const { code } = await transform(nameTopLevel(CODE), { minify: true, format: "esm", target: "es2020" });
    await import(`data:text/javascript,${encodeURIComponent(code)}`);
    expect(globalThis.__t.map((f) => f.name)).toEqual(["PostRow", "Queue", "Boundary", "loadIt"]);
    expect(code.match(/defineProperty/g)).toHaveLength(1);
    delete globalThis.__t;
  });
  it("a function of ours may have any name, also the ones this uses itself", async () => {
    const { code } = await transform(nameTopLevel("const f=()=>1;function n(){}\nfunction i(){}\nglobalThis.__u=[f,n,i]"), { format: "esm", target: "es2020" });
    await import(`data:text/javascript,${encodeURIComponent(code)}`);
    expect(globalThis.__u.map((x) => x.name)).toEqual(["f", "n", "i"]);
    delete globalThis.__u;
  });
  it("leaves a file with nothing to name alone", () => { expect(nameTopLevel("console.log(1)")).toBe(null); });
});
