// node scripts/split/split-app.mjs [--dry]
// Moves whole screens out of src/App.jsx into files of their own, fetched on demand (S161 round three, phase B).
// MECHANICAL: every declaration is moved as it is written, comments and all; only `export`, relative paths and the import
// lines change. Run it on a merged App.jsx; it refuses rather than guess. It can be run again after `git checkout src/App.jsx`.
//
//   src/App.jsx            the app itself, Home, sign-in, the routes, and one lazyScreen line per screen
//   src/screens/base.jsx   what the app AND a screen use          (App → base, screens → base)
//   src/screens/shared.jsx what two or more screens use, not App  (screens → shared → base)
//   src/screens/<X>.jsx    a screen and everything only it uses   (default export = the screen)
//   src/screens/parked.jsx declarations nothing reaches (kept, imported by nobody)
//   src/screens/order.json the order App.jsx had, for src/testing/appSource.cjs (the pin tests read App.jsx as one text)
//
// WHY NO CIRCLES ARE POSSIBLE: a declaration is filed by the SET of roots that reach it. Whatever it uses is reached by at
// least the same roots, so an arrow only ever points to the same file or down the list above.
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("../../", import.meta.url)); process.chdir(ROOT);
const require = createRequire(import.meta.url), { parse } = require("@babel/parser"), traverse = require("@babel/traverse").default;
const DRY = process.argv.includes("--dry"), DIR = "src/screens";
const SCREENS = ["AssistantView", "WarehouseView", "AdminView", "AiStudioView", "InsightsView", "SourceView", "CustomerView", "CustomersView", "BroadcastGroupsView", "ReturnsView", "TvWithAutoCollect"];
const FALLBACK = { TvWithAutoCollect: '{ fallback: <div style={{ minHeight: "100vh", background: "#000" }} /> }' };   // the TV board is chrome-free: black, never a frame
const stop = (m) => { console.error("split-app: " + m); process.exit(1); };

const src = fs.readFileSync("src/App.jsx", "utf8"), read = (code) => parse(code, { sourceType: "module", plugins: ["jsx"] });
if (fs.existsSync(DIR + "/base.jsx")) stop(`${DIR}/base.jsx is already there. Undo first: git checkout src/App.jsx && rm -r ${DIR}`);
const program = (code) => { let p; traverse(read(code), { Program(x) { p = x; x.stop(); } }); return p; };
const P = program(src), S = P.scope, body = P.get("body");
const eol = (i) => { const n = src.indexOf("\n", i); return n < 0 ? src.length : n + 1; };

// 1. The declarations, each with the comments above it.
const imports = [], decls = []; let from = 0;
for (const s of body) {
  const end = eol(s.node.end);
  if (s.isImportDeclaration()) { s.node.above = src.slice(from, s.node.start).trim(); imports.push(s.node); from = end; continue; }
  const inner = s.isExportNamedDeclaration() || s.isExportDefaultDeclaration() ? s.get("declaration") : s;
  if (inner.isVariableDeclaration() && inner.node.declarations.some((d) => d.id.type !== "Identifier")) stop(`line ${s.node.loc.start.line}: a destructured top-level const`);
  const names = inner.isVariableDeclaration() ? inner.node.declarations.map((d) => d.id.name) : inner.node.id ? [inner.node.id.name] : [];
  decls.push({ names, name: names[0] || `(line ${s.node.loc.start.line})`, a: from, head: s.node.start, start: s.node.start, end: s.node.end, b: end, exported: s.isExportNamedDeclaration(), isDefault: s.isExportDefaultDeclaration(), deps: new Set(), uses: new Set(), line: s.node.loc.start.line });
  from = end;
}
const own = new Map(); for (const d of decls) for (const n of d.names) own.set(n, d);
const at = (pos) => decls.find((d) => pos >= d.start && pos < d.end), importNames = new Set(imports.flatMap((i) => i.specifiers.map((x) => x.local.name)));
const written = [];
for (const [n, b] of Object.entries(S.bindings)) for (const r of [...b.referencePaths, ...b.constantViolations]) {
  const u = at(r.node.start); if (!u) continue;
  if (own.has(n)) { if (own.get(n) !== u) u.deps.add(own.get(n)); if (b.constantViolations.includes(r)) written.push([n, u]); } else if (importNames.has(n)) u.uses.add(n);
}
for (const s of [...SCREENS, "App"]) if (!own.has(s)) stop(`App.jsx has no ${s}`);

