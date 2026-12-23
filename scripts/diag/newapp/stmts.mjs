// node stmts.mjs <file> <function...> : the top-level statements of a function, with the names each declares
import fs from "node:fs"; import { createRequire } from "node:module";
const { parse } = createRequire(import.meta.url)("@babel/parser");
const [file, ...names] = process.argv.slice(2); const s = fs.readFileSync(file, "utf8");
const ast = parse(s, { sourceType: "module", plugins: ["jsx"] });
const ids = (p) => !p ? [] : p.type === "Identifier" ? [p.name] : p.type === "ObjectPattern" ? p.properties.flatMap((q) => ids(q.value || q.argument)) : p.type === "ArrayPattern" ? p.elements.flatMap(ids) : p.type === "AssignmentPattern" ? ids(p.left) : p.type === "RestElement" ? ids(p.argument) : [];
for (const n of ast.program.body) { const d = n.declaration || n; if (d.type !== "FunctionDeclaration" || !names.includes(d.id.name)) continue;
  console.log("==", d.id.name, d.loc.start.line, d.loc.end.line, s.slice(d.params[0]?.start ?? 0, d.params.at(-1)?.end ?? 0));
  for (const t of d.body.body) { const nm = t.type === "VariableDeclaration" ? t.declarations.flatMap((x) => ids(x.id)).join(",") : t.type === "FunctionDeclaration" ? "fn " + t.id.name : t.type === "ExpressionStatement" ? s.slice(t.start, t.start + 40).replace(/\n/g, " ") : t.type; const src = s.slice(t.start, t.end); console.log(t.loc.start.line + "-" + t.loc.end.line, /<[A-Za-z>]/.test(src.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "")) && /<\/|\/>/.test(src) ? "JSX" : "", nm.slice(0, 130)); } }
