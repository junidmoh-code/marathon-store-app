// ─── READABLE CRASH REPORTS WITHOUT PAYING FOR THEM ON EVERY RENDER ──────────
// esbuild's keepNames wraps EVERY function in a call that runs
// Object.defineProperty, including the ones made inside a component each time it
// draws: 6,890 wrappers in the app's file, thousands of extra calls per letter
// typed on a big screen. A stack only needs the names of components and
// functions declared at the top of a file, so those are named here, once, when
// the file loads. Library files are left as they are.
import { parseAst } from "vite";

const FN = new Set(["ArrowFunctionExpression", "FunctionExpression", "ClassExpression"]);

/** Names of every function and class declared at the top level of a chunk. */
export function topLevelNames(code) {
  const out = [];
  for (const n of parseAst(code).body) {
    const d = /^Export/.test(n.type) && n.declaration ? n.declaration : n;
    if ((d.type === "FunctionDeclaration" || d.type === "ClassDeclaration") && d.id) out.push(d.id.name);
    else if (d.type === "VariableDeclaration") for (const v of d.declarations) if (v.id.type === "Identifier" && v.init && FN.has(v.init.type)) out.push(v.id.name);
  }
  return out;
}

export function nameTopLevel(code) {
  const names = topLevelNames(code);
  if (!names.length) return null;
  // One list of functions, one string of names: smaller than a pair for each. A class with its own static `name` keeps it.
  // They are handed in as an argument: read outside the function, so a function of ours may have any name, f too.
  return `${code}\n;((f)=>{"${names.join(" ")}".split(" ").forEach((n,i)=>{try{Object.defineProperty(f[i],"name",{value:n,configurable:!0})}catch{}})})([${names.join(",")}]);\n`;
}

export function keepTopNames() {
  return {
    name: "keep-top-level-names", apply: "build",
    renderChunk(code, chunk) {
      if (!Object.keys(chunk.modules).some((id) => !id.includes("/node_modules/") && !id.startsWith("\0"))) return null;
      const out = nameTopLevel(code);
      return out ? { code: out, map: null } : null;
    },
  };
}