// 2. Who reaches what. A screen's own name is a wall: nobody reaches through it (they load it).
const isScreen = (d) => SCREENS.includes(d.name), users = new Map(decls.map((d) => [d, new Set()]));
const reach = (root, tag) => { const go = (d) => { if (users.get(d).has(tag)) return; users.get(d).add(tag); for (const x of d.deps) if (!isScreen(x)) go(x); }; go(root); };
for (const s of SCREENS) reach(own.get(s), s);
reach(own.get("App"), "App");
// Bare statements (a listener, an injected style): with what they use, else in App.jsx, where they run at start as today.
const file = (d) => { const u = [...users.get(d)]; if (!u.length) return "parked"; if (u.length === 1) return u[0]; return u.includes("App") ? "base" : "shared"; };
for (const d of decls) d.file = file(d);
for (const d of decls) if (!d.names.length) { const f = [...new Set([...d.deps].map((x) => x.file))].filter((x) => x !== "base" && x !== "shared"); if (f.length > 1) stop(`line ${d.line}: a bare statement used by ${f}`); const i = decls.indexOf(d); d.file = f[0] || (d.deps.size ? [...d.deps][0].file : "App"); if (!d.deps.size && /createElement\("style"\)|keyframes/.test(src.slice(d.start, d.end))) d.file = decls[i - 1].file; }
// …and what such a statement uses must be reachable from where it landed.
for (const [n, u] of written) if (u.file !== own.get(n).file) stop(`${n} is written in ${u.name} (${u.file}) but lives in ${own.get(n).file}: a file cannot write another file's variable`);
const LEVEL = { base: 0, shared: 1 }, level = (f) => LEVEL[f] ?? (f === "parked" ? 9 : 2);
for (const d of decls) for (const x of d.deps) if (x.file !== d.file && !isScreen(x) && level(x.file) >= level(d.file)) stop(`${d.name} (${d.file}) uses ${x.name} (${x.file})`);

// 3. The text of each file.
const files = new Map(), needs = new Map(); for (const d of decls) { if (!files.has(d.file)) files.set(d.file, []); files.get(d.file).push(d); }
for (const d of decls) for (const x of d.deps) if (x.file !== d.file && !isScreen(x)) { const k = needs.get(d.file) || new Map(); if (!k.has(x.file)) k.set(x.file, new Set()); k.get(x.file).add([...x.names].find((n) => new RegExp(`(?<![\\w$])${n.replace("$", "\\$")}(?![\\w$])`).test(src.slice(d.start, d.end))) || x.name); needs.set(d.file, k); }
// A const with several names: hand over each one that is used.
for (const d of decls) for (const n of Object.keys(S.bindings)) { const x = own.get(n); if (!x || x.names.length < 2 || x.file === d.file || !d.deps.has(x)) continue; if (S.bindings[n].referencePaths.some((r) => at(r.node.start) === d)) needs.get(d.file).get(x.file).add(n); }
const wanted = new Set([...needs.values()].flatMap((m) => [...m.values()].flatMap((s) => [...s])));
const up = (p) => (p.startsWith("./") ? "../" + p.slice(2) : p.startsWith("../") ? "../" + p : p);
// Relative paths inside the moved code: import("./x") and new URL("./x", import.meta.url).
const inner = []; traverse(read(src), { CallExpression(p) { if (p.node.callee.type === "Import") inner.push(p.node.arguments[0]); }, NewExpression(p) { if (p.node.callee.name === "URL" && /import\.meta/.test(src.slice(p.node.start, p.node.end))) inner.push(p.node.arguments[0]); }, ImportExpression(p) { inner.push(p.node.source); } });
const usedIn = new Map([...files].map(([f, l]) => [f, new Set(l.flatMap((d) => [...d.uses]))]));
// A comment above an import goes with it: to App.jsx when App still has the import, else to the first file that does.
const noteHome = (i) => ["App", ...files.keys()].find((f) => i.specifiers.some((x) => usedIn.get(f).has(x.local.name))) || "App";
const importsFor = (f) => { const used = usedIn.get(f), out = [];
  for (const i of imports) { if (i.above && noteHome(i) === f) out.push(i.above); const p = f === "App" ? i.source.value : up(i.source.value); if (!i.specifiers.length) { if (f === "App") out.push(src.slice(i.start, i.end)); continue; }
    const k = i.specifiers.filter((x) => used.has(x.local.name)); if (!k.length) continue;
    if (f === "App" && k.length === i.specifiers.length) { out.push(src.slice(i.start, i.end)); continue; }
    const def = k.filter((x) => x.type === "ImportDefaultSpecifier").map((x) => x.local.name), ns = k.filter((x) => x.type === "ImportNamespaceSpecifier").map((x) => `* as ${x.local.name}`), nm = k.filter((x) => x.type === "ImportSpecifier").map((x) => (x.imported.name === x.local.name ? x.local.name : `${x.imported.name} as ${x.local.name}`));
    out.push(`import ${[...def, ...ns, ...(nm.length ? [`{ ${nm.join(", ")} }`] : [])].join(", ")} from "${p}";`); }
  for (const [g, names] of [...(needs.get(f) || [])].sort((a, b) => level(b[0]) - level(a[0]))) out.push(`import { ${[...names].sort((a, b) => own.get(a).a - own.get(b).a).join(", ")} } from "${f === "App" ? "./screens/" : "./"}${g}.jsx";`);
  return out.join("\n"); };
