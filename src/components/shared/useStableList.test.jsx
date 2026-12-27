// useStableList / stableListCore (Junid, 6 Dec 2026): a list that does not move
// under the finger. Frozen order, acted rows stay greyed, new rows wait behind
// the bar unless they belong after everything shown, merge keeps order.
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { createStable, foldStable, mergeOrder, mergeStable, resetStable } from "./stableListCore";
import { useStableList, pickAnchor } from "./useStableList";
import { StableRow, NewRowsBar, _setBarGuardMsForTests } from "./StableRow";
_setBarGuardMsForTests(0);   // the guard itself is tested below

const k = (x) => x.id;
const L = (...ids) => ids.map((id) => ({ id, v: id }));
const keys = (rows) => rows.map((r) => (r.gone ? `${r.key}*` : r.key));

describe("stableListCore", () => {
  it("first data is shown as it comes", () => {
    const st = createStable();
    const { rows, fresh } = foldStable(st, L("a", "b", "c"), k);
    expect(keys(rows)).toEqual(["a", "b", "c"]);
    expect(fresh).toEqual([]);
  });

  it("a re-sorted feed never reorders what is shown", () => {
    const st = createStable();
    foldStable(st, L("a", "b", "c"), k);
    expect(keys(foldStable(st, L("c", "b", "a"), k).rows)).toEqual(["a", "b", "c"]);
  });

  it("a row that leaves stays in its place, greyed, with its last data; back again it is live in the same place", () => {
    const st = createStable();
    foldStable(st, L("a", "b", "c"), k);
    const out = foldStable(st, [{ id: "a", v: "a2" }, { id: "c", v: "c" }], k);
    expect(keys(out.rows)).toEqual(["a", "b*", "c"]);
    expect(out.rows[0].item.v).toBe("a2");          // live rows update in place
    expect(out.rows[1].item.v).toBe("b");           // a greyed row keeps what it last said
    expect(keys(foldStable(st, L("a", "b", "c"), k).rows)).toEqual(["a", "b", "c"]);
  });

  it("a new row ABOVE what is shown waits behind the bar", () => {
    const st = createStable();
    foldStable(st, L("b", "c"), k);
    const out = foldStable(st, L("a", "b", "c"), k);
    expect(keys(out.rows)).toEqual(["b", "c"]);
    expect(out.fresh).toEqual(["a"]);
  });

  it("a new row in the MIDDLE waits too", () => {
    const st = createStable();
    foldStable(st, L("a", "c"), k);
    const out = foldStable(st, L("a", "b", "c"), k);
    expect(keys(out.rows)).toEqual(["a", "c"]);
    expect(out.fresh).toEqual(["b"]);
  });

  it("rows after everything shown (Load more, an oldest-first queue growing) join at the end at once", () => {
    const st = createStable();
    foldStable(st, L("a", "b"), k);
    const out = foldStable(st, L("a", "b", "c", "d"), k);
    expect(keys(out.rows)).toEqual(["a", "b", "c", "d"]);
    expect(out.fresh).toEqual([]);
  });

  it("the end is judged on the rows still present: a greyed last row does not hold new rows back", () => {
    const st = createStable();
    foldStable(st, L("a", "b"), k);
    const out = foldStable(st, L("a", "x"), k);     // b gone, x new after a
    expect(keys(out.rows)).toEqual(["a", "b*", "x"]);
  });

  it("a list that was empty takes its first rows at once", () => {
    const st = createStable();
    foldStable(st, [], k);
    expect(keys(foldStable(st, L("a"), k).rows)).toEqual(["a"]);
  });

  it("folding is idempotent (StrictMode renders twice)", () => {
    const st = createStable();
    foldStable(st, L("b", "c"), k);
    const once = foldStable(st, L("a", "b", "c", "d"), k);
    const twice = foldStable(st, L("a", "b", "c", "d"), k);
    expect(keys(twice.rows)).toEqual(keys(once.rows));
    expect(twice.fresh).toEqual(once.fresh);
  });

  it("merge: greyed rows go, waiting rows join at their natural place, shown rows keep their order", () => {
    expect(mergeOrder(["c", "a", "b"], ["n", "a", "m", "b", "c"])).toEqual(["n", "c", "a", "m", "b"]);
    const st = createStable();
    foldStable(st, L("b", "c", "d"), k);
    const now = L("a", "b", "x", "d");               // c gone; a and x new
    foldStable(st, now, k);
    mergeStable(st, now, k);
    const out = foldStable(st, now, k);
    expect(keys(out.rows)).toEqual(["a", "b", "x", "d"]);
    expect(out.fresh).toEqual([]);
  });

  it("refresh: the data's own order", () => {
    const st = createStable();
    foldStable(st, L("a", "b"), k);
    resetStable(st, L("b", "a", "c"), k);
    expect(keys(foldStable(st, L("b", "a", "c"), k).rows)).toEqual(["b", "a", "c"]);
  });

  it("duplicate and missing keys are ignored", () => {
    const st = createStable();
    expect(keys(foldStable(st, [{ id: "a" }, { id: "a" }, { id: null }, { id: "b" }], k).rows)).toEqual(["a", "b"]);
  });
});

