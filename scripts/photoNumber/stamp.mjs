// ── STAMP A COPY FOR ONE CHANNEL, NEVER STOPPING THE POST (Junid, 17 Dec 2026) ─────────────────────────────────────
// The one door every channel uses: (the photo's bytes, the product) → the bytes to post. Whatever goes wrong, the bytes
// that came in go back out, the reason is logged and kept for the daily report.
//
// SWITCH, one per channel, read at every post (no restart): config/photoNumber/{whatsapp|social|tiktok|website} = true | false.
// A switch that is missing or cannot be read takes the channel's default: social and TikTok OFF (Junid, 30 Dec 2026: no
// number on social media posts), WhatsApp and the website ON. A number that cannot be read posts without one.
// marathon-group-poster carries a byte-for-byte copy (src/photonumber/): change both together.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureLabelCode, isLabelCode } from "./labelNumber.mjs";
import { chooseSide, coverUnder, numberOn, numberText, pillBox, stampPhoto } from "./pill.mjs";

export const CHANNELS = Object.freeze(["whatsapp", "social", "tiktok", "website"]);
export const DEFAULT_ON = Object.freeze({ whatsapp: true, social: false, tiktok: false, website: true });
export const LEDGER = process.env.PHOTO_NUMBER_LEDGER || path.join(os.homedir(), ".marathon-photo-number", "stamps.jsonl");
const CHILD = path.join(path.dirname(fileURLToPath(import.meta.url)), "mask-child.mjs");
const STEP_MS = 15_000, MIN_FREE = 20; // % of memory free below which the outline is not looked for (Jamie comes first)

const within = (p, ms, what) => {
  let t;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${what} took over ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(t));
};

export async function channelOn(db, channel) {
  if (!CHANNELS.includes(channel)) throw new Error(`unknown channel ${channel}`);
  try {
    const v = (await within(db.ref(`config/photoNumber/${channel}`).once("value"), STEP_MS, "the switch")).val();
    return typeof v === "boolean" ? v : DEFAULT_ON[channel];
  } catch { return DEFAULT_ON[channel]; }
}

function freeMemory() {
  return new Promise((yes) => execFile("/usr/bin/memory_pressure", [], { timeout: 5000 }, (e, out) => {
    const m = !e && /free percentage:\s*(\d+)%/.exec(out);
    yes(m ? Number(m[1]) : null);
  }));
}

/** The product's outline of one picture, or null (no model, little memory, too slow): the pill then goes top right. Never throws. */
export async function productMask(bytes, { modules = null, log = () => {}, timeoutMs = 40_000 } = {}) {
  let dir = null;
  try {
    const free = await freeMemory();
    if (free != null && free < MIN_FREE) { log(`photo number: outline not looked for (${free}% memory free)`); return null; }
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "photo-number-"));
    const file = path.join(dir, "p");
    fs.writeFileSync(file, bytes);
    const out = await new Promise((yes, no) => execFile(process.execPath, [CHILD, file], {
      timeout: timeoutMs, killSignal: "SIGKILL", maxBuffer: 4 << 20, env: { ...process.env, ...(modules ? { PHOTO_NUMBER_MODULES: modules } : {}) },
    }, (e, stdout) => (e ? no(new Error(e.killed ? "too slow" : String(e.message).split("\n")[0])) : yes(stdout))));
    const r = JSON.parse(out.trim().split("\n").pop());
    if (r.error) throw new Error(r.error);
    return { width: r.width, height: r.height, data: Buffer.from(r.mask, "base64") };
  } catch (e) { log(`photo number: no outline (${String(e?.message || e).slice(0, 120)}) — top right`); return null; }
  finally { if (dir) fs.rmSync(dir, { recursive: true, force: true }); }
}

