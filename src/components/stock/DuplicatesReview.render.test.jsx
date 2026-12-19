import { describe, it, expect, vi, beforeEach } from "vitest";
import { create, act } from "react-test-renderer";

const READY = {
  updatedAt: Date.now() - 3600_000,
  groups: {
    g1: {
      pids: ["pa", "pb"], strength: 0.9,
      pairs: { pa__pb: { confidence: 0.92, reason: "same model" } },
      products: { pa: { name: "AF1 White", code: "CW2288111", price: 1299, photo: "http://x/a.jpg" }, pb: { name: "Air Force 1 '07", code: "", price: 1199, photo: "http://x/b.jpg" } },
    },
  },
};
let FAIL_PB = false;
const REG_A = { hub1: {}, central: {} };
const REG_B = { hub1: {}, central: {}, trophy: {} };
let REG = REG_A;
let HOLD_FULL = null;   // promise the 3-location read waits on
vi.mock("./duplicatesReviewStore", () => ({
  loadReady: vi.fn(async () => READY),
  loadStats: vi.fn(async () => ({ scanned: { footwear: 5, rest: 1 }, waiting: 2 })),
  loadStockForPid: vi.fn(async (pid, locs) => {
    if (pid === "pb" && FAIL_PB) throw new Error("denied");
    if (HOLD_FULL && locs.length === 3) await HOLD_FULL;
    return pid === "pb" ? { hub1: { "8": { qty: 3 } } } : {};
  }),
  clearStockCache: vi.fn(), resolveGroup: vi.fn(async () => ({ ok: true })),
}));
vi.mock("./useStock", () => ({ useLocations: () => REG }));
vi.mock("./MergeProducts.jsx", () => ({ default: () => <div>MERGE-OVERLAY</div> }));

const DuplicatesReview = (await import("./DuplicatesReview")).default;
const PRODUCTS = [{ id: "pa", name: "AF1 White", styleCode: "CW2288111" }, { id: "pb", name: "Air Force 1 '07" }];
const textIn = (n) => (typeof n === "string" ? n : (n?.children || []).map(textIn).join(""));

beforeEach(() => { vi.clearAllMocks(); FAIL_PB = false; REG = REG_A; HOLD_FULL = null; });

describe("DuplicatesReview", () => {
  it("shows two columns, MERGE and NOT THE SAME, keeper = the one with a code", async () => {
    let tree;
    await act(async () => { tree = create(<DuplicatesReview products={PRODUCTS} />); });
    await act(async () => {});
    const cols = tree.root.findAll((n) => n.props["data-testid"] === "dup-col");
    expect(cols).toHaveLength(2);
    expect(cols.map((c) => c.props["data-keeper"])).toEqual(["1", "0"]);
    const labels = tree.root.findAll((n) => n.type === "button").map(textIn);
    expect(labels).toContain("MERGE");
    expect(labels).toContain("NOT THE SAME");
    const all = textIn(tree.root);
    expect(all).toContain("Opus: same product · 92% sure — same model");
    expect(all).toContain("R 1 299");
    expect(all).toContain("What will happen");
  });

  it("a failed stock read shows Retry, not 'no stock', and MERGE is disabled", async () => {
    FAIL_PB = true;
    let tree;
    await act(async () => { tree = create(<DuplicatesReview products={PRODUCTS} />); });
    await act(async () => {});
    const all = textIn(tree.root);
    expect(all).toContain("Could not read stock");
    const merge = tree.root.findAll((n) => n.type === "button").find((b) => textIn(b) === "MERGE");
    expect(merge.props.disabled).toBe(true);
    const retry = tree.root.findAll((n) => n.type === "button").find((b) => textIn(b) === "Retry");
    FAIL_PB = false;
    await act(async () => { retry.props.onClick({ stopPropagation() {} }); });
    await act(async () => {});
    expect(textIn(tree.root)).not.toContain("Could not read stock");
    const merge2 = tree.root.findAll((n) => n.type === "button").find((b) => textIn(b) === "MERGE");
    expect(merge2.props.disabled).toBeFalsy();
  });

  it("re-reads for the full location list when the registry grows; MERGE waits for it", async () => {
    const store = await import("./duplicatesReviewStore");
    let release; HOLD_FULL = new Promise((r) => { release = r; });
    let tree;
    await act(async () => { tree = create(<DuplicatesReview products={PRODUCTS} />); });
    await act(async () => {});
    const mergeBtn = () => tree.root.findAll((n) => n.type === "button").find((b) => textIn(b) === "MERGE");
    expect(mergeBtn().props.disabled).toBeFalsy();
    REG = REG_B;
    await act(async () => { tree.update(<DuplicatesReview products={PRODUCTS} />); });
    expect(store.loadStockForPid.mock.calls.some(([, l]) => l.length === 3)).toBe(true);
    expect(mergeBtn().props.disabled).toBe(true);
    await act(async () => { release(); });
    await act(async () => {});
    expect(mergeBtn().props.disabled).toBeFalsy();
  });
});
