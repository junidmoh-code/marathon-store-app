import { describe, it, expect, vi } from "vitest";
import { create, act } from "react-test-renderer";

vi.mock("./hubCountStore", () => ({ loadCardSummary: vi.fn(async () => ({ done: 3, total: 10 })), rememberHub: vi.fn() }));
vi.mock("./hubCleanupStore", () => ({ loadRegisterForCard: vi.fn(async () => ({ a: { qty: 4 } })) }));
vi.mock("./duplicatesReviewStore", () => ({ loadStats: vi.fn(async () => ({ readyGroups: 7 })) }));

const HubCleanupCard = (await import("./HubCleanupCard")).default;
const textIn = (n) => (typeof n === "string" ? n : (n?.children || []).map(textIn).join(""));

describe("HubCleanupCard (Duplicates card)", () => {
  it("keeps the hub buttons and Open hub count, adds duplicates count + review button", async () => {
    const onOpen = vi.fn();
    let tree;
    await act(async () => { tree = create(<HubCleanupCard onOpen={onOpen} />); });
    await act(async () => {});
    const btns = tree.root.findAll((n) => n.type === "button");
    const labels = btns.map(textIn);
    expect(labels).toContain("Review duplicates →");
    expect(labels).toContain("Open hub count →");
    expect(labels.length).toBeGreaterThan(3);               // hub tabs still there
    const text = textIn(tree.root);
    expect(text).toContain("Duplicates");
    expect(text).toContain("7");
    expect(text).toContain("4");                            // display units line
    expect(text).toContain("3 of 10");
    await act(async () => { btns.find((b) => textIn(b) === "Review duplicates →").props.onClick(); });
    expect(onOpen).toHaveBeenCalledWith("duplicates");
    await act(async () => { btns.find((b) => textIn(b) === "Open hub count →").props.onClick(); });
    expect(onOpen).toHaveBeenCalledWith("hub");
  });
});