// ── the hook, rendered ───────────────────────────────────────────────────────
const text = (node) => (typeof node === "string" ? node : (node.children || []).map(text).join(""));
let api;
function List({ items, resetKey }) {
  const list = useStableList(items, { getKey: k, resetKey });
  api = list;
  return (
    <div>
      <NewRowsBar count={list.newCount} onShow={list.showNew} />
      {list.rows.map((r) => (
        <StableRow key={r.key} row={r} undo={r.done ? { onClick: () => list.clearDone(r.key) } : null}>
          <span data-row={r.key}>{r.item.v}</span>
        </StableRow>
      ))}
    </div>
  );
}
const shown = (t) => t.root.findAll((n) => n.props && n.props["data-stable-key"] !== undefined).map((n) => n.props["data-stable-key"] + (n.props["data-stable-done"] ? `:${n.props["data-stable-done"]}` : ""));

describe("useStableList", () => {
  it("done label, greyed while the data still has it; Undo clears it", async () => {
    let t;
    await act(async () => { t = TestRenderer.create(<List items={L("a", "b")} resetKey="x" />); });
    await act(async () => { api.markDone("a", "Approved ✓"); });
    expect(shown(t)).toEqual(["a:done", "b"]);
    expect(text(t.root)).toContain("Approved ✓");
    // the action's write lands: the row leaves the data, and stays with its label
    await act(async () => { t.update(<List items={L("b")} resetKey="x" />); });
    expect(shown(t)).toEqual(["a:done", "b"]);
    const undo = t.root.findByProps({ "data-testid": "stable-row-undo" });
    await act(async () => { undo.props.onClick(); });
    expect(shown(t)).toEqual(["a:gone", "b"]);
    expect(text(t.root)).toContain("Gone");
  });

  it("the bar counts waiting rows, floats (position fixed), and tapping it merges and drops greyed rows", async () => {
    let t;
    await act(async () => { t = TestRenderer.create(<List items={L("b", "c")} resetKey="x" />); });
    await act(async () => { t.update(<List items={L("a", "b")} resetKey="x" />); });
    expect(shown(t)).toEqual(["b", "c:gone"]);
    const bar = t.root.findByProps({ "data-testid": "new-rows-bar" });
    expect(text(bar)).toBe("1 new, tap to show");
    expect(bar.props.style.position).toBe("fixed");
    await act(async () => { bar.props.onClick(); });
    expect(shown(t)).toEqual(["a", "b"]);
    expect(t.root.findAll((n) => n.props && n.props["data-testid"] === "new-rows-bar")).toHaveLength(0);
  });

  it("a new resetKey (he left the tab) starts again from the data, done labels dropped", async () => {
    let t;
    await act(async () => { t = TestRenderer.create(<List items={L("a", "b")} resetKey="x" />); });
    await act(async () => { api.markDone("a", "Sent ✓"); });
    await act(async () => { t.update(<List items={L("b")} resetKey="x" />); });
    expect(shown(t)).toEqual(["a:done", "b"]);
    await act(async () => { t.update(<List items={L("c", "b")} resetKey="y" />); });
    expect(shown(t)).toEqual(["c", "b"]);
  });

  it.each([["started afresh (Refresh)", 900, 260], ["started afresh (Refresh)", 0, null], ["the bar tapped", 900, 260], ["the bar tapped", 0, null]])("%s at %i px: only further down is the page moved, by the height that came in above (27 Dec 2026)", async (how, y, by) => {
    const top = { b: -50, c: 100 }, moved = [];
    const el = (key) => ({ parentElement: null, getAttribute: () => key, getBoundingClientRect: () => ({ top: top[key], bottom: top[key] + 140 }) });
    globalThis.window = { scrollY: y, scrollBy: (x, d) => moved.push(d) };
    globalThis.document = { querySelectorAll: (q) => (q === "[data-stable-key]" ? Object.keys(top).map(el) : []) };
    try {
      let t;
      await act(async () => { t = TestRenderer.create(<List items={L("b", "c")} resetKey="1" />); });
      await act(async () => { t.update(<List items={L("a", "b", "c")} resetKey="1" />); });
      expect(moved).toEqual([]);
      if (how === "the bar tapped") await act(async () => { api.showNew(); top.b += 260; top.c += 260; });
      else { api.hold(); top.b += 260; top.c += 260; await act(async () => { t.update(<List items={L("a", "b", "c")} resetKey="2" />); }); }
      expect(shown(t)).toEqual(["a", "b", "c"]);
      expect(moved).toEqual(by === null ? [] : [by]);
    } finally { delete globalThis.window; delete globalThis.document; }
  });

  it("refresh() shows the data as it is", async () => {
    let t;
    await act(async () => { t = TestRenderer.create(<List items={L("b", "c")} resetKey="x" />); });
    await act(async () => { t.update(<List items={L("a", "c")} resetKey="x" />); });
    expect(shown(t)).toEqual(["b:gone", "c"]);
    await act(async () => { api.refresh(); });
    expect(shown(t)).toEqual(["a", "c"]);
  });

  it("a greyed row's own buttons are switched off (inside a disabled fieldset)", async () => {
    let t;
    await act(async () => { t = TestRenderer.create(<List items={L("a")} resetKey="x" />); });
    await act(async () => { t.update(<List items={[]} resetKey="x" />); });
    const fs = t.root.findByType("fieldset");
    expect(fs.props.disabled).toBe(true);
    expect(fs.props.style.pointerEvents).toBe("none");
  });
});

