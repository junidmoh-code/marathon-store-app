// node scripts/split/check-move.selftest.mjs <the App.jsx from before the move>     (in a TRIAL copy only)
// Damages the split files one way at a time, expects check-move.mjs to fail each time, and puts each file back.
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, "../..");
if (!/\/trial\/?$/.test(ROOT + (ROOT.endsWith("/") ? "" : "/"))) { console.error("only in a trial copy"); process.exit(1); }
const run = (old = process.argv[2]) => { const r = spawnSync("node", [path.join(HERE, "check-move.mjs"), old], { encoding: "utf8" }); return { ok: r.status === 0, why: (r.stdout.split("FAILED")[1] || r.stderr).split("\n").slice(0, 2).join(" ").trim().slice(0, 170) }; };
const once = (t, a, b) => { if (!t.includes(a)) throw new Error("not found: " + a); return t.replace(a, b); };
// a function with no comment above it, before and after the move: the first statement of a file is the special case
const plain = (t) => { const hurt = t.replace(/(?:^[ \t]*\/\/[^\n]*\n)+(?=function orderShopLabel\()/m, ""); if (hurt === t) throw new Error("no comment above orderShopLabel"); return hurt; };
const CASES = [
  ["one character changed inside a function", "screens/SourceView.jsx", (t) => once(t, "fulfilledQty: newQty", "fulfilledQty: newQty + 0")],
  ["a comment above a function changed", "screens/base.jsx", (t) => once(t, "// Raw OOS log for today", "// Raw OOS log for the day")],
  ["a statement left out", "screens/BroadcastGroupsView.jsx", (t) => t.replace(/^if \(typeof document[\s\S]*?^}\n/m, "")],
  ["a statement twice", "screens/base.jsx", (t) => t + "\nconst HISTORY_COPY = 5;\n"],
  ["two functions swapped", "screens/ReturnsView.jsx", (t) => { const i = t.search(/^export function ReturnsView|^function ReturnsView/m); const j = t.indexOf("export default ReturnsView;"); return t.slice(0, i).replace(/((?:^import[^\n]*\n)+)/m, (m) => m + "\n" + t.slice(i, j)) + t.slice(j); }],
  ["an import pointed at another file", "screens/AdminView.jsx", (t) => once(t, 'from "../firebase"', 'from "../firebase2"')],
  ["a css import dropped from App.jsx", "App.jsx", (t) => once(t, 'import "./styles/tabs/wall.css";\n', "")],
  ["two css imports of App.jsx swapped", "App.jsx", (t) => once(once(t, 'import "./styles/tabs/wall.css";\n', ""), 'import "./styles/photo-viewer.css";\n', 'import "./styles/photo-viewer.css";\nimport "./styles/tabs/wall.css";\n')],
  ["(must pass) the first function of a file, no comment above it", "screens/CustomerView.jsx", plain, plain],
  ["the same function made async", "screens/CustomerView.jsx", (t) => once(plain(t), "function orderShopLabel(", "async function orderShopLabel("), plain],
  ["an export another file needs taken away", "screens/base.jsx", (t) => once(t, "export function ProductIcon(", "function ProductIcon(")],
  ["shared made to import a screen", "screens/shared.jsx", (t) => 'import { SourceView } from "./SourceView.jsx";\n' + t],
];
let missed = 0;
if (!run().ok) { console.error("the undamaged copy already fails"); process.exit(1); }
for (const [what, file, harm, harmOld] of CASES) {
  let old = process.argv[2]; if (harmOld) { old = path.join(ROOT, "old.changed.jsx"); fs.writeFileSync(old, harmOld(fs.readFileSync(process.argv[2], "utf8"))); }
  const pass = what.startsWith("(must pass)");
  const p = path.join(ROOT, "src", file), keep = fs.readFileSync(p, "utf8"); let r;
  try { const hurt = harm(keep); if (hurt === keep) { console.log("NOT DAMAGED  " + what); missed++; continue; } fs.writeFileSync(p, hurt); r = run(old); } finally { fs.writeFileSync(p, keep); }
  if (r.ok !== pass) missed++; console.log(`${r.ok ? (pass ? "passes" : "MISSED") : pass ? "WRONGLY REFUSED" : "caught"}  ${what}  ${r.why}`);
}
console.log(run().ok && !missed ? "all caught; the copy is as it was" : `${missed} not caught`);
process.exit(missed ? 1 : 0);
