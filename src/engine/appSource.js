// ─── App.jsx AS ONE TEXT (tests only) ────────────────────────────────────────
// Parts of App.jsx now live in src/engine/ (moved word for word, see
// scripts/diag/newapp/lift.mjs). Tests that check App.jsx's wording read it
// through here: every moved piece is put back where it came from, so they see
// the file exactly as it was.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
export const _raw = { read: readFileSync };   // the real reader, kept from before any test setup wraps it
const at = (f) => _raw.read(fileURLToPath(new URL(f, import.meta.url)), "utf8");
export function appSource() {
  const parts = {};
  for (const f of readdirSync(fileURLToPath(new URL(".", import.meta.url))).filter((x) => x.endsWith(".jsx") && !x.includes(".test."))) {
    for (const m of at(`./${f}`).matchAll(/\/\*@lift (\w+)\*\/([\s\S]*?)\/\*@end \1\*\//g)) parts[m[1]] = m[2];
  }
  return at("../App.jsx")
    .replace(/\n\/\*@engine\*\/[\s\S]*?\/\*@engine end\*\//, "")
    .replace(/\/\*@lifted (use\w+) \([\s\S]*?\/\*@back\*\//g, (_, id) => parts[id])
    .replace(/\n\/\*@lifted (core\d+): [^\n]*\*\//g, (_, id) => parts[id]);
}
