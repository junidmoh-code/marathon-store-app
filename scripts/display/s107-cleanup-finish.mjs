// S107 finishing pass for the 07:12Z apply run. That run cleared slots correctly but its success check
// read a cleared slot (Firebase drops null fields) as refused, so (1) the slot writes are missing from its
// undo log and (2) the doubles' loser rows were left open. This pass:
//   - rebuilds a COMPLETE undo log: every touched path whose current value is the cleanup's own write,
//     with `before` from the full backup, plus the rows closed now;
//   - closes the open rows of each double's loser shop, only where that shop's slot is now the cleanup's tombstone.
//   node scripts/display/s107-cleanup-finish.mjs            # dry run
//   node scripts/display/s107-cleanup-finish.mjs --apply
import fs from "fs";
import { createRequire } from "module";
import { db } from "../specials/_db.mjs";
const require = createRequire(import.meta.url);
const { claimClose } = require("../../functions/displayRows/lib.cjs");
const RUN = "2026-12-18T07-12-26-113Z";
const D = process.env.HOME + "/brain/workers/S107-DOUBLEDISPLAY/data";
const RB = process.env.HOME + "/marathon-rollbacks/2026-12-18-S107-DOUBLEDISPLAY";
const APPLY = process.argv.includes("--apply");
const plan = JSON.parse(fs.readFileSync(`${D}/plan-${RUN}.json`, "utf8"));
const backup = JSON.parse(fs.readFileSync(`${RB}/backup-${RUN}.json`, "utf8"));
const oldUndo = JSON.parse(fs.readFileSync(`${RB}/undo-log-${RUN}.json`, "utf8"));
const val = async (p) => (await db.ref(p).once("value")).val();
const coldSafe = (fn) => (cur) => (cur === null ? null : fn(cur));
const mine = (v) => !!v && (v.by === "system:s107-cleanup" || String(v.closedBy || "").startsWith("system:s107_"));
const now = new Date().toISOString();

const logged = new Map(); for (const e of oldUndo) for (const w of e.writes) logged.set(w.path, w);
let addSlot = 0, closedNow = 0, wouldClose = 0, notMine = 0;
const undo = [];
for (const e of oldUndo) {
  const writes = [...e.writes];
  const slotPaths = e.step === "sold" ? [`settings/displaySlots/${e.store}/${e.pid}`]
    : e.sizesBefore.slice(1).map((s) => `settings/displaySlots/${s.split(":")[0]}/${e.pid}`);
  for (const p of slotPaths) {
    if (logged.has(p)) continue;
    const cur = await val(p);
    if (mine(cur)) { writes.push({ path: p, before: backup[p], after: cur }); addSlot++; }
    else if (e.step === "double") notMine++;
  }
  if (e.step === "double") {
    const d = plan.doubles.find((x) => x.pid === e.pid && x.div === e.div);
    for (const l of d.losers) {
      const slotNow = await val(`settings/displaySlots/${l.store}/${d.pid}`);
      if (l.slotLive && !mine(slotNow)) continue;                    // slot not cleared by us: leave its rows
      for (const r of l.openRows) {
        const p = `settings/displayRows/${l.store}/${d.pid}/${r}`;
        if (logged.has(p)) continue;
        const cur = await val(p);
        if (!cur || cur.status !== "open") continue;
        if (!APPLY) { wouldClose++; continue; }
        const t = await db.ref(p).transaction(coldSafe((c) => claimClose(c, { at: now, reason: "replaced", via: "s107_division", movementId: `${d.keep.store}:${d.keep.at}` })));
        const after = t.snapshot && t.snapshot.val();
        if (t.committed && after && after.status === "closed" && after.closedAt === now) { writes.push({ path: p, before: backup[p] ?? cur, after }); closedNow++; }
      }
    }
  }
  undo.push({ ...e, writes });
}
console.log(`slot writes added to the log: ${addSlot}; doubles whose loser slot is not ours: ${notMine}; rows ${APPLY ? "closed now: " + closedNow : "to close: " + wouldClose}`);
if (APPLY) {
  const f = `${RB}/undo-log-complete-${RUN}.json`;
  fs.writeFileSync(f, JSON.stringify(undo, null, 1), { flag: "wx" });
  console.log("complete undo log:", f, "| writes:", undo.reduce((n, e) => n + e.writes.length, 0));
}
process.exit(0);
