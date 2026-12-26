#!/usr/bin/env node
// ─── CARD PHOTOS, made on this Mac, written ONLY to a local folder ───────────
//   node scripts/thumbs/card-photos.mjs --todo=FILE --dir=DIR --state=DIR2 [--limit=N] [--sheet=FILE.png]
//
// FILE: one {"pid","photoUrl"} a line. Each photo is fetched by its own public
// address (no login, no database), resized in memory, checked against itself
// and written as DIR/<id>.<tag>.webp. The original is never on disk.
// DIR/index.json and DIR/files.txt list the cards of each product's current
// photo (DIR/current.json remembers it, from every list file run so far).
// DIR2 keeps the run's byte count and log. `touch DIR2/STOP` stops; to carry
// on, `rm DIR2/STOP` and run again.
// It never downloads past MAX_DOWNLOAD bytes in all, and waits for disk and memory.
//
// --copy: FILE's rows are {"pid","photoUrl","md5","bytes"} of thumb_300 files
// already proven to be of the current photo (300 wide, not landscape). Each is
// kept byte for byte (no second encoding), checked against the md5 from the
// Storage listing, under the same name.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync, appendFileSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { BOX, QUALITY, MAX_DIFF, cardFileName, cardIndex, olderFiles, readWithin, sizeIsRight, meanDiff } from "./cardPhotosCore.mjs";

const sharp = createRequire(import.meta.url)("sharp");
sharp.concurrency(1);
sharp.cache(false);

const COPY = process.argv.includes("--copy");
const MAX_DOWNLOAD = COPY ? 188.6e6 : 270e6;   // "188.5 MB" / "about 268 MB": no further
const START_DISK_GB = COPY ? 15.5 : 15.3;      // GiB
const MIN_DISK_GB = COPY ? 15.02 : 15.3;       // a batch is ~2 MB: never under 15
const MIN_FREE_PERCENT = 25;
const BATCH = 50;
const AT_ONCE = 4;

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const TODO = arg("todo"), DIR = arg("dir"), STATE = arg("state");
if (!TODO || !DIR || !STATE) { console.error("--todo= --dir= --state= are required"); process.exit(2); }
mkdirSync(DIR, { recursive: true });
mkdirSync(STATE, { recursive: true });
const STOP = join(STATE, "STOP");
const RUN = join(STATE, "card-run.json");
const LOG = join(STATE, "card-made.jsonl");

const run = existsSync(RUN) ? JSON.parse(readFileSync(RUN, "utf8")) : { downloaded: 0, diskBefore: null, diskLowest: null };
const freeGB = () => Number(execFileSync("df", ["-k", "/System/Volumes/Data"], { encoding: "utf8" }).trim().split("\n").pop().split(/\s+/)[3]) / 1048576;
const freeMemory = () => Number(/free percentage:\s*(\d+)%/.exec(execFileSync("memory_pressure", ["-Q"], { encoding: "utf8" }))?.[1]);
const sawDisk = () => {
  const gb = +freeGB().toFixed(2);
  run.diskBefore ??= gb;
  run.diskLowest = Math.min(run.diskLowest ?? gb, gb);
  return gb;
};
const atomic = (file, text) => { writeFileSync(`${file}.tmp`, text); renameSync(`${file}.tmp`, file); };
const CURRENT = join(DIR, "current.json");
const current = existsSync(CURRENT) ? JSON.parse(readFileSync(CURRENT, "utf8")) : {};
const writeLists = () => {
  const index = cardIndex(readdirSync(DIR), current);
  atomic(join(DIR, "index.json"), JSON.stringify(index));
  atomic(join(DIR, "files.txt"), Object.entries(index.cards).map(([pid, tag]) => `${pid}.${tag}.webp\n`).join(""));
};
const dropOlder = (name) => { for (const n of olderFiles(readdirSync(DIR), name)) unlinkSync(join(DIR, n)); };
const small = (buf) => sharp(buf, { failOn: "none" }).rotate().flatten({ background: "#fff" }).resize(64, 64, { fit: "fill" }).toColourspace("srgb").raw().toBuffer();
const upright = async (buf) => { const m = await sharp(buf, { failOn: "none" }).metadata(); return m.orientation >= 5 ? { width: m.height, height: m.width } : { width: m.width, height: m.height }; };

const pairs = [];                    // for the sheet: [name, original picture, card]
const sheetFile = arg("sheet");

const BUCKET_URL = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";

async function copyThumb({ pid, photoUrl, md5, bytes }) {
  const name = cardFileName(pid, photoUrl);
  if (!name) return "skip: no name";
  const file = join(DIR, name);
  if (existsSync(file)) return "already made";
  const res = await fetch(`${BUCKET_URL}${encodeURIComponent(`products/${pid}/thumb_300.webp`)}?alt=media`);
  if (!res.ok) return `skip: thumbnail not readable (HTTP ${res.status})`;
  const thumb = await readWithin(run, MAX_DOWNLOAD, res, bytes);
  if (!thumb) return "skip: download limit";
  if (!thumb.length || createHash("md5").update(thumb).digest("base64") !== md5) return "skip: thumbnail is not the listed one";
  const meta = await sharp(thumb).metadata();
  await sharp(thumb).raw().toBuffer();           // decodes right through
  if (meta.format !== "webp" || meta.width !== 300 || meta.height < 300) {
    appendFileSync(LOG, `${JSON.stringify({ name, failed: true, out: { width: meta.width, height: meta.height } })}\n`);
    return "FAILED check";
  }
  writeFileSync(`${file}.tmp`, thumb);
  renameSync(`${file}.tmp`, file);
  dropOlder(name);
  appendFileSync(LOG, `${JSON.stringify({ name, copy: true, out: { width: meta.width, height: meta.height }, downloaded: thumb.length, bytes: thumb.length })}\n`);
  return "made";
}

