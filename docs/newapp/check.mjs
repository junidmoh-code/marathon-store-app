// node docs/newapp/check.mjs : proves these pages against each other and against the code. Changes nothing.
// Exit 1 = a problem. "note" lines are not problems.
import fs from "node:fs"; import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../", import.meta.url)), here = "docs/newapp/";
const read = (f) => fs.readFileSync(root + f, "utf8"); const rows = (f) => read(here + f).trimEnd().split("\n").slice(1).map((l) => l.split("\t"));
const TOTAL = 561, bad = [], notes = [];
const expand = (t) => t.trim().split(/\s+/).flatMap((x) => { const m = /^([AC])(\d+)-\1(\d+)$/.exec(x); if (!m) return [x]; const o = []; for (let i = +m[2]; i <= +m[3]; i++) o.push(m[1] + String(i).padStart(3, "0")); return o; });
const ticks = (s) => [...(s || "").matchAll(/`([^`]+)`/g)].map((m) => m[1]);

// 1. the lines: each id once, in both tables
const homes = rows("homes.tsv").map(([id, pack, area, screen]) => ({ id, pack, area, screen })), map = rows("capability-map.tsv");
const count = (l) => { const m = new Map(); for (const x of l) m.set(x, (m.get(x) || 0) + 1); return m; };
const twice = (l) => [...count(l)].filter(([, n]) => n > 1).map(([x]) => x);
if (homes.length !== TOTAL) bad.push(`homes.tsv has ${homes.length} lines, not ${TOTAL}`);
for (const x of twice(homes.map((h) => h.id))) bad.push(`homes.tsv: ${x} is there twice`);
const ids = new Set(homes.map((h) => h.id)), mapped = new Set(map.map((r) => r[0]));
for (const x of ids) if (!mapped.has(x)) bad.push(`capability-map.tsv: ${x} is missing`);
for (const [x, p] of map) { if (!ids.has(x)) bad.push(`capability-map.tsv: ${x} is not in homes.tsv`); if (homes.find((h) => h.id === x)?.pack !== p) bad.push(`${x}: the two tables name different packages`); }

// 2. the packages: every id in exactly one
const text = read(here + "PACKAGES.md"), packs = {};
for (const part of text.split(/^## /m).slice(1)) { const name = part.split("\n")[0].trim(); if (!/^(P\d\d-|slice$)/.test(name)) continue;
  const line = (t) => part.split("\n").find((l) => l.startsWith(`- **${t}`))?.split(":**")[1] || "";
  packs[name] = { ids: expand(line("Lines")), has: ticks(line("Screens, already")), adds: [...part.matchAll(/^ {2}"([a-z.]+)": \{(.*)\},$/gm)].map((m) => ({ key: m[1], card: /card: "([^"]+)"/.exec(m[2])?.[1] })), sheets: ticks(line("Sheets and covers")), drawn: ticks(line("Screens drawn")), lead: ticks(line("Screens the lead")) }; }
const names = Object.keys(packs); if (names.length !== 31) bad.push(`PACKAGES.md has ${names.length} parts, not 30 packages and the slice`);
const all = names.flatMap((n) => packs[n].ids);
for (const x of twice(all)) bad.push(`${x} is in more than one package`);
for (const x of ids) if (!all.includes(x)) bad.push(`${x} is in no package`);
for (const n of names) for (const x of packs[n].ids) { const h = homes.find((y) => y.id === x); if (!h) bad.push(`${n}: ${x} is not a line of homes.tsv`); else if (h.pack !== n) bad.push(`${x}: ${n} in PACKAGES.md, ${h.pack} in homes.tsv`); }

// 3. the screens, against the code
const reg = new Set([...read("src/next/registry.js").matchAll(/^ {2}"([a-z.]+)": s\(/gm)].map((m) => m[1])), cards = read("src/next/access.js");
const owner = new Map(); const own = (k, n) => { if (owner.has(k)) bad.push(`${k} belongs to ${owner.get(k)} and ${n}`); owner.set(k, n); };
for (const n of names) { const p = packs[n];
  for (const k of [...p.has, ...p.drawn, ...p.lead]) { if (!reg.has(k)) bad.push(`${n}: ${k} is not in registry.js`); own(k, n); }
  for (const { key, card } of p.adds) { if (reg.has(key)) notes.push(`${n}: ${key} is in registry.js now, so leave it out of "more"`); own(key, n); if (!card || !new RegExp(`\\b${card}[:,]`).test(cards)) bad.push(`${n}: ${key} has card "${card}", which access.js does not know`); } }
const no = ticks(text.split("not to be built:**")[1]).filter((k) => /^[a-z]+\.[a-z.]+$/.test(k));
for (const k of reg) if (!owner.has(k) && !no.includes(k)) bad.push(`${k} is in registry.js and in no package`);
for (const h of homes) { if (/^(cmp\.|shell\.|retired$)/.test(h.screen) || h.pack === "slice") continue; const p = packs[h.pack]; if (p && ![...p.has, ...p.adds.map((a) => a.key), ...p.sheets].includes(h.screen)) bad.push(`${h.id}: ${h.screen} is not a screen or sheet of ${h.pack}`); }

// 4. the files these pages name
const pages = fs.readdirSync(root + here).filter((f) => f.endsWith(".md"));
for (const f of pages) for (const t of ticks(read(here + f).replace(/```[\s\S]*?```/g, ""))) if (/^(src|scripts|docs|functions|\.github)\/[\w./-]+$/.test(t) && !fs.existsSync(root + t)) if (/\/P\d\d-/.test(t)) continue; else (/scripts\/diag\/newapp\/(writes|press|lift|access)/.test(t) ? notes : bad).push(`${f} names ${t}, which is not on this branch`);
for (const [id, , , code] of map) for (const m of code.matchAll(/src\/[\w./-]+\.jsx?/g)) if (!fs.existsSync(root + m[0])) bad.push(`capability-map.tsv ${id}: ${m[0]} does not exist`);

// 5. the parts table of components.md, against kit.jsx
const kit = read("src/next/kit.jsx"), props = (s) => s.split(",").map((x) => x.trim().split(/[=:\s]/)[0]).filter((x) => x && !x.startsWith("..."));
const inKit = new Map([...kit.matchAll(/^export (?:function|const) ([A-Z]\w+)(?: = )?\((?:\{([^}]*)\}|(\w*))/gm)].map((m) => [m[1], props(m[2] || "")]));
const inDoc = new Map([...read(here + "components.md").matchAll(/^\| `([A-Z]\w+)` \| `\{ ([^}]*) \}`/gm)].map((m) => [m[1], props(m[2])]));
for (const [n, l] of inKit) { if (!inDoc.has(n)) { notes.push(`kit.jsx has ${n}, which components.md does not explain`); continue; } const d = inDoc.get(n); const a = l.filter((x) => !d.includes(x)), b = d.filter((x) => !l.includes(x)); if (a.length) notes.push(`${n}: components.md does not have ${a.join(", ")}`); if (b.length) notes.push(`${n}: kit.jsx does not have ${b.join(", ")} (yet)`); }
for (const n of inDoc.keys()) if (!inKit.has(n)) notes.push(`${n} is in components.md, not in kit.jsx (yet)`);

// 6. nothing private in these files
for (const f of fs.readdirSync(root + here, { recursive: true })) { if (!/\.(md|tsv|html|mjs|js|json|css|txt|svg)$/.test(f)) continue; const t = read(here + f); if (f !== "check.mjs" && /\/Users\/|\/home\/\w|[\w.]+@(?!anthropic\.com)[\w-]+\.\w+|\b0[678]\d{8}\b/.test(t)) bad.push(`${f} holds a home folder, an e-mail address or a phone number`); }

for (const n of names) console.log(`${n.padEnd(18)} ${String(packs[n].ids.length).padStart(3)} lines  ${packs[n].has.length + packs[n].adds.length + packs[n].drawn.length + packs[n].lead.length} screens`);
console.log(`\n${all.length} ids in ${names.length - 1} packages and the slice, ${new Set(all).size} different, ${homes.length} in homes.tsv, ${homes.filter((h) => h.screen === "retired").length} of them retired`);
for (const x of notes) console.log(`note: ${x}`); for (const x of bad) console.log(`PROBLEM: ${x}`);
console.log(bad.length ? `${bad.length} problems` : "all 561 lines are in exactly one package or in the slice"); process.exit(bad.length ? 1 : 0);
