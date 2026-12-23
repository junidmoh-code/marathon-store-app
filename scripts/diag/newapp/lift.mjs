// ─── THE LIFTER (S145-REDESIGN) ──────────────────────────────────────────────
// Moves logic out of src/App.jsx into src/engine/ WORD FOR WORD, so the new app
// and the old one run the same code. It never edits what it moves: App.jsx keeps
// a "@lifted <id>" line where each piece was, and src/engine/appSource.js can put
// every piece back. src/engine/lift.test.js proves the result is the original
// file byte for byte.
//   node scripts/diag/newapp/lift.mjs                     from the repo's root: puts App.jsx back together, then lifts again
//   node scripts/diag/newapp/lift.mjs --dry               the same, only saying what would move
//   node scripts/diag/newapp/lift.mjs --from <App.jsx>    from a newer live file (after taking in main; then update lift.test.js)
// WHAT to lift: lift.json (the first ones) and every lift/<package>.json, same shape. Commit only your own
// lift/<package>.json: App.jsx and src/engine/* are generated, and whoever merges runs this again instead of
// merging them by hand.
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module";
const rq = createRequire(import.meta.url); const { parse } = rq("@babel/parser"); const traverse = rq("@babel/traverse").default;
const args = process.argv.slice(2); const dry = args.includes("--dry"); const from_ = args[args.indexOf("--from") + 1]; const outDir = path.resolve("src");
const { appSource } = await import(new URL("../../../src/engine/appSource.js", import.meta.url).href);
const src = args.includes("--from") ? fs.readFileSync(from_, "utf8") : appSource();
if (!args.includes("--from")) { const want = /LIVE_APP_SHA256 = "(\w+)"/.exec(fs.readFileSync(path.join(outDir, "engine/lift.test.js"), "utf8"))[1]; const got = (await import("node:crypto")).createHash("sha256").update(src).digest("hex"); if (got !== want) throw new Error("App.jsx put back together is not the live file: " + got); }
const HOOKS = [], CORE_ROOTS = []; const LIFT = new URL("./lift/", import.meta.url);
for (const f of ["../lift.json", ...(fs.existsSync(LIFT) ? fs.readdirSync(LIFT).filter((x) => x.endsWith(".json")).sort() : [])]) {
  const j = JSON.parse(fs.readFileSync(new URL(f, LIFT), "utf8"));
  for (const h of j.HOOKS || []) { const twin = HOOKS.find((x) => x.component === h.component || x.hook === h.hook || x.file === h.file); if (twin) throw new Error(`${f}: ${h.hook} shares its component, name or file with ${twin.hook}`); HOOKS.push(h); }
  for (const n of j.CORE_ROOTS || []) if (!CORE_ROOTS.includes(n)) CORE_ROOTS.push(n);
}
const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
let prog; traverse(ast, { Program(p) { prog = p; p.stop(); } });
const body = prog.get("body");
const topOf = (p) => { let q = p; while (q.parentPath && !q.parentPath.isProgram()) q = q.parentPath; return q; };
const names = (st) => { const d = st.node.declaration || st.node; if (d.id) return [d.id.name]; if (d.declarations) return Object.keys(rq("@babel/types").getBindingIdentifiers(d)); return []; };
// where each top-level name is used: list of source positions
const B = prog.scope.bindings; const uses = {};
for (const [n, b] of Object.entries(B)) uses[n] = [...b.referencePaths, ...b.constantViolations].map((r) => ({ at: r.node.start, top: topOf(r).key }));
const isImport = (n) => B[n].path.parentPath?.isImportDeclaration();
const stmtOf = {}; body.forEach((s, i) => { if (!s.isImportDeclaration()) names(s).forEach((n) => { stmtOf[n] = i; }); });
// ── the hooks: a run of statements cut out of a component ──
const hooks = HOOKS.map((h) => {
  const st = body[stmtOf[h.component]]; const fn = st.node.declaration || st.node; const list = fn.body.body;
  const find = (nm) => { const i = list.findIndex((t) => src.slice(t.start, t.end).includes(nm) && (t.type !== "VariableDeclaration" || Object.keys(rq("@babel/types").getBindingIdentifiers(t)).includes(nm) || true)); if (i < 0) throw new Error("no " + nm); return i; };
  const last = list.findLastIndex((t) => t.type === "VariableDeclaration" && Object.keys(rq("@babel/types").getBindingIdentifiers(t)).includes(h.last) || (t.type === "FunctionDeclaration" && t.id.name === h.last)); if (last < 0) throw new Error("no last " + h.last);
  const start = fn.body.start + 1, end = list[last].end;
  // The call is written back as useX({ a, b }): that is only the same for a plain { a, b } parameter.
  if (fn.params.length > 1 || (fn.params[0] && (fn.params[0].type !== "ObjectPattern" || fn.params[0].properties.some((p) => p.type !== "ObjectProperty" || !p.shorthand)))) throw new Error(h.component + ": its parameters cannot be passed on unchanged");
  // An early "return <...>" inside the piece leaves the hook, so the old drawing must leave with it (it checks isValidElement).
  let early = 0; const seek = (n) => { if (!n || typeof n !== "object") return; if (Array.isArray(n)) { n.forEach(seek); return; } if (/Function|ObjectMethod|ClassMethod/.test(n.type || "")) return; if (n.type === "ReturnStatement") { if (!/^JSX/.test(n.argument?.type || "")) throw new Error(h.component + ": a return of something other than a drawing, at line " + n.loc.start.line); early += 1; return; } for (const k of Object.keys(n)) if (k !== "loc" && !/omments$/.test(k)) seek(n[k]); };
  list.slice(0, last + 1).forEach(seek);
  const fnPath = st.isExportNamedDeclaration() || st.isExportDefaultDeclaration() ? st.get("declaration") : st; const sc = fnPath.scope.bindings;
  const declared = []; for (const t of list.slice(0, last + 1)) if (/Declaration$/.test(t.type)) declared.push(...Object.keys(rq("@babel/types").getBindingIdentifiers(t.type === "FunctionDeclaration" ? { ...t, params: [], body: { type: "BlockStatement", body: [] } } : t)).filter((n) => sc[n]));
  const usedAfter = declared.filter((n) => sc[n].referencePaths.some((r) => r.node.start > end)); const bad = declared.filter((n) => sc[n].constantViolations.some((r) => r.node.start > end)); if (bad.length) throw new Error("reassigned after the cut: " + bad);
  return { ...h, early, i: stmtOf[h.component], start, end, declared: [...new Set(declared)], usedAfter: [...new Set(usedAfter)], params: src.slice(fn.params[0]?.start ?? 0, fn.params.at(-1)?.end ?? 0), paramNames: fn.params[0] ? Object.keys(rq("@babel/types").getBindingIdentifiers(fn.params[0])) : [], text: src.slice(start, end) };
});
const inHook = (at) => hooks.find((h) => at >= h.start && at < h.end);
// ── the core: every top-level piece the hooks need, and what those need ──
const move = new Set(); const q = CORE_ROOTS.map((n) => { if (stmtOf[n] == null) throw new Error("no root " + n); return stmtOf[n]; });
for (const n of Object.keys(uses)) if (!isImport(n) && uses[n].some((u) => inHook(u.at))) q.push(stmtOf[n]);
while (q.length) { const i = q.pop(); if (i == null || move.has(i)) continue; move.add(i); for (const n of Object.keys(uses)) if (!isImport(n) && uses[n].some((u) => u.top === i)) q.push(stmtOf[n]); }
for (const h of hooks) if (move.has(h.i)) throw new Error(h.component + " would itself be moved");
const moved = [...move].sort((a, b) => a - b); const from = (i) => body[i - 1].node.end;   // each piece carries the comments above it
const runs = []; for (const i of moved) { const r = runs.at(-1); if (r && r.to === i - 1) r.to = i; else runs.push({ from: i, to: i }); }
const pieces = runs.map((r, k) => ({ id: `core${k + 1}`, start: from(r.from), end: body[r.to].node.end, names: body.slice(r.from, r.to + 1).flatMap(names) }));
const inCore = (at) => pieces.some((p) => at >= p.start && at < p.end);
const coreNames = pieces.flatMap((p) => p.names); const coreExported = moved.flatMap((i) => (body[i].isExportNamedDeclaration() ? names(body[i]) : []));
for (const n of coreNames) if (B[n].constantViolations.some((r) => !inCore(r.node.start))) throw new Error("core name reassigned outside: " + n);
console.log("core pieces", pieces.length, "names", coreNames.length, "lines", pieces.reduce((a, p) => a + src.slice(p.start, p.end).split("\n").length, 0)); console.log(coreNames.join(" "));
for (const h of hooks) console.log(h.hook, "lines", h.text.split("\n").length, "declared", h.declared.length, "used by old drawing", h.usedAfter.length);
if (dry) process.exit(0);
// ── imports for a new file ──
const importsFor = (ok, extra = []) => { const out = []; for (const st of body) if (st.isImportDeclaration()) { const v = st.node.source.value; const sp = st.node.specifiers.filter((x) => uses[x.local.name].some((u) => ok(u.at))); if (!sp.length) continue;
  const def = sp.find((x) => x.type === "ImportDefaultSpecifier"), ns = sp.find((x) => x.type === "ImportNamespaceSpecifier"), nm = sp.filter((x) => x.type === "ImportSpecifier");
  out.push(`import ${[def && def.local.name, ns && `* as ${ns.local.name}`, nm.length && `{ ${nm.map((x) => (x.imported.name === x.local.name ? x.local.name : `${x.imported.name} as ${x.local.name}`)).join(", ")} }`].filter(Boolean).join(", ")} from "${v.replace(/^\.\//, "../")}";`); } return [...out, ...extra].join("\n"); };
