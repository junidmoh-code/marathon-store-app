// ─── THE LIFTER'S WORKSHOP (S145-REDESIGN) ───────────────────────────────────
// What lift.mjs is made of. Nothing in here reads or writes a file: text goes in,
// text comes out, or a Refusal with a sentence that says why it cannot be done.
//   analyse(text)                  one old file, understood
//   plan(analysis, entries, opts)  what would move, or a Refusal
//   renderSource(plan, name)       the two texts for any old file except App.jsx
//   look(text)                     every component of a file, and whether it can be lifted
import { createRequire } from "node:module";
const rq = createRequire(import.meta.url);
const { parse } = rq("@babel/parser");
const traverse = rq("@babel/traverse").default;
const { getBindingIdentifiers } = rq("@babel/types");

export class Refusal extends Error {}
const refuse = (sentence) => { throw new Refusal(sentence); };
const idsOf = (node) => Object.keys(getBindingIdentifiers(node));
// A function statement declares its own name only, not its parameters.
const declares = (t) => (t.type === "FunctionDeclaration" ? [t.id.name] : /Declaration$/.test(t.type) ? idsOf(t) : []);
const isFn = (n) => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n?.type || "");

/** Every node under n, in order. `skip(node)` true: not that one, nor what is in it. */
function walk(n, visit, skip = () => false) {
  if (!n || typeof n !== "object") return;
  if (Array.isArray(n)) { for (const x of n) walk(x, visit, skip); return; }
  if (n.type) { if (skip(n)) return; visit(n); }
  for (const k of Object.keys(n)) if (k !== "loc" && !/omments$/.test(k)) walk(n[k], visit, skip);
}
const has = (n, test, skip) => { let yes = false; walk(n, (x) => { if (test(x)) yes = true; }, skip); return yes; };
const innerFn = (n) => /Function|ObjectMethod|ClassMethod|ClassPrivateMethod/.test(n.type);   // a return in there is not ours
const ownThis = (n) => /FunctionDeclaration|FunctionExpression|ObjectMethod|ClassDeclaration|ClassExpression/.test(n.type) && n.type !== "ArrowFunctionExpression";
const drawn = (n) => has(n, (x) => /^JSX(Element|Fragment)$/.test(x.type));

// ── understanding a file ─────────────────────────────────────────────────────
export function analyse(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  let prog; traverse(ast, { Program(p) { prog = p; p.stop(); } });
  const body = prog.get("body");
  const topOf = (p) => { let q = p; while (q.parentPath && !q.parentPath.isProgram()) q = q.parentPath; return q; };
  const names = (st) => { const d = st.node.declaration || st.node; if (d.id) return [d.id.name]; if (d.declarations) return idsOf(d); return []; };
  // where each top-level name is used: list of source positions
  const B = prog.scope.bindings; const uses = {};
  for (const [n, b] of Object.entries(B)) uses[n] = [...b.referencePaths, ...b.constantViolations].map((r) => ({ at: r.node.start, top: topOf(r).key }));
  const isImport = (n) => !!B[n].path.parentPath?.isImportDeclaration();
  const stmtOf = {}; body.forEach((s, i) => { if (!s.isImportDeclaration()) names(s).forEach((n) => { stmtOf[n] = i; }); });
  // statements that DO something when the file loads, instead of naming something
  const acts = body.map((s, i) => i).filter((i) => !/^(Import|Export|Function|Class|Variable|Empty)/.test(body[i].type));
  return { src, prog, body, names, B, uses, isImport, stmtOf, acts, globals: new Set(Object.keys(prog.scope.globals)) };
}

/** The function behind a top-level name: function X() {}, const X = () => {}, const X = memo(function () {}). */
function componentOf(A, name) {
  const i = A.stmtOf[name]; if (i == null) refuse(`there is no "${name}" at the top level of this file`);
  const st = A.body[i]; let p = st.isExportNamedDeclaration() || st.isExportDefaultDeclaration() ? st.get("declaration") : st;
  if (p.isVariableDeclaration()) {
    p = p.get("declarations").find((d) => d.node.id.name === name)?.get("init");
    if (p?.isCallExpression() && /^(React\.)?(memo|forwardRef)$/.test(A.src.slice(p.node.callee.start, p.node.callee.end))) p = p.get("arguments.0");
  }
  if (!p || !isFn(p.node)) refuse(`"${name}" is not a function`);
  if (p.node.body.type !== "BlockStatement") refuse(`"${name}" is only a drawing: there is nothing to move`);
  if (p.node.async || p.node.generator) refuse(`"${name}" is an async function or a generator, not a component`);
  return { i, fn: p.node, sc: p.scope.bindings };
}

