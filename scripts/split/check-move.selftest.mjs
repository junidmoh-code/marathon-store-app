// node scripts/split/check-move.selftest.mjs <the App.jsx from before the move>     (in a TRIAL copy only)
// Damages the split files one way at a time, expects check-move.mjs to fail each time, and puts each file back.
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, "../..");
if (!/\/trial\/?$/.test(ROOT + (ROOT.endsWith("/") ? "" : "/"))) { console.error("only in a trial copy"); process.exit(1); }
const run = () => { const r = spawnSync("node", [path.join(HERE, "check-move.mjs"), process.argv[2]], { encoding: "utf8" }); return { ok: r.status === 0, why: (r.stdout.split("FAILED")[1] || r.stderr).split("\n").slice(0, 2).join(" ").trim().slice(0, 170) }; };
const once = (t, a, b) => { if (!t.includes(a)) throw new Error("not found: " + a); return t.replace(a, b); };
const CASES = [
  ["one character changed inside a function", "screens/SourceView.jsx", (t) => once(t, "fulfilledQty: newQty", "fulfilledQty: newQty + 0")],
  ["a comment above a function changed", "screens/base.jsx", (t) => once(t, "// Raw OOS log for today", "// Raw OOS log for the day")],
  ["a statement left out", "screens/BroadcastGroupsView.jsx", (t) => t.replace(/^if \(typeof document[\s\S]*?^}\n/m, "")],
  ["a statement twice", "screens/base.jsx", (t) => t + "\nconst HISTORY_COPY = 5;\n"],
  ["two functions swapped", "screens/ReturnsView.jsx", (t) => { const i = t.search(/^export function ReturnsView|^function ReturnsView/m); const j = t.indexOf("export default ReturnsView;"); return t.slice(0, i).replace(/((?:^import[^\n]*\n)+)/m, (m) => m + "\n" + t.slice(i, j)) + t.slice(j); }],
  ["an import pointed at another file", "screens/AdminView.jsx", (t) => once(t, 'from "../firebase"', 'from "../firebase2"')],
  ["a css import dropped from App.jsx", "App.jsx", (t) => t.replace(/^import "\.\/styles\/[^\n]*\n/m, "")],
  ["shared made to import a screen", "screens/shared.jsx", (t) => 'import { SourceView } from "./SourceView.jsx";\n' + t],
];
let missed = 0;
if (!run().ok) { console.error("the undamaged copy already fails"); process.exit(1); }
for (const [what, file, harm] of CASES) {
  const p = path.join(ROOT, "src", file), keep = fs.readFileSync(p, "utf8"); let r;
  try { const hurt = harm(keep); if (hurt === keep) { console.log("NOT DAMAGED  " + what); missed++; continue; } fs.writeFileSync(p, hurt); r = run(); } finally { fs.writeFileSync(p, keep); }
  if (r.ok) missed++; console.log(`${r.ok ? "MISSED" : "caught"}  ${what}  ${r.why}`);
}
console.log(run().ok && !missed ? "all caught; the copy is as it was" : `${missed} not caught`);
process.exit(missed ? 1 : 0);
