// Segmented with a disabled choice, Alert with a picture, GuideBoxes, and what stands above what at the bottom (S145-REDESIGN).
// No jsdom here (see parts2.test.jsx): portals are drawn in place, and the heights a browser would give are made up.
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

vi.mock("react-dom", async (real) => ({ ...(await real()), createPortal: (x) => x }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const KEYS = ["window", "document", "requestAnimationFrame", "cancelAnimationFrame", "ResizeObserver", "MutationObserver"], had = KEYS.map((k) => globalThis[k]);
let feet = [], msgs = [], changed = new Set(), Alert, Segmented, GuideBoxes, Message, JobPill, startJob, NavProvider, ScreenCtx;
beforeAll(async () => {
  class Watch { constructor(f) { this.f = f; } observe() { changed.add(this.f); } disconnect() { changed.delete(this.f); } }
  const layer = {}; Object.assign(globalThis, { ResizeObserver: Watch, MutationObserver: Watch, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  globalThis.document = { activeElement: null, getElementById: () => layer, querySelectorAll: (q) => (q.includes(".nx-foot") ? feet : q.includes(".nx-msg") ? msgs : []) };
  ({ Alert, Segmented } = await import("../kit")); ({ GuideBoxes } = await import("./guideboxes")); ({ Message } = await import("./message")); ({ JobPill, startJob } = await import("./progress")); ({ NavProvider, ScreenCtx } = await import("../nav"));
});
afterAll(() => KEYS.forEach((k, i) => { globalThis[k] = had[i]; }));
let tree; const draw = (x) => act(async () => { if (tree) tree.update(x); else tree = TestRenderer.create(x); });
beforeEach(() => { feet = []; msgs = []; }); afterEach(async () => { await act(async () => { tree?.unmount(); }); tree = null; });
const cls = (c) => tree.root.findAll((n) => typeof n.type === "string" && String(n.props.className || "").split(" ").includes(c));
const foot = (offsetHeight, cart) => ({ offsetHeight, classList: { contains: (c) => c === "nx-cart" && !!cart } }), up = (c) => cls(c)[0].props.style["--y"], look = () => act(async () => { [...changed].forEach((f) => f()); });

it("Segmented: a disabled choice is really disabled; the others, and a plain count, are as they were", async () => {
  const pick = vi.fn(); await draw(<Segmented label="Which" value="a" onChange={pick} options={[["a", "Top"], ["b", "Set", { disabled: true }], ["c", "Bag", { count: 0, disabled: true }], ["d", "New", 4], ["e", "Old", { count: 2 }]]} />);
  const b = cls("nx-seg__b"); expect(b.map((x) => x.props.disabled)).toEqual([undefined, true, true, undefined, undefined]); expect(b.map((x) => x.findAllByType("small").map((s) => s.children[0])[0])).toEqual([undefined, undefined, "0", "4", "2"]);
  expect(b.map((x) => x.props["aria-pressed"])).toEqual([true, false, false, false, false]); b[3].props.onClick(); expect(pick.mock.calls).toEqual([["d"]]);
  await draw(<Segmented value="a" onChange={pick} options={[["a", "A", <i key="x">9</i>]]} />); expect(tree.root.findAllByType("i").length).toBe(1);
});

it("Alert: the picture's place is there before it, and stays when it fails; without the option nothing is added", async () => {
  const see = (p) => draw(<Alert open title="Air Runner" buttons={[{ text: "OK", onClick() {} }]} {...p} />); const img = () => tree.root.findAllByType("img");
  await see({}); expect(cls("nx-al").length).toBe(1); expect(cls("nx-al__p").length).toBe(0);
  await see({ picture: "a.jpg" }); expect(cls("nx-al")[0].children[0].props.src).toBe("a.jpg"); expect(img()[0].props.src).toBe("a.jpg");
  await act(async () => { img()[0].props.onError(); }); expect(img().length).toBe(0); expect(cls("nx-al__p").length).toBe(1);
  await see({ picture: "b.jpg" }); expect(img()[0].props.src).toBe("b.jpg"); await see({ picture: "" }); expect(img().length).toBe(0); expect(cls("nx-al__p").length).toBe(1);
});

it("GuideBoxes: the caller's edges, a line for what stands, and nothing for a box that is not whole", async () => {
  await draw(<GuideBoxes boxes={[{ label: "Top", left: 0.3, top: 0.1, right: 0.7, bottom: 0.45 }, { label: "Bag", left: 0, top: 0.5, right: 1, bottom: 0.9, line: true }, { left: 0.1, top: 0.1, right: 0.2 }, null]}><img src="p.jpg" alt="" /></GuideBoxes>);
  const b = cls("nx-guide__b"); expect(b.map((x) => x.props.style)).toEqual([{ left: "30%", top: "10%", width: "40%", height: "35%" }, { left: "0%", top: "50%", width: "100%", height: "40%" }]);
  expect(b.map((x) => x.props["data-line"])).toEqual([undefined, ""]); expect(cls("nx-guide__l").map((x) => x.children[0])).toEqual(["Top", "Bag"]); expect(b.every((x) => x.props["aria-hidden"] === "true" && !x.props.onClick)).toBe(true);
  await draw(<GuideBoxes><img src="p.jpg" alt="" /></GuideBoxes>); expect(cls("nx-guide__b").length).toBe(0);
});

const nav = { tab: "a", stacks: {} }; const Frame = ({ active = true, children }) => <NavProvider nav={nav}><ScreenCtx.Provider value={{ id: 1, active }}>{children}</ScreenCtx.Provider><JobPill /></NavProvider>;
it("at the bottom: buttons, then the message, then the job pill; each comes down when the one below goes", async () => {
  let job; act(() => { job = startJob("t", { title: "Sending" }); }); feet = [foot(70)]; await draw(<Frame><Message text={null} /></Frame>); expect(cls("nx-msg").length).toBe(0); expect(up("nx-job")).toBe("70px");
  await draw(<Frame><Message text="Saved" onClose={() => {}} /></Frame>); msgs = [foot(48)]; await look(); expect([up("nx-msg"), up("nx-job")]).toEqual(["70px", "128px"]);
  feet = [foot(120)]; await look(); expect([up("nx-msg"), up("nx-job")]).toEqual(["120px", "178px"]); feet = [foot(56, true)]; await look(); expect([up("nx-msg"), up("nx-job")]).toEqual(["66px", "124px"]);
  feet = []; await look(); expect([up("nx-msg"), up("nx-job")]).toEqual(["0px", "58px"]); msgs = []; await draw(<Frame><Message text="" /></Frame>); await look(); expect(up("nx-job")).toBe("0px"); act(() => job.end());
});

it("Message: only while its screen is in front; a bad one is read out at once", async () => {
  await draw(<Frame active={false}><Message text="Saved" /></Frame>); expect(cls("nx-msg").length).toBe(0); await draw(<Frame><Message text="Not saved" bad action={{ text: "Retry", onClick() {} }} /></Frame>);
  expect(cls("nx-msg")[0].props.role).toBe("alert"); expect(cls("nx-toast__a").length).toBe(1); await draw(<Frame><Message text="Saved" /></Frame>); expect(cls("nx-msg")[0].props.role).toBe("status");
});
