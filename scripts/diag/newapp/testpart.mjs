// One part of all same-writes or press jobs, for running many parts side by side (GitHub Actions matrix, or lanes on a computer).
//   node scripts/diag/newapp/testpart.mjs writes <build dir> <part>/<parts> [packages]
//   node scripts/diag/newapp/testpart.mjs press  <build dir> <part>/<parts> [packages] [small|iphone|iphoneMax]
//   node scripts/diag/newapp/testpart.mjs list   writes|press [packages]       only counts, no browser
// packages: a regular expression on the file name, for example "P04" or "P0[1-6]|slice". Left out or "." = all.
// Every writes part holds a planted error that must be caught; press.mjs checks itself at the start of every run.
// Exit code is that of the test: 0 all well, 1 something failed, 2 used wrongly or the test itself is broken. A part with no jobs ends with 0 and says so.
import fs from "node:fs"; import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const [kind, dir, part, pkg = ".", size = "iphone"] = process.argv.slice(2), here = (f) => new URL(f, import.meta.url), esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ORDER = "slice P04 P08 P02 P07 P14 P03 P05 P10 P09 P12 P01 P06 P11 P16 P13 P18 P15 P23 P19 P21 P20 P22 P24 P25 P28 P29 P17 P27 P30 P26".split(" ");   // everyday jobs first
const rank = (f) => { const i = ORDER.findIndex((k) => f.startsWith(k)); return i < 0 ? 99 : i; };
async function load(what, only) {
  const out = []; for (const f of fs.readdirSync(here(`./${what}/`)).filter((x) => x.endsWith(".mjs")).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))) {
    if (!new RegExp(only).test(f)) continue; const m = await import(here(`./${what}/${f}`));
    for (const j of what === "writes" ? m.jobs : m.screens) out.push({ id: what === "writes" ? `${f.slice(0, -4)}/${j.name}` : j.name, plant: j.expect === "different" });
  } return out;
}
if (kind === "list") { const l = await load(dir, part || "."); console.log(`${l.length} ${dir} jobs, ${l.filter((j) => j.plant).length} planted errors`); process.exit(0); }
const m = /^(\d+)\/(\d+)$/.exec(part || ""); if (!["writes", "press"].includes(kind) || !m || +m[1] < 1 || +m[1] > +m[2] || !dir) { console.error("testpart.mjs writes|press <build dir> <part>/<parts> [packages] [size]"); process.exit(2); }
const all = await load(kind, pkg), mine = all.filter((j, i) => Math.floor((i * +m[2]) / all.length) === +m[1] - 1);
if (!mine.length) { console.log(`part ${part}: no jobs, nothing was tested`); process.exit(0); }
if (kind === "writes" && !mine.some((j) => j.plant)) { const p = (await load("writes", ".")).filter((j) => j.plant); if (!p.length) { console.error("no planted error anywhere"); process.exit(2); } mine.push(all.find((j) => j.plant) || p[0]); }
console.log(`part ${part} of ${kind}: ${mine.length} jobs${kind === "press" ? ` at ${size}` : `, ${mine.filter((j) => j.plant).length} planted`}`);
const want = `^(${mine.map((j) => esc(j.id)).join("|")})$`, args = kind === "writes" ? [fileURLToPath(here("./writes.mjs")), dir, want, "--home"] : [fileURLToPath(here("./press.mjs")), dir, size, want];
const r = spawnSync(process.execPath, args, { stdio: "inherit" }); process.exit(r.status ?? 2);
