// ─── THE LIFTER (S145-REDESIGN) ──────────────────────────────────────────────
// Moves logic out of an old screen file WORD FOR WORD, so the new app and the old
// one run the same code. It never edits what it moves: the old file keeps a
// "@lifted <id>" line where each piece was, and src/engine/appSource.js can put every
// piece back. src/engine/lift.test.js proves the result is the original, byte for byte.
//   App.jsx         -> src/engine/*.jsx
//   any other X.jsx -> X.engine.jsx beside it
// How to use it: docs/newapp/LIFTING.md. From the repo's root:
//   node scripts/diag/newapp/lift.mjs                         everything again; an unchanged tree stays unchanged
//   node scripts/diag/newapp/lift.mjs --only P14-displays     only that package's own files (never App.jsx)
//   ... --dry                                                 the same, only saying what would move
//   node scripts/diag/newapp/lift.mjs --look <file in src/>   what is in an old file and whether it can be lifted
//   node scripts/diag/newapp/lift.mjs --table                 the same for every old source in docs/newapp/PACKAGES.md
//   node scripts/diag/newapp/lift.mjs --from <App.jsx>        from a newer live App.jsx (after taking in main; then update lift.test.js)
// WHAT to lift: lift.json (the first ones) and every lift/<package>.json: a list of entries, or { "HOOKS": [...], "CORE_ROOTS": [...] }.
//   App.jsx     { component, hook, file, last, what }
//   both        "effects": 1 with "last": also the unnamed effect right after it
//               { component, inner, hook: "makeX" }: one handler inside the drawing; inner: "itsName" or { prop: "onClick", has: "words in it" }
//   other files { source, component, hook, last, what }  and/or  { source, helpers: ["name", ...] }
// App.jsx and src/engine/* are never merged by hand: whoever merges runs this again. Every other source belongs to
// one package, which commits the lifted file, its engine file and lift/<package>.sha.json.
import fs from "node:fs"; import path from "node:path"; import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Refusal, analyse, block, callBack, checkNames, cutOut, engineNameOf, exportsOf, hookText, importsFor, look, oneDown, pieceNote, plan, renderSource, wrap } from "./liftCore.mjs";
const args = process.argv.slice(2); const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] || stop(`${flag} needs a value`) : null);
const root = fileURLToPath(new URL("../../../", import.meta.url)), srcDir = path.join(root, "src"), LIFT = path.join(root, "scripts/diag/newapp/lift");
const { appSource, isLifted, putBack } = await import(new URL("../../../src/engine/appSource.js", import.meta.url).href);
const dry = args.includes("--dry"), from_ = after("--from"), only = after("--only"), lookAt = after("--look");
const read = (f) => fs.readFileSync(f, "utf8"), sha = (t) => createHash("sha256").update(t).digest("hex"), lines = (t) => t.split("\n").length;
const inSrc = (f) => f.replace(/^(\.\/)?src\//, "");
function stop(sentence) { console.error(`REFUSED  ${sentence}\nNothing was written.`); process.exit(1); }
const orStop = (who, work) => { try { return work(); } catch (e) { if (e instanceof Refusal) stop(`${who}: ${e.message}`); throw e; } };

// The guard's own two tests, read from the guard, so this never says something else than it does.
const guardText = read(path.join(root, ".github/scripts/junid-approved-guard.sh"));
const guardedPath = new RegExp(/GUARDED_PATHS='(.*)'/.exec(guardText)[1]), guardedWords = new RegExp(/CONTENT_PATTERN='(.*)'/.exec(guardText)[1]);
const isGuarded = (source) => guardedPath.test(`src/${source}`);
const namesGuarded = (text) => text.split("\n").some((l) => !/^\s*(\/\/|\*|\/\*|#)/.test(l) && guardedWords.test(l));

if (lookAt) {
  const file = inSrc(lookAt); const whole = file === "App.jsx" ? appSource() : wholeNow(file).whole; const rows = look(whole);
  if (args.includes("--json")) { console.log(JSON.stringify({ file, lines: lines(whole), guarded: isGuarded(file), rows: rows.map(({ text, ...r }) => ({ ...r, words: !!text && namesGuarded(text) })) })); process.exit(0); }
  console.log(`src/${file}, ${lines(whole)} lines${isGuarded(file) ? "\nGUARDED FILE: it may not change, not even by a lift, without the owner's word (.github/scripts/junid-approved-guard.sh)." : ""}`);
  if (!rows.length) console.log("No component with a drawing in here. Its functions can be imported if they are exported; if not, use an entry with \"helpers\".");
  for (const r of rows) {
    if (r.ownHook) { console.log(`\n${r.name}  lines ${r.from}-${r.to}\n  a hook of its own, ${r.exported ? "exported: import it" : `not exported: "helpers": ["${r.name}"] makes it shareable`}`); continue; }
    console.log(`\n${r.name}  lines ${r.from}-${r.to}\n  parameters     ${r.params || "none"}\n  drawing starts ${r.drawing ? `line ${r.drawing}` : "not found"}\n  early returns  ${r.early.length ? r.early.map((x) => `line ${x.replace(" null", " (null: draws nothing)").replace(" drawing", " (a drawing)").replace(" portal", " (a drawing elsewhere on the page)").replace(" other", " (NOT a drawing)")}`).join(", ") : "none"}`);
    if (!r.last) { console.log(`  lift           ${r.why === "only draws, nothing to lift" ? r.why : `NO: ${r.why}`}`); continue; }
    console.log(`  lift           yes, with "last": "${r.last}" (its first ${r.lines} lines, to line ${r.lastLine})`);
    if (r.upTo) console.log(`  or further     "last": "${r.upTo.last}", to line ${r.upTo.line}: takes pieces of the drawing along`);
    if (r.moves.length) console.log(`  moves along    ${r.moves.join(", ")}`);
    if (r.short) console.log("  note           some hooks stay behind in the old component, after that line");
    if (r.first) console.log(`  a later "last" ${r.first}`);
    if (r.stay.length) console.log(`  stays          what runs when the file loads, at line ${r.stay.join(", ")}: the new app does not get it`);
    if (!isGuarded(file) && namesGuarded(r.text)) console.log("  guard          the moved lines name requests, targets or policy: the pull request will need the owner's label");
  }
  process.exit(0);
}

if (args.includes("--table")) {   // every old source named in PACKAGES.md, as the table in LIFTING.md
  const of = new Map(); let pkg = ""; const missing = [];
  for (const l of read(path.join(root, "docs/newapp/PACKAGES.md")).split("\n")) { pkg = /^## (\S+)/.exec(l)?.[1] || pkg; if (/Old code to call/.test(l)) for (const m of l.matchAll(/`src\/([^`]+\.jsx)`/g)) if (!/^(next|engine)\/|^App\.jsx/.test(m[1])) of.set(m[1], [...(of.get(m[1]) || []), pkg.split("-")[0]]); }
  console.log("| File in src/ | Package | Component | Lines | Drawing at | \"last\" | Moves | Early returns | Lift |\n|---|---|---|---|---|---|---|---|---|"); const plain = [];
  for (const [file, by] of of) {
    if (!fs.existsSync(path.join(srcDir, file))) { missing.push(file); continue; }
    const rows = look(wholeNow(file).whole).filter((r) => !r.ownHook), big = rows.filter((r) => (r.last ? r.lines >= 10 : r.why !== "only draws, nothing to lift"));
    if (!big.length) { plain.push(`${file} (${by})`); continue; }
    for (const r of big) console.log(`| ${file} | ${by.join(" ")} | ${r.name} | ${r.from}-${r.to} | ${r.drawing || "-"} | ${r.last || "-"}${r.upTo ? ` (or ${r.upTo.last}, ${r.upTo.line})` : ""} | ${r.last ? r.lines : "-"} | ${r.early.join(", ") || "-"} | ${!r.last ? `NO: ${r.why}` : isGuarded(file) ? "GUARDED: never lifted, see BUILDING.md" : namesGuarded(r.text) ? "yes, needs the owner's label" : "yes"}${r.last && r.first ? `. A later "last": ${r.first}` : ""} |`);
  }
  console.log(`\nNo piece of 10 lines or more in: ${plain.join(", ")}.`); if (missing.length) console.log(`Named in PACKAGES.md but not there: ${missing.join(", ")}.`);
  process.exit(0);
}

// ── what to lift ──
const HOOKS = [], CORE_ROOTS = [], SOURCES = new Map();   // source -> { by: entry file, hooks, helpers }
const entryFiles = [path.join(LIFT, "../lift.json"), ...(fs.existsSync(LIFT) ? fs.readdirSync(LIFT).filter((x) => x.endsWith(".json") && !x.endsWith(".sha.json")).sort().map((x) => path.join(LIFT, x)) : [])];
if (only && !entryFiles.some((f) => path.basename(f) === `${only}.json`)) stop(`there is no scripts/diag/newapp/lift/${only}.json`);
for (const f of entryFiles) {
  const by = path.basename(f, ".json"); let j; try { j = JSON.parse(read(f)); } catch (e) { stop(`${by}.json is not valid JSON: ${e.message}`); } if (Array.isArray(j)) j = { HOOKS: j };
  for (const h of j.HOOKS || []) {
    if (h.component && !(h.inner ? /^make[A-Z]\w*$/ : /^use[A-Z]\w*$/).test(h.hook || "")) stop(`${by}.json: the hook of ${h.component} must have a name like ${h.inner ? "makeThing (it is a handler: \"inner\")" : "useThingEngine"}`);
    const same = (x) => x.hook === h.hook || (x.component === h.component && !x.inner && !h.inner);
    if (!h.component && !(h.source && h.helpers)) stop(`${by}.json: an entry needs a component, or a source with helpers`);
    if (!h.source || inSrc(h.source) === "App.jsx") { const twin = HOOKS.find((x) => same(x) || x.file === h.file); if (twin) stop(`${by}.json: ${h.hook} shares its component, name or file with ${twin.hook}`); if (!/^\w+\.jsx$/.test(h.file || "") || h.file === "core.jsx") stop(`${by}.json: ${h.hook} needs a "file" for src/engine/, such as returns.jsx`); HOOKS.push(h); CORE_ROOTS.push(...(h.helpers || []).filter((n) => !CORE_ROOTS.includes(n))); continue; }
    const s = path.posix.normalize(inSrc(h.source));
    if (s.startsWith("..") || /^(next|engine)\//.test(s) || !/\.jsx?$/.test(s) || /\.(engine|test)\.jsx?$/.test(s)) stop(`${by}.json: "${h.source}" is not an old screen file in src/`);
    if (by === "lift") stop(`${s} belongs to one package: put its entry in lift/<package>.json`);
    if (!fs.existsSync(path.join(srcDir, s))) stop(`${by}.json: src/${s} does not exist`);
    if (h.file && h.file !== engineNameOf(path.basename(s))) stop(`${by}.json: ${h.hook || s} moves to ${engineNameOf(path.basename(s))}; leave "file" out`);
    const has = SOURCES.get(s) || { by, hooks: [], helpers: [] }; SOURCES.set(s, has);
    if (has.by !== by) stop(`src/${s} is named by two packages, ${has.by} and ${by}. Every old file belongs to exactly one (docs/newapp/PACKAGES.md).`);
    if (h.component) { if (has.hooks.some(same)) stop(`${by}.json: ${h.component} or ${h.hook} is there twice for ${s}`); has.hooks.push(h); }
    has.helpers.push(...(h.helpers || []));
  }
  for (const n of j.CORE_ROOTS || []) if (!CORE_ROOTS.includes(n)) CORE_ROOTS.push(n);
}
const writes = [];   // nothing is written before everything is accepted

// ── App.jsx ──
if (!only) {
  const src = from_ ? read(from_) : appSource();
  if (!from_) { const want = /LIVE_APP_SHA256 = "(\w+)"/.exec(read(path.join(srcDir, "engine/lift.test.js")))[1]; if (sha(src) !== want) stop(`App.jsx put back together is not the live file: ${sha(src)}`); }
  orStop("App.jsx", () => {
    const A = analyse(src); const P = plan(A, HOOKS, { app: true, roots: CORE_ROOTS }); const { hooks, pieces, inHook, inCore, coreNames, coreExported } = P; const { body, uses } = A;
    console.log("App.jsx: core pieces", pieces.length, "names", coreNames.length, "lines", pieces.reduce((a, p) => a + lines(src.slice(p.start, p.end)), 0)); if (dry) console.log(coreNames.join(" "));
    for (const h of hooks) console.log(" ", h.hook, "lines", lines(h.text), "declared", h.declared.length, "used by old drawing", h.usedAfter.length);
    // What the owner's guard would see, by name and line of the whole App.jsx.
    const told = (name, start, end) => { const at0 = lines(src.slice(0, start)); src.slice(start, end).split("\n").forEach((l, i) => { if (namesGuarded(l)) console.log(`  GUARD ${name}, line ${at0 + i}: ${l.trim().slice(0, 140)}`); }); };
    if (dry) { for (const h of hooks) told(h.hook, h.start, h.end); for (const i of P.moved) told(P.A.names(body[i]).join(" ") || "runs at load", body[i].node.start, body[i].node.end); }
    const HEAD = (what) => `// ─── ENGINE: ${what} ───\n// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,\n// 23 Dec 2026). The old screens and the new app both run THIS code. The text\n// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.\n`;
    const imports = (ok, extra = []) => [...importsFor(P, ok, oneDown), ...extra].join("\n"); const made = [];
    made.push(["core.jsx", HEAD("shared helpers and data hooks") + imports(inCore) + "\n\n" + pieces.map((p) => block(p.id, p.text)).join("\n") + `\n\nexport {\n${wrap(coreNames.filter((n) => !coreExported.includes(n)))}\n};\n`]);
    for (const h of hooks) { const ok = (at) => (at >= h.start && at < h.end) || (at >= h.range[0] && at < h.range[1]); const need = coreNames.filter((n) => uses[n].some((u) => ok(u.at)));
      made.push([h.file, HEAD(h.what) + imports(ok, need.length ? [`import {\n${wrap(need)}\n} from "./core";`] : []) + "\n\n" + hookText(h, !h.onlyJsx)]); }
    const cuts = [...pieces.map((p) => ({ start: p.start, end: p.end, by: pieceNote(p, "engine/core.jsx") })), ...hooks.map((h) => ({ start: h.start, end: h.end, by: callBack(h, `engine/${h.file}`, !h.onlyJsx) }))].sort((a, b) => a.start - b.start);
    const outside = (a) => !inCore(a) && !inHook(a); const need = coreNames.filter((n) => uses[n].some((u) => outside(u.at)) && !coreExported.includes(n)); const needEx = coreExported.filter((n) => uses[n].some((u) => outside(u.at)));
    const at = body.filter((s) => s.isImportDeclaration() && s.node.end < cuts[0].start).at(-1).node.end;
    const add = `\n/*@engine*/${hooks.some((h) => h.early && h.onlyJsx) ? '\nimport { isValidElement as isDrawing } from "react";' : ""}\nimport {\n${wrap([...need, ...needEx])}\n} from "./engine/core";\n${hooks.map((h) => `import { ${h.hook} } from "./engine/${h.file.replace(/\.jsx?$/, "")}";`).join("\n")}\n${coreExported.length ? `export {\n${wrap(coreExported)}\n} from "./engine/core";\n` : ""}/*@engine end*/`;
    const out = cutOut(src, [{ start: at, end: at, by: add }, ...cuts]);
    for (const [f, text] of made) checkNames(A, text, `src/engine/${f}`);
    const now = checkNames(A, out, "App.jsx"); if (String(exportsOf(now)) !== String(exportsOf(A))) throw new Refusal("its exports would change.");
    if (putBack(out, made.map((m) => m[1])) !== src) throw new Refusal("put back together it would not be the same text.");
    for (const [f, text] of made) writes.push([path.join(srcDir, "engine", f), text]);
    writes.push([path.join(srcDir, "App.jsx"), out]); console.log("  App.jsx", lines(src), "->", lines(out));
  });
}

// ── every other source ──
const packages = [...new Set([...entryFiles.slice(1).map((f) => path.basename(f, ".json"))])].filter((p) => !only || p === only);
const shaFile = (by) => path.join(LIFT, `${by}.sha.json`), recordOf = (by) => (fs.existsSync(shaFile(by)) ? JSON.parse(read(shaFile(by))) : {});
/** The old file as it was before any lift. fresh: it is there unlifted (never lifted, or main's file was just put back). */
function wholeNow(s) {
  const file = path.join(srcDir, s); if (!fs.existsSync(file)) stop(`src/${s} does not exist`); const left = read(file); if (!isLifted(left)) return { whole: left, fresh: true };
  const engine = path.join(srcDir, engineNameOf(s)); if (!fs.existsSync(engine)) stop(`src/${s} was lifted, but its engine file is missing: ${engineNameOf(s)}`);
  try { return { whole: putBack(left, [read(engine)]), fresh: false }; } catch (e) { return stop(`src/${s}: ${e.message}`); }
}
for (const by of packages) {
  const old = recordOf(by), now = {};
  for (const s of Object.keys(old)) if (SOURCES.get(s)?.by !== by && fs.existsSync(path.join(srcDir, s)) && !wholeNow(s).fresh) stop(`src/${s} is still lifted, but ${by}.json no longer names it. Put the old file back first (docs/newapp/LIFTING.md, "Undo").`);
  for (const [s, e] of SOURCES) if (e.by === by) orStop(`src/${s}`, () => {
    const { whole, fresh } = wholeNow(s); const name = path.basename(s), hash = sha(whole);
    if (!fresh && hash !== old[s]) stop(`src/${s} put back together is not the file it was taken from: somebody changed it, or main did, after the lift. Put the wanted whole file in its place (git checkout origin/main -- src/${s}) and run this again.`);
    const engineFile = path.join(srcDir, engineNameOf(s)); if (fresh && fs.existsSync(engineFile) && !read(engineFile).startsWith("// ─── ENGINE of ")) stop(`src/${engineNameOf(s)} exists already and is not the lifter's`);
    if (isGuarded(s) && !dry && !old[s] && !args.includes("--owner-said-yes")) stop(`src/${s} is a guarded file (.github/scripts/junid-approved-guard.sh). It may not change without the owner's word, not even by a lift. --dry shows what would move.`);
    const A = analyse(whole), P = plan(A, e.hooks, { roots: e.helpers }), r = renderSource(P, name);
    checkNames(A, r.engine, engineNameOf(name)); const after_ = checkNames(A, r.old, name);
    if (String(exportsOf(after_)) !== String(exportsOf(A))) throw new Refusal("its exports would change.");
    if (putBack(r.old, [r.engine]) !== whole) throw new Refusal("put back together it would not be the same text.");
    console.log(`src/${s} (${by}): ${lines(whole)} -> ${lines(r.old)} lines, ${engineNameOf(name)} ${lines(r.engine)}${!old[s] ? ", new" : hash !== old[s] ? ", from a newer old file" : ""}`);
    for (const h of P.hooks) if (h.inner) console.log(`  ${h.hook}: ${lines(h.text)} lines, a handler inside the drawing, takes ${h.usedAfter.join(", ") || "nothing"}`); else console.log(`  ${h.hook}: ${lines(h.text)} lines, ${h.declared.length} names, the old drawing uses ${h.usedAfter.length}${h.early ? `, ${h.early} early return${h.early > 1 ? "s" : ""} (look at engineReady)` : ""}`);
    if (P.coreNames.length) console.log(`  moves along: ${P.coreNames.join(", ")}`);
    if (P.stay.length) console.log(`  stays: what runs when the file loads, line ${P.stay.join(", ")}. The new app does not get it.`);
    if (isGuarded(s)) console.log("  GUARD: this path is guarded. The pull request needs the owner's label.");
    else if (namesGuarded(P.hooks.map((h) => h.text).concat(P.pieces.map((p) => whole.slice(p.start, p.end))).join("\n"))) console.log("  GUARD: moved lines name requests, targets or policy. The pull request needs the owner's label.");
    now[s] = hash; writes.push([engineFile, r.engine], [path.join(srcDir, s), r.old]);
  });
  if (Object.keys(now).length || Object.keys(old).length) writes.push([shaFile(by), JSON.stringify(now, null, 1) + "\n"]);
}
let n = 0; if (!dry) for (const [f, text] of writes) if (!fs.existsSync(f) || read(f) !== text) { fs.writeFileSync(f, text); n += 1; console.log("wrote", path.relative(root, f)); }
console.log(dry ? "Dry run: nothing was written." : n ? `${n} files written.` : "Nothing changed.");
