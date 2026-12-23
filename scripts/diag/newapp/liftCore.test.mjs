// The lifter on small made-up files: what it accepts comes back the same, what it cannot prove it refuses.
import { describe, it, expect } from "vitest";
import { analyse, block, checkNames, exportsOf, look, oneDown, plan, renderSource } from "./liftCore.mjs";
import { putBack } from "../../../src/engine/appSource.js";

const HEAD = `import React, { useState } from "react";\nimport { save as put } from "./store";\n`;
const lift = (text, entries, opts) => {
  const A = analyse(text), P = plan(A, entries, opts), r = renderSource(P, "Old.jsx");
  checkNames(A, r.engine, "engine"); const now = checkNames(A, r.old, "old");
  expect(putBack(r.old, [r.engine])).toBe(text); expect(exportsOf(now)).toEqual(exportsOf(A));
  return { ...r, P };
};
const one = (inside, params = "{ id }", last = "b", top = "") => lift(`${HEAD}${top}\nexport default function Old(${params}) {\n${inside}\n}\n`, [{ component: "Old", hook: "useOldEngine", last, what: "test" }]);

describe("the lifter: what it moves", () => {
  it("moves several components of one file, their helpers once, and keeps every export", () => {
    const { engine, old, P } = lift(`${HEAD}
// how much is kept
let kept = 0;
export const LIMIT = 4;
const keep = (n) => { kept = n; return put(n, LIMIT); };
function Row({ n }) { const [x, setX] = useState(n); const go = () => keep(x); return <b onClick={go}>{x}{kept}</b>; }
export default function Old({ id, size: s = LIMIT }) { const [a, setA] = useState(s); const b = () => keep(a + id); return <Row n={a} go={b} />; }
export { Row as Line };
`, [{ component: "Old", hook: "useOldEngine", last: "b" }, { component: "Row", hook: "useRowEngine", last: "go" }]);
    expect(P.coreNames).toEqual(["kept", "LIMIT", "keep"]);
    expect(engine.match(/let kept/g)).toHaveLength(1); expect(old).not.toMatch(/let kept/);
    expect(engine).toContain('import { save as put } from "./store";');
    expect(old).toContain("useOldEngine({ id, size: s })"); expect(old).toContain('export {\n  LIMIT,\n} from "./Old.engine.jsx";');
  });
  it("hands on props as one name, defaults and an unset default object", () => {
    expect(one("const a = props.x; const b = a; return <i>{b}</i>;", "props").old).toContain("useOldEngine(props)");
    expect(one("const b = m; return <i>{b}</i>;", "{ m = new Map(), n = [] } = {}").old).toContain("useOldEngine({ m, n })");
  });
  it("does without a ...rest that only the drawing uses", () => {
    const { engine, old } = one("const b = id; return <i {...rest}>{b}</i>;", "{ id, ...rest }");
    expect(engine).toContain("useOldEngine({ id }) {"); expect(old).toContain("Old({ id, ...rest }) {"); expect(old).toContain("useOldEngine({ id })");
  });
  it("leaves the component at an early drawing, and at null", () => {
    const { engine, old } = one("const [b0] = useState(0); if (!id) return null; if (id > 3) return <p />; const b = b0; return <i>{b}</i>;");
    expect(engine).toContain("engineReady: true"); expect(old).toContain("if (engine_?.engineReady !== true) return engine_;");
  });
  it("shares a helper without any component", () => {
    const { engine, old } = lift(`${HEAD}const twice = (n) => put(n * 2);\nexport const four = () => twice(2);\n`, []  , { roots: ["twice"] });
    expect(engine).toMatch(/export \{\n {2}twice,\n\};/); expect(old).toContain('import {\n  twice,\n} from "./Old.engine.jsx";');
  });
  it("takes along what runs at load and touches a moved piece, and names what stays", () => {
    const text = `${HEAD}const subs = new Set();\nsubs.add(1);\nput("loaded");\nexport default function Old() { const b = subs.size; return <i>{b}</i>; }\n`;
    const { engine, P } = lift(text, [{ component: "Old", hook: "useOldEngine", last: "b" }]);
    expect(engine).toContain("subs.add(1);"); expect(P.stay).toEqual([5]);
  });
  it("works on a memo component and a file without imports", () => {
    lift(`const Old = memo(function Old({ id }) { const b = id; return <i>{b}</i>; });\nexport default Old;\n`, [{ component: "Old", hook: "useOldEngine", last: "b" }]);
  });
});