// ── parameters: only what can be handed on and arrive the same ───────────────
const PURE = /^(StringLiteral|NumericLiteral|BooleanLiteral|NullLiteral|RegExpLiteral|BigIntLiteral|TemplateLiteral|TemplateElement|Identifier|MemberExpression|OptionalMemberExpression|ArrayExpression|ObjectExpression|ObjectProperty|SpreadElement|UnaryExpression|BinaryExpression|LogicalExpression|ConditionalExpression|FunctionExpression|ArrowFunctionExpression)$/;
// These are never undefined, whatever is in them, so the second default can never act.
const ALWAYS_SOMETHING = /^(ObjectExpression|ArrayExpression|NewExpression|FunctionExpression|ArrowFunctionExpression)$/;
/** true: this expression can be shown to never give undefined. */
const something = (e) => /^(NullLiteral|StringLiteral|NumericLiteral|BooleanLiteral|TemplateLiteral)$/.test(e?.type || "") || ALWAYS_SOMETHING.test(e?.type || "") || (e?.type === "LogicalExpression" && e.operator !== "&&" && something(e.right));
const endsReturning = (t) => t?.type === "ReturnStatement" || (t?.type === "BlockStatement" && endsReturning(t.body.at(-1))) || (t?.type === "TryStatement" && !t.finalizer && endsReturning(t.block) && endsReturning(t.handler?.body));
/** A default such as "= deviceStorage()": a function of this file, called with nothing, that never gives undefined. Then the second default never acts. */
function callThatGivesSomething(A, e) {
  if (e.type !== "CallExpression" || e.callee.type !== "Identifier" || e.arguments.length || A.stmtOf[e.callee.name] == null || A.B[e.callee.name].constantViolations.length) return false;
  let fn; const st = A.body[A.stmtOf[e.callee.name]].node, d = st.declaration || st;
  if (d.type === "FunctionDeclaration") fn = d; else fn = d.declarations?.find((x) => x.id.name === e.callee.name)?.init;
  if (!isFn(fn) || fn.async || fn.generator || fn.params.length) return false;
  if (fn.body.type !== "BlockStatement") return something(fn.body);
  const all = []; walk(fn.body, (n) => { if (n.type === "ReturnStatement") all.push(n.argument); }, innerFn);
  return endsReturning(fn.body) && all.every(something);
}
function parameters(A, fn, sc, who, inCut) {
  let text = A.src.slice(fn.params[0]?.start ?? 0, fn.params.at(-1)?.end ?? 0);
  const range = [fn.params[0]?.start ?? -1, fn.params.at(-1)?.end ?? -1];
  if (!fn.params.length) return { text: "", call: "", names: [], range };
  const no = (why) => refuse(`its parameters cannot be passed on unchanged: ${why}`);
  if (fn.params.length > 1) no("it takes more than one");
  let p = fn.params[0]; if (p.type === "AssignmentPattern") { if (p.right.type !== "ObjectExpression" || p.right.properties.length) no("the default for all of them is more than {}"); p = p.left; }
  let call;
  if (p.type === "Identifier") call = p.name;                    // function X(props): the very same object
  else if (p.type === "ObjectPattern") {
    // "...rest" is made new each time. The piece may not use it; then the hook simply does without it.
    const rest = p.properties.find((q) => q.type === "RestElement");
    if (rest) {
      if (sc[rest.argument.name].referencePaths.some((r) => inCut(r.node.start))) no(`the piece uses "...${rest.argument.name}", which would arrive as another object`);
      const before = p.properties.at(-2); text = text.slice(0, (before ? before.end : p.start + 1) - range[0]) + " }" + text.slice(p.end - range[0]);
    }
    call = "{ " + p.properties.filter((q) => q !== rest).map((q) => {
      if (q.computed) no("one has a computed name");
      const v = q.value.type === "AssignmentPattern" ? q.value.left : q.value;
      if (v.type !== "Identifier") no(`"${A.src.slice(q.start, q.end)}" is taken apart further`);
      // The default is written in both places. The second one never acts, unless the first gave
      // undefined; then it is worked out twice, so it may not DO anything.
      if (q.value.type === "AssignmentPattern" && !ALWAYS_SOMETHING.test(q.value.right.type) && !(callThatGivesSomething(A, q.value.right) && !sc[q.value.right.callee.name]) && has(q.value.right, (x) => !PURE.test(x.type), innerFn)) no(`the default of "${v.name}" runs something`);
      const key = A.src.slice(q.key.start, q.key.end);
      return key === v.name ? key : `${key}: ${v.name}`;
    }).join(", ") + " }";
  } else no("they are not a plain { a, b } or one name");
  const names = idsOf(p);
  for (const n of names) if (sc[n]?.constantViolations.length) no(`"${n}" is given another value inside ${who} (line ${sc[n].constantViolations[0].node.loc.start.line})`);
  return { text, call, names, range, plain: p.type === "ObjectPattern" && p.properties.length && p.properties.every((q) => q.shorthand) ? names : null };   // plain: App.jsx's calls are written in this order since the first lift
}