const wrap = (list) => { const o = []; let l = "  "; for (const n of list) { if ((l + n).length > 150) { o.push(l.trimEnd()); l = "  "; } l += n + ", "; } o.push(l.trimEnd()); return o.join("\n"); };
const HEAD = (what) => `// ─── ENGINE: ${what} ───\n// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,\n// 23 Dec 2026). The old screens and the new app both run THIS code. The text\n// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.\n`;
const block = (id, text) => `/*@lift ${id}*/${text}/*@end ${id}*/`;
const usesReact = "";
fs.mkdirSync(path.join(outDir, "engine"), { recursive: true });
fs.writeFileSync(path.join(outDir, "engine/core.jsx"), HEAD("shared helpers and data hooks") + importsFor(inCore) + "\n\n" + pieces.map((p) => block(p.id, src.slice(p.start, p.end))).join("\n") + `\n\nexport {\n${wrap(coreNames.filter((n) => !coreExported.includes(n)))}\n};\n`);
for (const h of hooks) { const ok = (at) => at >= h.start && at < h.end; const need = coreNames.filter((n) => uses[n].some((u) => ok(u.at)));
  fs.writeFileSync(path.join(outDir, `engine/${h.file}`), HEAD(h.what) + importsFor(ok, need.length ? [`import {\n${wrap(need)}\n} from "./core";`] : []) + `\n\nexport function ${h.hook}(${h.params}) {${block(h.hook, h.text)}\n  return {\n${wrap(h.declared).replace(/^/gm, "  ")}\n  };\n}\n`); }
