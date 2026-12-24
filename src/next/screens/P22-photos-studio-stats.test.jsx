// P22-photos-studio-stats: the Reorder plan read is today's, word for word (guarded-file rule: exact copy + text test),
// and the cards draw today's words. No firebase is reached: the drawing test uses StatsView only.
import fs from "node:fs";
import React from "react";
import TestRenderer from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { StatsView } from "./P22-photos-studio-stats.jsx";

vi.mock("../../firebase", () => ({ database: {} }));
vi.mock("firebase/database", () => ({ ref: () => null, onValue: () => () => {} }));
vi.mock("../../engine/core", () => ({ useNameProposals: () => ({}) }));
vi.mock("../engine", () => ({ useRoot: () => null }));
vi.mock("../nav", () => ({ useNav: () => ({ push() {} }) }));
vi.mock("../registry", () => ({ SCREENS: {} }));

const read = (f) => fs.readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
const blocks = (src) => [...src.matchAll(/\/\*@copy (\w+)\*\/\n([\s\S]*?)\n\s*\/\*@end\*\//g)].map((m) => [m[1], m[2]]);

describe("P22-photos-studio-stats copy", () => {
  const mine = read("src/next/screens/P22-photos-studio-stats.jsx"), old = read("src/App.jsx");
  it("has the three copied blocks (A027 adds today's pendingNames count)", () => { expect(blocks(mine).map(([k]) => k)).toEqual(["aiTsMs", "reorderStatus", "pendingNames"]); });
  it("names: today's hook imported from engine/core, no listener of its own", () => {
    expect(mine).toContain('import { useNameProposals } from "../../engine/core";');
    expect(mine).not.toMatch(/subscribeLivePath|nameProposals"/);
  });
  it("each block is found unchanged in App.jsx", () => {
    for (const [, text] of blocks(mine)) expect(old.includes(text)).toBe(true);
  });
  it("reads one path only, with onValue, and writes nothing", () => {
    expect(mine.match(/ref\(database, "([^"]+)"\)/g)).toEqual(['ref(database, "insights/reorderPlan/status")']);
    expect(mine.replace(/\bnav\.push\(/g, "nav.open(")).not.toMatch(/\b(set|update|push|remove|httpsCallable)\(/);   // nav.push opens a screen, it writes nothing
  });
});

describe("P22-photos-studio-stats drawing", () => {
  const text = (el) => { const r = TestRenderer.create(el); const s = JSON.stringify(r.toJSON()); r.unmount(); return s; };
  it("today's card words", () => {
    const s = text(<StatsView photos={4} reorderStatus={null} reorderValue="Never run" />);
    for (const w of ["Photos to Review", "awaiting approve / reject", "\"4\"", "Reorder Plan", "last analysis run", "Never run"]) expect(s).toContain(w);
    expect(text(<StatsView photos={0} reorderStatus={{ state: "running" }} reorderValue="Running…" />)).toContain("analysis in progress");
  });
  it("Names to Review: today's words and count; a button only when Name Clean-up may be opened", () => {
    const s = text(<StatsView photos={0} names={7} reorderValue="Never run" />);
    for (const w of ["Names to Review", "awaiting approve / reject", "\"7\""]) expect(s).toContain(w);
    const onNames = vi.fn();
    const r = TestRenderer.create(<StatsView photos={0} names={2} onNames={onNames} reorderValue="Never run" />);
    const row = r.root.findAll((n) => n.props["data-act"] === "names-to-review")[0];
    row.props.onClick(); expect(onNames).toHaveBeenCalledTimes(1);
    r.unmount();
    const plain = TestRenderer.create(<StatsView photos={0} names={2} reorderValue="Never run" />);
    expect(plain.root.findAll((n) => n.props["data-act"] === "names-to-review")[0].props.onClick).toBeUndefined();
    plain.unmount();
  });
});
