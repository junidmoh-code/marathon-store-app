// ─── CONCRETE TV — where the pillars stand ────────────────────────────────────
// The pillars are pictures rendered from a small 3D scene (scripts/tv/
// concrete-pillars/). The live numbers are laid on the same planes with the same
// camera, so they sit in the stone. These numbers are the scene's geom.json:
// change one and the pictures have to be rendered again.
const STAGE_W = 1920, STAGE_H = 1080;
export const CAMERA = { f: 3221, cx: 960, horizon: 986, hc: 0.03, yaw: 32.2, recess: 0.07 };
const { f: F, cx: CX, horizon: HORIZON, hc: CAM_H, recess: RECESS } = CAMERA;
const YAW = (CAMERA.yaw * Math.PI) / 180;
const U = [Math.cos(YAW), Math.sin(YAW)];   // along a pillar's front
const N = [-Math.sin(YAW), Math.cos(YAW)];  // into the pillar
const SLAB_OUT = -0.02, RADIUS = 0.036;

export const PILLARS = [
  { id: "incoming", title: "INCOMING", x: -0.8255, z: 3.603, win: [0.0727, 0.561], top: 0.792,
    slab: [0.352, 0.585], su: [0.088, 0.557], centre: 0.4685, pitch: 0.2, size: 0.129, litSize: 0.153, shift: 0.030, litShift: 0.009 },
  { id: "ready", title: "READY", x: -0.1566, z: 3.776, win: [0.085, 0.611], top: 0.808,
    slab: [0.308, 0.563], su: [0.099, 0.594], centre: 0.4355, pitch: 0.24, size: 0.136, litSize: 0.163, shift: 0.016, litShift: 0 },
  { id: "oos", title: "OUT OF STOCK", x: 0.5522, z: 3.97, win: [0.09, 0.728], top: 0.813,
    slab: null, centre: 0.655, pitch: 0.245, size: 0.149, shift: 0.016 },
];

// Stage px of a point on a pillar: u along its front, v up, d into it.
export function project(p, u, v, d = 0) {
  const x = p.x + U[0] * u + N[0] * d, z = p.z + U[1] * u + N[1] * d;
  return [CX + (F * x) / z, HORIZON - (F * (v - CAM_H)) / z];
}

// Local px per scene unit on a pillar, about 1:1 with the stage at its front.
export const unitPx = (p, scale = 1) => (F / p.z) * scale;

// The CSS matrix that lays a flat box — its left edge at u0, its top edge at
// vTop, `depth` into the pillar — on the picture. Everything is in SCREEN px
// (`scale` = the stage's scale), so on a 4K TV the numerals are drawn at 4K and
// never enlarged.
export function planeMatrix(p, u0, vTop, depth, scale = 1) {
  const k = unitPx(p, scale);
  const x0 = p.x + U[0] * u0 + N[0] * depth, z0 = p.z + U[1] * u0 + N[1] * depth;
  const w = [U[1] / k, 0, z0];                                    // depth of (px, py, 1)
  const x = [(F * U[0]) / k + CX * w[0], 0, F * x0 + CX * z0];
  const y = [HORIZON * w[0], F / k, HORIZON * z0 - F * (vTop - CAM_H)];
  const n = (v) => Number((v / z0).toPrecision(10));
  const s = scale;
  return `matrix3d(${[n(x[0] * s), n(y[0] * s), 0, n(w[0]), n(x[1] * s), n(y[1] * s), 0, n(w[1]), 0, 0, 1, 0, n(x[2] * s), n(y[2] * s), 0, 1].join(",")})`;
}

// The window's opening, in stage px (cut.mjs shades the pictures inside it).
export function windowOutline(p) {
  const [a, b] = p.win, top = p.top, r = RADIUS;
  const arc = (cu, cv, from) => Array.from({ length: 9 }, (_, i) => {
    const t = ((from + (90 * i) / 8) * Math.PI) / 180;
    return [cu + r * Math.cos(t), cv + r * Math.sin(t)];
  });
  return [[a, 0.004], [b, 0.004], ...arc(b - r, top - r, 0), ...arc(a + r, top - r, 90)].map(([u, v]) => project(p, u, v));
}
export const RECESS_DEPTH = RECESS, SLAB_DEPTH = SLAB_OUT;
// Where the back wall first shows past the left edge of the opening, from this camera.
export function backLeft(p) {
  const x = project(p, p.win[0], 0.4)[0];
  let lo = p.win[0], hi = p.win[1];
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (project(p, m, 0.4, RECESS)[0] < x) lo = m; else hi = m; }
  return hi;
}

// The lit slab as drawn, with the line of light round it: its cut-out.
export function slabOutline(p) {
  const g = 0.0048, [a, b] = p.su, [lo, hi] = p.slab;
  return [[a - g, lo - g], [b + g, lo - g], [b + g, hi + g], [a - g, hi + g]].map(([u, v]) => project(p, u, v, -0.013));
}

// Widths of Inter Bold's characters, in em (the numerals the board bundles).
const EM = { 0: .674, 1: .431, 2: .63, 3: .646, 4: .676, 5: .622, 6: .649, 7: .582, 8: .651, 9: .649, I: .281, M: .932, W: 1.038, "-": .468, " ": .237, "/": .388 };
export const textEm = (s) => [...String(s)].reduce((w, c) => w + (EM[c] ?? .74), 0);

// The size (scene units) of one order number: full size, or smaller if that is
// what it takes to keep the longest numbers inside `room`.
export const numberSize = (number, size, room) => Math.min(size, room / Math.max(textEm(number), 0.1));

export function pillarsStageScale(vw, vh) {
  return Math.min(vw / STAGE_W, vh / STAGE_H);
}

// The pictures, in stage px [left, top, right, bottom] (scripts/tv/concrete-pillars/cut.mjs
// cuts them): each pillar's lights-on picture over the dark scene, faded into
// its neighbour at the sides, and the slab on its own, to lie over the reel.
export const LIT_BOX = { incoming: [0, 60, 764, 1080], ready: [722, 60, 1336, 1080], oos: [1296, 60, 1920, 1080] };
export function slabBox(p) {
  const pts = slabOutline(p), xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  return [Math.floor(Math.min(...xs)) - 2, Math.floor(Math.min(...ys)) - 2, Math.ceil(Math.max(...xs)) + 2, Math.ceil(Math.max(...ys)) + 2];
}
