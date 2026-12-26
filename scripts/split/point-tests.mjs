// node scripts/split/point-tests.mjs [--dry]      run after split-app.mjs
// 1. Tests that READ src/App.jsx as text read appSource() instead: the same text in the same order (appSource.cjs).
//    No expectation in any test is changed. 2. Tests and dev pages that IMPORT a name from App.jsx import it from the
//    file it moved to. Everything it could not place is listed at the end, to be done by hand.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("../../", import.meta.url)), DRY = process.argv.includes("--dry"), SRC = path.join(ROOT, "src");
if (!fs.existsSync(path.join(SRC, "screens/order.json"))) { console.error("point-tests: run split-app.mjs first"); process.exit(1); }
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "node_modules" ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const rel = (from, to) => { const r = path.relative(path.dirname(from), to).split(path.sep).join("/"); return r.startsWith(".") ? r : `./${r}`; };
const helper = path.join(SRC, "testing/appSource.cjs");

// Where each exported name lives now.
const home = new Map();
for (const f of fs.readdirSync(path.join(SRC, "screens")).filter((n) => n.endsWith(".jsx"))) {
  for (const m of fs.readFileSync(path.join(SRC, "screens", f), "utf8").matchAll(/^export (?:async )?(?:function\*?|const|let|class) +([\w$]+)/gm)) home.set(m[1], path.join(SRC, "screens", f));
}

