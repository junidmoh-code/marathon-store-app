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
  // lift: the number above the slab stands a little higher than one pitch
  { id: "incoming", title: "INCOMING", x: -0.8255, z: 3.603, win: [0.0727, 0.561], top: 0.792,
    slab: [0.352, 0.585], su: [0.088, 0.546], centre: 0.4685, pitch: 0.2, size: 0.129, litSize: 0.153, shift: 0.030, litShift: 0.0145, lift: 0.030 },
  { id: "ready", title: "READY", x: -0.1566, z: 3.776, win: [0.085, 0.611], top: 0.808,
    slab: [0.308, 0.563], su: [0.099, 0.5705], centre: 0.4355, pitch: 0.24, size: 0.136, litSize: 0.163, shift: 0.016, litShift: 0.0117, lift: 0.018 },
  { id: "oos", title: "OUT OF STOCK", x: 0.5522, z: 3.97, win: [0.09, 0.728], top: 0.813,
    slab: null, centre: 0.655, pitch: 0.245, size: 0.149, shift: 0.016 },
];

// Stage px of a point on a pillar: u along its front, v up, d into it.
export function project(p, u, v, d = 0) {
  const x = p.x + U[0] * u + N[0] * d, z = p.z + U[1] * u + N[1] * d;
  return [CX + (F * x) / z, HORIZON - (F * (v - CAM_H)) / z];
}

// The other way: which (u, v) of the plane `d` into the pillar is seen at stage px (X, Y).
export function unproject(p, X, Y, d = 0) {
  const r = (X - CX) / F;
  const u = (r * (p.z + N[1] * d) - p.x - N[0] * d) / (U[0] - r * U[1]);
  return [u, CAM_H + ((HORIZON - Y) * (p.z + U[1] * u + N[1] * d)) / F];
}
const depthAt = (p, u, d) => p.z + U[1] * u + N[1] * d;

// Where one order number stands in a slot, and how large, in scene units: on the
// back wall of the window (dim) and on the slab in front of it (lit). A number on
// its way is drawn on both, and the slab's edge decides which of the two is seen;
// so in every slot both cover the very same spot of the screen, at the same size.
export function pose(p, slot, text) {
  const wall = [backLeft(p), p.win[1] - 0.002];
  const size = numberSize(text, p.size, (wall[1] - wall[0] - 2 * p.shift) * 0.92);
  const at = [(wall[0] + wall[1]) / 2 + p.shift, p.centre - slot * p.pitch + (slot < 0 ? p.lift || 0 : 0)];
  if (!p.slab) return { size, dim: { u: at[0], v: at[1], scale: 1 } };
  const width = p.su[1] - p.su[0], litSize = numberSize(text, p.litSize, width * 0.9);
  if (slot === 0) {
    // A little right of the middle, as in the mock-up; a long one has no room for that.
    const free = ((width - textEm(text) * litSize) / width - 0.17) / 0.19;
    const u = (p.su[0] + p.su[1]) / 2 + p.litShift * Math.max(0, Math.min(1, free)), v = (p.slab[0] + p.slab[1]) / 2;
    const [du, dv] = unproject(p, ...project(p, u, v, SLAB_DEPTH), RECESS);
    return { size, litSize, lit: { u, v, scale: 1 }, dim: { u: du, v: dv, scale: (litSize * depthAt(p, du, RECESS)) / depthAt(p, u, SLAB_DEPTH) / size } };
  }
  const [u, v] = unproject(p, ...project(p, at[0], at[1], RECESS), SLAB_DEPTH);
  return { size, litSize, dim: { u: at[0], v: at[1], scale: 1 }, lit: { u, v, scale: (size * depthAt(p, u, SLAB_DEPTH)) / depthAt(p, at[0], RECESS) / litSize } };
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
  const g = 0.0024, q = 0.0109, [a, b] = p.su, [lo, hi] = p.slab;
  const out = [];
  for (const [u, v, from] of [[b + g - q, lo - g + q, -90], [b + g - q, hi + g - q, 0], [a - g + q, hi + g - q, 90], [a - g + q, lo - g + q, 180]]) {
    for (let i = 0; i <= 6; i++) { const t = ((from + 15 * i) * Math.PI) / 180; out.push(project(p, u + q * Math.cos(t), v + q * Math.sin(t), SLAB_DEPTH)); }
  }
  return out;
}

// Widths of Inter Bold's characters, in em (the numerals the board bundles).
const EM = {
  A: .747, B: .662, C: .74, D: .722, E: .607, F: .587, G: .75, H: .747, I: .281, J: .584, K: .719, L: .565, M: .932,
  N: .762, O: .771, P: .648, Q: .777, R: .657, S: .655, T: .667, U: .732, V: .747, W: 1.038, X: .738, Y: .731, Z: .664,
  0: .674, 1: .431, 2: .63, 3: .646, 4: .676, 5: .622, 6: .649, 7: .582, 8: .651, 9: .649, "-": .468, "/": .388, "#": .649, " ": .237,
};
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