async function one({ pid, photoUrl }) {
  const name = cardFileName(pid, photoUrl);
  if (!name) return "skip: no name";
  const file = join(DIR, name);
  if (existsSync(file)) return "already made";
  if (!photoUrl.startsWith("https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/products%2F")) return "skip: not a product photo address";
  const res = await fetch(photoUrl);
  if (!res.ok) return `skip: photo not readable (HTTP ${res.status})`;
  const original = await readWithin(run, MAX_DOWNLOAD, res);
  if (!original) return "skip: download limit or size not stated";
  const card = await sharp(original, { failOn: "none" }).rotate().resize({ ...BOX, fit: "inside", withoutEnlargement: true }).webp({ quality: QUALITY }).toBuffer();
  writeFileSync(`${file}.tmp`, card);
  const back = readFileSync(`${file}.tmp`);
  const [src, out] = await Promise.all([upright(original), upright(back)]);
  const diff = meanDiff(await small(original), await small(back));
  if (!sizeIsRight(src, out) || !(diff <= MAX_DIFF)) {
    unlinkSync(`${file}.tmp`);
    appendFileSync(LOG, `${JSON.stringify({ name, failed: true, src, out, diff })}\n`);
    return "FAILED check";
  }
  renameSync(`${file}.tmp`, file);
  dropOlder(name);
  appendFileSync(LOG, `${JSON.stringify({ name, src, out, diff: +diff.toFixed(2), downloaded: original.length, bytes: card.length })}\n`);
  if (sheetFile) {
    const fit = (b) => sharp(b, { failOn: "none" }).rotate().resize(360, 300, { fit: "contain", background: "#202836" }).flatten({ background: "#202836" }).png().toBuffer();
    pairs.push([`${src.width}x${src.height} > ${out.width}x${out.height} diff ${diff.toFixed(1)}`, await fit(original), await fit(back)]);
  }
  return "made";
}

const todo = readFileSync(TODO, "utf8").split("\n").filter(Boolean).map(JSON.parse).slice(0, Number(arg("limit")) || undefined);
// The list file says which photo is current: record it, and relist, before anything can fail.
for (const { pid, photoUrl } of todo) current[pid] = cardFileName(pid, photoUrl) || "";
atomic(CURRENT, JSON.stringify(current));
writeLists();
const tally = {};
let stopped = null;
sawDisk();
for (let at = 0; at < todo.length && !stopped; at += BATCH) {
  for (;;) {
    if (existsSync(STOP)) { stopped = "stop file"; break; }
    const gb = sawDisk(), memory = freeMemory();
    if (gb >= (at ? MIN_DISK_GB : START_DISK_GB) && memory > MIN_FREE_PERCENT) break;
    console.log(`${new Date().toISOString()} waiting: disk ${gb} GB free, memory ${memory}% free`);
    await new Promise((ok) => setTimeout(ok, 60000));
  }
  if (stopped) break;
  const batch = todo.slice(at, at + BATCH);
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < batch.length && !stopped) {
      if (existsSync(STOP)) { stopped = "stop file"; break; }
      if (run.downloaded >= MAX_DOWNLOAD) { stopped = "download limit reached"; break; }
      const row = batch[next++];
      let how;
      try { how = await (COPY ? copyThumb(row) : one(row)); } catch (e) { how = "FAILED"; console.log(`${row.pid}: ${String(e?.message || e).slice(0, 160)}`); }
      tally[how] = (tally[how] || 0) + 1;
      if ((tally.FAILED || 0) + (tally["FAILED check"] || 0) > 5) stopped = "more than 5 failures";
    }
  }));
  sawDisk();
  atomic(RUN, JSON.stringify(run));
  writeLists();
  console.log(`${Math.min(at + BATCH, todo.length)}/${todo.length} downloaded ${(run.downloaded / 1e6).toFixed(1)} MB`);
}

if (sheetFile && pairs.length) {
  const cells = [];
  for (const [i, [text, a, b]] of pairs.entries()) {
    const left = (i % 2) * 740, top = Math.floor(i / 2) * 332;
    const label = Buffer.from(`<svg width="720" height="28"><text x="4" y="20" font-family="Helvetica" font-size="17" fill="#fff">#${i + 1} original | card  ${text.replace(">", "to")}</text></svg>`);
    cells.push({ input: label, left, top }, { input: a, left, top: top + 28 }, { input: b, left: left + 360, top: top + 28 });
  }
  await sharp({ create: { width: 1460, height: 332 * Math.ceil(pairs.length / 2), channels: 3, background: "#b03030" } }).composite(cells).png().toFile(sheetFile);
}

const files = readdirSync(DIR).filter((n) => n.endsWith(".webp"));
const kept = files.reduce((sum, n) => sum + statSync(join(DIR, n)).size, 0);
const diskAfter = sawDisk();
atomic(RUN, JSON.stringify(run));
writeLists();
console.log(JSON.stringify({ tally, files: files.length, downloadedMB: +(run.downloaded / 1e6).toFixed(1), keptMB: +(kept / 1e6).toFixed(1), diskBefore: run.diskBefore, diskLowest: run.diskLowest, diskAfter, stopped }, null, 1));
process.exit(stopped || tally.FAILED || tally["FAILED check"] ? 1 : 0);
