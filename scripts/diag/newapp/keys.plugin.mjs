// Which write key does a job really press? Only in the made-up-data build (vite.qa.mjs); no app file changes, and the preview build never loads this.
// Every src/next file that makes a switch with writeSwitch(PASSED) is named in the call. src/next/writes.js then says on the console, once per page:
//   [key] <file>/<key>     asked outside drawing: a handler started, or something ran on opening
//   [shown] <file>/<key>   asked while a screen was drawn: the button exists there
// Drawing is known from React itself: while a component draws, its hooks are the real ones; outside, they are missing or all the same refusal.
// writes.mjs collects them per job, so a result can be given per key.
const WHERE = /\/src\/next\/(?:.*\/)?([^/]+)\.jsx?$/, SWITCH = /\bwriteSwitch\((\{\}|[A-Za-z_$][\w$]*)\)/g;
const RULE = /export const writeSwitch = \(passed, madeUp = MADE_UP\) => \(job\) => /;
const SAY = `import __React from "react";
const __said = new Set();
const __drawing = () => { const d = __React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher.current; return !!d && d.useState !== d.useReducer; };
const __say = (where, job) => { const line = (__drawing() ? "[shown] " : "[key] ") + where + "/" + job; if (!__said.has(line)) { __said.add(line); console.debug(line); } };
`;
export function named(code, file) {
  if (file === "writes") {
    if (!RULE.test(code)) throw new Error("keys.plugin: src/next/writes.js has another rule now, look at it before changing this");
    return SAY + code.replace(RULE, (m) => m.replace("madeUp = MADE_UP)", "madeUp = MADE_UP, where = \"?\")") + "(__say(where, job), false) || ");
  }
  return code.replace(SWITCH, (m, passed) => `writeSwitch(${passed}, undefined, "${file}")`);
}
export const keysPlugin = () => ({ name: "s145t-keys", enforce: "pre", transform(code, id) {
  const m = WHERE.exec(id.split("?")[0]); if (!m || /\.test$/.test(m[1]) || !code.includes("writeSwitch")) return null;
  return { code: named(code, m[1]), map: null };
} });
