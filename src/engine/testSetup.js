// Runs before every test file (vite.config.js, test.setupFiles). Around 100 tests
// read App.jsx as text to pin its rules, others read other old screens. Pieces of
// them now live in src/engine/ or beside them in X.engine.jsx, so a read of the old
// file is answered with the whole text, every piece in its place. A read of
// X.engine.jsx itself is answered with one line: tests that go through all of src/
// have already seen its text in the old file, and would count it twice.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { appSource, engineOf, isLifted, wholeSource } from "./appSource.js";
const real = fs.readFileSync;
if (!real.wholeApp) {
  let whole = null; const known = new Map();
  const pathOf = (f) => (typeof f === "string" ? resolve(f) : f instanceof URL && f.protocol === "file:" ? fileURLToPath(f) : null);
  // the answer for a lifted file or its engine file; null: read it as usual
  const answer = (file) => {
    if (known.has(file)) return known.get(file);
    const old = file.replace(/\.engine\.(jsx?)$/, ".$1"); let text = null;
    if (fs.existsSync(engineOf(old)) && fs.existsSync(old) && isLifted(real(old, "utf8"))) text = old === file ? wholeSource(old) : `// Moved out of ${old.split(/[\\/]/).pop()}, where tests see it (src/engine/testSetup.js).\n`;
    known.set(file, text); return text;
  };
  fs.readFileSync = function readFileSync(file, opt) {
    if (/[\\/]src[\\/]App\.jsx$/.test(String(file?.pathname || file)) && opt) return (whole ||= appSource());
    if (opt && /\.jsx?$/.test(String(file?.pathname || file))) { const p = pathOf(file); const t = p && /[\\/]src[\\/]/.test(p) ? answer(p) : null; if (t != null) return t; }
    return real.apply(this, arguments);
  };
  fs.readFileSync.wholeApp = true;
  syncBuiltinESMExports();
}
