// The live numbers lie in the pictures only while the code and the 3D scene agree.
import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { CAMERA, PILLARS, project, planeMatrix, slabBox, unitPx } from "./concretePillars";

const geom = JSON.parse(readFileSync(new URL("../../../scripts/tv/concrete-pillars/geom.json", import.meta.url), "utf8"));

test("the code's camera and pillars are the scene's", () => {
  expect(CAMERA).toEqual({ f: geom.f, cx: geom.cx, horizon: geom.horizon, hc: geom.hc, yaw: geom.yaw, recess: geom.recess });
  expect(PILLARS.map((p) => p.id)).toEqual(geom.pillars.map((p) => p.id));
  for (const [i, g] of geom.pillars.entries()) {
    const p = PILLARS[i];
    expect([p.title, p.x, p.z, p.win, p.top, p.slab]).toEqual([g.label, g.x, g.z, g.win, g.top, g.slab]);
    if (g.su) expect(p.su).toEqual(g.su);
  }
});

test("the CSS matrix puts a flat box exactly where the camera sees that plane, at any scale", () => {
  for (const p of PILLARS) for (const scale of [1, 2, 0.5]) {
    const u0 = p.win[0], vTop = p.top, d = 0.07, k = unitPx(p, scale);
    const m = planeMatrix(p, u0, vTop, d, scale).slice(9, -1).split(",").map(Number);
    for (const [du, dv] of [[0, 0], [0.3, 0], [0.1, 0.5], [0.45, 0.7]]) {
      const x = du * k, y = dv * k, w = m[3] * x + m[7] * y + m[15];
      const want = project(p, u0 + du, vTop - dv, d);
      expect((m[0] * x + m[4] * y + m[12]) / w).toBeCloseTo(want[0] * scale, 2);
      expect((m[1] * x + m[5] * y + m[13]) / w).toBeCloseTo(want[1] * scale, 2);
    }
  }
});

test("every picture the board asks for is there, at both sizes", async () => {
  const { existsSync } = await import("node:fs");
  for (const size of ["4k", "hd"]) for (const n of ["pillars-dark", ...PILLARS.map((p) => `pillars-${p.id}`), ...PILLARS.filter((p) => p.slab).map((p) => `slab-${p.id}`)]) {
    expect(existsSync(new URL(`../../../public/tv/concrete/${n}-${size}.webp`, import.meta.url)), `${n}-${size}`).toBe(true);
  }
  expect(slabBox(PILLARS[0]).every(Number.isInteger)).toBe(true);
});
