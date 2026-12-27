// ─── CONCRETE TV — made-up orders, chosen by the address ──────────────────────
// ?demo=1 or full · ?demo=empty · ?demo=one · ?demo=real · ?demo=arrive (a new order comes in
// after a few seconds, then one moves to READY). Concrete only; draws, never
// writes. &reelspeed=20 runs the reel faster, for the all-day test — made-up
// orders only.
const col = (list) => ({ total: list.length, rows: list.map((number) => ({ key: `demo:${number}:x`, number, meta: "" })) });
const NONE = col([]);
const FULL = {
  incoming: ["C041", "P038", "L-361", "C040", "1234", "C039", "P037", "071", "C038", "P036", "C037", "L-360"],
  ready: ["P035", "C036", "C035", "L-359", "P034", "C034", "064"],
  oos: ["C033", "P031", "L-352", "C029"],
};
const board = (b) => ({ incoming: col(b.incoming), ready: col(b.ready), oos: col(b.oos), tomorrow: NONE });
// His picture's own numbers, for putting ours beside it.
const PICTURE = { incoming: ["325", "326", "327", "323", "324"], ready: ["319", "320", "317", "318"], oos: ["307", "308", "311"] };
const START = { incoming: ["C041", "P038", "L-361", "C040", "P037"], ready: ["P036", "L-359", "C039", "P035"], oos: ["C033", "P031", "L-352"] };

export const DEMO_SCENES = {
  full: [[0, board(FULL)]],
  empty: [[0, board({ incoming: [], ready: [], oos: [] })]],
  one: [[0, board({ incoming: ["C041"], ready: ["P038"], oos: ["L-361"] })]],
  picture: [[0, board(PICTURE)]],
  real: [[0, board(START)]],
  arrive: [
    [0, board(START)],
    [6500, board({ ...START, incoming: ["C042", ...START.incoming] })],
    [13000, board({ ...START, incoming: ["C042", "C041", "P038", "C040", "P037"], ready: ["L-361", ...START.ready] })],
  ],
};

export function demoScene(loc = typeof window !== "undefined" ? window.location : null) {
  try {
    const v = new URLSearchParams(loc?.search || "").get("demo");
    if (v === "1") return "full";
    return v && Object.hasOwn(DEMO_SCENES, v) ? v : null;
  } catch { return null; }
}
export function demoSpeed(loc = typeof window !== "undefined" ? window.location : null) {
  try { return Math.min(50, Math.max(1, Number(new URLSearchParams(loc?.search || "").get("reelspeed")) || 1)); }
  catch { return 1; }
}
