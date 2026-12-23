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

describe("the lifter: handlers inside the drawing, effects, a default that calls", () => {
  const inner = (inside, inn, top = "", params = "{ id, go }") => lift(`${HEAD}${top}\nexport default function Old(${params}) {\n${inside}\n}\n`, [{ component: "Old", hook: "makeTap", inner: inn }]);
  it("moves an inline handler of a list, with what it uses around it and in the file", () => {
    const { engine, old } = inner(`const [a, setA] = useState(0); return <i>{a}{[1].map((t) => <b key={t} onClick={async () => { const x = keep(t); setA(x); await go({ id }); }} />)}</i>;`, { prop: "onClick", has: "keep(t)" }, "const keep = (n) => put(n);");
    expect(engine).toContain("export function makeTap({ t, setA, go, id }) {\n  return /*@lift makeTap*/async () => {"); expect(engine).toContain("const keep");
    expect(old).toContain("onClick={/*@lifted makeTap (Old.engine.jsx)*/makeTap({ t, setA, go, id })/*@back*/}");
  });
  it("moves a named handler in a branch, beside the hook of the same component", () => {
    const { old, engine } = lift(`${HEAD}export default function Old({ id }) { const [a, setA] = useState(id); const b = a; if (b) { const ack = () => { setA(id); }; return <i onClick={ack} />; } return <u>{b}</u>; }\n`, [{ component: "Old", hook: "useOldEngine", last: "b" }, { component: "Old", hook: "makeAck", inner: "ack" }]);
    expect(old).toContain("const ack = /*@lifted makeAck (Old.engine.jsx)*/makeAck({ setA, id })/*@back*/;"); expect(engine).toContain("useOldEngine");
  });
  it("does not take a name of its own, or a key, for something around it", () => {
    expect(inner("const x = 1; return <i onClick={(e) => { const x = e.id; go({ y: x, id: 2 }); }}>{x}</i>;", { prop: "onClick", has: "go(" }).engine).toContain("makeTap({ go })");
  });
  it("refuses a handler that would see another value, or none yet", () => {
    const no = (inside, inn, words) => expect(() => inner(inside, inn)).toThrow(words);
    no("let n = 0; n = id; return <i onClick={() => go(n)} />;", { prop: "onClick", has: "go(" }, /"n", which is given a new value at line/);
    no("let n = 0; return <i onClick={() => { n += 1; }}>{n}</i>;", { prop: "onClick", has: "n +=" }, /given a new value/);
    no("const tap = () => go(tap); return <i onClick={tap} />;", "tap", /"tap", which has no value yet/);
    no("const tap = () => go(late); const late = 1; return <i onClick={tap}>{late}</i>;", "tap", /"late", which has no value yet/);
    no("return <i onClick={() => go(1)}><b onClick={() => go(2)} /></i>;", { prop: "onClick", has: "go(" }, /2 places have/);
    no("return <i />;", "tap", /there is no const tap/);
    no("const tap = () => this.x; return <i onClick={tap} />;", "tap", /uses this/);
  });
  it("refuses a handler in a function that can run early, a value of another case, import.meta", () => {
    const hit = { prop: "onClick", has: "HIT" }, no = (inside, words) => expect(() => inner(inside, hit)).toThrow(words);
    no('const el = draw(); const x = 1; function draw() { return <a onClick={() => go(x + "HIT")} />; } return el;', /lies in function draw, which could run before "x"/);
    no('switch (id) { case 1: const x = 1; return null; default: return <a onClick={() => go(x + "HIT")} />; }', /"x" of another case/);
    no('return <a onClick={function () { return import.meta.url + "HIT"; }} />;', /import\.meta/);
    no('return <a onClick={() => { function q() { return import.meta.url; } go(q() + "HIT"); }} />;', /import\.meta/);
    expect(inner('function draw(x) { return <a onClick={() => go(x + "HIT")} />; } return draw(id);', hit).engine).toContain("makeTap({ go, x })");
    expect(inner('switch (id) { case 1: { const x = 1; return <a onClick={() => go(x + "HIT")} />; } default: return null; }', hit).engine).toContain("makeTap({ go, x })");
  });
  it("refuses a default that calls another parameter, and effects that are not a whole number", () => {
    expect(() => one("const b = s; return <i>{b}</i>;", "{ store, s = store() }", "b", "function store() { return {}; }")).toThrow(/default of "s" runs something/);
    for (const effects of [1.5, -1, "1"]) expect(() => lift(`${HEAD}export default function Old() { const b = 1; useEffect(() => {}); return <i>{b}</i>; }\n`, [{ component: "Old", hook: "useOldEngine", last: "b", effects }])).toThrow(/whole number/);
  });
  it("refuses a handler inside what already moves", () => {
    expect(() => lift(`${HEAD}export default function Old({ id }) { const tap = () => put(id); const b = 1; return <i onClick={tap}>{b}</i>; }\n`, [{ component: "Old", hook: "useOldEngine", last: "b" }, { component: "Old", hook: "makeTap", inner: "tap" }])).toThrow(/lies inside/);
  });
  it("takes the unnamed effect after last, and only an effect", () => {
    const text = `${HEAD}export default function Old({ id }) { const b = id; useEffect(() => { put(b); }, [b]); put(1); return <i>{b}</i>; }\n`; const go = (effects) => lift(text, [{ component: "Old", hook: "useOldEngine", last: "b", effects }]);
    expect(go(1).old).not.toContain("useEffect("); expect(go(1).engine).toContain("useEffect(() => { put(b); }, [b]);"); expect(go(0).old).toContain("useEffect("); expect(() => go(2)).toThrow(/is not an effect/);
  });
  it("accepts a default that calls only when that can never give undefined", () => {
    const body = "const b = s; return <i>{b}</i>;", go = (top) => one(body, "{ s = store() }", "b", top);
    expect(go("const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };").old).toContain("useOldEngine({ s })");
    for (const top of ["const store = () => { try { return globalThis.localStorage; } catch { return null; } };", "const store = () => { if (put) return null; };", "const store = () => put() && null;", "const store = async () => null;", "let store = () => null; store = put;", "const store = () => { try { return null; } finally { put(); } };"]) expect(() => go(top)).toThrow(/default of "s" runs something/);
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

describe('"given": a function the new app may leave out', () => {
  const src = `${HEAD}export function Old({ id }) {\n  const [a] = useState(id);\n  useState(() => put(a));\n  const b = a + 1;\n  return <i>{b}</i>;\n}\n`;
  const entry = { component: "Old", hook: "useOldEngine", last: "b" };
  it("today's call and today's text stay; only a second argument changes it", () => {
    const plain = lift(src, [entry]), g = lift(src, [{ ...entry, given: ["put"] }]);
    expect(g.old).toBe(plain.old);                                   // the old screen passes nothing new
    expect(putBack(g.old, [g.engine])).toBe(src);
    expect(g.engine).toContain("const today_useOldEngine = { get put() { return put; } };");
    expect(g.engine).toContain("export function useOldEngine({ id }, { put = today_useOldEngine.put } = {}) {");
  });
  it("refuses a name it could not replace", () => {
    const no = (given, why) => expect(() => lift(src, [{ ...entry, given }])).toThrow(why);
    no(["zz"], /not at the top level/); no(["React"], /not at the top level|does not use itself/); no([], /list of names/); no("put", /list of names/); no(["put", "put"], /each once/);
    const with_ = (a, b) => () => lift(src.replace(a, b), [{ ...entry, given: ["put"] }]);
    expect(with_("() => put(a)", "() => a.run(put)")).toThrow(/not only called/);
    expect(with_("export function Old", "const h = () => put(1);\nexport function Old")).not.toThrow();       // h is not used by the piece
    expect(with_("export function Old({ id }) {", "const h = () => put(1);\nexport function Old({ id }) {\n  useState(() => h());")).toThrow(/also used by "h"/);
    expect(with_("export function Old({ id }) {\n", "const _none = 5;\nexport function Old() {\n  const id = _none;\n")).toThrow(/"_none" is already used/);
    expect(with_("{ id }", "{ id, today_useOldEngine }")).toThrow(/already used/);
    expect(() => lift(src.replace("{ id }", "{ id = put }").replace("() => put(a)", "0"), [{ ...entry, given: ["put"] }])).toThrow(/parameters/);
  });
});

it("looking: says where the drawing starts and which name to use", () => {
  const [row] = look(`${HEAD}export function Old({ id }) {\n  const [a] = useState(id);\n  if (!a) return null;\n  const b = a + 1;\n  return <i>{b}</i>;\n}\n`);
  expect(row).toMatchObject({ name: "Old", last: "b", drawing: 7, early: ["5 null"] });
});
