// For P22's tests only: the keys a file's PASSED object names (quoted or bare, comments ignored), read from the source,
// so a test holds both with PASSED {} and with keys switched on.
export function passedKeys(src) {
  const m = /(?:export\s+)?const PASSED\s*=\s*\{([\s\S]*?)\};/.exec(src);
  if (!m) throw new Error("no PASSED object");
  const body = m[1].replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  return [...body.matchAll(/(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$.-]*))\s*:/g)].map((x) => x[1] || x[2] || x[3]);
}