// ── early returns ────────────────────────────────────────────────────────────
/** "drawing", "null" (nothing drawn) or "other". */
function returnKind(a) {
  if (!a || a.type === "NullLiteral") return "null";
  if (/^JSX(Element|Fragment)$/.test(a.type)) return "drawing";
  if (a.type === "CallExpression" && /^(ReactDOM\.)?createPortal$/.test(a.callee.name || `${a.callee.object?.name}.${a.callee.property?.name}`)) return "portal";
  if (a.type === "ConditionalExpression") { const k = [returnKind(a.consequent), returnKind(a.alternate)]; return k.includes("other") ? "other" : k[0] === k[1] ? k[0] : "null"; }
  return "other";
}
function returnsIn(list) {
  const out = []; walk(list, (n) => { if (n.type === "ReturnStatement") out.push({ line: n.loc.start.line, kind: returnKind(n.argument) }); }, innerFn);
  return out;
}

// ── one hook: a run of statements cut out of a component ─────────────────────
function cutHook(A, h) {
  const { src } = A; const { i, fn, sc } = componentOf(A, h.component); const list = fn.body.body;
  let last = list.findLastIndex((t) => /^(Variable|Function)Declaration$/.test(t.type) && declares(t).includes(h.last));
  if (last < 0) refuse(`there is no "${h.last}" at the top level of ${h.component} (that is its "last")`);
  // "effects": 1 also takes the effect that stands right after "last": an effect has no name to point at.
  if (h.effects != null && !(Number.isInteger(h.effects) && h.effects >= 0)) refuse('"effects" must be a whole number');
  for (let k = 0; k < (h.effects || 0); k += 1) {
    const e = list[last + 1]; const c = e?.type === "ExpressionStatement" && e.expression.type === "CallExpression" && src.slice(e.expression.callee.start, e.expression.callee.end);
    if (!/^(React\.)?use(Layout)?Effect$/.test(c || "")) refuse(`"effects" asks for ${h.effects}, but what follows (line ${e?.loc.start.line ?? "none"}) is not an effect`);
    last += 1;
  }
  const cut = list.slice(0, last + 1); const start = fn.body.start + 1, end = list[last].end;
  const lineAt = (at) => src.slice(0, at).split("\n").length;
  const P = parameters(A, fn, sc, h.component, (at) => at >= start && at < end);
  const returns = returnsIn(cut); const odd = returns.find((r) => r.kind === "other");
  if (odd) refuse(`line ${odd.line} returns something that is not a drawing`);
  if (has(cut, (n) => n.type === "ThisExpression" || (n.type === "Identifier" && n.name === "arguments"), ownThis)) refuse("the piece uses this or arguments, which mean something else in another function");
  const declared = [...new Set(cut.flatMap(declares))].filter((n) => sc[n]);
  const usedAfter = declared.filter((n) => sc[n].referencePaths.some((r) => r.node.start > end));
  const changed = (n, test) => sc[n].constantViolations.filter((r) => r.node.start !== sc[n].path.node.start && test(r));
  for (const n of declared) {
    const after = changed(n, (r) => r.node.start > end)[0]; if (after) refuse(`"${n}" is given a new value after the cut (line ${after.node.loc.start.line})`);
  }
  for (const n of usedAfter) {   // the drawing gets the value as it was when the hook ended
    const late = changed(n, (r) => { const f = r.getFunctionParent(); return f && f.node !== fn; })[0];
    if (late) refuse(`"${n}" is given a new value inside a function (line ${late.node.loc.start.line}) and is used by the drawing, which would keep the old one`);
  }
  for (const [n, b] of Object.entries(sc)) if (!P.names.includes(n) && b.identifier.start > end) {
    const early = b.referencePaths.find((r) => r.node.start >= start && r.node.start < end);
    if (early) refuse(`line ${lineAt(early.node.start)} uses "${n}", which comes only after the cut (line ${b.identifier.loc.start.line})`);
  }
  if (returns.length && (sc.engine_ || declared.includes("engineReady"))) refuse(`the names engine_ and engineReady are taken in ${h.component}`);
  if (A.B[h.hook] || A.globals.has(h.hook)) refuse(`the name ${h.hook} is already used in this file`);
  return { ...h, i, start, end, declared, usedAfter, early: returns.length, onlyJsx: returns.every((r) => r.kind === "drawing"), params: P.text, call: `${h.hook}(${P.call})`, plain: P.plain, range: P.range, text: src.slice(start, end) };
}

