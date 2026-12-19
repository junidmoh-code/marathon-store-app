import { describe, it, expect, vi } from "vitest";
import { create, act } from "react-test-renderer";

const seen = [];
vi.mock("./HubCleanup", () => ({ default: (p) => { seen.push(p); return <div>HUB-CLEANUP</div>; } }));
vi.mock("./DuplicatesReview", () => ({ default: () => <div>DUP-REVIEW</div> }));

const DuplicatesHome = (await import("./DuplicatesHome")).default;
const { requestScreen } = await import("./duplicatesScreenStore");
const textIn = (n) => (typeof n === "string" ? n : (n?.children || []).map(textIn).join(""));

describe("DuplicatesHome", () => {
  it("defaults to duplicates; the hub segment renders HubCleanup with the same props", async () => {
    const props = { products: [{ id: "p" }], actorRole: "admin", viewer: { email: "a@b" }, onExit: () => {} };
    let tree;
    await act(async () => { tree = create(<DuplicatesHome {...props} />); });
    expect(textIn(tree.root)).toContain("DUP-REVIEW");
    const hubBtn = tree.root.findAll((n) => n.type === "button").find((b) => textIn(b) === "Hub count & displays");
    await act(async () => { hubBtn.props.onClick(); });
    expect(textIn(tree.root)).toContain("HUB-CLEANUP");
    expect(seen.at(-1)).toEqual(props);
    const outer = tree.root.findByProps({ "data-testid": "dup-hub-wrap" });
    const inner = tree.root.findByProps({ "data-testid": "dup-hub-scroll" });
    expect(outer.props.style).toMatchObject({ transform: "translateZ(0)", overflow: "hidden", position: "relative" });
    expect(inner.props.style).toMatchObject({ height: "100%", overflowY: "auto" });
  });
  it("opens on the hub when the card asked for it", async () => {
    requestScreen("hub");
    let tree;
    await act(async () => { tree = create(<DuplicatesHome products={[]} onExit={() => {}} />); });
    expect(textIn(tree.root)).toContain("HUB-CLEANUP");
    requestScreen("duplicates");
  });
});
