// node scripts/split/check-move.mjs <the App.jsx from before the move>
// THE PROOF OF THE MOVE. Parses the old App.jsx and every new file, and fails unless:
//   1. every top-level statement of the old file, with the comments above it, is in exactly one new file, once, and its
//      text is identical but for an added `export` / `export default X;` line and "./x" written "../x" in an import path;
//   2. inside each new file the statements stand in their old order;
//   3. the new files hold nothing else, except the lazyScreen lines, the file's own heading and imports;
//   4. every import a statement used still brings the same name from the same file, what comes from another new file is
//      really exported there, and imports made only for their effect (css) are still in App.jsx in the same order (a style
//      sheet App.jsx now names itself is listed; the whole order is held by src/styles/firstLoadStyles.test.js);
//   5. no file writes another file's variable, and no new file is part of an import circle with another new file.
// Then it lists everything that RUNS while a file loads (a bare statement, or a const whose value is made by a call), with
// the file it now runs in, so each can be judged by a person.
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("../../", import.meta.url)), SRC = path.join(ROOT, "src"), DIR = path.join(SRC, "screens");
const require = createRequire(import.meta.url), { parse } = require("@babel/parser"), traverse = require("@babel/traverse").default;
const fails = []; const bad = (m) => fails.push(m);

/** One file → its imports and its statements, each with the text from the end of the one before it. */
function read(file, code) {
  const ast = parse(code, { sourceType: "module", plugins: ["jsx"] });
  const eol = (i) => { const n = code.indexOf("\n", i); return n < 0 ? code.length : n + 1; };
  const paths = [];                       // the string of every relative import path inside a statement
  let scope;
  traverse(ast, {
    Program(p) { scope = p.scope; },
    CallExpression(p) { if (p.node.callee.type === "Import" && p.node.arguments[0].type === "StringLiteral") paths.push(p.node.arguments[0]); },
    ImportExpression(p) { if (p.node.source.type === "StringLiteral") paths.push(p.node.source); },
    NewExpression(p) { if (p.node.callee.name === "URL" && p.node.arguments[0]?.type === "StringLiteral" && /import\.meta/.test(code.slice(p.node.start, p.node.end))) paths.push(p.node.arguments[0]); },
  });
  const imports = [], list = []; let from = 0;
  for (const n of ast.program.body) {
    const end = eol(n.end);
    if (n.type === "ImportDeclaration") imports.push(n);
    else {
      let text = code.slice(from, end);
      for (const q of paths.filter((q) => q.start >= n.start && q.end <= n.end).sort((a, b) => b.start - a.start)) text = text.slice(0, q.start - from) + `«${target(file, q.value)}»` + text.slice(q.end - from);
      const inner = n.declaration && n.type.startsWith("Export") ? n.declaration : n;
      const names = inner.type === "VariableDeclaration" ? inner.declarations.map((d) => d.id.name) : inner.id ? [inner.id.name] : [];
      list.push({ n, inner, names, text, line: n.loc.start.line, start: n.start, end: n.end, exported: n.type === "ExportNamedDeclaration" && !!n.declaration, isDefault: n.type === "ExportDefaultDeclaration", at: n.start - from, file });
    }
    from = end;
  }
  return { file, code, scope, imports, list };
}
/** An import path as the file it means, so "./x" in App.jsx and "../x" in screens/ compare equal. */
function target(file, p) { return p.startsWith(".") ? path.relative(SRC, path.resolve(path.dirname(file), p)) : p; }
/** A statement's text without the one thing the move may add. Blank lines around it are not text. */
const bare = (s, was) => { let t = s.text; if (s.exported && !was) t = t.slice(0, s.at) + t.slice(s.at).replace(/^export /, ""); return t.trim(); };
/** Nothing but comments and blank space, up to the start of a line: what a file's own heading may be. */
const heading = (t) => /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*$/.test(t);
const inOf = (x) => path.relative(SRC, x.file);

