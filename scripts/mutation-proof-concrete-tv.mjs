// ─── MUTATION PROOF — the Concrete TV's division wall and the website-order rule
//
// Breaks, one at a time, the properties the Concrete TV work promises, and
// asserts the test suite goes RED for each:
//   • a board shows only its OWN division's photos (the division photo filter);
//   • website orders are on no TV board (the exclusion), known by structure;
//   • the Concrete reel: a new order takes the light first, a rebuild does not
//     move it, tomorrow's orders are not drawn; the clock is SAST.
// A mutation that survives names a promise nobody is testing.
//
// Writes nothing but the source files it mutates, and restores each from its
// own bytes on every exit path (crash, Ctrl-C). Refuses to run on a dirty tree
// (scripts/lib/mutationPreflight.mjs) — commit first.
//
//   node scripts/mutation-proof-concrete-tv.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { requireCleanTree } from "./lib/mutationPreflight.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const F = {
  bg:       new URL("../src/utils/tvBackgrounds.js", import.meta.url),
  shared:   new URL("../src/components/tv/boardShared.jsx", import.meta.url),
  concrete: new URL("../src/components/tv/ConcreteBoard.jsx", import.meta.url),
  reel:     new URL("../src/components/tv/concreteReel.js", import.meta.url),
  marathon: new URL("../src/components/TvDisplayMockup.jsx", import.meta.url),
  section:  new URL("../src/components/TvBackgroundsSection.jsx", import.meta.url),
  orders:   new URL("../src/utils/tvBoardOrders.js", import.meta.url),
  app:      new URL("../src/App.jsx", import.meta.url),
  rows:     new URL("../src/components/tv/queueBoardRows.js", import.meta.url),
  cache:    new URL("../src/components/tv/tvBackgroundCache.js", import.meta.url),
};
// Filesystem paths, not URL objects: a URL stringifies to "file:///…", a
// pathspec git matches against nothing — the check would pass vacuously.
requireCleanTree(Object.values(F).map((u) => fileURLToPath(u)));

const TESTS = [
  "src/components/tv/ConcreteBoard.render.test.jsx",
  "src/components/tv/concreteReel.test.js",
  "src/components/tv/queueBoardRows.test.js",
  "src/utils/tvBackgrounds.division.test.js",
  "src/components/TvBackgroundsSection.io.test.js",
  "src/utils/tvBoardOrders.test.js",
  "src/tvScreenWiring.pin.test.js",
  "src/components/TvDisplayMockup.render.test.jsx",
  "src/components/TvDisplayMockup.marathonUnchanged.test.jsx",
  "src/components/tv/boardShared.background.test.jsx",
  "src/components/tv/tvBackgroundCache.test.js",
];

const originals = new Map(Object.values(F).map((u) => [u, readFileSync(u, "utf8")]));
const restore = () => { for (const [u, s] of originals) { try { writeFileSync(u, s); } catch { /* nothing left to do */ } } };
process.on("exit", restore);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { restore(); process.exit(130); });