describe("the lifter: files loaded later, from App.jsx's pieces one folder down", () => {
  const app = (inside) => { const text = `const late = async () => {\n${inside}\n};\nfunction Old() { const b = async () => { await late(); return (await import('../out/z')).z; }; return <i onClick={b} />; }\n`; return { text, P: plan(analyse(text), [{ component: "Old", hook: "useOldEngine", last: "b" }], { app: true }) }; };
  it("writes the path from src/engine and can put the old one back", () => {
    const { text, P } = app(`  const { a } = await import("./offline/a"); return [a, import("idb")];`); const [h] = P.hooks, [p] = P.pieces;
    expect(p.text).toContain('await /*@was "./offline/a"*/import("../offline/a")'); expect(p.text).toContain('import("idb")]');
    expect(h.text).toContain("/*@was '../out/z'*/import('../../out/z')");
    const left = `\n/*@lifted core1: late (x)*/\n/*@lifted useOldEngine (x)*//*@back*/`;
    expect(putBack(left, [block("core1", p.text), block("useOldEngine", h.text)])).toBe(`${text.slice(p.start, p.end)}\n${text.slice(h.start, h.end)}`);
  });
  it("refuses a path it cannot follow, and import.meta", () => {
    expect(() => app("  return import(`./x/${1}`);")).toThrow(/line 2 loads a file in a way whose path the lifter cannot follow/);
    expect(() => app("  return import(/* later */ './x');")).toThrow(/cannot follow/);
    expect(() => app("  return new URL('./x', import.meta.url);")).toThrow(/line 2 uses import\.meta/);
  });
  it("knows a path from one folder down", () => { expect(["./a", "../a", "../../a", "react"].map(oneDown)).toEqual(["../a", "../../a", "../../../a", "react"]); });
});

describe("the lifter: what it refuses", () => {
  const no = (work, words) => expect(work).toThrow(words);
  it("parameters that would not arrive the same", () => {
    const body = "const b = 1; return <i>{b}</i>;";
    no(() => one("const b = rest.x; return <i>{b}</i>;", "{ id, ...rest }"), /uses "\.\.\.rest", which would arrive as another object/);
    no(() => one(body, "{ id: { x } }"), /taken apart further/);
    no(() => one(body, "{ id = put() }"), /default of "id" runs something/);
    no(() => one(body, "props, ref"), /more than one/);
    no(() => one("id = id || 1; const b = 1; return <i>{b}{id}</i>;"), /"id" is given another value/);
  });
  it("an early return that is not a drawing", () => {
    no(() => one("if (id) return 5; const b = 1; return <i>{b}</i>;"), /returns something that is not a drawing/);
    no(() => one("if (id) return put(id); const b = 1; return <i>{b}</i>;"), /not a drawing/);
  });
  it("names given a new value across the cut", () => {
    no(() => one("let b = 1; b2(); function b2() { b = 2; } return <i>{b}</i>;"), /after the cut/);
    no(() => one("let n = 1; const b = () => { n = 2; }; return <i onClick={b}>{n}</i>;"), /"n" is given a new value inside a function/);
    no(() => one("const b = () => later; const later = 1; return <i onClick={b}>{later}</i>;"), /uses "later", which comes only after the cut/);
  });
  it("state of the whole file that would exist twice", () => {
    no(() => one("const b = n; return <i onClick={() => { n += 1; }}>{b}</i>;", "", "b", "let n = 0;"), /exist twice/);
  });
  it("a default export the logic needs, a wrong last name, this, a taken name", () => {
    no(() => lift(`export default function help() { return 1; }\nexport function Old() { const b = help(); return <i>{b}</i>; }`, [{ component: "Old", hook: "useOldEngine", last: "b" }]), /default export and cannot move/);
    no(() => one("const b = 1; return <i>{b}</i>;", "", "zz"), /there is no "zz"/);
    no(() => one("const b = this; return <i>{b}</i>;"), /this or arguments/);
    no(() => one("const b = 1; return <i>{b}</i>;", "", "b", "const useOldEngine = 1;"), /already used/);
  });
});

it("looking: says where the drawing starts and which name to use", () => {
  const [row] = look(`${HEAD}export function Old({ id }) {\n  const [a] = useState(id);\n  if (!a) return null;\n  const b = a + 1;\n  return <i>{b}</i>;\n}\n`);
  expect(row).toMatchObject({ name: "Old", last: "b", drawing: 7, early: ["5 null"] });
});