// ── the architect review of #1128 ────────────────────────────────────────────
describe("review fixes", () => {
  afterEach(() => { _setBarGuardMsForTests(0); vi.useRealTimers(); });

  it("1 · settling a row never remounts the card inside it (its state and in-flight work survive the tap)", async () => {
    let mounts = 0;
    function Card() {
      const [n, setN] = React.useState(0);
      React.useEffect(() => { mounts += 1; }, []);
      return <button data-n={n} onClick={() => setN((x) => x + 1)}>card</button>;
    }
    const Row = ({ done, gone }) => <StableRow row={{ key: "a", done, gone }}><Card /></StableRow>;
    let t;
    await act(async () => { t = TestRenderer.create(<Row done={null} gone={false} />); });
    await act(async () => { t.root.findByType("button").props.onClick(); });
    await act(async () => { t.update(<Row done="Sent ✓" gone={false} />); });
    await act(async () => { t.update(<Row done="Sent ✓" gone />); });
    expect(mounts).toBe(1);
    expect(t.root.findAll((n) => n.type === "button" && n.props["data-n"] === 1)).toHaveLength(1);   // state kept
    const fs = t.root.findByType("fieldset");
    expect(fs.props.disabled).toBe(true);
    await act(async () => { t.update(<Row done={null} gone={false} />); });
    expect(mounts).toBe(1);
    expect(t.root.findByType("fieldset").props.disabled).toBe(false);
  });

  it("8 · markDone captured before a tab switch labels nothing on the new tab", async () => {
    let api;
    function List({ items, resetKey }) { api = useStableList(items, { getKey: k, resetKey }); return <div>{api.rows.map((r) => <StableRow key={r.key} row={r}><span>{r.key}</span></StableRow>)}</div>; }
    let t;
    await act(async () => { t = TestRenderer.create(<List items={L("a", "b")} resetKey="tab1" />); });
    const captured = api;                       // the tap's list
    await act(async () => { t.update(<List items={L("a", "c")} resetKey="tab2" />); });   // he switched tab; "a" is on both
    await act(async () => { captured.markDone("a", "Approved ✓"); });
    expect(t.root.findAll((n) => n.props && n.props["data-stable-done"])).toHaveLength(0);
    await act(async () => { captured.clearDone("a"); captured.refresh(); captured.showNew(); });
    expect(api.rows.map((r) => r.key)).toEqual(["a", "c"]);
    await act(async () => { api.markDone("a", "Approved ✓"); });   // the current list still works
    expect(t.root.findAll((n) => n.props && n.props["data-stable-done"] === "done")).toHaveLength(1);
  });

  it("the bar ignores taps for 700 ms after it appears", async () => {
    _setBarGuardMsForTests(700);
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const onShow = vi.fn();
    let t;
    await act(async () => { t = TestRenderer.create(<NewRowsBar count={0} onShow={onShow} />); });
    await act(async () => { t.update(<NewRowsBar count={2} onShow={onShow} />); });
    const bar = () => t.root.findByProps({ "data-testid": "new-rows-bar" });
    expect(bar().props.style.position).toBe("fixed");
    expect(bar().props.style.bottom).toMatch(/90px/);   // at the bottom, never over a header
    vi.setSystemTime(1_000_500);
    await act(async () => { bar().props.onClick(); });
    expect(onShow).not.toHaveBeenCalled();
    vi.setSystemTime(1_000_701);
    await act(async () => { bar().props.onClick(); });
    expect(onShow).toHaveBeenCalledTimes(1);
  });

  it("2 · the merge anchor is never a greyed row (it goes in the merge), and allows for the sticky header", () => {
    const rects = { a: { top: -200, bottom: -100 }, b: { top: 40, bottom: 140 }, c: { top: 160, bottom: 260 }, d: { top: 280, bottom: 380 } };
    const rows = [{ key: "a" }, { key: "b", gone: true }, { key: "c", done: "Sent ✓" }, { key: "d" }];
    expect(pickAnchor(rows, (key) => rects[key], 0)).toEqual({ key: "d", top: 280 });
    expect(pickAnchor([{ key: "b" }, { key: "d" }], (key) => rects[key], 150)).toEqual({ key: "d", top: 280 });   // b is under a 150px header
    expect(pickAnchor([{ key: "b" }, { key: "d" }], (key) => rects[key], 0)).toEqual({ key: "b", top: 40 });
  });

  it("ready: false freezes nothing; the first ready snapshot is taken whole", async () => {
    let api;
    function List({ items, ready }) { api = useStableList(items, { getKey: k, resetKey: "x", ready }); return null; }
    let t;
    await act(async () => { t = TestRenderer.create(<List items={L("b")} ready />); });
    await act(async () => { t.update(<List items={null} ready={false} />); });
    expect(api.rows).toEqual([]);
    await act(async () => { t.update(<List items={L("a", "b")} ready />); });
    expect(api.rows.map((r) => `${r.key}${r.gone ? "*" : ""}`)).toEqual(["a", "b"]);
    expect(api.newCount).toBe(0);
  });
});