const old = read(path.join(SRC, "App.jsx"), fs.readFileSync(process.argv[2], "utf8"));
const news = [path.join(SRC, "App.jsx"), ...fs.readdirSync(DIR).filter((f) => f.endsWith(".jsx")).sort().map((f) => path.join(DIR, f))].map((f) => read(f, fs.readFileSync(f, "utf8")));

// 1-3. Every statement once, identical, in order, and nothing else.
const pool = news.flatMap((f) => f.list.map((s, i) => ({ ...s, i, f })));
const taken = new Set(), where = new Map();
for (const o of old.list) {
  const want = bare(o, true);
  // The first statement of a file has the file's own heading above it: that may be there, and nothing else ("async " is not).
  const same = (s) => { const t = bare(s, o.exported); return t === want || (s.i === 0 && t.endsWith(want) && heading(t.slice(0, -want.length))); };
  const hits = pool.filter((s) => !taken.has(s) && same(s));
  if (hits.length !== 1) { bad(`old line ${o.line} (${o.names[0] || "bare statement"}): found ${hits.length} times`); if (!hits.length) continue; }
  if (hits[0].exported && !o.exported) hits[0].added = true;
  taken.add(hits[0]); where.set(o, hits[0]);
}
for (const f of news) { let last = -1; for (const [o, s] of where) if (s.f === f) { if (s.i < last) bad(`${inOf(f)}: old line ${o.line} is out of order`); last = s.i; } }
const lazy = [], defaults = [];
for (const s of pool) if (!taken.has(s)) {
  const t = s.f.code.slice(s.start, s.end);
  if (inOf(s.f) === "App.jsx" && /^const (\w+) = lazyScreen\(\(\) => import\("\.\/screens\/\1\.jsx"\), "\1"(?:, \{ fallback: .+ \})?\);$/.test(t)) lazy.push(s.names[0]);
  else if (/^export default \w+;$/.test(t) && inOf(s.f) === `screens/${t.slice(15, -1)}.jsx`) defaults.push(t.slice(15, -1));
  else bad(`${inOf(s.f)} line ${s.line}: not in the old file: ${t.slice(0, 120)}`);
}
if (lazy.sort().join() !== defaults.sort().join()) bad(`lazy lines (${lazy}) and default exports (${defaults}) differ`);