const text = (d) => { let t = src.slice(d.a, d.b); const root = isScreen(d);
  if (d.file !== "App") for (const q of inner.filter((q) => q.type === "StringLiteral" && q.start >= d.start && q.end <= d.end).sort((a, b) => b.start - a.start)) t = t.slice(0, q.start - d.a) + JSON.stringify(up(q.value)) + t.slice(q.end - d.a);
  const i = d.head - d.a; if (d.file === "App" || !d.names.length) return t;
  if (d.exported && !root) return t; if (d.exported && root) return t + `export default ${d.name};\n`;
  if (root) return t.slice(0, i) + "export " + t.slice(i) + `export default ${d.name};\n`;
  return d.names.some((n) => wanted.has(n)) ? t.slice(0, i) + "export " + t.slice(i) : t; };
const HEAD = { base: "What the app itself and at least one screen use. Moved out of App.jsx by scripts/split/split-app.mjs.", shared: "What two or more screens use and the app itself does not. Moved out of App.jsx by scripts/split/split-app.mjs.", parked: "Declarations nothing in the app reaches, kept as they were. Imported by nobody. Moved out of App.jsx by scripts/split/split-app.mjs." };
const out = new Map();
for (const f of files.keys()) { if (f === "App") continue; out.set(`${DIR}/${f}.jsx`, `// ${HEAD[f] || `${f} and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.`}\n${importsFor(f)}\n\n${files.get(f).map(text).join("").replace(/^\n+/, "")}`); }
// App.jsx: its imports (comments between them kept where the import below them stays), its own declarations, and the lazy lines.
const lazyAt = files.get("App").filter((d) => /= lazyScreen\(/.test(src.slice(d.start, d.end))).pop(); if (!lazyAt) stop("no lazyScreen line in App.jsx to put the new ones after");
const lazy = `// The screens that were written in this file (scripts/split/split-app.mjs).\n${SCREENS.map((s) => `const ${s} = lazyScreen(() => import("./screens/${s}.jsx"), "${s}"${FALLBACK[s] ? `, ${FALLBACK[s]}` : ""});`).join("\n")}\n`;
out.set("src/App.jsx", `${importsFor("App")}\n\n${files.get("App").map((d) => text(d) + (d === lazyAt ? lazy : "")).join("").replace(/^\n+/, "")}`);
out.set(`${DIR}/order.json`, "[\n" + decls.map((d) => JSON.stringify([d.name.startsWith("(") ? "" : d.name, d.exported ? 1 : 0])).join(",\n") + "\n]\n");

// 4. The check: every name each new file uses is there. (A name that was a browser global in App.jsx still is.)
const globals = new Set(Object.keys(S.globals)); let bytes = 0;
for (const [p, t] of out) { if (!p.endsWith(".jsx")) continue; let prog; try { prog = program(t); } catch (e) { stop(`${p} does not parse: ${e.message}`); }
  const bad = Object.keys(prog.scope.globals).filter((g) => !globals.has(g)); if (bad.length) stop(`${p} uses names it does not have: ${bad.join(", ")}`);
  console.log(`${String(Math.round(t.length / 1024)).padStart(5)} KB  ${p}`); bytes += t.length; }
const moved = decls.reduce((n, d) => n + (d.b - d.a), 0); console.log(`${decls.length} declarations, ${Math.round(moved / 1024)} KB, all placed; ${Math.round(bytes / 1024)} KB written`);
if (!DRY) { fs.mkdirSync(DIR, { recursive: true }); for (const [p, t] of out) fs.writeFileSync(path.join(ROOT, p), t); }