/** How much product lies under the pill in each corner: { right, left }, or null when the outline is not known. */
export async function cornerCover(sharp, bytes, { region = null, framed = false, digits = 5, ...o } = {}) {
  const mask = await productMask(bytes, o);
  if (!mask) return null;
  const { autoOrient, width: w0, height: h0, orientation } = await sharp(bytes).metadata();
  const turned = (orientation || 1) >= 5, width = autoOrient?.width ?? (turned ? h0 : w0), height = autoOrient?.height ?? (turned ? w0 : h0);
  const at = (side) => coverUnder(mask, pillBox({ width, height, region, side, framed, text: "8".repeat(digits) }), width, height);
  return { right: at("right"), left: at("left") };
}

/** One line per photo, for the daily report. Never throws. */
export function record(entry, file = LEDGER) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try { if (fs.statSync(file).size > 4 << 20) fs.renameSync(file, `${file}.1`); } catch { /* none yet */ }
    fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  } catch { /* the post matters, not its record */ }
}

/**
 * → { bytes, stamped, number, code, side, checked, why }. Never throws; not stamped = the bytes that came in.
 *   cover     { right, left } when it is already known (undefined: looked for now; null: not known, top right)
 *   code,side a decision made earlier for this very post (an album that resumes must be drawn the same again)
 */
export async function stampForPost({ db, sharp, bytes, pid, channel, region = null, framed = false, cover, code = null, side = null, quality, mozjpeg, modules = null, log = () => {}, ledger = LEDGER, deps = {} }) {
  const d = { ensureLabelCode, stampPhoto, cornerCover, ...deps };
  const out = (r) => {
    if (r.why !== "off") record({ channel, pid, number: r.number || null, side: r.side || null, checked: !!r.checked, ok: r.stamped || r.why === "already", ...(r.why ? { why: r.why } : {}) }, ledger);
    return r;
  };
  try {
    // (a post drawn before, code and side given, is finished as it began: the switch is for new ones)
    if (!(isLabelCode(code) && side) && !(await channelOn(db, channel))) return out({ bytes, stamped: false, why: "off" });
    const on = await numberOn(sharp, bytes);
    if (on) return out({ bytes, stamped: false, number: on, why: "already" });
    const label = isLabelCode(code) ? code : (await within(d.ensureLabelCode(db, pid), STEP_MS, "the label number")).code;
    const c = side ? null : cover !== undefined ? cover : await d.cornerCover(sharp, bytes, { region, framed, digits: numberText(label).length, modules, log });
    const where = side || chooseSide(c);
    const r = await within(d.stampPhoto(sharp, bytes, { code: label, region, side: where, framed, ...(quality ? { quality } : {}), ...(mozjpeg != null ? { mozjpeg } : {}) }), STEP_MS, "drawing the number");
    return out({ bytes: r.bytes, stamped: true, number: r.number, code: label, side: where, checked: !!(c || side), width: r.width, height: r.height });
  } catch (e) {
    const why = String(e?.message || e).slice(0, 160);
    log(`photo number: ${pid} goes out WITHOUT its number (${why})`);
    return out({ bytes, stamped: false, why });
  }
}

/** The ledger since a moment, each product once per channel (its last try): { stamped, left, unchecked, failed: [{ channel, pid, why }] }. Never throws. */
export function summary(sinceMs, file = LEDGER) {
  const last = new Map();
  for (const f of [`${file}.1`, file]) {
    let text = "";
    try { text = fs.readFileSync(f, "utf8"); } catch { continue; }
    for (const line of text.split("\n")) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (Date.parse(e.at) >= sinceMs && e.why !== "already") last.set(`${e.channel}/${e.pid}`, e);
    }
  }
  const s = { stamped: 0, left: 0, unchecked: 0, failed: [] };
  for (const e of last.values()) {
    if (e.ok) { s.stamped++; if (e.side === "left") s.left++; if (!e.checked) s.unchecked++; } else s.failed.push({ channel: e.channel, pid: e.pid, why: e.why });
  }
  return s;
}
