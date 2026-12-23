// ─── OLD FILES AS ONE TEXT (tests and the lifter only) ───────────────────────
// Parts of App.jsx now live in src/engine/, and parts of some other old screens in
// a file beside them, X.engine.jsx (moved word for word, see
// scripts/diag/newapp/lift.mjs). Tests that check the wording of an old file read
// it through here: every moved piece is put back where it came from, so they see
// the file exactly as it was.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isAbsolute } from "node:path";
export const _raw = { read: readFileSync };   // the real reader, kept from before any test setup wraps it
const at = (f) => _raw.read(fileURLToPath(new URL(f, import.meta.url)), "utf8");

/** The old text, given what is left of it and the texts its pieces went to. */
export function putBack(left, engines) {
  const parts = {}; const asBefore = (text) => text.replace(/\/\*@was ("[^"\n]*"|'[^'\n]*')\*\/import\(("[^"\n]*"|'[^'\n]*')\)/g, "import($1)");   // a file loaded later: its path as App.jsx wrote it
  for (const text of engines) for (const m of text.matchAll(/\/\*@lift (\w+)\*\/([\s\S]*?)\/\*@end \1\*\//g)) parts[m[1]] = asBefore(m[2]);
  const part = (id) => { if (parts[id] == null) throw new Error(`the moved piece "${id}" is not in the engine file: run scripts/diag/newapp/lift.mjs again`); return parts[id]; };
  return left
    .replace(/\n\/\*@engine\*\/[\s\S]*?\/\*@engine end\*\//, "")
    .replace(/\/\*@lifted ((?:use|make)\w+) \([\s\S]*?\/\*@back\*\//g, (_, id) => part(id))
    .replace(/\n\/\*@lifted (core\d+): [^\n]*\*\//g, (_, id) => part(id));
}
export function appSource() {
  return putBack(at("../App.jsx"), readdirSync(fileURLToPath(new URL(".", import.meta.url))).filter((x) => x.endsWith(".jsx") && !x.includes(".test.")).map((f) => at(`./${f}`)));
}

export const isLifted = (text) => text.includes("/*@engine*/");
/** X.jsx -> X.engine.jsx */
export const engineOf = (file) => file.replace(/\.(jsx?)$/, ".engine.$1");
/** Any old file, whole. path: absolute, or from src/ ("components/stock/Transfer.jsx"). A file that was never lifted comes back as it is. */
export function wholeSource(path) {
  const file = path instanceof URL ? fileURLToPath(path) : isAbsolute(path) ? path : fileURLToPath(new URL(`../${path.replace(/^src\//, "")}`, import.meta.url));
  if (/[\\/]src[\\/]App\.jsx$/.test(file)) return appSource();
  const left = _raw.read(file, "utf8"); if (!isLifted(left)) return left;
  return putBack(left, existsSync(engineOf(file)) ? [_raw.read(engineOf(file), "utf8")] : []);
}
