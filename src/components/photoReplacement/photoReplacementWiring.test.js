// The home card is visible to every signed-in staff member, sits in the
// MIDDLE of the grid, and its route asks only for a signed-in account.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const app = appSource();

describe("Photo Replacement wiring", () => {
  const line = app.split("\n").find((l) => l.includes('key:"photo_replacement"')) || "";
  it("the tile is ungated (no permission expression before it)", () => {
    expect(line.trim().startsWith('{ key:"photo_replacement"')).toBe(true);
    expect(line).toContain('"#photo-replacement"');
  });
  it("sits in the middle of Operations, not at the end", () => {
    const ops = app.slice(app.indexOf('{ label: "Operations", cards: ['), app.indexOf('{ label: "Insights & Display"'));
    const keys = [...ops.matchAll(/key:"([a-z_]+)"/g)].map((m) => m[1]);
    const i = keys.indexOf("photo_replacement");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(keys.length - 1);
  });
  it("the route mounts the screen for any signed-in account", () => {
    expect(app).toMatch(/else if \(wantPhotoReplacement\) \{\s*view = authUser\s*\? <PhotoReplacementScreen/);
  });
  it("the badge comes from the held catalogue, not a new read", () => {
    expect(app).toContain("photoReplacementQueue(products).length");
  });
});
