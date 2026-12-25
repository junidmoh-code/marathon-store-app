// node scripts/split/check-text.mjs <the App.jsx from before the move>
// Proves the move lost and changed nothing: every line of the old App.jsx, import lines aside, is in appSource(), the
// same number of times and in the same order.
import fs from "node:fs"; import { createRequire } from "node:module";
const { appSource } = createRequire(import.meta.url)("../../src/testing/appSource.cjs");
const tidy = (t) => t.replace(/^import [\s\S]*?;[^\n]*$/gm, "").split("\n").map((l) => l.trimEnd()).filter(Boolean);
const old = tidy(fs.readFileSync(process.argv[2], "utf8")), now = tidy(appSource());
const count = (l) => { const m = new Map(); for (const x of l) m.set(x, (m.get(x) || 0) + 1); return m; };
const a = count(old), b = count(now);
const lost = [...a].filter(([l, n]) => (b.get(l) || 0) < n), added = [...b].filter(([l, n]) => (a.get(l) || 0) < n);
// Order: from the first declaration on (the comments between the imports go with their imports).
const first = old.findIndex((l) => /^(?:export )?(?:async )?(?:function|const) /.test(l) && !/^const photoReplacementActions/.test(l));
let i = first; for (const l of now) if (l === old[i]) i++;
console.log(`old ${old.length} lines, now ${now.length}; lost ${lost.length}, added ${added.length}; in order up to old line ${i} of ${old.length}`);
console.log("LOST\n" + lost.slice(0, 25).map(([l]) => l.slice(0, 160)).join("\n"));
console.log("ADDED\n" + added.slice(0, 60).map(([l]) => l.slice(0, 160)).join("\n"));
if (i < old.length) console.log("first line out of order: " + old[i].slice(0, 200));