// 4. Names: what each statement used from outside must still mean the same thing.
const meaning = (f, name) => { for (const i of f.imports) for (const x of i.specifiers) if (x.local.name === name) return `${target(f.file, i.source.value)}#${x.type === "ImportDefaultSpecifier" ? "default" : x.type === "ImportNamespaceSpecifier" ? "*" : x.imported.name}`; return null; };
const strip = (p) => p.replace(/\.(jsx|js)(?=#|$)/, "");
const homeOf = new Map(); for (const [o, s] of where) for (const n of o.names) homeOf.set(n, s);
let names = 0;
for (const f of news) for (const [n, b] of Object.entries(f.scope.bindings)) {
  const m = meaning(f, n), was = meaning(old, n), own = homeOf.get(n);
  names++;
  if (!m) { if (!f.list.some((s) => s.names.includes(n))) bad(`${inOf(f)}: ${n} is declared nowhere`); continue; }
  if (was) { if (strip(m) !== strip(was)) bad(`${inOf(f)}: ${n} means ${m}, was ${was}`); continue; }
  if (!own) { bad(`${inOf(f)}: imports ${n}, which the old file did not have`); continue; }
  if (strip(m) !== strip(`${inOf(own)}#${n}`) ) bad(`${inOf(f)}: ${n} comes from ${m}, but it lives in ${inOf(own)}`);
  if (!own.exported) bad(`${inOf(f)}: imports ${n}, which ${inOf(own)} does not export`);
  if (b.constantViolations.length) bad(`${inOf(f)}: writes ${n}, which lives in ${inOf(own)}`);
}
const globals = new Set(Object.keys(old.scope.globals));
for (const f of news) for (const g of Object.keys(f.scope.globals)) if (!globals.has(g)) bad(`${inOf(f)}: ${g} is not defined`);
const effect = (f) => f.imports.filter((i) => !i.specifiers.length).map((i) => target(f.file, i.source.value));
const added = effect(news[0]).filter((x) => !effect(old).includes(x));
if (effect(old).join() !== effect(news[0]).filter((x) => !added.includes(x)).join() || added.some((x) => !x.endsWith(".css"))) bad("the css imports in App.jsx changed");
for (const f of news.slice(1)) if (effect(f).length) bad(`${inOf(f)}: has an import for effect only`);

// 5. Import circles among the new files (a lazy import() is not one: it runs when a screen is opened).
const arrows = new Map(news.map((f) => [inOf(f), f.imports.map((i) => target(f.file, i.source.value)).filter((t) => news.some((g) => inOf(g) === t))]));
const visit = (n, trail) => { if (trail.includes(n)) { bad(`import circle: ${[...trail, n].join(" → ")}`); return; } for (const m of arrows.get(n)) visit(m, [...trail, n]); };
for (const n of arrows.keys()) visit(n, []);

// What runs while a file loads.
const calls = (s) => { let hit = null; const walk = (n) => { if (!n || typeof n !== "object" || hit) return; if (Array.isArray(n)) return n.forEach(walk); if (/^(Arrow)?Function|^ClassMethod|^ObjectMethod/.test(n.type || "")) return; if (["CallExpression", "NewExpression", "AssignmentExpression", "TaggedTemplateExpression", "UpdateExpression"].includes(n.type)) { hit = n; return; } for (const k of Object.keys(n)) if (!["loc", "leadingComments", "trailingComments", "innerComments", "extra"].includes(k)) walk(n[k]); }; walk(s.inner); return hit; };
console.log(`${old.list.length} old statements, ${where.size} placed once and identical; ${[...where.values()].filter((s) => s.added).length} gained \`export\`; ${lazy.length} lazy lines and ${defaults.length} default exports added; ${names} names checked`);
if (added.length) console.log(`style sheets App.jsx now names itself: ${added.join(", ")}`);
console.log("files: " + [...arrows].map(([n, a]) => `${n}${a.length ? ` → ${a.map((x) => path.basename(x, ".jsx")).join(", ")}` : ""}`).join(" | "));
console.log("\nRUNS WHILE LOADING");
for (const [o, s] of where) { if (/^(Function|Class)Declaration$/.test(o.inner.type)) continue; const c = calls(o); if (!c && o.names.length) continue; const t = old.code.slice(o.start, o.end).replace(/\s+/g, " "); if (!process.argv.includes("--all") && /^(?:export )?const \w+ = (?:Object\.freeze|new Set|new Map|lazyScreen|createContext|memo|React\.memo)\(/.test(t)) continue; console.log(`  old line ${o.line} → ${inOf(s)}${o.names.length ? "" : "  BARE"}: ${t.slice(0, 170)}`); }
// What the MOVED constants read while loading, beyond each other: names from other files, and the browser's own. A file
// fetched later reads them later, so each must be something that never changes after start.
const reads = new Map();
for (const f of news.slice(1)) {
  if (inOf(f) === "screens/parked.jsx") continue;
  traverse(parse(f.code, { sourceType: "module", plugins: ["jsx"] }), {
    Function(p) { p.skip(); }, ImportDeclaration(p) { p.skip(); }, ExportDefaultDeclaration(p) { p.skip(); },
    MetaProperty() { reads.set("import.meta", [...(reads.get("import.meta") || []), inOf(f)]); },
    ReferencedIdentifier(p) { const n = p.node.name; if (homeOf.has(n) || p.scope.getBinding(n)?.scope !== p.scope.getProgramParent() && p.scope.getBinding(n)) return; const m = meaning(f, n) || `browser: ${n}`; reads.set(m, [...new Set([...(reads.get(m) || []), path.basename(f.file, ".jsx")])]); },
  });
}
console.log("\nREAD WHILE LOADING, by moved files");
for (const [m, l] of [...reads].sort()) console.log(`  ${m}  (${l.join(", ")})`);
if (fails.length) { console.log(`\nFAILED (${fails.length})\n` + fails.slice(0, 60).map((x) => "  " + x).join("\n")); process.exit(1); }
console.log("\nTHE MOVE IS EXACT");