// [name, file, find, replace] — `find` must occur EXACTLY once, or the
// mutation would "survive" without ever having been applied.
const MUTATIONS = [
  // ── the division photo filter ──
  ["every division is treated as Marathon", F.bg,
    'export const tvDivisionOf = (division) => (division === "concrete" ? "concrete" : "marathon");',
    'export const tvDivisionOf = (division) => "marathon";'],
  ["Concrete's list IS Marathon's node", F.bg,
    'concrete: Object.freeze({ path: "settings/tvBackgroundsConcrete",',
    "concrete: Object.freeze({ path: TV_BACKGROUNDS_PATH,"],
  ["Concrete photos are stored in Marathon's folder", F.bg,
    "storageDir: `${TV_BACKGROUNDS_STORAGE_DIR}/concrete`",
    "storageDir: TV_BACKGROUNDS_STORAGE_DIR"],
  ["the board's read ignores its division", F.bg,
    "const path = tvBackgroundsPath(division);",
    'const path = tvBackgroundsPath("marathon");'],
  ["the Marathon board draws Concrete's list", F.marathon,
    'useBoardBackground("marathon", wallPhoto)',
    'useBoardBackground("concrete", wallPhoto)'],
  ["the Workshop writes every division into Marathon's node", F.section,
    "const base = tvBackgroundsPath(division);",
    'const base = tvBackgroundsPath("marathon");'],
  ["the TV prefetches nothing ahead / the next photo is the current one", F.bg,
    "return next && next.url !== cur?.url ? next : null;",
    "return cur;"],
  ["the look ignores the division: every board is Marathon's", F.marathon,
    'return division === "concrete" ? <ConcreteBoard {...props} /> : <MarathonBoard {...props} />;',
    "return <MarathonBoard {...props} />;"],
  ["a division's prune sweeps the other division's cached photos", F.cache,
    "if (!keep.has(u) && owns(u)) {",
    "if (!keep.has(u)) {"],
  ["the board claims every cached photo as its own", F.shared,
    "const owns = (u) => photoUrlBelongsTo(division, u);",
    "const owns = () => true;"],
  ["the board prefetches today's whole pool again", F.shared,
    'const wantKey = [picked?.url, next?.url].filter(Boolean).join("\\n");',
    'const wantKey = cfg ? cfg.photos.map((p) => p.url).join("\\n") : "";'],
  // ── website orders on no TV board ──
  ["the exclusion is dropped from the board filter", F.orders,
    "    && !isWebsiteOrder(o)\n",
    ""],
  ["nothing is a website order", F.orders,
    "  if (!o || typeof o !== \"object\") return false;",
    "  return false;"],
  ["channel 'online' no longer counts", F.orders,
    '  if (o.channel === "online") return true;',
    ""],
  ["the Shopify order link no longer counts", F.orders,
    '  if (o.onlineOrderId != null && o.onlineOrderId !== "") return true;',
    ""],
  ["a website-code key no longer counts", F.orders,
    "  return o.id != null && keyInTvOnlineOrdersRange(o.id);",
    "  return false;"],
  ["the TV board skips the filter (website orders and voice back)", F.app,
    "() => tvBoardOrders(ordersRaw, boardNetwork, section)",
    "() => (ordersRaw || []).filter(Boolean)"],
  ["the Marathon kiosk reads the website-code ranges again", F.app,
    "const ranges = [[TV_ORDER_KEY_START, TV_ORDER_KEY_END]];",
    'const ranges = [[TV_ORDER_KEY_START, TV_ORDER_KEY_END], ["AAA", "QZZ"], ["RAA", "ZZZ"]];'],
  // ── connection bar and clock ──
  ["tomorrow's orders are drawn in OUT OF STOCK", F.concrete,
    "column={board[p.id]}",
    'column={p.id === "oos" ? board.tomorrow : board[p.id]}'],
  ["the reel knows an order by its position again", F.reel,
    'return String(row?.key ?? row?.number ?? "").replace(/:\\d+$/, "");',
    'return String(row?.key ?? row?.number ?? "");'],
  ["a new order waits its turn at the end of the round", F.reel,
    "s.queue = ids.filter((id) => fresh.includes(id) || s.queue.includes(id));",
    ""],
  ["on a busy day the oldest orders are never lit (an interrupted round is forgotten)", F.reel,
    "s.resume = then;",
    ";"],
  ["a number that just landed is pushed on at once by a waiting new order", F.reel,
    'if (timer && prev.phase === "turn" && s.queue.length && s.cur)',
    "if (false)"],
  ["the rest starts again whenever something below changes", F.reel,
    "Math.min(REST_MS, Math.max(0, s.landed + REST_MS - at))",
    "REST_MS"],
  ["an arriving order leaves the light empty first", F.reel,
    "const wrong = state.items.filter((it) => (it.slot >= 1 &&",
    "const wrong = state.items.filter((it) => (it.slot >= 0 &&"],
  ["the same number is drawn twice", F.reel,
    "if (!number || seen.has(number)) continue;",
    "if (!number) continue;"],
  ["a picture that did not arrive is never asked for again", F.concrete,
    "setTries((n) => n + 1)",
    "{}"],
  ["the bar ignores .info/connected", F.shared,
    "      if (snap.val() === true) {",
    "      if (true) {"],
  ["the date is the TV's own zone, not SAST", F.rows,
    "    timeZone: BOARD_TZ, day: \"numeric\", month: \"numeric\", year: \"numeric\",\n  }).formatToParts(new Date(ms));\n  const num",
    "    day: \"numeric\", month: \"numeric\", year: \"numeric\", timeZone: \"UTC\",\n  }).formatToParts(new Date(ms));\n  const num"],
];

// true = green, false = tests FAILED (a kill). Anything else — a timeout, a
// signal, vitest unable to start, a crash before any test ran — is NOT a
// kill: the proof aborts with the diagnostics, so it can never report a
// mutation "killed" because the runner fell over.
function suitePasses() {
  try {
    execFileSync("npx", ["vitest", "run", ...TESTS], {
      cwd: ROOT, stdio: "pipe", timeout: 180_000, encoding: "utf8",
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    });
    return true;
  } catch (e) {
    // ANSI colour stripped too, in case the environment forces it on.
    const out = `${e.stdout || ""}\n${e.stderr || ""}`.replace(/\x1b\[[0-9;]*m/g, "");
    if (e.status === 1 && !e.signal && /Tests\s+\d+ failed/.test(out)) return false;
    console.error(`ABORT: the test run did not finish (status ${e.status}, signal ${e.signal || "none"}${e.code ? `, ${e.code}` : ""}).`);
    console.error(out.slice(-4000));
    restore();
    process.exit(2);
  }
}

if (!suitePasses()) { console.error("BASELINE IS RED — fix the suite before proving it."); process.exit(1); }
console.log("baseline green\n");
let survived = 0;
for (const [name, file, find, replace] of MUTATIONS) {
  const src = originals.get(file);
  const n = src.split(find).length - 1;
  if (n !== 1) { console.error(`✗ "${name}": anchor found ${n} times — fix the harness`); survived++; continue; }
  writeFileSync(file, src.replace(find, replace));
  const pass = suitePasses();
  writeFileSync(file, src);
  console.log(`${pass ? "✗ SURVIVED" : "✓ killed  "}  ${name}`);
  if (pass) survived++;
}
restore();
console.log(`\n${MUTATIONS.length - survived}/${MUTATIONS.length} killed`);
process.exit(survived ? 1 : 0);
