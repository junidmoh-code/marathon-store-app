// THE APP'S SOURCE AS ONE TEXT, for the tests that pin what App.jsx says.
//
// App.jsx's screens live in src/screens/*.jsx (scripts/split/split-app.mjs). A pin such as "the request screen never
// writes X" reads the code between two function names, so it needs the text in the order it was written, not one file of
// many. This puts it back: the imports, then every declaration in the order of src/screens/order.json. A declaration
// that is deleted or renamed goes from this text too, so a pin fails exactly when it did before. Before the move (no
// src/screens) it is App.jsx itself.
const fs = require("node:fs");
const path = require("node:path");
const SRC = path.join(__dirname, "..");   // installed as src/testing/appSource.cjs
const DIR = path.join(SRC, "screens");
const DECL = /^(?:export )?(?:default )?(?:async )?(?:function\*?|const|let|var|class) +([A-Za-z_$][\w$]*)/;
const ABOVE = /^(?:\/\/|\/\*|\s+\*|\*\/|\s*$)/;   // a comment or an empty line at the top level

/** One file → its imports and its pieces, each with the comments above it. */
function pieces(text, names) {
  const lines = text.split("\n");
  const starts = [];
  lines.forEach((l, i) => { const m = DECL.exec(l); if (m && names.has(m[1]) && !l.includes('import("./screens/')) starts.push({ name: m[1], line: i }); });
  for (const [k, s] of starts.entries()) {
    const floor = k ? starts[k - 1].line : 0;
    let a = s.line;
    while (a - 1 > floor && ABOVE.test(lines[a - 1])) a -= 1;
    s.from = a;
  }
  const head = lines.slice(0, starts.length ? starts[0].from : lines.length).join("\n");
  return { head, list: starts.map((s, k) => [s.name, lines.slice(s.from, starts[k + 1] ? starts[k + 1].from : lines.length).join("\n") + "\n"]) };
}

let kept = null;
function appSource() {
  if (kept) return kept;
  const app = fs.readFileSync(path.join(SRC, "App.jsx"), "utf8");
  if (!fs.existsSync(path.join(DIR, "order.json"))) return (kept = app);
  const order = JSON.parse(fs.readFileSync(path.join(DIR, "order.json"), "utf8")).filter(([n]) => n);
  const wasExported = new Set(order.filter(([, e]) => e).map(([n]) => n));
  const names = new Set(order.map(([n]) => n));
  const heads = [], found = new Map(), extra = [];
  for (const f of ["App.jsx", ...fs.readdirSync(DIR).filter((n) => n.endsWith(".jsx")).sort().map((n) => `screens/${n}`)]) {
    const moved = f !== "App.jsx";
    let text = moved ? fs.readFileSync(path.join(SRC, f), "utf8") : app;
    if (moved) {
      text = text.replace(/^export default [\w$]+;\n?/gm, "").replace(/(["'])\.\.\//g, "$1./")
        .replace(/^export (?=(?:async )?(?:function|const|let|var|class)\b[ *]+([\w$]+))/gm, (all, n) => (wasExported.has(n) ? all : ""));
    }
    const { head, list } = pieces(text, names);
    heads.push(head);
    for (const [n, t] of list) { if (found.has(n)) extra.push(t); else found.set(n, t); }
  }
  return (kept = [...heads, ...order.map(([n]) => found.get(n) || ""), ...extra].join("\n"));
}

module.exports = { appSource };
