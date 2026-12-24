// P16-missing: the host wires today's lifted pieces exactly as today's screen did.
// MissingProductsScreen.jsx is read as the ORIGINAL file (src/engine/testSetup.js puts the lifted pieces back),
// so this compares the new host with the old drawing that it replaces.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const OLD = read("src/components/stock/MissingProductsScreen.jsx");
const HOST = read("src/next/hosts/P16-missing.jsx");
const squash = (s) => s.replace(/\s+/g, " ").trim();

// name={expr} pairs of one JSX element
const jsxProps = (src, tag) => {
  const at = src.indexOf(`<${tag} apis=`);
  const end = src.indexOf("/>", at);
  const body = src.slice(at + tag.length + 1, end);
  const out = {}; const re = /(\w+)=\{/g; let m;
  while ((m = re.exec(body))) {
    let depth = 1, i = re.lastIndex;
    while (depth && i < body.length) { if (body[i] === "{") depth += 1; else if (body[i] === "}") depth -= 1; i += 1; }
    out[m[1]] = squash(body.slice(re.lastIndex, i - 1)); re.lastIndex = i;
  }
  return out;
};
// name: expr pairs of the host's `props` object
const objProps = (src) => {
  const at = src.indexOf("const props = {");
  const end = src.indexOf("\n  };", at);
  const body = src.slice(at + "const props = {".length, end);
  const out = {}; let depth = 0, cur = "";
  const parts = [];
  for (const ch of body) { if ("({[".includes(ch)) depth += 1; if (")}]".includes(ch)) depth -= 1; if (ch === "," && depth === 0) { parts.push(cur); cur = ""; } else cur += ch; }
  if (cur.trim()) parts.push(cur);
  for (const p of parts.map((x) => x.trim()).filter(Boolean)) { const i = p.indexOf(":"); if (i < 0) out[p] = p; else out[p.slice(0, i).trim()] = squash(p.slice(i + 1)); }
  return out;
};

describe("P16-missing host", () => {
  it("reads the original screen (lifted pieces put back)", () => {
    expect(OLD).toContain("function Body({ apis, flags");
    expect(OLD).toContain("export default function MissingProductsScreen(");
  });
  it("gives Body exactly the props today's screen gives it", () => {
    const old = jsxProps(OLD, "Body");
    const now = objProps(HOST);
    expect(Object.keys(now).sort()).toEqual(Object.keys(old).sort());
    for (const k of Object.keys(old)) expect(now[k], k).toBe(old[k]);
  });
  it("mounts one Engine per division before Body, with today's props", () => {
    const line = "{divisions.map((sec) => <Engine key={sec} section={sec} shared={shared} box={apisBox} report={report} />)}";
    expect(squash(OLD)).toContain(line);
    expect(squash(HOST)).toContain(line);
    expect(HOST.indexOf("<Engine")).toBeLessThan(HOST.indexOf("<body.Host"));
  });
  it("calls the reads hook with today's arguments", () => {
    expect(squash(HOST)).toContain("useMissingProductsReads({ products: rawProducts, onExit, onOpenEnginePolicy })");
    expect(squash(read("src/components/stock/MissingProductsScreen.jsx"))).toContain("productsReady={rawProducts.length > 0}");
  });
  it("gives Engine Policy only to the people today's App.jsx gives it to", () => {
    expect(squash(read("src/App.jsx"))).toContain("onOpenEnginePolicy={enginePolicyVisibleForViewer({ email: authUser?.email, permFlags: permRecord?.permFlags }) ? () => setRole(ROLES.ENGINE_POLICY) : null}");
    expect(squash(HOST)).toContain("enginePolicyVisibleForViewer({ email: app?.authUser?.email, permFlags: app?.permRecord?.permFlags })");
  });
  it("keeps the toast's one-Undo-at-a-time guard of the old drawing", () => {
    expect(squash(OLD)).toContain("if (toast.key && done[toast.key]?.busy) return; runUndo(toast.key, toast.undo);");
    expect(squash(HOST)).toContain("if (t.key && L.done[t.key]?.busy) return; L.runUndo(t.key, t.undo);");
  });
});
