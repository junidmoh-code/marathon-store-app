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
vi.mock("./duplicatesReviewStore", () => ({
  loadReady: vi.fn(async () => READY),
  loadStats: vi.fn(async () => ({ scanned: { footwear: 5, rest: 1 }, waiting: 2 })),
  loadStockForPid: vi.fn(async (pid) => (pid === "pb" ? { hub1: { "8": { qty: 3 } } } : {})),
  clearStockCache: vi.fn(), resolveGroup: vi.fn(async () => ({ ok: true })),
}));
vi.mock("./useStock", () => ({ useLocations: () => ({}) }));
vi.mock("./MergeProducts.jsx", () => ({ default: () => <div>MERGE-OVERLAY</div> }));

const DuplicatesReview = (await import("./DuplicatesReview")).default;
const PRODUCTS = [{ id: "pa", name: "AF1 White", styleCode: "CW2288111" }, { id: "pb", name: "Air Force 1 '07" }];
const textIn = (n) => (typeof n === "string" ? n : (n?.children || []).map(textIn).join(""));

beforeEach(() => { vi.clearAllMocks(); });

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
});