// readFileSync( …App.jsx… , "utf8") with whatever brackets are inside.
function readsToHelper(text) {
  let out = "", at = 0, n = 0;
  for (const m of text.matchAll(/\b(?:fs\.)?readFileSync\(/g)) {
    if (m.index < at) continue;
    let i = m.index + m[0].length, depth = 1;
    for (; i < text.length && depth; i++) { if (text[i] === "(") depth++; else if (text[i] === ")") depth--; }
    const call = text.slice(m.index, i);
    if (call.length > 220 || !/(["'`/])App\.jsx["'`]/.test(call)) continue;
    out += text.slice(at, m.index) + "appSource()"; at = i; n++;
  }
  return [out + text.slice(at), n];
}
/** `const read = (p) => readFileSync(…p…)`: a test's own reader. Only its calls that name App.jsx change. */
function ownReader(text) {
  let n = 0;
  const names = [...text.matchAll(/(?:const|function) +([\w$]+) *(?:= *)?\(([\w$]+)[^)]*\) *(?:=>|\{)[^\n]*readFileSync\(/g)].map((m) => m[1]);
  for (const r of new Set(names)) text = text.replace(new RegExp(`(?<![\\w$.])${r.replace(/\$/g, "\\$")}\\((["'\`])(?:\\.{0,2}/)*(?:src/)?App\\.jsx\\1\\)`, "g"), () => { n++; return "appSource()"; });
  return [text, n];
}
const after = (text, line) => { const all = [...text.matchAll(/^import [\s\S]*?["'][^"']+["'];?[^\n]*\n/gm)].filter((m) => !/\n\s*(?:describe|it|test)\(/.test(text.slice(0, m.index))); const m = all[0]; return m ? text.slice(0, m.index) + line + text.slice(m.index) : line + text; };

// The few that name App.jsx in a way of their own: [file, the text now, the text after]. The file named is the one that
// holds the code the test is about. A rule that no longer matches is reported, never skipped in silence.
const at = (n, f) => (home.has(n) ? rel(path.join(SRC, f), home.get(n)) : null);
const RULES = [
  ["components/admin/productPriceSave.test.js", '["admin product page", "../../App.jsx"]', '["admin product page", "../../screens/AdminView.jsx"]'],
  ["components/cardrecon/captureOnly.test.js", '"src/App.jsx"]', '"src/screens/AdminView.jsx"]'],
  ["components/shared/LookAsk.test.jsx", '"src/App.jsx", ', '"src/screens/AiStudioView.jsx", '],
  ["resume/__tests__/allCardsResume.test.jsx", 'const app = await import("../../App.jsx");', `const app = { ...(await import("${at("useNameProposals", "resume/__tests__/x")}")), ...(await import("${at("usePhotoProposals", "resume/__tests__/x")}")), ...(await import("${at("useBroadcastHistory", "resume/__tests__/x")}")) };`],
  ["resume/__tests__/sourceReturn.test.jsx", 'const app = await import("../../App.jsx");', `const app = { ${["useAllSourceResponses", "useRestockLogRaw", "saveSourceResponse", "saveSourceFulfilProgress", "useHubOrders"].map((n) => at(n, "resume/__tests__/x")).filter((p, i, l) => l.indexOf(p) === i).map((p) => `...(await import("${p}"))`).join(", ")} };`],
  // The names of that import are now asked for by the files that use them: each must still come from the shared module.
  ["sectionsAppWiring.pin.test.js", `expect(APP).toContain('import { getTodayKey, getNextOrderNumber, getNextRefillNumber } from "./utils/orderCounter";');`,
    `for (const n of ["getNextOrderNumber", "getNextRefillNumber"]) expect(APP).toMatch(new RegExp(\`import \\\\{[^}]*\\\\b\${n}\\\\b[^}]*\\\\} from "\\\\./utils/orderCounter";\`));`],
  ["dev/skyHarness.jsx", 'await import("../App.jsx") : {}', `await import("${at("RoleIcons", "dev/x")}") : {}`],
];
const ruled = (f, text) => { for (const [file, a, b] of RULES) if (path.join(SRC, file) === f) { if (!text.includes(a) || b.includes("null")) console.log(`RULE DID NOT FIT: ${file}`); else text = text.replace(a, b); } return text; };

let reads = 0, imports = 0; const byHand = [];
for (const f of [...walk(SRC), ...walk(path.join(ROOT, "functions/test"))]) {
  if (!/\.test\.[cm]?jsx?$/.test(f) && !f.startsWith(path.join(SRC, "dev") + path.sep)) continue;
  const before = fs.readFileSync(f, "utf8"); if (!/App(?:\.jsx)?["'`]/.test(before)) continue;
  let [text, a] = readsToHelper(ruled(f, before)), b; [text, b] = ownReader(text);
  if (a + b) { reads += a + b; const p = rel(f, helper); text = f.endsWith(".cjs") ? text.replace(/^((?:\s*(?:\/\/[^\n]*|["']use strict["'];?)?\n)*)/, `$1const { appSource } = require("${p}");\n`) : after(text, `import { appSource } from "${p}";\n`); }
  // Named imports, written `import X, { A } from "…/App.jsx"` or `const { A } = await import("…/App.jsx")`.
  const to = (names, make) => { const by = new Map(); for (const raw of names.split(",").map((s) => s.trim()).filter(Boolean)) { const n = raw.split(/\s+as\s+|\s*:\s*/)[0]; const h = home.get(n) || path.join(SRC, "App.jsx"); by.set(h, [...(by.get(h) || []), raw]); } imports++; return [...by].map(([h, l]) => make(l.join(", "), rel(f, h))).join("\n"); };
  text = text.replace(/^import (?:([\w$]+), *)?\{([^}]*)\} from ["'](?:\.{1,2}\/)+App(?:\.jsx)?["'];/gm, (_, d, names) => (d ? `import ${d} from "${rel(f, path.join(SRC, "App.jsx"))}";\n` : "") + to(names, (l, p) => `import { ${l} } from "${p}";`));
  text = text.replace(/^(\s*)const \{([^}]*)\} = await import\(["'](?:\.{1,2}\/)+App(?:\.jsx)?["']\);/gm, (_, sp, names) => to(names, (l, p) => `${sp}const { ${l} } = await import("${p}");`));
  if (/(["'`/])App(?:\.jsx)?["'`]/.test(text.replace(/^\s*(?:\/\/|\*).*$/gm, ""))) byHand.push(path.relative(ROOT, f));
  if (text !== before && !DRY) fs.writeFileSync(f, text);
}
if (!DRY) { fs.mkdirSync(path.dirname(helper), { recursive: true }); fs.copyFileSync(path.join(ROOT, "scripts/split/appSource.cjs"), helper); }
console.log(`${reads} reads of App.jsx now use appSource(); ${imports} named imports moved`);
console.log(`still naming App.jsx (look at each):\n${byHand.map((x) => "  " + x).join("\n")}`);