// ── App.jsx without them ──
const cuts = [...pieces.map((p) => ({ ...p, by: `\n/*@lifted ${p.id}: ${p.names.length > 6 ? p.names.slice(0, 5).join(", ") + ` and ${p.names.length - 5} more` : p.names.join(", ")} (engine/core.jsx)*/` })),
  ...hooks.map((h) => ({ id: h.hook, start: h.start, end: h.end, by: ((call) => (h.early ? `/*@lifted ${h.hook} (engine/${h.file})*/\n  const engine_ = ${call};\n  if (isDrawing(engine_)) return engine_;   // the piece drew something itself and stopped, as it did here\n  const {\n${wrap(h.usedAfter).replace(/^/gm, "  ")}\n  } = engine_;/*@back*/` : `/*@lifted ${h.hook} (engine/${h.file})*/\n  const {\n${wrap(h.usedAfter).replace(/^/gm, "  ")}\n  } = ${call};/*@back*/`))(`${h.hook}(${h.params ? `{ ${h.paramNames.join(", ")} }` : ""})`) }))].sort((a, b) => a.start - b.start);
let out = "", at = 0; for (const c of cuts) { out += src.slice(at, c.start) + c.by; at = c.end; } out += src.slice(at);
const outside = (a) => !inCore(a) && !inHook(a); const need = coreNames.filter((n) => uses[n].some((u) => outside(u.at)) && !coreExported.includes(n)); const needEx = coreExported.filter((n) => uses[n].some((u) => outside(u.at)));
const lastImport = body.filter((s) => s.isImportDeclaration() && s.node.end < cuts[0].start).at(-1).node.end; const add = `\n/*@engine*/${hooks.some((h) => h.early) ? '\nimport { isValidElement as isDrawing } from "react";' : ""}\nimport {\n${wrap([...need, ...needEx])}\n} from "./engine/core";\n${hooks.map((h) => `import { ${h.hook} } from "./engine/${h.file.replace(/\.jsx?$/, "")}";`).join("\n")}\n${coreExported.length ? `export {\n${wrap(coreExported)}\n} from "./engine/core";\n` : ""}/*@engine end*/`;
out = out.slice(0, lastImport) + add + out.slice(lastImport);
fs.writeFileSync(path.join(outDir, "App.jsx"), out); console.log("App.jsx", src.split("\n").length, "->", out.split("\n").length);
