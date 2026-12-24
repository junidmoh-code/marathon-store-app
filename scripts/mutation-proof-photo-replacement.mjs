#!/usr/bin/env node
// Mutation proof for Photo Replacement (29 Nov 2026). Each mutation breaks one
// guarantee in the source; the named tests MUST then fail. Every file is
// restored byte-for-byte afterwards, pass or fail. Commit before running.
//
//   node scripts/mutation-proof-photo-replacement.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const QUEUE = "src/utils/photoReplacement.js";
const MASTER = "src/utils/photoMaster.js";
const MASTER_BROWSER = "src/utils/photoMasterBrowser.js";
const QTESTS = ["src/utils/photoReplacement.test.js", "src/components/photoReplacement/PhotoReplacementScreen.render.test.jsx"];
const MTESTS = ["src/utils/photoMaster.test.js", "src/utils/photoMasterHeic.test.js"];

const MUTATIONS = [
  // ── the queue filter ──
  { name: "queue floods with the existing catalogue (go-live ignored)", file: QUEUE, tests: QTESTS,
    from: "if (created != null && created >= goLiveMs) return \"new\";", to: "if (created != null && created >= 0) return \"new\";" },
  { name: "go-live boundary off by one (> instead of >=)", file: QUEUE, tests: QTESTS,
    from: "created >= goLiveMs", to: "created > goLiveMs" },
  { name: "replaced products stay in the queue", file: QUEUE, tests: QTESTS,
    from: "if (!p || !p.id || isDeactivated(p) || isPhotoReplaced(p)) return null;", to: "if (!p || !p.id || isDeactivated(p)) return null;" },
  { name: "no-photo products dropped from the queue", file: QUEUE, tests: QTESTS,
    from: "if (!primaryPhotoUrl(p)) return \"no-photo\";", to: "" },
  { name: "deactivated products enter the queue", file: QUEUE, tests: QTESTS,
    from: "if (!p || !p.id || isDeactivated(p) || isPhotoReplaced(p)) return null;", to: "if (!p || !p.id || isPhotoReplaced(p)) return null;" },
  { name: "'Use this one' offered on someone else's photo", file: QUEUE, tests: QTESTS,
    from: "return !!url && masterBacksCurrentPhoto(p, url) && photoAddedBy(p) === uid;", to: "return !!url && masterBacksCurrentPhoto(p, url);" },
  { name: "'Use this one' offered without a master", file: QUEUE, tests: QTESTS,
    from: "return !!url && masterBacksCurrentPhoto(p, url) && photoAddedBy(p) === uid;", to: "return !!url && photoAddedBy(p) === uid;" },
  // ── the never-resize-the-master guarantee ──
  { name: "master resized to 2400px (a real sharp resize)", file: MASTER, tests: MTESTS,
    from: "  let blob = file;\n",
    to: "  let blob = new Blob([await (await import(\"sharp\")).default(Buffer.from(await file.arrayBuffer())).resize(2400, 2400, { fit: \"inside\" }).jpeg({ quality: 90 }).toBuffer()], { type: \"image/jpeg\" });\n" },
  { name: "master re-encoded at the same size (bytes change)", file: MASTER, tests: MTESTS,
    from: "  let blob = file;\n",
    to: "  let blob = new Blob([await (await import(\"sharp\")).default(Buffer.from(await file.arrayBuffer())).jpeg({ quality: 80 }).toBuffer()], { type: \"image/jpeg\" });\n" },
  { name: "every master goes through the converter", file: MASTER, tests: MTESTS,
    from: "if (fmt.kind === \"heif\") {", to: "if (fmt.kind === \"heif\" || true) {" },
  { name: "HEIC converted with a resize hint", file: MASTER_BROWSER, tests: MTESTS,
    from: "return heic.heicTo({ blob: file, type: \"image/jpeg\", quality });", to: "return heic.heicTo({ blob: file, type: \"image/jpeg\", quality, options: { resizeWidth: 2400 } });" },
  { name: "HEIC converted at low quality", file: MASTER, tests: MTESTS,
    from: "export const MASTER_HEIC_JPEG_QUALITY = 0.95;", to: "export const MASTER_HEIC_JPEG_QUALITY = 0.7;" },
];

function runTests(files) {
  const r = spawnSync("npx", ["vitest", "run", ...files], { encoding: "utf8" });
  return r.status === 0;
}

const status = spawnSync("git", ["status", "--porcelain", "--", QUEUE, MASTER, MASTER_BROWSER], { encoding: "utf8" }).stdout.trim();
if (status) { console.error("Commit first — these files have uncommitted changes:\n" + status); process.exit(2); }
if (!runTests([...QTESTS, ...MTESTS])) { console.error("The suite is not green before mutating — stop."); process.exit(2); }

let killed = 0;
const survivors = [];
for (const m of MUTATIONS) {
  const orig = readFileSync(m.file, "utf8");
  if (!orig.includes(m.from)) { console.error(`✗ cannot apply "${m.name}" — anchor not found in ${m.file}`); survivors.push(m.name); continue; }
  try {
    writeFileSync(m.file, orig.replace(m.from, m.to));
    const passed = runTests(m.tests);
    if (passed) { survivors.push(m.name); console.log(`✗ SURVIVED  ${m.name}`); }
    else { killed++; console.log(`✓ killed    ${m.name}`); }
  } finally {
    writeFileSync(m.file, orig);
  }
}
const clean = spawnSync("git", ["status", "--porcelain", "--", QUEUE, MASTER, MASTER_BROWSER], { encoding: "utf8" }).stdout.trim();
console.log(`\n${killed}/${MUTATIONS.length} mutations killed; sources restored: ${clean ? "NO — " + clean : "yes"}`);
process.exit(survivors.length || clean ? 1 : 0);