// ── one handler inside the drawing ───────────────────────────────────────────
/** The function itself moves, word for word, into makeX({ what it uses from around it }), which gives it back.
 *  inner: "name" (const name = () => {}) or { prop: "onClick", has: "some words in it" } (an inline handler). */
function cutInner(A, h) {
  const { src } = A; const { i, fn } = componentOf(A, h.component); const found = [];
  const say = typeof h.inner === "string" ? `const ${h.inner} = a function` : `${h.inner.prop}={a function with "${h.inner.has}"}`;
  A.body[i].traverse({ Function(p) {
    if (p.node.start < fn.body.start || p.node.end > fn.body.end || !/^(Arrow)?FunctionExpression$/.test(p.node.type)) return;
    const up = p.parentPath;
    if (typeof h.inner === "string" ? up.isVariableDeclarator() && up.node.init === p.node && up.node.id.name === h.inner
      : up.isJSXExpressionContainer() && up.parentPath.isJSXAttribute() && up.parentPath.node.name.name === h.inner.prop && h.inner.has && src.slice(p.node.start, p.node.end).includes(h.inner.has)) found.push(p);
  } });
  if (found.length !== 1) refuse(`${found.length ? `${found.length} places have` : "there is no"} ${say} in it`);
  const F = found[0], { start, end } = F.node; const line = F.node.loc.start.line;
  if (has(F.node, (n) => n.type === "ThisExpression" || n.type === "Super" || (n.type === "Identifier" && n.name === "arguments"), ownThis) || has(F.node, (n) => n.type === "MetaProperty")) refuse(`the handler at line ${line} uses this, arguments or import.meta`);
  const names = new Set(); walk(F.node, (n) => { if (n.type === "Identifier" || n.type === "JSXIdentifier") names.add(n.name); });
  const takes = [];
  for (const n of names) {
    const b = F.parentPath.scope.getBinding(n); if (!b || b.scope.path.isProgram()) continue;       // nowhere, or of the whole file
    const inside = (r) => r.node.start >= start && r.node.end <= end;
    const bad = b.constantViolations[0];
    if (!b.referencePaths.some(inside) && !b.constantViolations.some(inside)) continue;                 // only the same word: a key, or a name of its own
    // It gets what is around it when it is made, not when it is tapped. That is the same only for a value that is there by then and never changes.
    if (bad) refuse(`the handler at line ${line} uses "${n}", which is given a new value at line ${bad.node.loc.start.line}`);
    if (b.kind !== "hoisted" && (b.identifier.start > start || (b.path.isVariableDeclarator() && b.path.node.start <= start && b.path.node.end >= end))) refuse(`the handler at line ${line} uses "${n}", which has no value yet when the handler is made`);
    // A "function draw() {}" around the handler can be called above the line that gives n its value; another case of a switch may never have run.
    if (b.kind !== "hoisted" && b.kind !== "param") {
      for (let p = F.parentPath; p && p !== b.scope.path; p = p.parentPath) if (p.isFunctionDeclaration()) refuse(`the handler at line ${line} lies in function ${p.node.id?.name}, which could run before "${n}" has a value`);
      if (b.scope.path.isSwitchStatement() && !b.scope.path.node.cases.some((c) => b.identifier.start >= c.start && b.identifier.end <= c.end && start >= c.start && end <= c.end)) refuse(`the handler at line ${line} uses "${n}" of another case, which may have no value`);
    }
    takes.push(n);
  }
  if (A.B[h.hook] || A.globals.has(h.hook) || F.scope.hasBinding(h.hook)) refuse(`the name ${h.hook} is already used in this file`);
  const list = takes.length ? `{ ${takes.join(", ")} }` : "";
  return { ...h, i, start, end, declared: [], usedAfter: takes, early: 0, onlyJsx: true, params: list, call: `${h.hook}(${list})`, plain: null, range: [-1, -1], text: src.slice(start, end) };
}

// ── everything that moves out of one file ────────────────────────────────────
/** app: App.jsx, whose hooks each get a file of their own beside engine/core.jsx. */
/** "given": names from the top of the file (an import, or a piece that moves) that the new app may replace, such as what starts sending on opening. */
function givenOf(A, h) {
  if (h.given == null) return null;
  if (h.inner) refuse('"given" is for a whole piece, not for one handler.');
  if (!Array.isArray(h.given) || !h.given.length || new Set(h.given).size !== h.given.length || h.given.some((n) => typeof n !== "string")) refuse('"given" is a list of names, each once.');
  for (const n of h.given) if (!A.B[n] || !A.uses[n]) refuse(`"given" names "${n}", which is not at the top level of this file.`);
  return h.given;
}
export function plan(A, entries, { app = false, roots = [] } = {}) {
  const { src, body, B, uses, isImport, stmtOf, names } = A;
  const hooks = entries.map((h) => { try { const c = { ...(h.inner ? cutInner(A, h) : cutHook(A, h)), given: givenOf(A, h) }; return app && c.plain ? { ...c, call: `${c.hook}({ ${c.plain.join(", ")} })` } : c; } catch (e) { if (e instanceof Refusal) e.message = `${h.component}: ${e.message}.`; throw e; } });
  const inOrder = [...hooks].sort((a, b) => a.start - b.start); inOrder.forEach((h, k) => { if (k && h.start < inOrder[k - 1].end) refuse(`${h.hook} lies inside what ${inOrder[k - 1].hook} already takes.`); });
  for (const h of hooks) for (const n of h.given || []) {
    if (uses[n].some((u) => u.at >= h.range[0] && u.at < h.range[1])) refuse(`${h.hook}: "${n}" is used in the parameters, where it cannot be replaced.`);
    if (!uses[n].some((u) => u.at >= h.start && u.at < h.end)) refuse(`${h.hook}: "given" names "${n}", which this piece does not use itself.`);
    const called = new Set(); walk(A.prog.node, (x) => { if (x.type === "CallExpression" && x.callee.type === "Identifier" && x.callee.name === n) called.add(x.callee.start); });
    if (uses[n].some((u) => u.at >= h.start && u.at < h.end && !called.has(u.at))) refuse(`${h.hook}: "${n}" is not only called (${n}(...)) in this piece. "given" is for a fixed function: a value could be old by the time it is read.`);
    if (B[n].constantViolations.length) refuse(`"given" names "${n}", which is given a new value in this file.`);
  }
  const inHook = (at) => hooks.some((h) => at >= h.start && at < h.end);
  const inParams = (at) => hooks.some((h) => at >= h.range[0] && at < h.range[1]);
  // every top-level piece the hooks need, and what those need
  const move = new Set();
  const q = roots.map((n) => { if (stmtOf[n] == null) refuse(`there is no "${n}" at the top level of this file.`); return stmtOf[n]; });
  const local = Object.keys(uses).filter((n) => !isImport(n));
  for (const n of local) if (uses[n].some((u) => inHook(u.at) || inParams(u.at))) q.push(stmtOf[n]);
  do {
    while (q.length) { const i = q.pop(); if (i == null || move.has(i)) continue; move.add(i); for (const n of local) if (uses[n].some((u) => u.top === i)) q.push(stmtOf[n]); }
    // What runs at load and touches a moved piece goes with it, or the new app would get the piece without it.
    if (!app) for (const i of A.acts) if (!move.has(i) && local.some((n) => move.has(stmtOf[n]) && uses[n].some((u) => u.top === i))) q.push(i);
  } while (q.length);
  // Replaced here, but still today's own in a function that moves along: that would only look switched off.
  for (const h of hooks) for (const n of h.given || []) { const u = uses[n].find((x) => move.has(x.top)); if (u) refuse(`${h.hook}: "${n}" is also used by "${names(body[u.top])[0] || "a piece"}", which moves along and would keep today's own.`); }
  for (const h of hooks) if (h.given) for (const n of ["_none", `today_${h.hook}`]) if (new RegExp(`\\b${n}\\b`).test(src)) refuse(`${h.hook}: the name "${n}" is already used in this file.`);
  for (const h of hooks) if (move.has(h.i)) refuse(`${h.component}: the logic of another piece needs ${h.component} itself, so it would be moved whole. Lift the inner one only, or choose an earlier "last".`);
  const moved = [...move].sort((a, b) => a - b); const from = (i) => (i ? body[i - 1].node.end : 0);   // each piece carries the comments above it
  for (const i of moved) if (body[i].isExportDefaultDeclaration()) refuse(`the logic needs "${names(body[i])[0] || "the default export"}", which is this file's default export and cannot move.`);
  const runs = []; for (const i of moved) { const r = runs.at(-1); if (r && r.to === i - 1) r.to = i; else runs.push({ from: i, to: i }); }
  const pieces = runs.map((r, k) => ({ id: `core${k + 1}`, start: from(r.from), end: body[r.to].node.end, names: body.slice(r.from, r.to + 1).flatMap(names) }));
  const inCore = (at) => pieces.some((p) => at >= p.start && at < p.end);
  const coreNames = pieces.flatMap((p) => p.names); const coreExported = moved.flatMap((i) => (body[i].isExportNamedDeclaration() ? names(body[i]) : []));
  // A moved name can be read from the old file, but no longer given a value there.
  for (const n of coreNames) { const r = B[n].constantViolations.find((v) => !inCore(v.node.start) && !(!app && inHook(v.node.start))); if (r) refuse(`"${n}" is kept for the whole file and given a new value at line ${r.node.loc.start.line}, outside the moved piece. It would have to exist twice.`); }
  // App.jsx's pieces go one folder down: a file loaded by a path beside App.jsx gets the path from there.
  const inMoved = (at) => inCore(at) || inHook(at); const paths = [];
  if (app) walk(A.prog.node, (n) => {
    if (!inMoved(n.start)) return;
    if (n.type === "MetaProperty" && n.meta.name === "import") refuse(`line ${n.loc.start.line} uses import.meta, which means another file in src/engine.`);
    if (n.type !== "ImportExpression" && !(n.type === "CallExpression" && n.callee.type === "Import")) return;
    const arg = n.source || n.arguments[0], text = src.slice(n.start, n.end), path = arg.type === "StringLiteral" ? src.slice(arg.start, arg.end) : null;
    if (!path || text !== `import(${path})` || path.includes("*/")) refuse(`line ${n.loc.start.line} loads a file in a way whose path the lifter cannot follow.`);
    if (/^\.\.?\//.test(arg.value)) paths.push({ start: n.start, end: n.end, by: `/*@was ${path}*/import(${path[0]}${oneDown(arg.value)}${path[0]})` });
  });
  const textOf = (s) => cutOut(src.slice(s.start, s.end), paths.filter((p) => p.start >= s.start && p.end <= s.end).sort((a, b) => a.start - b.start).map((p) => ({ start: p.start - s.start, end: p.end - s.start, by: p.by })));
  for (const s of [...hooks, ...pieces]) s.text = textOf(s);
  for (const st of body) if (st.isImportDeclaration() && (st.node.attributes?.length || st.node.specifiers.some((x) => x.imported?.type === "StringLiteral"))) refuse(`an import at line ${st.node.loc.start.line} has a form the lifter does not write.`);
  const stay = A.acts.filter((i) => !move.has(i)).map((i) => body[i].node.loc.start.line);
  return { A, hooks, pieces, inHook, inParams, inCore, coreNames, coreExported, moved, stay };
}

/** A path from src/, written from src/engine/. */
export const oneDown = (v) => (v.startsWith("./") ? `../${v.slice(2)}` : v.startsWith("../") ? `../${v}` : v);

// ── writing ──────────────────────────────────────────────────────────────────
export const wrap = (list) => { const o = []; let l = "  "; for (const n of list) { if ((l + n).length > 150) { o.push(l.trimEnd()); l = "  "; } l += n + ", "; } o.push(l.trimEnd()); return o.join("\n"); };
export const block = (id, text) => `/*@lift ${id}*/${text}/*@end ${id}*/`;
export function importsFor({ A }, ok, path = (v) => v) {
  const out = [];
  for (const st of A.body) if (st.isImportDeclaration()) {
    const sp = st.node.specifiers.filter((x) => A.uses[x.local.name].some((u) => ok(u.at))); if (!sp.length) continue;
    const def = sp.find((x) => x.type === "ImportDefaultSpecifier"), ns = sp.find((x) => x.type === "ImportNamespaceSpecifier"), nm = sp.filter((x) => x.type === "ImportSpecifier");
    out.push(`import ${[def && def.local.name, ns && `* as ${ns.local.name}`, nm.length && `{ ${nm.map((x) => (x.imported.name === x.local.name ? x.local.name : `${x.imported.name} as ${x.local.name}`)).join(", ")} }`].filter(Boolean).join(", ")} from "${path(st.node.source.value)}";`);
  }
  return out;
}
/** The new function. With an early return it also says when it did NOT stop early: engineReady. */
/** With "given", a second argument only the new app passes. Without it the hook reads today's own, at the moment it runs. */
const todayOf = (h) => (h.given ? `const today_${h.hook} = {${h.given.map((n) => ` get ${n}() { return ${n}; }`).join(",")} };\n` : "");
const paramsOf = (h) => (h.given ? `${h.params.trim() || "_none"}, { ${h.given.map((n) => `${n} = today_${h.hook}.${n}`).join(", ")} } = {}` : h.params);
export const hookText = (h, marker) => h.inner ? `export function ${h.hook}(${h.params}) {\n  return ${block(h.hook, h.text)};\n}\n` : `${todayOf(h)}export function ${h.hook}(${paramsOf(h)}) {${block(h.hook, h.text)}\n  return {${marker && h.early ? "\n    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop" : ""}\n${wrap(h.declared).replace(/^/gm, "  ")}\n  };\n}\n`;
/** What stays in the component where the piece was. */
export function callBack(h, where, marker) {
  if (h.inner) return `/*@lifted ${h.hook} (${where})*/${h.call}/*@back*/`;
  const take = `const {\n${wrap(h.usedAfter).replace(/^/gm, "  ")}\n  } = `;
  if (!h.early) return `/*@lifted ${h.hook} (${where})*/\n  ${take}${h.call};/*@back*/`;
  const stop = marker ? "if (engine_?.engineReady !== true) return engine_;" : "if (isDrawing(engine_)) return engine_;";
  return `/*@lifted ${h.hook} (${where})*/\n  const engine_ = ${h.call};\n  ${stop}   // the piece drew something itself and stopped, as it did here\n  ${take}engine_;/*@back*/`;
}
export const pieceNote = (p, where) => `\n/*@lifted ${p.id}: ${p.names.length > 6 ? p.names.slice(0, 5).join(", ") + ` and ${p.names.length - 5} more` : p.names.join(", ")} (${where})*/`;
export function cutOut(src, cuts) { let out = "", at = 0; for (const c of cuts) { out += src.slice(at, c.start) + c.by; at = c.end; } return out + src.slice(at); }

/** For X.jsx: { engine: text of X.engine.jsx, old: the new text of X.jsx }. */
export function renderSource(P, fileName) {
  const { A, hooks, pieces, inHook, inParams, inCore, coreNames, coreExported } = P; const { src, body, uses } = A;
  const engineName = engineNameOf(fileName); const inside = (at) => inHook(at) || inParams(at) || inCore(at); const outside = (at) => !inCore(at) && !inHook(at);
  const own = coreNames.filter((n) => !coreExported.includes(n));
  const engine = [
    `// ─── ENGINE of ${fileName} ───`,
    `// Moved out of ${fileName} word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).`,
    `// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text`,
    `// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.`,
    ...hooks.filter((h) => h.what).map((h) => `// ${h.hook}: ${h.what}`),
    ...importsFor(P, inside), "",
    ...pieces.map((p) => block(p.id, src.slice(p.start, p.end))),
    ...(own.length ? ["", `export {\n${wrap(own)}\n};`] : []),
    ...hooks.map((h) => "\n" + hookText(h, true).trimEnd()),
  ].join("\n") + "\n";
  const cuts = [...pieces.map((p) => ({ start: p.start, end: p.end, by: pieceNote(p, engineName) })), ...hooks.map((h) => ({ start: h.start, end: h.end, by: callBack(h, engineName, true) }))].sort((a, b) => a.start - b.start);
  const need = [...own, ...coreExported].filter((n) => uses[n].some((u) => outside(u.at)));
  const at = body.filter((s) => s.isImportDeclaration() && s.node.end <= (cuts[0]?.start ?? 0)).at(-1)?.node.end ?? 0;
  const add = "\n/*@engine*/\n" + (need.length + hooks.length ? `import {\n${wrap([...need, ...hooks.map((h) => h.hook)])}\n} from "./${engineName}";\n` : "") + (coreExported.length ? `export {\n${wrap(coreExported)}\n} from "./${engineName}";\n` : "") + "/*@engine end*/";
  return { engine, old: cutOut(src, [{ start: at, end: at, by: add }, ...cuts]) };
}
export const engineNameOf = (f) => f.replace(/\.(jsx?)$/, ".engine.$1");

/** A generated text may not lean on a name that is nowhere: that is how a forgotten piece shows. */
export function checkNames(A, text, what) {
  let now; try { now = analyse(text); } catch (e) { refuse(`${what} would not be valid code: ${e.message}.`); }
  const lost = [...now.globals].filter((n) => !A.globals.has(n)); if (lost.length) refuse(`${what} would use ${lost.join(", ")} without having it.`);
  return now;
}
/** What a file gives to others, by name. */
export function exportsOf({ body, names }) {
  const out = []; for (const st of body) {
    if (st.isExportDefaultDeclaration()) out.push("default");
    if (st.isExportAllDeclaration()) out.push(`* ${st.node.source.value}`);
    if (st.isExportNamedDeclaration()) out.push(...names(st), ...st.node.specifiers.map((s) => s.exported.name || s.exported.value));
  } return out.sort();
}

// ── looking ──────────────────────────────────────────────────────────────────
export function look(src) {
  const A = analyse(src); const out = [];
  const callsHook = (n) => has(n, (x) => x.type === "CallExpression" && /^use[A-Z]/.test(x.callee.name || x.callee.property?.name || ""), innerFn);
  for (const st of A.body) for (const name of st.isImportDeclaration() ? [] : A.names(st)) {
    if (!/^([A-Z]|use[A-Z])/.test(name)) continue;
    let c; try { c = componentOf(A, name); } catch { continue; }
    const list = c.fn.body.body;
    if (!drawn(c.fn)) { if (/^use/.test(name)) out.push({ name, from: c.fn.loc.start.line, to: c.fn.loc.end.line, ownHook: true, exported: st.isExportNamedDeclaration() || A.B[name].referencePaths.some((r) => /^Export/.test(r.node.type)) }); continue; }
    const row = { name, from: c.fn.loc.start.line, to: c.fn.loc.end.line, params: A.src.slice(c.fn.params[0]?.start ?? 0, c.fn.params.at(-1)?.end ?? 0).replace(/\s+/g, " ") }; out.push(row);
    let lastHook = -1; list.forEach((t, i) => { if (callsHook(t)) lastHook = i; });
    let d = list.findIndex((t, i) => i > lastHook && (t.type === "ReturnStatement" || drawn(t))); if (d < 0) d = list.length;
    row.drawing = list[d]?.loc.start.line ?? null;
    const early = returnsIn(list.slice(0, -1)); row.early = early.map((r) => `${r.line} ${r.kind}`);
    const named = list.map((t, i) => ({ i, n: /^(Variable|Function)Declaration$/.test(t.type) ? declares(t).at(-1) : null })).filter((x) => x.n && list.findLastIndex((t) => declares(t).includes(x.n)) === x.i);
    if (!named.length) { row.why = "only draws, nothing to lift"; continue; }
    // First the name just before the drawing; if that is refused a later one, then an earlier one.
    const before = named.filter((x) => x.i < d), after = named.filter((x) => x.i >= d);
    for (const x of [...before.slice(-1), ...after, ...before.slice(0, -1).reverse()]) {
      try {
        const P = plan(A, [{ component: name, hook: `use${name}Engine`, last: x.n }]); const r = renderSource(P, "Look.jsx");
        checkNames(A, r.engine, "the new file"); checkNames(A, r.old, "the old file");
        const h = P.hooks[0]; row.last = x.n; row.lastLine = list[x.i].loc.end.line; row.lines = h.text.split("\n").length; row.stay = P.stay; row.moves = P.coreNames; row.text = [h.text, ...P.pieces.map((p) => src.slice(p.start, p.end))].join("\n");
        row.short = lastHook > x.i ? lastHook - x.i : 0;
        // More plain logic can follow the first drawing: the furthest name that would be accepted too.
        for (const y of named.filter((z) => z.i > x.i).reverse()) { try { plan(A, [{ component: name, hook: `use${name}Engine`, last: y.n }]); row.upTo = { last: y.n, line: list[y.i].loc.end.line }; break; } catch (e) { if (!(e instanceof Refusal)) throw e; } }
        break;
      } catch (e) { if (!(e instanceof Refusal)) throw e; row.why ||= e.message; }
    }
    if (row.last) row.first = row.why, row.why = null;
  }
  return out;
}
